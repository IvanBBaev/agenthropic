/**
 * `GET /api/tools/latency` (LAT-2) over hand-written tool calls: which calls are
 * timed, the percentile rule, how the scope is read, and the plan of each scope.
 */
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { Value } from '@sinclair/typebox/value';
import { type ToolLatencyDto, ToolLatencySchema } from '@agenthropic/shared';
import { getToolLatency } from '../src/api/queries';
import { ALL_CALLS_SQL, percentile, PROJECT_CALLS_SQL } from '../src/api/read-models/tool-latency';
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

function insertSession(
  id: string,
  project: string,
  startedAt: string | null = at(0),
  lastActivityAt: string | null = at(59),
): void {
  db.prepare(
    `INSERT INTO sessions (id, project_slug, started_at, last_activity_at, status)
     VALUES (?, ?, ?, ?, 'active')`,
  ).run(id, project, startedAt, lastActivityAt);
}

interface Facts {
  readonly tool?: string | null;
  readonly session?: string;
  /** Null: no result. */
  readonly ms?: number | null;
  /** A result whose instant was not recorded. */
  readonly noInstant?: boolean;
}

/** A `Bash` call of session S that took 10 ms, except for `facts`. */
function call(id: string, calledAt: string | null, facts: Facts = {}): void {
  const { tool = 'Bash', session = 'S', ms = 10, noInstant = false } = facts;
  const answered = Number(ms !== null);
  const resultAt =
    ms === null || noInstant || calledAt === null
      ? null
      : new Date(Date.parse(calledAt) + ms).toISOString();
  db.prepare(
    `INSERT INTO tool_calls (tool_use_id, session_id, agent_id, tool_name, called_at,
                             result_recorded, detail_recorded, result_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
  ).run(id, session, `${session}-agent`, tool, calledAt, answered, answered, resultAt);
}

beforeEach(() => {
  temp = createMigratedTempDb();
  db = openDatabase(temp.path);
  insertSession('S', 'proj');
  insertSession('T', 'other');
});

afterEach(() => {
  db.close();
  temp.cleanup();
});

describe('percentile', () => {
  const upTo = (n: number) => Array.from({ length: n }, (_, index) => index + 1);

  it.each([
    [0, null, null],
    [1, 1, 1],
    [2, 1, 2],
    [19, 10, 19],
    [20, 10, 19],
    [100, 50, 95],
    [101, 51, 96],
  ])('takes the nearest rank of %i times', (n, p50, p95) => {
    expect([percentile(upTo(n), 50), percentile(upTo(n), 95)]).toEqual([p50, p95]);
  });
});

describe('getToolLatency', () => {
  it('times the calls made in the period, edges included, and counts the others', () => {
    call('before', '2026-12-01T09:59:59.999Z');
    call('a', at(0), { ms: 300 });
    call('b', at(1), { ms: 0 });
    // Made in the period and answered after it.
    call('c', at(59, 59_999), { ms: 120_000 });
    call('after', at(60));
    call('open', at(2), { ms: null });
    call('no-instant', at(3), { noInstant: true });
    call('backwards', at(4), { ms: -5 });
    call('read', at(5), { tool: 'Read', session: 'T', ms: null });
    call('nameless', at(6), { tool: null, session: 'gone', ms: 7 });

    const read = getToolLatency(db, HOUR, 50);
    expect(Value.Check(ToolLatencySchema, read)).toBe(true);
    const slow = { toolName: 'Bash', sessionId: 'S', project: 'proj', agentId: 'S-agent' };
    expect(read).toEqual({
      project: null,
      from: at(0),
      until: at(60),
      calls: 8,
      timed: 4,
      withoutResult: 2,
      untimed: 2,
      undated: 0,
      toolCount: 3,
      tools: [
        {
          toolName: 'Bash',
          calls: 6,
          timed: 3,
          withoutResult: 1,
          untimed: 2,
          p50Ms: 300,
          p95Ms: 120_000,
          longestMs: 120_000,
        },
        {
          toolName: null,
          calls: 1,
          timed: 1,
          withoutResult: 0,
          untimed: 0,
          p50Ms: 7,
          p95Ms: 7,
          longestMs: 7,
        },
        {
          toolName: 'Read',
          calls: 1,
          timed: 0,
          withoutResult: 1,
          untimed: 0,
          p50Ms: null,
          p95Ms: null,
          longestMs: null,
        },
      ],
      slowest: [
        { ...slow, toolUseId: 'c', calledAt: at(59, 59_999), durationMs: 120_000 },
        { ...slow, toolUseId: 'a', calledAt: at(0), durationMs: 300 },
        {
          toolUseId: 'nameless',
          toolName: null,
          sessionId: 'gone',
          project: null,
          agentId: 'gone-agent',
          calledAt: at(6),
          durationMs: 7,
        },
        { ...slow, toolUseId: 'b', calledAt: at(1), durationMs: 0 },
      ],
    });
  });

  it('counts a call without a start time under the sessions active in the period', () => {
    insertSession('old', 'proj', '2026-11-01T00:00:00.000Z', '2026-11-02T00:00:00.000Z');
    insertSession('later', 'proj', at(61), at(70));
    insertSession('unknown', 'proj', null, null);
    for (const session of ['S', 'T', 'old', 'later', 'unknown']) {
      call(`undated-${session}`, null, { session });
    }
    expect(getToolLatency(db, HOUR, 50)).toMatchObject({ calls: 0, undated: 3, tools: [] });
    expect(getToolLatency(db, { ...HOUR, project: 'proj' }, 50)).toMatchObject({ undated: 2 });
  });

  it('gives one project the calls the whole period has for it', () => {
    // Active until 10:30Z, in the spelling of a row stored before instants were normalized.
    insertSession('U', 'proj', '2026-12-01T06:00:00-02:00', '2026-12-01T08:30:00-02:00');
    call('s', at(1));
    call('u', at(30), { session: 'U', ms: 20 });
    call('t', at(1), { session: 'T' });
    call('s-before', '2026-12-01T09:00:00.000Z');
    const all = getToolLatency(db, HOUR, 50);
    const one = getToolLatency(db, { ...HOUR, project: 'proj' }, 50);
    expect(one).toMatchObject({ project: 'proj', calls: 2 });
    expect(one.slowest).toEqual(all.slowest.filter(({ project }) => project === 'proj'));
    expect(getToolLatency(db, { ...HOUR, project: 'nope' }, 50).calls).toBe(0);
  });

  it('lists at most `limit` rows, and still counts and times all of them', () => {
    for (let n = 1; n <= 25; n += 1) {
      call(`c${String(n).padStart(2, '0')}`, at(n), { ms: (n * 7) % 25 });
    }
    call('read', at(1), { tool: 'Read', ms: 1 });
    const read = getToolLatency(db, HOUR, 1);
    expect(read).toMatchObject({ calls: 26, toolCount: 2 });
    expect(read.tools).toMatchObject([{ toolName: 'Bash', calls: 25, p50Ms: 12, longestMs: 24 }]);
    expect(read.slowest.map(({ durationMs }) => durationMs)).toEqual([24]);
  });

  it('orders tools with equally many calls by name, the unnamed one first', () => {
    call('b', at(1), { tool: 'Bash' });
    call('nameless', at(2), { tool: null });
    call('r', at(3), { tool: 'Read' });
    call('e', at(4), { tool: 'Edit' });
    const { tools } = getToolLatency(db, HOUR, 50);
    expect(tools.map(({ toolName }) => toolName)).toEqual([null, 'Bash', 'Edit', 'Read']);
  });

  it('puts the later call first among equal times, then orders by id', () => {
    call('b', at(1));
    call('a', at(1));
    call('z', at(2));
    const ids = getToolLatency(db, HOUR, 50).slowest.map(({ toolUseId }) => toolUseId);
    expect(ids).toEqual(['z', 'a', 'b']);
  });
});

describe('the query plans', () => {
  const plan = (sql: string, params: object): string[] =>
    (db.prepare(`EXPLAIN QUERY PLAN ${sql}`).all(params) as { detail: string }[]).map(
      ({ detail }) => detail,
    );
  const period = { from: at(0), until: at(60) };

  it('reads every project in one pass over the calls', () => {
    const steps = plan(ALL_CALLS_SQL, period);
    expect(steps[0]).toBe('SCAN c');
    expect(steps.filter((step) => /\bc\b/.test(step))).toEqual(['SCAN c']);
    expect(steps.filter((step) => step.includes('CORRELATED'))).toEqual([]);
  });

  it('reads one project through its sessions and the index on them', () => {
    expect(plan(PROJECT_CALLS_SQL, { ...period, project: 'proj' })).toEqual([
      'SCAN s',
      'SEARCH c USING INDEX idx_tool_calls_session (session_id=?)',
    ]);
  });
});

describe('GET /api/tools/latency', () => {
  async function get(
    query: string,
    options: Pick<BuildServerOptions, 'ingestExclusions'> = {},
    headers: Record<string, string> = AUTH,
  ) {
    const app = buildServer({ token: TEST_TOKEN, schemaVersion: 7, db, ...options });
    try {
      return await app.inject({ method: 'GET', url: `/api/tools/latency${query}`, headers });
    } finally {
      await app.close();
    }
  }

  it('answers a period with coverage, and one project of it', async () => {
    call('s', at(1));
    call('t', at(1), { session: 'T' });
    const period = await get(`?hours=1&until=${UNTIL}&limit=1`, {
      ingestExclusions: () => ({ failing: 2, quarantined: 1, stale: 1 }),
    });
    expect(period.statusCode).toBe(200);
    const body: ToolLatencyDto = period.json();
    expect(Value.Check(ToolLatencySchema, body)).toBe(true);
    expect(body).toMatchObject({
      from: at(0),
      calls: 2,
      coverage: { sessionsExcluded: 2, sessionsQuarantined: 1, sessionsStale: 1 },
    });
    expect(body.slowest).toHaveLength(1);

    const project: ToolLatencyDto = (await get(`?hours=1&until=${UNTIL}&project=proj`)).json();
    expect(project).toMatchObject({ project: 'proj', calls: 1 });
    expect(project).not.toHaveProperty('coverage');
  });

  it('reads the last 24 hours when nothing is asked', async () => {
    const body: ToolLatencyDto = (await get('')).json();
    expect(Date.parse(body.until) - Date.parse(body.from)).toBe(86_400_000);
  });

  it.each([
    '?until=2026-13-45',
    '?until=yesterday',
    '?hours=0',
    '?hours=169',
    '?limit=0',
    '?limit=201',
    '?project=',
  ])('refuses %s', async (query) => {
    expect((await get(query)).statusCode).toBe(400);
  });

  it('needs the token', async () => {
    expect((await get('', {}, {})).statusCode).toBe(401);
  });
});
