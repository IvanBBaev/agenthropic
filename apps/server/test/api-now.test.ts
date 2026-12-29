/**
 * `GET /api/now` (CLI-3) over a small hand-checkable database. Every figure is
 * one another endpoint also gives, so the day is compared with the cost summary
 * and the context with `/api/context`; the query plans prove it is cheap.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Value } from '@sinclair/typebox/value';
import { NowSchema, type NowDto } from '@agenthropic/shared';
import { getContext, getCostSummary, getNow } from '../src/api/queries';
import { DAY_USAGE_SQL } from '../src/api/read-models/cost';
import {
  ACTIVE_AGENTS_SQL,
  ACTIVE_SESSIONS_SQL,
  LATEST_CONTEXT_SQL,
} from '../src/api/read-models/now';
import { autoCompactWindowFor, NO_AUTO_COMPACT_SETTINGS } from '../src/corpus/auto-compact-window';
import { openDatabase, type SqliteDatabase } from '../src/db/connection';
import { buildServer, type BuildServerOptions } from '../src/server';
import { createMigratedTempDb, TEST_TOKEN, type TempDb } from './helpers';

const AUTH = { authorization: `Bearer ${TEST_TOKEN}` };
const NOW = Date.parse('2026-12-02T12:00:00.000Z');
const TODAY = '2026-12-02';
const at = (time: string, day = TODAY): string => `${day}T${time}.000Z`;
const noWindow = () => ({ tokens: null, source: 'default' as const });

let temp: TempDb;
let db: SqliteDatabase;

function insertSession(id: string, status: string): void {
  db.prepare(
    `INSERT INTO sessions (id, project_slug, started_at, last_activity_at, status)
     VALUES (?, 'proj', '2026-12-01T10:00:00.000Z', '2026-12-02T11:00:00.000Z', ?)`,
  ).run(id, status);
  insertAgent(id, id, 'main', status);
}

function insertAgent(id: string, sessionId: string, type: string, status: string): void {
  db.prepare('INSERT INTO agents (id, session_id, type, status) VALUES (?, ?, ?, ?)').run(
    id,
    sessionId,
    type,
    status,
  );
}

function insertMessage(
  messageId: string,
  sessionId: string,
  agentId: string,
  occurredAt: string | null,
  buckets: Readonly<Record<string, number>>,
  model = 'claude-opus-5',
): void {
  const insert = db.prepare(
    `INSERT INTO token_usage (session_id, agent_id, message_id, model, bucket, tokens, is_compaction_baseline, occurred_at)
     VALUES (?, ?, ?, ?, ?, ?, 0, ?)`,
  );
  for (const [bucket, tokens] of Object.entries(buckets)) {
    insert.run(sessionId, agentId, messageId, model, bucket, tokens, occurredAt);
  }
}

function refuse(uuid: string, occurredAt: string, resetsAt: string | null): void {
  db.prepare(
    `INSERT INTO limit_refusals (uuid, session_id, agent_id, occurred_at, limit_window, resets_at)
     VALUES (?, 'S', 'S', ?, 'five_hour', ?)`,
  ).run(uuid, occurredAt, resetsAt);
}

/**
 *   S working: main agent, a1 working, a2 waiting, a3 completed
 *   T waiting, U completed
 *   today: S 1+20+300+4000+77 and a1 9000, T 600 of a model without a price
 *   not today: S 5 the day before, S 60 without a time
 */
function seedFixture(): void {
  insertSession('S', 'working');
  insertAgent('a1', 'S', 'subagent', 'working');
  insertAgent('a2', 'S', 'subagent', 'waiting');
  insertAgent('a3', 'S', 'subagent', 'completed');
  insertSession('T', 'waiting');
  insertSession('U', 'completed');
  // Written before the older request: the time decides which is latest, not the id.
  insertMessage('m2', 'S', 'S', at('10:00:00'), {
    input: 1,
    cache_read: 20,
    cache_write_5m: 300,
    cache_write_1h: 4000,
    output: 77,
  });
  insertMessage('m1', 'S', 'S', at('23:59:59', '2026-12-01'), { input: 5 });
  insertMessage('m0', 'S', 'S', null, { input: 60 });
  insertMessage('m3', 'S', 'a1', at('11:00:00'), { input: 9000 });
  insertMessage('m4', 'T', 'T', at('09:00:00'), { input: 600 }, 'synthetic-model');
}

beforeEach(() => {
  temp = createMigratedTempDb();
  db = openDatabase(temp.path);
});

afterEach(() => {
  vi.useRealTimers();
  db.close();
  temp.cleanup();
});

describe('getNow', () => {
  it('answers an empty database with zeros', () => {
    expect(getNow(db, NOW, null, noWindow)).toEqual({
      at: '2026-12-02T12:00:00.000Z',
      sessions: { working: 0, waiting: 0 },
      agents: { working: 0, waiting: 0 },
      subagents: { working: 0, waiting: 0 },
      today: { day: TODAY, tokens: 0, costUsd: 0, unpricedTokens: 0, sessions: 0, costBasis: '' },
      limits: { lastHit: null, lastWithoutResetAt: null },
      session: null,
    });
  });

  it('counts what is active, main agents apart from subagents', () => {
    seedFixture();
    expect(getNow(db, NOW, null, noWindow)).toMatchObject({
      sessions: { working: 1, waiting: 1 },
      agents: { working: 2, waiting: 2 },
      subagents: { working: 1, waiting: 1 },
    });
  });

  it('gives the day the cost summary gives, unpriced tokens apart', () => {
    seedFixture();
    const { today } = getNow(db, NOW, null, noWindow);
    expect(today).toMatchObject({ tokens: 13_998, unpricedTokens: 600, sessions: 2 });
    expect(today.costUsd).toBeGreaterThan(0);
    const { totals } = getCostSummary(db, 1, undefined, { from: TODAY, to: TODAY });
    expect(today).toMatchObject(totals);
  });

  it.each([
    ['api_key', 'api_key', 'API bill'],
    ['subscription_login', 'subscription_login', 'API-equivalent'],
    ['not_recorded', 'not_recorded', 'payment not recorded'],
    ['api_key', 'not_recorded', 'mixed, not a bill'],
  ])('says what the dollars of a day of %s and %s are', (s, t, label) => {
    seedFixture();
    const set = db.prepare('UPDATE sessions SET credential_kind = ? WHERE id = ?');
    set.run(s, 'S');
    set.run(t, 'T');
    expect(getNow(db, NOW, null, noWindow).today.costBasis).toBe(label);
  });

  it('names the last limit reached, and the last refusal without a reset time', () => {
    seedFixture();
    refuse('u1', at('08:00:00'), at('09:00:00'));
    refuse('u2', at('10:30:00'), at('13:00:00'));
    refuse('u3', at('11:30:00'), null);
    const { limits } = getNow(db, NOW, null, noWindow);
    expect(limits.lastHit).toMatchObject({ resetsAt: at('13:00:00'), refusals: 1 });
    expect(limits.lastWithoutResetAt).toBe(at('11:30:00'));
  });

  it("reads the latest request of the session's main agent, not of a subagent", () => {
    seedFixture();
    const { session } = getNow(db, NOW, 'S', noWindow);
    expect(session).toEqual({
      sessionId: 'S',
      stored: true,
      status: 'working',
      context: {
        sessionId: 'S',
        agentId: 'S',
        at: at('10:00:00'),
        model: 'claude-opus-5',
        tokens: { input: 1, cacheRead: 20, cacheWrite: 4300 },
        context: 4321,
        window: { tokens: null, source: 'default' },
      },
    });
    const scope = { kind: 'session', sessionId: 'S', agentId: 'S' } as const;
    expect(session?.context).toEqual(getContext(db, scope, 1, noWindow).requests[0]);
  });

  it('has no context before the first request', () => {
    seedFixture();
    expect(getNow(db, NOW, 'U', noWindow).session).toEqual({
      sessionId: 'U',
      stored: true,
      status: 'completed',
      context: null,
    });
  });

  it('never walks the ledger', () => {
    const plan = (sql: string, ...params: unknown[]): string[] =>
      (db.prepare(`EXPLAIN QUERY PLAN ${sql}`).all(...params) as { detail: string }[]).map(
        (step) => step.detail,
      );
    for (const sql of [ACTIVE_SESSIONS_SQL, ACTIVE_AGENTS_SQL]) {
      expect(plan(sql).join('\n')).not.toContain('token_usage');
    }
    const day = plan(DAY_USAGE_SQL, TODAY).filter((detail) => /SEARCH|SCAN/.test(detail));
    expect(day).toHaveLength(1);
    expect(day[0]).toContain('token_usage_rollup');
    const context = plan(LATEST_CONTEXT_SQL, { id: 'S' });
    expect(context.filter((detail) => detail.startsWith('SCAN'))).toEqual([]);
    expect(context.filter((detail) => detail.startsWith('SEARCH'))).toEqual([
      'SEARCH u USING INDEX idx_token_usage_agent_id (agent_id=?)',
      'SEARCH l USING INDEX idx_token_usage_agent_id (agent_id=?)',
    ]);
  });
});

describe('GET /api/now', () => {
  async function get(
    query = '',
    options: Pick<BuildServerOptions, 'ingestExclusions'> = {},
    headers: Record<string, string> = AUTH,
  ) {
    const app = buildServer({ token: TEST_TOKEN, schemaVersion: 7, db, ...options });
    try {
      return await app.inject({ method: 'GET', url: `/api/now${query}`, headers });
    } finally {
      await app.close();
    }
  }

  it('is behind the token', async () => {
    expect((await get('', {}, {})).statusCode).toBe(401);
  });

  it('answers for the current moment', async () => {
    seedFixture();
    vi.useFakeTimers({ now: NOW, toFake: ['Date'] });
    const response = await get('?session=S');
    expect(response.statusCode).toBe(200);
    const body = response.json<NowDto>();
    expect(Value.Check(NowSchema, body)).toBe(true);
    expect(body).toEqual(
      getNow(db, NOW, 'S', (model) => autoCompactWindowFor(NO_AUTO_COMPACT_SETTINGS, model)),
    );
  });

  it('answers for a session that is not stored yet', async () => {
    seedFixture();
    const response = await get('?session=new');
    expect(response.statusCode).toBe(200);
    expect(response.json<NowDto>()).toMatchObject({
      sessions: { working: 1 },
      session: { sessionId: 'new', stored: false, status: null, context: null },
    });
  });

  it('says what ingest could not read', async () => {
    const response = await get('', {
      ingestExclusions: () => ({ failing: 1, quarantined: 2, stale: 3 }),
    });
    expect(response.json<NowDto>()).toMatchObject({
      session: null,
      coverage: { sessionsExcluded: 1, sessionsQuarantined: 2, sessionsStale: 3 },
    });
  });

  it('refuses an empty session id', async () => {
    expect((await get('?session=')).statusCode).toBe(400);
  });
});
