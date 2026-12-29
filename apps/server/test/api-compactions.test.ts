/**
 * `GET /api/compactions` (LIM-5) over hand-written compactions and requests:
 * what is summed, who is marked as thrashing, and how the scope is read.
 */
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { Value } from '@sinclair/typebox/value';
import { type CompactionsDto, CompactionsSchema } from '@agenthropic/shared';
import { type CompactionScope, getCompactions } from '../src/api/queries';
import {
  AGENT_REQUEST_TIMES_SQL,
  PERIOD_COMPACTIONS_SQL,
  SESSION_COMPACTIONS_SQL,
} from '../src/api/read-models/compactions';
import { openDatabase, type SqliteDatabase } from '../src/db/connection';
import { buildServer, type BuildServerOptions } from '../src/server';
import { createMigratedTempDb, TEST_TOKEN, type TempDb } from './helpers';

const AUTH = { authorization: `Bearer ${TEST_TOKEN}` };
/** Mid-minute on purpose: the period must end with this whole minute. */
const UNTIL = '2026-12-01T10:59:20.000Z';
const HOUR: CompactionScope = { kind: 'period', untilMs: Date.parse(UNTIL), hours: 1 };
const whole = (sessionId: string): CompactionScope => ({ kind: 'session', sessionId });
/** `10:MM:SS` of the test day. */
const at = (minute: number, second = 0): string =>
  new Date(Date.UTC(2026, 11, 1, 10, minute, second)).toISOString();

let temp: TempDb;
let db: SqliteDatabase;
let nextId = 0;

function insertAgent(id: string, sessionId: string, type: string, label: string | null): void {
  db.prepare(
    `INSERT INTO agents (id, session_id, type, subagent_type, description, status)
     VALUES (?, ?, ?, ?, ?, 'completed')`,
  ).run(id, sessionId, type, label, label === null ? null : `${label} it`);
}

function insertSession(id: string): void {
  db.prepare(
    `INSERT INTO sessions (id, project_slug, started_at, last_activity_at, status)
     VALUES (?, 'proj', '2026-12-01T10:00:00.000Z', '2026-12-01T10:02:00.000Z', 'active')`,
  ).run(id);
  insertAgent(id, id, 'main', null);
}

interface Facts {
  readonly trigger?: string;
  readonly before?: number;
  readonly after?: number;
  readonly ms?: number;
}

function compact(sessionId: string, agentId: string, recordedAt: string, facts: Facts = {}): void {
  nextId += 1;
  db.prepare(
    `INSERT INTO compactions
       (uuid, session_id, agent_id, recorded_at, trigger_word, tokens_before, tokens_after, duration_ms)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
  ).run(
    `c${String(nextId).padStart(4, '0')}`,
    sessionId,
    agentId,
    recordedAt,
    facts.trigger ?? null,
    facts.before ?? null,
    facts.after ?? null,
    facts.ms ?? null,
  );
}

/** One request, stored as its two bucket rows. */
function request(sessionId: string, agentId: string, occurredAt: string | null): void {
  nextId += 1;
  const insert = db.prepare(
    `INSERT INTO token_usage (session_id, agent_id, message_id, model, bucket, tokens, is_compaction_baseline, occurred_at)
     VALUES (?, ?, ?, 'claude-opus-5-5', ?, 10, 0, ?)`,
  );
  for (const bucket of ['input', 'output']) {
    insert.run(sessionId, agentId, `m${String(nextId)}`, bucket, occurredAt);
  }
}

/** Compactions of `S`'s main agent at 10:00, 10:10, … with `gaps[i]` requests in between. */
function compactWithGaps(gaps: readonly number[]): void {
  compact('S', 'S', at(0));
  gaps.forEach((requests, index) => {
    for (let n = 1; n <= requests; n += 1) request('S', 'S', at(index * 10, n));
    compact('S', 'S', at((index + 1) * 10));
  });
}

const isMarked = (): boolean | undefined => getCompactions(db, whole('S'), 50).agents[0]?.thrashing;

beforeEach(() => {
  temp = createMigratedTempDb();
  db = openDatabase(temp.path);
  insertSession('S');
  insertSession('T');
});

afterEach(() => {
  db.close();
  temp.cleanup();
});

describe('getCompactions', () => {
  it('sums a period per session and per agent, edges included', () => {
    insertAgent('a1', 'S', 'subagent', 'Explore');
    compact('S', 'S', '2026-12-01T09:59:59.999Z', { before: 9, after: 1, ms: 5 });
    compact('S', 'S', at(0), { trigger: 'auto', before: 160_000, after: 10_000, ms: 60_000 });
    compact('S', 'a1', at(5), { trigger: 'auto', before: 150_000, after: 20_000, ms: 30_000 });
    compact('T', 'gone', at(6), { trigger: 'manual', before: 1_000, after: 1_200 });
    compact('S', 'a1', at(59, 59), { before: 140_000, ms: 1_000 });
    compact('T', 'T', at(60), { before: 9, after: 1, ms: 5 });

    const read = getCompactions(db, HOUR, 50);
    expect(read).toEqual({
      sessionId: null,
      from: at(0),
      until: at(60),
      compactionCount: 4,
      sessionCount: 2,
      agentCount: 3,
      thrashingAgentCount: 0,
      dropped: { tokens: 150_000 + 130_000 - 200, compactions: 3 },
      duration: { ms: 91_000, compactions: 3 },
      rule: { requests: 3, inARow: 3 },
      sessions: [
        {
          sessionId: 'S',
          compactions: 3,
          agents: 2,
          thrashingAgents: 0,
          lastAt: at(59, 59),
          dropped: { tokens: 280_000, compactions: 2 },
          duration: { ms: 91_000, compactions: 3 },
        },
        {
          sessionId: 'T',
          compactions: 1,
          agents: 1,
          thrashingAgents: 0,
          lastAt: at(6),
          dropped: { tokens: -200, compactions: 1 },
          duration: { ms: 0, compactions: 0 },
        },
      ],
      agents: [
        {
          sessionId: 'S',
          agentId: 'a1',
          type: 'subagent',
          subagentType: 'Explore',
          description: 'Explore it',
          compactions: 2,
          thrashing: false,
          dropped: { tokens: 130_000, compactions: 1 },
          duration: { ms: 31_000, compactions: 2 },
          latest: {
            at: at(59, 59),
            trigger: null,
            tokensBefore: 140_000,
            tokensAfter: null,
            durationMs: 1_000,
          },
        },
        expect.objectContaining({ agentId: 'gone', type: null, subagentType: null }),
        expect.objectContaining({ agentId: 'S', type: 'main', description: null }),
      ],
    });
    expect(Value.Check(CompactionsSchema, read)).toBe(true);
  });

  it('reads one session whole, and answers an empty one with zeros', () => {
    compact('S', 'S', '2020-01-01T00:00:00.000Z');
    compact('T', 'T', at(1));
    expect(getCompactions(db, whole('S'), 50)).toMatchObject({
      sessionId: 'S',
      from: null,
      until: null,
      compactionCount: 1,
    });
    db.prepare('DELETE FROM compactions').run();
    expect(getCompactions(db, whole('S'), 50)).toMatchObject({
      compactionCount: 0,
      sessionCount: 0,
      agentCount: 0,
      dropped: { tokens: 0, compactions: 0 },
      sessions: [],
      agents: [],
    });
  });

  it('marks three quick refills in a row, a gap of exactly three requests included', () => {
    compactWithGaps([3, 0, 3]);
    expect(isMarked()).toBe(true);
  });

  it.each([
    ['too few compactions', [0, 0]],
    ['a gap of four requests', [3, 4, 3]],
    ['a run broken in the middle', [1, 1, 9, 1, 1]],
  ])('does not mark %s', (_name, gaps) => {
    compactWithGaps(gaps);
    expect(isMarked()).toBe(false);
  });

  it('finds the run wherever it is', () => {
    compactWithGaps([9, 1, 1, 1, 9]);
    expect(isMarked()).toBe(true);
  });

  it("does not count another agent's requests", () => {
    compactWithGaps([1, 1, 1]);
    for (let n = 1; n <= 9; n += 1) request('S', 'T', at(5, n));
    expect(isMarked()).toBe(true);
  });

  it('lets a request without a time hide a mark, never make one', () => {
    compactWithGaps([3, 3, 3]);
    request('S', 'S', null);
    expect(isMarked()).toBe(false);
  });

  it('lists a thrashing agent and its session first, and cuts both lists at the limit', () => {
    compactWithGaps([0, 0, 0]);
    compact('T', 'T', at(50));
    const read = getCompactions(db, HOUR, 1);
    expect(read).toMatchObject({ sessionCount: 2, agentCount: 2, thrashingAgentCount: 1 });
    expect(read.agents.map((agent) => [agent.agentId, agent.thrashing])).toEqual([['S', true]]);
    expect(read.sessions.map((entry) => [entry.sessionId, entry.thrashingAgents])).toEqual([
      ['S', 1],
    ]);
  });

  it.each([
    [
      PERIOD_COMPACTIONS_SQL,
      [at(0), at(1)],
      'c USING INDEX idx_compactions_recorded_at (recorded_at>? AND recorded_at<?)',
    ],
    [SESSION_COMPACTIONS_SQL, ['S'], 'c USING INDEX idx_compactions_session (session_id=?)'],
    [
      AGENT_REQUEST_TIMES_SQL,
      ['S', 'S'],
      'token_usage USING INDEX idx_token_usage_agent_id (agent_id=?)',
    ],
  ])('reads through an index, never a whole table (%#)', (sql, params, step) => {
    const plan = db.prepare(`EXPLAIN QUERY PLAN ${sql}`).all(...params) as { detail: string }[];
    const details = plan.map(({ detail }) => detail);
    expect(details).toContain(`SEARCH ${step}`);
    expect(details.filter((detail) => detail.startsWith('SCAN'))).toEqual([]);
  });
});

describe('GET /api/compactions', () => {
  async function get(
    query: string,
    options: Pick<BuildServerOptions, 'ingestExclusions' | 'ingestRejection'> = {},
    headers: Record<string, string> = AUTH,
  ) {
    const app = buildServer({ token: TEST_TOKEN, schemaVersion: 7, db, ...options });
    try {
      return await app.inject({ method: 'GET', url: `/api/compactions${query}`, headers });
    } finally {
      await app.close();
    }
  }

  it('answers a period with coverage, and one session', async () => {
    compact('S', 'S', at(1), { before: 100, after: 10, ms: 5 });
    const period = await get(`?hours=1&until=${UNTIL}&limit=5`, {
      ingestExclusions: () => ({ failing: 2, quarantined: 1, stale: 1 }),
    });
    expect(period.statusCode).toBe(200);
    const body: CompactionsDto = period.json();
    expect(Value.Check(CompactionsSchema, body)).toBe(true);
    expect(body).toMatchObject({
      from: at(0),
      compactionCount: 1,
      coverage: { sessionsExcluded: 2, sessionsQuarantined: 1, sessionsStale: 1 },
    });

    const session: CompactionsDto = (await get('?session=S')).json();
    expect(session).toMatchObject({ sessionId: 'S', from: null, compactionCount: 1 });
    expect(session).not.toHaveProperty('coverage');
  });

  it('reads the last 24 hours when nothing is asked', async () => {
    const body: CompactionsDto = (await get('')).json();
    expect(Date.parse(body.until as string) - Date.parse(body.from as string)).toBe(86_400_000);
  });

  it.each([
    '?session=S&hours=1',
    `?session=S&until=${UNTIL}`,
    '?until=2026-13-45',
    '?hours=0',
    '?hours=169',
    '?limit=0',
    '?limit=201',
    '?session=',
  ])('refuses %s', async (query) => {
    expect((await get(query)).statusCode).toBe(400);
  });

  it('tells an unknown session from a rejected one, and needs the token', async () => {
    expect((await get('?session=nope')).statusCode).toBe(404);
    const rejected = await get('?session=nope', {
      ingestRejection: () => ({ code: 'ingest-failing', reason: 'synthetic' }),
    });
    expect(rejected.statusCode).toBe(409);
    expect((await get('', {}, {})).statusCode).toBe(401);
  });
});
