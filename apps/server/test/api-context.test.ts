/**
 * `GET /api/context` (LIM-2) over a hand-checkable ledger: every context is the
 * sum of the input, cache-read and cache-write rows written in `seedFixture`.
 */
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { Value } from '@sinclair/typebox/value';
import { ContextSchema, type ContextDto } from '@agenthropic/shared';
import { type ContextScope, getContext, sessionHasAgent } from '../src/api/queries';
import {
  AGENT_CONTEXT_SQL,
  PERIOD_CONTEXT_SQL,
  SESSION_CONTEXT_SQL,
} from '../src/api/read-models/context';
import { NO_AUTO_COMPACT_SETTINGS } from '../src/corpus/auto-compact-window';
import { openDatabase, type SqliteDatabase } from '../src/db/connection';
import { buildServer, type BuildServerOptions } from '../src/server';
import { createMigratedTempDb, TEST_TOKEN, type TempDb } from './helpers';

const AUTH = { authorization: `Bearer ${TEST_TOKEN}` };
/** Mid-minute on purpose: the period must end with this whole minute. */
const UNTIL = '2026-12-01T10:59:20.000Z';
const HOUR: ContextScope = { kind: 'period', untilMs: Date.parse(UNTIL), hours: 1 };
const session = (sessionId: string, agentId: string | null = null): ContextScope => ({
  kind: 'session',
  sessionId,
  agentId,
});

let temp: TempDb;
let db: SqliteDatabase;

function insertSession(id: string): void {
  db.prepare(
    `INSERT INTO sessions (id, project_slug, started_at, last_activity_at, status)
     VALUES (?, 'proj', '2026-12-01T10:00:00.000Z', '2026-12-01T10:02:00.000Z', 'active')`,
  ).run(id);
  insertAgent(id, id, 'main', null, null);
}

function insertAgent(
  id: string,
  sessionId: string,
  type: string,
  subagentType: string | null,
  description: string | null,
): void {
  db.prepare(
    `INSERT INTO agents (id, session_id, type, subagent_type, description, status)
     VALUES (?, ?, ?, ?, ?, 'completed')`,
  ).run(id, sessionId, type, subagentType, description);
}

function insertMessage(
  messageId: string,
  sessionId: string,
  agentId: string | null,
  occurredAt: string | null,
  buckets: Readonly<Record<string, number>>,
  model = 'claude-opus-5-5',
): void {
  const insert = db.prepare(
    `INSERT INTO token_usage (session_id, agent_id, message_id, model, bucket, tokens, is_compaction_baseline, occurred_at)
     VALUES (?, ?, ?, ?, ?, ?, 0, ?)`,
  );
  for (const [bucket, tokens] of Object.entries(buckets)) {
    insert.run(sessionId, agentId, messageId, model, bucket, tokens, occurredAt);
  }
}

/**
 *   09:59:59 S     input 9000                      -> before the hour
 *   10:00:00 S     1 + 20 read + 300 + 4000 write  -> 4321 (output 77 is not in it)
 *   10:01:00 a1    500                             -> 500
 *   10:02:00 a1    100 + 400 read                  -> 500, the tie the newest wins
 *   10:03:00 S     50                              -> 50
 *   10:04:00 T     a1 is no agent of T             -> unattributed, 7
 *   10:05:00 T     output 9 only                   -> no request
 *   10:59:59 T     600, another model              -> last second of the hour
 *   11:00:00 T     8000                            -> after the hour
 *   no time  S     60
 */
function seedFixture(): void {
  insertSession('S');
  insertSession('T');
  insertAgent('a1', 'S', 'subagent', 'Explore', 'Look around');
  insertMessage('m0', 'S', 'S', '2026-12-01T09:59:59.000Z', { input: 9000 });
  insertMessage('m1', 'S', 'S', '2026-12-01T10:00:00.000Z', {
    input: 1,
    cache_read: 20,
    cache_write_5m: 300,
    cache_write_1h: 4000,
    output: 77,
  });
  insertMessage('m2', 'S', 'a1', '2026-12-01T10:01:00.000Z', { input: 500 });
  insertMessage('m3', 'S', 'a1', '2026-12-01T10:02:00.000Z', { input: 100, cache_read: 400 });
  insertMessage('m4', 'S', 'S', '2026-12-01T10:03:00.000Z', { input: 50 });
  insertMessage('m5', 'T', 'a1', '2026-12-01T10:04:00.000Z', { input: 7 });
  insertMessage('m6', 'T', 'T', '2026-12-01T10:05:00.000Z', { input: 0, output: 9 });
  insertMessage('m7', 'T', 'T', '2026-12-01T10:59:59.000Z', { input: 600 }, 'synthetic-model');
  insertMessage('m8', 'T', 'T', '2026-12-01T11:00:00.000Z', { input: 8000 });
  insertMessage('m9', 'S', 'S', null, { input: 60 });
}

const noWindow = () => ({ tokens: null, source: 'default' as const });

beforeEach(() => {
  temp = createMigratedTempDb();
  db = openDatabase(temp.path);
});

afterEach(() => {
  db.close();
  temp.cleanup();
});

describe('getContext', () => {
  it('reads a period of every session, edges included', () => {
    seedFixture();
    const read = getContext(db, HOUR, 50, noWindow);
    expect(read).toMatchObject({
      sessionId: null,
      agentId: null,
      from: '2026-12-01T10:00:00.000Z',
      until: '2026-12-01T11:00:00.000Z',
      requestCount: 6,
      agentCount: 4,
      untimedUsage: true,
    });
    expect(read.requests.map((entry) => [entry.agentId, entry.context])).toEqual([
      ['T', 600],
      [null, 7],
      ['S', 50],
      ['a1', 500],
      ['a1', 500],
      ['S', 4321],
    ]);
    expect(read.largest).toEqual({
      sessionId: 'S',
      agentId: 'S',
      at: '2026-12-01T10:00:00.000Z',
      model: 'claude-opus-5-5',
      tokens: { input: 1, cacheRead: 20, cacheWrite: 4300 },
      context: 4321,
      window: { tokens: null, source: 'default' },
    });
  });

  it('lists each agent with its latest and its largest request', () => {
    seedFixture();
    const { agents } = getContext(db, HOUR, 50, noWindow);
    expect(
      agents.map((agent) => [
        agent.sessionId,
        agent.agentId,
        agent.requests,
        agent.latest.at,
        agent.largest.context,
      ]),
    ).toEqual([
      ['T', 'T', 1, '2026-12-01T10:59:59.000Z', 600],
      ['T', null, 1, '2026-12-01T10:04:00.000Z', 7],
      ['S', 'S', 2, '2026-12-01T10:03:00.000Z', 4321],
      ['S', 'a1', 2, '2026-12-01T10:02:00.000Z', 500],
    ]);
    expect(agents[3]).toMatchObject({
      type: 'subagent',
      subagentType: 'Explore',
      description: 'Look around',
      largest: { at: '2026-12-01T10:02:00.000Z' },
    });
    expect(agents[1]).toMatchObject({ type: null, subagentType: null, description: null });
  });

  it('caps both lists and still counts everything', () => {
    seedFixture();
    const read = getContext(db, HOUR, 1, noWindow);
    expect(read.requests).toHaveLength(1);
    expect(read.agents).toHaveLength(1);
    expect(read).toMatchObject({ requestCount: 6, agentCount: 4, largest: { context: 4321 } });
  });

  it('reads one session whole, usage without a time last', () => {
    seedFixture();
    const read = getContext(db, session('S'), 50, noWindow);
    expect(read).toMatchObject({ sessionId: 'S', from: null, until: null, untimedUsage: false });
    expect(read.requests.map((entry) => entry.context)).toEqual([50, 500, 500, 4321, 9000, 60]);
    expect(read.requests.at(-1)?.at).toBeNull();
  });

  it('reads one agent of a session', () => {
    seedFixture();
    const read = getContext(db, session('S', 'a1'), 50, noWindow);
    expect(read).toMatchObject({ sessionId: 'S', agentId: 'a1', requestCount: 2, agentCount: 1 });
    expect(sessionHasAgent(db, 'S', 'a1')).toBe(true);
    expect(sessionHasAgent(db, 'T', 'a1')).toBe(false);
  });

  it('answers an empty period', () => {
    expect(getContext(db, HOUR, 50, noWindow)).toMatchObject({
      requestCount: 0,
      agentCount: 0,
      largest: null,
      agents: [],
      requests: [],
      untimedUsage: false,
    });
  });

  it.each([
    [
      PERIOD_CONTEXT_SQL,
      ['2026-12-01T10:00:00.000Z', '2026-12-01T11:00:00.000Z'],
      'idx_token_usage_occurred_at_id (occurred_at>? AND occurred_at<?)',
    ],
    [SESSION_CONTEXT_SQL, ['S'], 'idx_token_usage_session_id (session_id=?)'],
    [AGENT_CONTEXT_SQL, ['S', 'a1'], 'idx_token_usage_agent_id (agent_id=?)'],
  ])('reads its scope through an index, never the whole ledger (%#)', (sql, params, index) => {
    const plan = db.prepare(`EXPLAIN QUERY PLAN ${sql}`).all(...params) as { detail: string }[];
    const details = plan.map((step) => step.detail);
    expect(details).toContain(`SEARCH u USING INDEX ${index}`);
    expect(details.filter((detail) => detail.startsWith('SCAN'))).toEqual([]);
  });
});

describe('GET /api/context', () => {
  async function get(
    query: string,
    options: Pick<BuildServerOptions, 'ingestExclusions' | 'ingestRejection' | 'autoCompact'> = {},
    headers: Record<string, string> = AUTH,
  ) {
    const app = buildServer({ token: TEST_TOKEN, schemaVersion: 7, db, ...options });
    try {
      return await app.inject({ method: 'GET', url: `/api/context${query}`, headers });
    } finally {
      await app.close();
    }
  }

  it('is behind the token', async () => {
    expect((await get('', {}, {})).statusCode).toBe(401);
  });

  it('serves the period with each request beside its window', async () => {
    seedFixture();
    const reply = await get(`?hours=1&until=${UNTIL}`, {
      autoCompact: {
        ...NO_AUTO_COMPACT_SETTINGS,
        file: 'read',
        models: new Map([['synthetic-model', 120_000]]),
      },
    });
    expect(reply.statusCode).toBe(200);
    const body = reply.json<ContextDto>();
    expect([...Value.Errors(ContextSchema, body)]).toEqual([]);
    expect(body.settings).toEqual({ file: 'read', autoCompact: true });
    expect(body.requests[0]?.window).toEqual({ tokens: 120_000, source: 'settings' });
    expect(body.largest?.window).toEqual({ tokens: 400_000, source: 'default' });
    expect(body).not.toHaveProperty('coverage');
  });

  it('defaults to the last day, the documented windows and fifty rows', async () => {
    insertSession('S');
    const now = new Date().toISOString();
    for (let index = 0; index < 51; index += 1) {
      insertMessage(`n${String(index)}`, 'S', 'S', now, { input: 1 });
    }
    const body = (await get('')).json<ContextDto>();
    expect(Date.parse(body.until ?? '') - Date.parse(body.from ?? '')).toBe(24 * 3_600_000);
    expect(body.settings).toEqual({ file: 'missing', autoCompact: true });
    expect(body.requestCount).toBe(51);
    expect(body.requests).toHaveLength(50);
  });

  it('serves a session and an agent of it', async () => {
    seedFixture();
    expect((await get('?session=S')).json()).toMatchObject({ sessionId: 'S', requestCount: 6 });
    expect((await get('?session=S&agent=a1&limit=1')).json()).toMatchObject({
      agentId: 'a1',
      requestCount: 2,
      requests: [{ at: '2026-12-01T10:02:00.000Z' }],
    });
  });

  it('says what ingest could not read', async () => {
    const reply = await get('', {
      ingestExclusions: () => ({ failing: 3, quarantined: 2, stale: 1 }),
    });
    expect(reply.json()).toMatchObject({
      coverage: { sessionsExcluded: 3, sessionsQuarantined: 2, sessionsStale: 1 },
    });
  });

  it('answers 404 for an unknown session or agent and 409 for a rejected session', async () => {
    seedFixture();
    const unknown = await get('?session=nope', { ingestRejection: () => undefined });
    expect([unknown.statusCode, unknown.json()]).toEqual([404, { error: 'Session not found.' }]);
    const agent = await get('?session=T&agent=a1');
    expect([agent.statusCode, agent.json()]).toEqual([
      404,
      { error: 'Agent not found in this session.' },
    ]);
    const rejected = await get('?session=nope', {
      ingestRejection: () => ({ code: 'ingest-failing', reason: 'synthetic' }),
    });
    expect(rejected.statusCode).toBe(409);
  });

  it.each([
    '?hours=0',
    '?hours=169',
    '?hours=1.5',
    '?limit=0',
    '?limit=201',
    '?session=',
    `?session=${'x'.repeat(257)}`,
    `?session=S&agent=${'x'.repeat(257)}`,
    '?agent=a1',
    '?session=S&hours=1',
    `?session=S&until=${UNTIL}`,
    '?until=yesterday',
    '?until=2026-02-30T00:00:00Z',
  ])('refuses %s', async (query) => {
    seedFixture();
    const reply = await get(query);
    expect(reply.statusCode).toBe(400);
    expect(typeof reply.json<{ error: string }>().error).toBe('string');
  });
});
