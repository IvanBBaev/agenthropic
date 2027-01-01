/**
 * `GET /api/errors` (2026-12-22): the failed API attempts report. Pins the
 * auth gate, the scope validation it shares with `/api/cost/summary`, what
 * each figure counts, how the scope narrows every one of them, and the caps.
 *
 *   uuid  session  project   agent        occurred_at               status  code
 *   e1    s1       proj-a    s1 (main)    2026-12-19T23:59:59.999Z  529     -
 *   e2    s1       proj-a    ag1          2026-12-20T00:00:00.000Z  429     -
 *   e3    s1       proj-a    s1 (main)    2026-12-20T10:15:00.000Z  -       ENOTFOUND
 *   e4    s2       proj-b    s2 (no row)  2026-12-20T10:45:00.000Z  -       ENOTFOUND
 *   e5    s2       proj-b    ghost-agent  2026-12-21T05:00:00.000Z  500     -
 *   e6    ghost    (no row)  ghost        2026-12-21T06:00:00.000Z  -       -
 */
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import {
  DEFAULT_API_ERROR_RECENT_N,
  MAX_API_ERROR_HOURS,
  MAX_API_ERROR_KINDS,
  type ApiErrorReportDto,
} from '@agenthropic/shared';
import { getApiErrorReport } from '../src/api/queries';
import { buildServer } from '../src/server';
import { createMigratedTempDb, TEST_TOKEN, type TempDb } from './helpers';

const AUTH = { authorization: `Bearer ${TEST_TOKEN}` };

function seed(temp: TempDb): void {
  temp.db.exec(`
    INSERT INTO sessions (id, project_slug, started_at, last_activity_at, status, title, custom_title) VALUES
      ('s1', 'proj-a', '2026-12-19T00:00:00.000Z', '2026-12-20T11:00:00.000Z', 'working', 'Fix the retries', 'Retries'),
      ('s2', 'proj-b', '2026-12-20T00:00:00.000Z', '2026-12-21T06:00:00.000Z', 'working', NULL, NULL);
    INSERT INTO agents (id, session_id, type, subagent_type, status, parent_agent_id,
                        first_seen_at, last_seen_at, description) VALUES
      ('s1', 's1', 'main', NULL, 'working', NULL, '2026-12-19T00:00:00.000Z', '2026-12-20T11:00:00.000Z', NULL),
      ('ag1', 's1', 'subagent', 'Explore', 'working', 's1', '2026-12-19T00:00:00.000Z', '2026-12-20T11:00:00.000Z', 'Map the retry code');
    INSERT INTO api_errors (uuid, session_id, agent_id, occurred_at, status, connection_code,
                            network_down, source, retry_attempt, max_retries, retry_in_ms) VALUES
      ('e1', 's1', 's1', '2026-12-19T23:59:59.999Z', 529, NULL, 0, 'request_retry', 1, 10, 1000),
      ('e2', 's1', 'ag1', '2026-12-20T00:00:00.000Z', 429, NULL, 0, 'request_retry', 2, 10, 2000),
      ('e3', 's1', 's1', '2026-12-20T10:15:00.000Z', NULL, 'ENOTFOUND', 1, 'connection_retry', 1, 10, 500),
      ('e4', 's2', 's2', '2026-12-20T10:45:00.000Z', NULL, 'ENOTFOUND', 1, 'connection_retry', 2, 10, 900),
      ('e5', 's2', 'ghost-agent', '2026-12-21T05:00:00.000Z', 500, NULL, NULL, NULL, NULL, NULL, NULL),
      ('e6', 'ghost', 'ghost', '2026-12-21T06:00:00.000Z', NULL, NULL, NULL, NULL, NULL, NULL, NULL);
  `);
}

let temp: TempDb;

beforeEach(() => {
  temp = createMigratedTempDb();
});

afterEach(() => {
  temp.cleanup();
});

describe('getApiErrorReport', () => {
  it('reports nothing, honestly, on an empty table', () => {
    expect(getApiErrorReport(temp.db, {}, 20)).toEqual({
      basis: 'failed-attempts',
      scope: { from: null, to: null, project: null },
      totals: { attempts: 0, sessions: 0, firstAt: null, lastAt: null },
      classes: { http429: 0, http529: 0, httpOther: 0, connection: 0, unclassified: 0 },
      kinds: [],
      kindCount: 0,
      perHour: [],
      perHourTruncated: false,
      recent: [],
    });
  });

  it('counts every attempt once, split by class, kind and UTC hour', () => {
    seed(temp);
    const report = getApiErrorReport(temp.db, {}, 20);
    expect(report.totals).toEqual({
      attempts: 6,
      sessions: 3,
      firstAt: '2026-12-19T23:59:59.999Z',
      lastAt: '2026-12-21T06:00:00.000Z',
    });
    expect(report.classes).toEqual({
      http429: 1,
      http529: 1,
      httpOther: 1,
      connection: 2,
      unclassified: 1,
    });
    expect(
      report.kinds.map((k) => [k.status, k.connectionCode, k.attempts, k.networkDown, k.lastAt]),
    ).toEqual([
      [null, 'ENOTFOUND', 2, 2, '2026-12-20T10:45:00.000Z'],
      [null, null, 1, 0, '2026-12-21T06:00:00.000Z'],
      [500, null, 1, 0, '2026-12-21T05:00:00.000Z'],
      [429, null, 1, 0, '2026-12-20T00:00:00.000Z'],
      [529, null, 1, 0, '2026-12-19T23:59:59.999Z'],
    ]);
    expect(report.kindCount).toBe(5);
    expect(report.perHour.map((h) => [h.hour, h.attempts, h.connection])).toEqual([
      ['2026-12-19T23:00:00.000Z', 1, 0],
      ['2026-12-20T00:00:00.000Z', 1, 0],
      ['2026-12-20T10:00:00.000Z', 2, 2],
      ['2026-12-21T05:00:00.000Z', 1, 0],
      ['2026-12-21T06:00:00.000Z', 1, 0],
    ]);
    expect(report.perHourTruncated).toBe(false);
  });

  it('lists the newest attempts first, with their session and agent as stored', () => {
    seed(temp);
    expect(getApiErrorReport(temp.db, {}, 3).recent.map((r) => r.id)).toEqual(['e6', 'e5', 'e4']);
    const byId = new Map(getApiErrorReport(temp.db, {}, 20).recent.map((r) => [r.id, r]));
    expect(byId.get('e6')).toMatchObject({
      sessionId: 'ghost',
      sessionTitle: null,
      sessionCustomTitle: null,
      projectSlug: null,
      agentType: null,
      status: null,
      networkDown: null,
      source: null,
      retryAttempt: null,
    });
    expect(byId.get('e5')).toMatchObject({
      agentId: 'ghost-agent',
      agentType: null,
      projectSlug: 'proj-b',
      status: 500,
    });
    expect(byId.get('e3')?.networkDown).toBe(true);
    expect(byId.get('e2')).toEqual({
      id: 'e2',
      occurredAt: '2026-12-20T00:00:00.000Z',
      sessionId: 's1',
      sessionTitle: 'Fix the retries',
      sessionCustomTitle: 'Retries',
      projectSlug: 'proj-a',
      agentId: 'ag1',
      agentType: 'subagent',
      subagentType: 'Explore',
      agentDescription: 'Map the retry code',
      status: 429,
      connectionCode: null,
      networkDown: false,
      source: 'request_retry',
      retryAttempt: 2,
      maxRetries: 10,
      retryInMs: 2000,
    });
  });

  it('keeps failures in their project without labels from another session', () => {
    seed(temp);
    // ag1 belongs to s1. Neither s2 nor the missing session owns that agent.
    temp.db.exec("UPDATE api_errors SET agent_id = 'ag1' WHERE uuid IN ('e5', 'e6')");
    const report = getApiErrorReport(temp.db, { project: 'proj-b' }, 20);
    expect(report.totals).toMatchObject({ attempts: 2, sessions: 1 });
    expect(report.classes).toMatchObject({ httpOther: 1, connection: 1 });
    const unknownLabels = {
      agentId: 'ag1',
      agentType: null,
      subagentType: null,
      agentDescription: null,
    };
    expect(report.recent[0]).toMatchObject({ id: 'e5', sessionId: 's2', ...unknownLabels });
    const all = getApiErrorReport(temp.db, {}, 20);
    expect(all.totals).toMatchObject({ attempts: 6, sessions: 3 });
    expect(all.recent[0]).toMatchObject({ id: 'e6', sessionId: 'ghost', ...unknownLabels });
    expect(all.recent.find((row) => row.id === 'e2')).toMatchObject({
      sessionId: 's1',
      agentId: 'ag1',
      agentDescription: 'Map the retry code',
    });
  });

  it('narrows every figure by the UTC day window, both bounds inclusive', () => {
    seed(temp);
    const day = getApiErrorReport(temp.db, { from: '2026-12-20', to: '2026-12-20' }, 20);
    expect(day.scope).toEqual({ from: '2026-12-20', to: '2026-12-20', project: null });
    expect(day.totals.attempts).toBe(3);
    expect(day.recent.map((r) => r.id)).toEqual(['e4', 'e3', 'e2']);
    expect(day.perHour.map((h) => h.hour)).toEqual([
      '2026-12-20T00:00:00.000Z',
      '2026-12-20T10:00:00.000Z',
    ]);
    expect(day.kindCount).toBe(2);
    expect(getApiErrorReport(temp.db, { from: '2026-12-21' }, 20).totals.attempts).toBe(2);
    expect(getApiErrorReport(temp.db, { to: '2026-12-19' }, 20).totals.attempts).toBe(1);
  });

  it('narrows every figure by project; a session with no row is in no project', () => {
    seed(temp);
    const report = getApiErrorReport(temp.db, { project: 'proj-a' }, 20);
    expect(report.scope.project).toBe('proj-a');
    expect(report.totals).toMatchObject({ attempts: 3, sessions: 1 });
    expect(report.classes).toEqual({
      http429: 1,
      http529: 1,
      httpOther: 0,
      connection: 1,
      unclassified: 0,
    });
    expect(getApiErrorReport(temp.db, { project: 'nobody' }, 20).totals.attempts).toBe(0);
  });

  it('cuts the kinds to the most frequent, and says how many there were', () => {
    const insert = temp.db.prepare(
      `INSERT INTO api_errors (uuid, session_id, agent_id, occurred_at, status)
       VALUES (?, 's', 's', '2026-12-20T10:00:00.000Z', ?)`,
    );
    for (let index = 0; index <= MAX_API_ERROR_KINDS; index += 1) {
      insert.run(`k-${String(index)}`, 100 + index);
    }
    insert.run('k-extra', 100 + MAX_API_ERROR_KINDS);
    const report = getApiErrorReport(temp.db, {}, 1);
    expect(report.kindCount).toBe(MAX_API_ERROR_KINDS + 1);
    expect(report.kinds).toHaveLength(MAX_API_ERROR_KINDS);
    expect(report.kinds[0]).toMatchObject({ status: 100 + MAX_API_ERROR_KINDS, attempts: 2 });
  });

  it('cuts the hourly series to its newest hours, in time order, and flags the cut', () => {
    const insert = temp.db.prepare(
      `INSERT INTO api_errors (uuid, session_id, agent_id, occurred_at) VALUES (?, 's', 's', ?)`,
    );
    const start = Date.parse('2026-01-01T00:00:00.000Z');
    temp.db.transaction(() => {
      for (let index = 0; index <= MAX_API_ERROR_HOURS; index += 1) {
        insert.run(`h-${String(index)}`, new Date(start + index * 3_600_000).toISOString());
      }
    })();
    const report = getApiErrorReport(temp.db, {}, 1);
    expect(report.perHourTruncated).toBe(true);
    expect(report.perHour).toHaveLength(MAX_API_ERROR_HOURS);
    expect(report.perHour[0]?.hour).toBe('2026-01-01T01:00:00.000Z');
    expect(report.totals.attempts).toBe(MAX_API_ERROR_HOURS + 1);
  });
});

describe('GET /api/errors', () => {
  let app: FastifyInstance;

  async function start(withExclusions: boolean): Promise<void> {
    app = buildServer({
      token: TEST_TOKEN,
      schemaVersion: 34,
      db: temp.db,
      ...(withExclusions
        ? { ingestExclusions: () => ({ failing: 3, quarantined: 1, stale: 2 }) }
        : {}),
    });
    await app.ready();
  }

  afterEach(async () => {
    await app.close();
  });

  it('refuses an unauthenticated caller without leaking the answer', async () => {
    seed(temp);
    await start(false);
    const anonymous = await app.inject({ method: 'GET', url: '/api/errors' });
    expect(anonymous.statusCode).toBe(401);
    expect(anonymous.body).not.toContain('ENOTFOUND');
  });

  it('serves the report with the default list length, and no coverage when no seam is wired', async () => {
    seed(temp);
    await start(false);
    const response = await app.inject({ method: 'GET', url: '/api/errors', headers: AUTH });
    expect(response.statusCode).toBe(200);
    const body = response.json<ApiErrorReportDto>();
    expect(body).toEqual(getApiErrorReport(temp.db, {}, DEFAULT_API_ERROR_RECENT_N));
    expect('coverage' in body).toBe(false);
  });

  it('applies the scope and attaches the corpus-wide coverage counts when the seam is wired', async () => {
    seed(temp);
    await start(true);
    const response = await app.inject({
      method: 'GET',
      url: '/api/errors?from=2026-12-20&to=2026-12-21&project=proj-a&recentN=1',
      headers: AUTH,
    });
    expect(response.statusCode).toBe(200);
    const body = response.json<ApiErrorReportDto>();
    expect(body.scope).toEqual({ from: '2026-12-20', to: '2026-12-21', project: 'proj-a' });
    expect(body.totals.attempts).toBe(2);
    expect(body.recent.map((r) => r.id)).toEqual(['e3']);
    expect(body.coverage).toEqual({
      sessionsExcluded: 3,
      sessionsQuarantined: 1,
      sessionsStale: 2,
    });
  });

  it.each([
    '/api/errors?from=2026-02-30',
    '/api/errors?to=2026-13-01',
    '/api/errors?from=2026-12-21&to=2026-12-20',
    '/api/errors?from=yesterday',
    '/api/errors?recentN=0',
    '/api/errors?recentN=101',
    '/api/errors?project=',
  ])('answers 400 with the uniform error body for %s', async (url) => {
    await start(false);
    const response = await app.inject({ method: 'GET', url, headers: AUTH });
    expect(response.statusCode).toBe(400);
    expect(Object.keys(response.json<object>())).toEqual(['error']);
  });
});
