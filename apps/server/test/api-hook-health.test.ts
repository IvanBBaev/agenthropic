/**
 * `GET /api/hooks/health` (HK-1) over hand-written hook runs: how they are
 * grouped, which of them the time covers, and how the scope is read.
 */
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { Value } from '@sinclair/typebox/value';
import { type HookHealthDto, HookHealthSchema } from '@agenthropic/shared';
import { getHookHealth, type HookScope } from '../src/api/queries';
import {
  PERIOD_RUNS_SQL,
  PROJECT_RUNS_SQL,
  SESSION_RUNS_SQL,
} from '../src/api/read-models/hook-health';
import { openDatabase, type SqliteDatabase } from '../src/db/connection';
import { buildServer, type BuildServerOptions } from '../src/server';
import { createMigratedTempDb, TEST_TOKEN, type TempDb } from './helpers';

const AUTH = { authorization: `Bearer ${TEST_TOKEN}` };
/** Mid-minute on purpose: the period must end with this whole minute. */
const UNTIL = '2026-12-01T10:59:20.000Z';
const HOUR = { kind: 'period', untilMs: Date.parse(UNTIL), hours: 1 } as const;
const whole = (sessionId: string): HookScope => ({ kind: 'session', sessionId });
/** `10:MM:SS` of the test day. */
const at = (minute: number, second = 0): string =>
  new Date(Date.UTC(2026, 11, 1, 10, minute, second)).toISOString();

let temp: TempDb;
let db: SqliteDatabase;
let nextId = 0;

function insertSession(id: string, project: string): void {
  db.prepare(
    `INSERT INTO sessions (id, project_slug, started_at, last_activity_at, status)
     VALUES (?, ?, '2026-12-01T10:00:00.000Z', '2026-12-01T10:02:00.000Z', 'active')`,
  ).run(id, project);
}

interface Facts {
  readonly event?: string | null;
  readonly label?: string | null;
  readonly call?: string;
  readonly outcome?: 'success' | 'error' | 'cancelled' | null;
  readonly timedOut?: 0 | 1;
  readonly exit?: number | null;
  readonly ms?: number | null;
  readonly isAsync?: boolean;
}

/** A run of `guard.sh` before a tool call that succeeded in 10 ms, except for `facts`. */
function run(sessionId: string, recordedAt: string, facts: Facts = {}): void {
  nextId += 1;
  const {
    event = 'PreToolUse',
    label = 'guard.sh',
    outcome = 'success',
    exit = 0,
    ms = 10,
    isAsync = false,
  } = facts;
  db.prepare(
    `INSERT INTO hook_runs (uuid, session_id, agent_id, recorded_at, event, label, tool_use_id,
                            is_async, outcome, timed_out, exit_code, duration_ms)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  ).run(
    `h${String(nextId).padStart(4, '0')}`,
    sessionId,
    `${sessionId}-agent`,
    recordedAt,
    event,
    label,
    facts.call ?? null,
    Number(isAsync),
    outcome,
    facts.timedOut ?? null,
    exit,
    ms,
  );
}

const NOT_FOUND: Facts = { outcome: 'error', exit: 127, ms: 2 };
const ASYNC: Facts = { isAsync: true, event: 'PostToolUse', label: null, ms: null };
const TIMED_OUT: Facts = { outcome: 'cancelled', exit: null, timedOut: 1, ms: 60_000 };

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

describe('getHookHealth', () => {
  it('groups a period by hook, event and exit code, edges included', () => {
    run('S', '2026-12-01T09:59:59.999Z', NOT_FOUND);
    run('S', at(0), { ...NOT_FOUND, call: 'toolu_1' });
    run('T', at(2), { ...NOT_FOUND, call: 'toolu_2' });
    run('S', at(1), { ...NOT_FOUND, call: 'toolu_1' });
    run('S', at(3), { call: 'toolu_1' });
    run('S', at(4), ASYNC);
    run('S', at(5), { ...ASYNC, outcome: null, exit: null });
    run('S', at(6), { ...TIMED_OUT, event: 'Stop' });
    run('gone', at(59, 59), { label: null, event: null });
    run('T', at(60), NOT_FOUND);

    const read = getHookHealth(db, HOUR, 50);
    expect(Value.Check(HookHealthSchema, read)).toBe(true);
    const none = { succeeded: 0, errors: 0, cancelled: 0, timedOut: 0 };
    const untimed = { ms: 0, runs: 0 };
    const guard = { label: 'guard.sh', event: 'PreToolUse', isAsync: false };
    const background = { label: null, event: 'PostToolUse', isAsync: true };
    expect(read).toEqual({
      sessionId: null,
      project: null,
      from: at(0),
      until: at(60),
      runs: 8,
      succeeded: 3,
      errors: 3,
      cancelled: 1,
      timedOut: 1,
      time: { ms: 3 * 2 + 10 + 60_000 + 10, runs: 6 },
      asyncRuns: 2,
      unnamedRuns: 1,
      groupCount: 6,
      sessionCount: 3,
      toolCallCount: 2,
      toolCallTime: { ms: 16, runs: 4 },
      groups: [
        {
          ...guard,
          exitCode: 127,
          ...none,
          runs: 3,
          errors: 3,
          time: { ms: 6, runs: 3 },
          sessions: 2,
          lastAt: at(2),
        },
        {
          label: null,
          event: null,
          isAsync: false,
          exitCode: 0,
          ...none,
          runs: 1,
          succeeded: 1,
          time: { ms: 10, runs: 1 },
          sessions: 1,
          lastAt: at(59, 59),
        },
        {
          ...guard,
          exitCode: 0,
          ...none,
          runs: 1,
          succeeded: 1,
          time: { ms: 10, runs: 1 },
          sessions: 1,
          lastAt: at(3),
        },
        {
          ...guard,
          event: 'Stop',
          exitCode: null,
          ...none,
          runs: 1,
          cancelled: 1,
          timedOut: 1,
          time: { ms: 60_000, runs: 1 },
          sessions: 1,
          lastAt: at(6),
        },
        {
          ...background,
          exitCode: 0,
          ...none,
          runs: 1,
          succeeded: 1,
          time: untimed,
          sessions: 1,
          lastAt: at(4),
        },
        {
          ...background,
          exitCode: null,
          ...none,
          runs: 1,
          time: untimed,
          sessions: 1,
          lastAt: at(5),
        },
      ],
      sessions: [
        {
          sessionId: 'S',
          project: 'proj',
          runs: 6,
          succeeded: 2,
          errors: 2,
          cancelled: 1,
          timedOut: 1,
          time: { ms: 60_014, runs: 4 },
          lastAt: at(6),
        },
        {
          sessionId: 'gone',
          project: null,
          ...none,
          runs: 1,
          succeeded: 1,
          time: { ms: 10, runs: 1 },
          lastAt: at(59, 59),
        },
        {
          sessionId: 'T',
          project: 'other',
          ...none,
          runs: 1,
          errors: 1,
          time: { ms: 2, runs: 1 },
          lastAt: at(2),
        },
      ],
      toolCalls: [
        {
          toolUseId: 'toolu_1',
          sessionId: 'S',
          agentId: 'S-agent',
          toolName: null,
          runs: 3,
          errors: 2,
          time: { ms: 14, runs: 3 },
          lastAt: at(3),
        },
        {
          toolUseId: 'toolu_2',
          sessionId: 'T',
          agentId: 'T-agent',
          toolName: null,
          runs: 1,
          errors: 1,
          time: { ms: 2, runs: 1 },
          lastAt: at(2),
        },
      ],
    });
  });

  it('names the tool of a call, and lists only calls with a recorded duration', () => {
    const insert = db.prepare(
      `INSERT INTO tool_calls (tool_use_id, session_id, agent_id, tool_name, result_recorded, detail_recorded)
       VALUES (?, 'S', 'S', ?, 0, 0)`,
    );
    insert.run('named', 'Bash');
    insert.run('nameless', null);
    run('S', at(1), { call: 'named', ms: 20 });
    run('S', at(2), { call: 'nameless' });
    run('S', at(3), { call: 'untimed', outcome: 'cancelled', exit: null, ms: null });

    const read = getHookHealth(db, whole('S'), 50);
    expect(read).toMatchObject({ toolCallCount: 2, toolCallTime: { ms: 30, runs: 2 } });
    expect(read.toolCalls.map((call) => [call.toolUseId, call.toolName])).toEqual([
      ['named', 'Bash'],
      ['nameless', null],
    ]);
  });

  it('orders equal hook time by the last run, then by id, and keeps a forked call apart', () => {
    for (const [sessionId, minute] of [
      ['T', 1],
      ['S', 1],
      ['late', 2],
    ] as const) {
      run(sessionId, at(minute), { call: 'b' });
      run(sessionId, at(minute), { call: 'a' });
    }
    const read = getHookHealth(db, HOUR, 50);
    expect(read.sessions.map((session) => session.sessionId)).toEqual(['late', 'S', 'T']);
    expect(read.toolCalls.map((call) => call.toolUseId + call.sessionId)).toEqual([
      'alate',
      'blate',
      'aS',
      'aT',
      'bS',
      'bT',
    ]);
  });

  it.each([
    ['ab', 'bc'],
    ['a:b', 'b:c'],
    ['a","b', 'b","c'],
  ])('keeps call and session IDs distinct across ambiguous boundaries (%#)', (call, session) => {
    run('c', at(1), { ...NOT_FOUND, call });
    run(session, at(2), { call: 'a', ms: 40 });
    run('c', at(3), { call, ms: 10 });

    const read = getHookHealth(db, HOUR, 50);
    expect(read.toolCallCount).toBe(2);
    expect(read.toolCallTime).toEqual({ ms: 52, runs: 3 });
    expect(read.toolCalls).toMatchObject([
      {
        toolUseId: 'a',
        sessionId: session,
        agentId: `${session}-agent`,
        errors: 0,
        time: { ms: 40, runs: 1 },
        lastAt: at(2),
      },
      {
        toolUseId: call,
        sessionId: 'c',
        agentId: 'c-agent',
        errors: 1,
        time: { ms: 12, runs: 2 },
        lastAt: at(3),
      },
    ]);
  });

  it('adds up the hooks that one call ran in the same millisecond', () => {
    run('S', at(9), { call: 'a' });
    run('S', at(9), { call: 'a', label: 'format.sh', ms: 30 });
    expect(getHookHealth(db, whole('S'), 50).toolCalls).toMatchObject([
      { toolUseId: 'a', runs: 2, time: { ms: 40, runs: 2 }, lastAt: at(9) },
    ]);
  });

  it('narrows a period to one project, and reads one session whole', () => {
    run('S', at(1));
    run('T', at(2));
    run('S', '2026-01-01T00:00:00.000Z');
    expect(getHookHealth(db, { ...HOUR, project: 'proj' }, 50)).toMatchObject({
      project: 'proj',
      from: at(0),
      runs: 1,
      sessions: [{ sessionId: 'S' }],
    });
    expect(getHookHealth(db, whole('S'), 50)).toMatchObject({
      sessionId: 'S',
      project: null,
      from: null,
      until: null,
      runs: 2,
    });
  });

  it('cuts every list at the limit and still counts what it left out', () => {
    run('S', at(1), { call: 'a' });
    run('T', at(2), { ...NOT_FOUND, call: 'b' });
    const read = getHookHealth(db, HOUR, 1);
    expect(read).toMatchObject({ groupCount: 2, sessionCount: 2, toolCallCount: 2 });
    expect(read.groups.map((group) => group.exitCode)).toEqual([127]);
    expect(read.sessions.map((session) => session.sessionId)).toEqual(['S']);
    expect(read.toolCalls.map((call) => call.toolUseId)).toEqual(['a']);
  });

  it.each([
    [
      PERIOD_RUNS_SQL,
      [at(0), at(1)],
      'idx_hook_runs_recorded_at (recorded_at>? AND recorded_at<?)',
    ],
    [
      PROJECT_RUNS_SQL,
      ['proj', at(0), at(1)],
      'idx_hook_runs_session (session_id=? AND recorded_at>? AND recorded_at<?)',
    ],
    [SESSION_RUNS_SQL, ['S'], 'idx_hook_runs_session (session_id=?)'],
  ])('reads the runs through an index, never the whole table (%#)', (sql, params, index) => {
    const plan = db.prepare(`EXPLAIN QUERY PLAN ${sql}`).all(...params) as { detail: string }[];
    const details = plan.map(({ detail }) => detail);
    expect(details).toContain(`SEARCH hook_runs USING INDEX ${index}`);
    expect(details.filter((detail) => detail.startsWith('SCAN hook_runs'))).toEqual([]);
  });
});

describe('GET /api/hooks/health', () => {
  async function get(
    query: string,
    options: Pick<BuildServerOptions, 'ingestExclusions' | 'ingestRejection'> = {},
    headers: Record<string, string> = AUTH,
  ) {
    const app = buildServer({ token: TEST_TOKEN, schemaVersion: 7, db, ...options });
    try {
      return await app.inject({ method: 'GET', url: `/api/hooks/health${query}`, headers });
    } finally {
      await app.close();
    }
  }

  it('answers a period with coverage, one project of it, and one session', async () => {
    run('S', at(1), { call: 'a' });
    run('T', at(1));
    const period = await get(`?hours=1&until=${UNTIL}&limit=5`, {
      ingestExclusions: () => ({ failing: 2, quarantined: 1, stale: 1 }),
    });
    expect(period.statusCode).toBe(200);
    const body: HookHealthDto = period.json();
    expect(Value.Check(HookHealthSchema, body)).toBe(true);
    expect(body).toMatchObject({
      from: at(0),
      runs: 2,
      coverage: { sessionsExcluded: 2, sessionsQuarantined: 1, sessionsStale: 1 },
    });

    const project: HookHealthDto = (await get(`?hours=1&until=${UNTIL}&project=proj`)).json();
    expect(project).toMatchObject({ project: 'proj', runs: 1 });
    const session: HookHealthDto = (await get('?session=S')).json();
    expect(session).toMatchObject({ sessionId: 'S', from: null, runs: 1 });
    expect(session).not.toHaveProperty('coverage');
  });

  it('reads the last 24 hours when nothing is asked', async () => {
    const body: HookHealthDto = (await get('')).json();
    expect(Date.parse(body.until as string) - Date.parse(body.from as string)).toBe(86_400_000);
  });

  it.each([
    '?session=S&hours=1',
    `?session=S&until=${UNTIL}`,
    '?session=S&project=proj',
    '?until=2026-13-45',
    '?hours=0',
    '?hours=169',
    '?limit=0',
    '?limit=201',
    '?session=',
    '?project=',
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
