/**
 * `GET /api/sessions/:id/durations` (LAT-1): the wall clock of a session and the
 * parts that carry a recorded duration. Pins that an unrecorded one is null and
 * a recorded 0 is 0, that thinking is summed once per message, and that no sum
 * of the parts is served. The 409 for a rejected session is pinned in
 * `api-session-rejected.test.ts`.
 */
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { Value } from '@sinclair/typebox/value';
import { SessionDurationsResponseSchema, type SessionDurationsDto } from '@agenthropic/shared';
import { getSessionDurations } from '../src/api/queries';
import { THINKING_SQL } from '../src/api/read-models/session-durations';
import { buildServer } from '../src/server';
import { createMigratedTempDb, TEST_TOKEN, type TempDb } from './helpers';

const AUTH = { authorization: `Bearer ${TEST_TOKEN}` };
const AT = '2026-12-20T10:00:00.000Z';
const NONE = { ms: null, timed: 0, recorded: 0 };

let temp: TempDb;

beforeEach(() => {
  temp = createMigratedTempDb();
  temp.db.exec(`
    INSERT INTO sessions (id, project_slug, started_at, last_activity_at, status) VALUES
      ('s1', 'proj-a', '${AT}', '${AT}', 'working'),
      ('s2', 'proj-b', '${AT}', '${AT}', 'working'),
      ('none', 'proj-b', '${AT}', '${AT}', 'working'),
      ('zero', 'proj-b', '${AT}', '${AT}', 'working'),
      ('odd', 'proj-b', '${AT}', '${AT}', 'working'),
      ('half', 'proj-b', '${AT}', '${AT}', 'working'),
      ('unread', 'proj-b', '${AT}', '${AT}', 'working');
    UPDATE sessions SET partial_reason = 'main-transcript-oversize', partial_skipped_bytes = 999
     WHERE id = 's2';
    INSERT INTO session_durations
      (session_id, wall_ms, api_ms, api_without_retries_ms, tool_ms) VALUES
      ('s1', 60000, 90000, 84000, 7000),
      ('s2', NULL, NULL, NULL, NULL),
      ('none', NULL, NULL, NULL, NULL),
      ('zero', 5000, 0, 0, 0),
      ('odd', 5000, 100, 200, 0),
      ('half', 5000, 100, NULL, 0);
    INSERT INTO token_usage
      (session_id, agent_id, message_id, model, bucket, tokens, is_compaction_baseline,
       occurred_at) VALUES
      ('s1', 's1', 'm1', 'model-a', 'input', 10, 0, '${AT}'),
      ('s1', 's1', 'm1', 'model-a', 'output', 10, 0, '${AT}'),
      ('s1', 's1', 'm1', 'model-a', 'cache_read', 10, 0, '${AT}'),
      ('s1', 'ag1', 'm2', 'model-a', 'output', 10, 0, '${AT}'),
      ('s1', 'ag1', 'm3', 'model-a', 'output', 10, 0, '${AT}'),
      ('s2', 's2', 'm4', 'model-a', 'output', 10, 0, '${AT}');
    INSERT INTO usage_message_facts (message_id, prompt_id, thinking_ms) VALUES
      ('m1', NULL, 2400), ('m2', NULL, 600), ('m3', NULL, NULL), ('m4', NULL, 9999);
    INSERT INTO hook_runs (uuid, session_id, agent_id, recorded_at, is_async, duration_ms) VALUES
      ('h1', 's1', 's1', '${AT}', 0, 41),
      ('h2', 's1', 'ag1', '${AT}', 0, 9),
      ('h3', 's1', 's1', '${AT}', 1, NULL),
      ('h4', 's2', 's2', '${AT}', 1, NULL);
    INSERT INTO compactions (uuid, session_id, agent_id, recorded_at, duration_ms) VALUES
      ('c1', 's1', 's1', '${AT}', 42000),
      ('c2', 'unread', 'unread', '${AT}', 1000);
  `);
});

afterEach(() => {
  temp.cleanup();
});

describe('getSessionDurations', () => {
  it('is undefined for a session with no row', () => {
    expect(getSessionDurations(temp.db, 'nope')).toBeUndefined();
  });

  it('serves the wall clock and each part of this session, and nothing that adds them', () => {
    expect(getSessionDurations(temp.db, 's1')).toEqual({
      sessionId: 's1',
      wallMs: 60_000,
      modelMs: 90_000,
      retriesMs: 6_000,
      toolsMs: 7_000,
      // m1 has three usage rows and is counted once.
      thinking: { ms: 3_000, timed: 2, recorded: 3 },
      hooks: { ms: 50, timed: 2, recorded: 3 },
      compactions: { ms: 42_000, timed: 1, recorded: 1 },
      coverage: { readForDurations: true, partial: null },
    });
  });

  it('serves null, not 0, for what was not recorded', () => {
    expect(getSessionDurations(temp.db, 'none')).toEqual({
      sessionId: 'none',
      wallMs: null,
      modelMs: null,
      retriesMs: null,
      toolsMs: null,
      thinking: NONE,
      hooks: NONE,
      compactions: NONE,
      coverage: { readForDurations: true, partial: null },
    });
  });

  it('serves null for hook runs of which none has a duration', () => {
    expect(getSessionDurations(temp.db, 's2')?.hooks).toEqual({ ms: null, timed: 0, recorded: 1 });
  });

  it('serves a recorded 0 as 0', () => {
    expect(getSessionDurations(temp.db, 'zero')).toMatchObject({
      modelMs: 0,
      retriesMs: 0,
      toolsMs: 0,
    });
  });

  it.each(['odd', 'half'])('gives no retries for the totals of `%s`', (id) => {
    expect(getSessionDurations(temp.db, id)).toMatchObject({ modelMs: 100, retriesMs: null });
  });

  it('says that a session was not read for durations, and keeps what older reads stored', () => {
    expect(getSessionDurations(temp.db, 'unread')).toMatchObject({
      wallMs: null,
      compactions: { ms: 1_000, timed: 1, recorded: 1 },
      coverage: { readForDurations: false },
    });
  });

  it('reads the thinking time through the session index and the message key', () => {
    const plan = temp.db.prepare(`EXPLAIN QUERY PLAN ${THINKING_SQL}`).all('s1') as {
      detail: string;
    }[];
    const details = plan.map((step) => step.detail);
    expect(details.filter((detail) => detail.startsWith('SCAN'))).toEqual([]);
    expect(details).toContainEqual(expect.stringContaining('(session_id=?)'));
    expect(details).toContainEqual(expect.stringMatching(/usage_message_facts.*\(message_id=\?\)/));
  });
});

describe('GET /api/sessions/:id/durations', () => {
  async function get(
    url: string,
    options: { readonly rejected?: boolean; readonly headers?: Record<string, string> } = {},
  ) {
    const app = buildServer({
      token: TEST_TOKEN,
      schemaVersion: 7,
      db: temp.db,
      ...(options.rejected === undefined
        ? {}
        : {
            ingestRejection: () =>
              options.rejected === true
                ? { code: 'ingest-failing' as const, reason: 'synthetic' }
                : undefined,
          }),
    });
    try {
      return await app.inject({ method: 'GET', url, headers: options.headers ?? AUTH });
    } finally {
      await app.close();
    }
  }

  it('is behind the auth gate', async () => {
    const response = await get('/api/sessions/s1/durations', { headers: {} });
    expect(response.statusCode).toBe(401);
    expect(response.body).not.toContain('wallMs');
  });

  it('serves the read model, with no ingest note when the server has no ingest seam', async () => {
    const response = await get('/api/sessions/s1/durations');
    expect(response.statusCode).toBe(200);
    const body = response.json<SessionDurationsDto>();
    expect(Value.Check(SessionDurationsResponseSchema, body)).toBe(true);
    expect(body).toEqual(getSessionDurations(temp.db, 's1'));
  });

  it('says why the session was read only in part', async () => {
    const response = await get('/api/sessions/s2/durations');
    expect(response.json<SessionDurationsDto>().coverage.partial).toMatchObject({
      reason: 'main-transcript-oversize',
    });
  });

  it.each([false, true])('reports a failed latest read as %s', async (rejected) => {
    const response = await get('/api/sessions/s1/durations', { rejected });
    expect(response.statusCode).toBe(200);
    expect(response.json<SessionDurationsDto>().coverage.latestIngestFailed).toBe(rejected);
  });

  it('answers 404 for an unknown session', async () => {
    const response = await get('/api/sessions/nope/durations');
    expect(response.statusCode).toBe(404);
    expect(response.json()).toEqual({ error: 'Session not found.' });
  });
});
