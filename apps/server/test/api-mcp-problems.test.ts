/**
 * `GET /api/mcp/problems` (LAT-8) over hand-written observations: what a session
 * and a time count, which row is the last, the bounds of the period, and the plan.
 */
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { Value } from '@sinclair/typebox/value';
import { type McpProblemsDto, McpProblemsSchema } from '@agenthropic/shared';
import { getMcpProblems } from '../src/api/queries';
import { PROBLEMS_SQL } from '../src/api/read-models/mcp-problems';
import { openDatabase, type SqliteDatabase } from '../src/db/connection';
import { buildServer, type BuildServerOptions } from '../src/server';
import { createMigratedTempDb, TEST_TOKEN, type TempDb } from './helpers';

const AUTH = { authorization: `Bearer ${TEST_TOKEN}` };
/** Mid-minute on purpose: the period must end with this whole minute. */
const UNTIL = '2026-12-01T10:59:20.000Z';
const HOUR = { untilMs: Date.parse(UNTIL), hours: 1 };
/** `10:MM` of the test day, and some milliseconds. */
const at = (minute: number, ms = 0): string =>
  new Date(Date.UTC(2026, 11, 1, 10, minute, 0, ms)).toISOString();

let temp: TempDb;
let db: SqliteDatabase;

interface Facts {
  readonly uuid?: string;
  readonly ordinal?: number;
  readonly server?: string | null;
  readonly session?: string;
  readonly code?: string | null;
}

let records = 0;

/** One naming of `alpha` by session S, except for `facts`. */
function problem(state: 'pending' | 'failed', recordedAt: string, facts: Facts = {}): void {
  records += 1;
  const { uuid = `u${String(records)}`, ordinal = 0, server = 'alpha', session = 'S' } = facts;
  db.prepare(
    `INSERT INTO mcp_server_problems
       (uuid, state, ordinal, session_id, agent_id, recorded_at, server, error_code)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
  ).run(uuid, state, ordinal, session, session, recordedAt, server, facts.code ?? null);
}

beforeEach(() => {
  temp = createMigratedTempDb();
  db = openDatabase(temp.path);
});

afterEach(() => {
  db.close();
  temp.cleanup();
});

describe('getMcpProblems', () => {
  it('counts sessions once and every time, per server and over all, edges included', () => {
    problem('failed', '2026-12-01T09:59:59.999Z', { session: 'before' });
    problem('pending', at(0));
    problem('pending', at(1));
    problem('failed', at(2), { code: 'ENOENT' });
    problem('failed', at(3), { session: 'T', code: 'ECONNREFUSED' });
    problem('failed', at(4), { server: null });
    problem('pending', at(59, 59_999), { session: 'T' });
    problem('failed', at(60), { session: 'after' });

    const read = getMcpProblems(db, HOUR, 50);
    expect(Value.Check(McpProblemsSchema, read)).toBe(true);
    expect(read).toEqual({
      from: at(0),
      until: at(60),
      sessionCount: 2,
      times: 6,
      serverCount: 2,
      servers: [
        {
          server: 'alpha',
          sessions: 2,
          pendingSessions: 2,
          failedSessions: 2,
          pendingTimes: 3,
          failedTimes: 2,
          // The last failure's, although a pending record came after it.
          lastErrorCode: 'ECONNREFUSED',
          lastAt: at(59, 59_999),
          lastSessionId: 'T',
        },
        {
          server: null,
          sessions: 1,
          pendingSessions: 0,
          failedSessions: 1,
          pendingTimes: 0,
          failedTimes: 1,
          lastErrorCode: null,
          lastAt: at(4),
          lastSessionId: 'S',
        },
      ],
    });
  });

  it('answers a period without a problem with no server', () => {
    expect(getMcpProblems(db, HOUR, 50)).toMatchObject({
      sessionCount: 0,
      times: 0,
      serverCount: 0,
      servers: [],
    });
  });

  it('gives the code of the last failure, not an earlier one when that had none', () => {
    problem('failed', at(1), { code: 'ENOENT' });
    problem('failed', at(2));
    expect(getMcpProblems(db, HOUR, 50).servers[0]?.lastErrorCode).toBeNull();
  });

  it('takes the same last row whatever the order of the inserts', () => {
    problem('failed', at(1), { uuid: 'b', session: 'B', code: 'ENOTFOUND' });
    problem('failed', at(1), { uuid: 'a', session: 'A', code: 'ENOENT' });
    expect(getMcpProblems(db, HOUR, 50).servers).toMatchObject([
      { lastSessionId: 'B', lastErrorCode: 'ENOTFOUND' },
    ]);
  });

  it('orders by sessions, then the latest, then the name, and cuts only the list', () => {
    problem('failed', at(1), { server: 'noisy' });
    problem('failed', at(2), { server: 'noisy' });
    problem('failed', at(3), { server: 'noisy' });
    problem('failed', at(1), { server: 'wide' });
    problem('failed', at(1), { server: 'wide', session: 'T' });
    problem('failed', at(1), { server: 'b' });
    problem('failed', at(1), { server: 'a' });
    problem('failed', at(1), { server: null });
    const names = (limit: number) =>
      getMcpProblems(db, HOUR, limit).servers.map(({ server }) => server);
    expect(names(50)).toEqual(['wide', 'noisy', null, 'a', 'b']);
    expect(names(1)).toEqual(['wide']);
    expect(getMcpProblems(db, HOUR, 1)).toMatchObject({ serverCount: 5, times: 8 });
  });

  it.each([
    ['first', 'a', 'b'],
    ['last', 'b', 'a'],
  ])('puts a server without a name before its equals when it is read %s', (_, unnamed, named) => {
    problem('failed', at(1), { uuid: unnamed, server: null });
    problem('failed', at(1), { uuid: named });
    const { servers } = getMcpProblems(db, HOUR, 50);
    expect(servers.map(({ server }) => server)).toEqual([null, 'alpha']);
  });
});

describe('the query plan', () => {
  it('reads only the period, through the index on the instant', () => {
    const steps = db.prepare(`EXPLAIN QUERY PLAN ${PROBLEMS_SQL}`).all(at(0), at(60)) as {
      detail: string;
    }[];
    expect(steps.map(({ detail }) => detail)).toEqual([
      'SEARCH mcp_server_problems USING INDEX idx_mcp_server_problems_recorded_at (recorded_at>? AND recorded_at<?)',
      'USE TEMP B-TREE FOR LAST 3 TERMS OF ORDER BY',
    ]);
  });
});

describe('GET /api/mcp/problems', () => {
  async function get(
    query: string,
    options: Pick<BuildServerOptions, 'ingestExclusions'> = {},
    headers: Record<string, string> = AUTH,
  ) {
    const app = buildServer({ token: TEST_TOKEN, schemaVersion: 7, db, ...options });
    try {
      return await app.inject({ method: 'GET', url: `/api/mcp/problems${query}`, headers });
    } finally {
      await app.close();
    }
  }

  it('answers a period, with coverage when the server can say', async () => {
    problem('failed', at(1));
    problem('failed', at(2), { server: 'beta' });
    const query = `?hours=1&until=${UNTIL}&limit=1`;
    const response = await get(query, {
      ingestExclusions: () => ({ failing: 2, quarantined: 1, stale: 1 }),
    });
    expect(response.statusCode).toBe(200);
    const body: McpProblemsDto = response.json();
    expect(Value.Check(McpProblemsSchema, body)).toBe(true);
    expect(body).toMatchObject({
      from: at(0),
      serverCount: 2,
      coverage: { sessionsExcluded: 2, sessionsQuarantined: 1, sessionsStale: 1 },
    });
    expect(body.servers).toHaveLength(1);
    expect((await get(query)).json()).not.toHaveProperty('coverage');
  });

  it('reads the last 24 hours when nothing is asked', async () => {
    const body: McpProblemsDto = (await get('')).json();
    expect(Date.parse(body.until) - Date.parse(body.from)).toBe(86_400_000);
  });

  it.each([
    '?until=2026-13-45',
    '?until=yesterday',
    '?hours=0',
    '?hours=169',
    '?limit=0',
    '?limit=201',
  ])('refuses %s', async (query) => {
    expect((await get(query)).statusCode).toBe(400);
  });

  it('needs the token', async () => {
    expect((await get('', {}, {})).statusCode).toBe(401);
  });
});
