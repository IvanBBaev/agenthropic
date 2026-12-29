/**
 * `GET /api/hooks/delivery` (HK-2): which runs can be this dashboard's own, what
 * the receiver stored for them, and that a pruned event is not a missing one.
 */
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { hookLabel } from '@agenthropic/core';
import { Value } from '@sinclair/typebox/value';
import { type HookDeliveryDto, HookDeliverySchema } from '@agenthropic/shared';
import { buildHookCommand, HOOK_EVENTS } from '../../../hooks/install.mjs';
import { getHookDelivery, type HookScope } from '../src/api/queries';
import { OWN_HOOK_EVENTS, OWN_HOOK_LABEL, ownRunsSql } from '../src/api/read-models/hook-delivery';
import {
  PERIOD_RUNS_SQL,
  PROJECT_RUNS_SQL,
  SESSION_RUNS_SQL,
} from '../src/api/read-models/hook-health';
import { openDatabase, type SqliteDatabase } from '../src/db/connection';
import { SqliteEventStore } from '../src/db/event-store';
import { buildServer, type BuildServerOptions } from '../src/server';
import { createMigratedTempDb, TEST_TOKEN, type TempDb } from './helpers';

const AUTH = { authorization: `Bearer ${TEST_TOKEN}` };
const UNTIL = '2026-12-01T10:59:20.000Z';
const HOUR = { kind: 'period', untilMs: Date.parse(UNTIL), hours: 1 } as const;
const whole = (sessionId: string): HookScope => ({ kind: 'session', sessionId });
/** `10:MM` of the test day. */
const at = (minute: number): string => new Date(Date.UTC(2026, 11, 1, 10, minute)).toISOString();

let temp: TempDb;
let db: SqliteDatabase;
let nextId = 0;

/** An asynchronous run, or a synchronous one when `label` is given (null: unnamed). */
function run(sessionId: string, event: string | null, recordedAt: string, label?: string | null) {
  nextId += 1;
  db.prepare(
    `INSERT INTO hook_runs (uuid, session_id, agent_id, recorded_at, event, label, tool_use_id,
                            is_async, outcome, timed_out, exit_code, duration_ms)
     VALUES (?, ?, 'agent', ?, ?, ?, NULL, ?, 'success', NULL, 0, NULL)`,
  ).run(
    `h${String(nextId)}`,
    sessionId,
    recordedAt,
    event,
    label ?? null,
    Number(label === undefined),
  );
}

/** An event as the receiver stores it: the raw envelope and its projection. */
function receive(payload: Record<string, unknown>, eventType: string, receivedAt: string): void {
  nextId += 1;
  new SqliteEventStore(db).append({
    idempotencyKey: `e${String(nextId)}`,
    source: 'hook',
    eventType,
    payload,
    receivedAt,
  });
}

beforeEach(() => {
  temp = createMigratedTempDb();
  db = openDatabase(temp.path);
  const insert = db.prepare('INSERT INTO sessions (id, project_slug) VALUES (?, ?)');
  insert.run('S', 'proj');
  insert.run('T', 'other');
});

afterEach(() => {
  db.close();
  temp.cleanup();
});

describe('what counts as one of our own hooks', () => {
  it('is what the installer writes: its events and the name its command gets', () => {
    expect(OWN_HOOK_EVENTS).toEqual(HOOK_EVENTS);
    expect(hookLabel(buildHookCommand())).toBe(OWN_HOOK_LABEL);
  });

  it('counts the runs that can be ours and leaves out those that cannot', () => {
    run('S', 'Stop', at(1));
    run('S', 'Stop', at(2), 'curl');
    run('S', 'Stop', at(3), null);
    // Not ours: another script, events we do not subscribe to, no event at all.
    run('S', 'Stop', at(4), 'guard.sh');
    run('S', 'PostToolUse', at(4));
    run('S', 'SessionStart', at(4), 'curl');
    run('S', null, at(4));

    const read = getHookDelivery(db, HOUR, 50);
    expect(Value.Check(HookDeliverySchema, read)).toBe(true);
    expect(read).toEqual({
      sessionId: null,
      project: null,
      from: at(0),
      until: at(60),
      runs: 3,
      asyncRuns: 1,
      curlRuns: 1,
      unnamedRuns: 1,
      received: 0,
      receivedWithoutSession: 0,
      gap: 3,
      firstReceivedAt: null,
      lastReceivedAt: null,
      rowCount: 1,
      rows: [
        {
          sessionId: 'S',
          project: 'proj',
          event: 'Stop',
          runs: 3,
          received: 0,
          gap: 3,
          lastAt: at(3),
        },
      ],
    });
  });
});

describe('getHookDelivery', () => {
  it('compares each event of each session, so one surplus never hides another gap', () => {
    run('S', 'Stop', at(1));
    run('S', 'Stop', at(2));
    receive({ session_id: 'S' }, 'Stop', at(1));
    run('S', 'PreCompact', at(5));
    receive({ session_id: 'S' }, 'PreCompact', at(4));
    receive({ session_id: 'S' }, 'PreCompact', at(6));
    run('gone', 'Stop', at(3));
    receive({}, 'Stop', at(7));
    // Not ours: an event of another type, and one the receiver could not name.
    receive({ session_id: 'S' }, 'PostToolUse', at(8));
    receive({ session_id: 'S' }, 'unknown', at(8));

    const read = getHookDelivery(db, HOUR, 50);
    expect(read).toMatchObject({
      runs: 4,
      received: 4,
      receivedWithoutSession: 1,
      gap: 2,
      rowCount: 3,
    });
    expect(
      read.rows.map((row) => [row.sessionId, row.project, row.event, row.gap, row.lastAt]),
    ).toEqual([
      ['gone', null, 'Stop', 1, at(3)],
      ['S', 'proj', 'Stop', 1, at(2)],
      ['S', 'proj', 'PreCompact', 0, at(6)],
    ]);
  });

  it('bounds both sides by the same period', () => {
    const before = '2026-12-01T09:59:59.999Z';
    for (const moment of [before, at(0), at(60)]) {
      run('S', 'Stop', moment);
      receive({ session_id: 'S' }, 'Stop', moment);
    }
    expect(getHookDelivery(db, HOUR, 50)).toMatchObject({
      runs: 1,
      received: 1,
      gap: 0,
      // The ends of the whole log, not of the period.
      firstReceivedAt: before,
      lastReceivedAt: at(60),
    });
  });

  it('still finds an event whose projection retention has deleted', () => {
    run('S', 'Stop', at(1));
    receive({ session_id: 'S' }, 'Stop', at(1));
    db.exec('DELETE FROM events');
    for (const scope of [HOUR, whole('S')]) {
      expect(getHookDelivery(db, scope, 50)).toMatchObject({ runs: 1, received: 1, gap: 0 });
    }
  });

  it('narrows both sides to one project or one session', () => {
    run('S', 'Stop', at(1));
    run('T', 'Stop', at(1));
    receive({ session_id: 'S' }, 'Stop', at(1));
    // Names S, but as a value of another field: it belongs to T.
    receive({ session_id: 'T', cwd: 'S' }, 'Stop', at(1));
    receive({ cwd: 'S' }, 'Stop', at(1));

    const none = { receivedWithoutSession: null, rowCount: 1 };
    expect(getHookDelivery(db, { ...HOUR, project: 'proj' }, 50)).toMatchObject({
      project: 'proj',
      runs: 1,
      received: 1,
      ...none,
    });
    expect(getHookDelivery(db, whole('S'), 50)).toMatchObject({
      sessionId: 'S',
      from: null,
      until: null,
      runs: 1,
      received: 1,
      ...none,
    });
  });

  it('orders by the gap, then the latest, then by id and event, and counts what it cuts', () => {
    run('T', 'Stop', at(1));
    run('S', 'Stop', at(1));
    run('S', 'PreCompact', at(1));
    run('S', 'SubagentStop', at(2));
    run('T', 'UserPromptSubmit', at(0));
    run('T', 'UserPromptSubmit', at(0));
    const read = getHookDelivery(db, HOUR, 4);
    expect(read.rows.map(({ sessionId, event }) => `${sessionId} ${event}`)).toEqual([
      'T UserPromptSubmit',
      'S SubagentStop',
      'S PreCompact',
      'S Stop',
    ]);
    expect(read).toMatchObject({ rowCount: 5, gap: 6 });
  });

  it.each([
    [PERIOD_RUNS_SQL, [at(0), at(60)], 'idx_hook_runs_recorded_at'],
    [PROJECT_RUNS_SQL, ['proj', at(0), at(60)], 'idx_hook_runs_session'],
    [SESSION_RUNS_SQL, ['S'], 'idx_hook_runs_session'],
  ])('reads the runs through an index, never the whole table (%#)', (sql, params, index) => {
    const plan = db.prepare(`EXPLAIN QUERY PLAN ${ownRunsSql(sql)}`).all(...params) as {
      detail: string;
    }[];
    const runs = plan.map(({ detail }) => detail).filter((detail) => detail.includes('hook_runs'));
    expect(runs).toHaveLength(1);
    expect(runs[0]).toContain(`SEARCH hook_runs USING INDEX ${index} (`);
  });
});

describe('GET /api/hooks/delivery', () => {
  async function get(
    query: string,
    options: Pick<BuildServerOptions, 'ingestExclusions' | 'ingestRejection'> = {},
    headers: Record<string, string> = AUTH,
  ) {
    const app = buildServer({ token: TEST_TOKEN, schemaVersion: 7, db, ...options });
    try {
      return await app.inject({ method: 'GET', url: `/api/hooks/delivery${query}`, headers });
    } finally {
      await app.close();
    }
  }

  it('answers a period with coverage, and one session', async () => {
    run('S', 'Stop', at(1));
    const period = await get(`?hours=1&until=${UNTIL}&limit=1`, {
      ingestExclusions: () => ({ failing: 1, quarantined: 2, stale: 3 }),
    });
    expect(period.statusCode).toBe(200);
    expect(period.json<HookDeliveryDto>()).toMatchObject({
      from: at(0),
      gap: 1,
      coverage: { sessionsExcluded: 1, sessionsQuarantined: 2, sessionsStale: 3 },
    });
    const session = await get('?session=S');
    expect(session.json<HookDeliveryDto>()).toMatchObject({ sessionId: 'S', gap: 1 });
    expect(session.json<HookDeliveryDto>()).not.toHaveProperty('coverage');
  });

  it('refuses what it cannot read, and needs the token', async () => {
    expect((await get('?session=S&hours=1')).statusCode).toBe(400);
    expect((await get('?hours=169')).statusCode).toBe(400);
    expect((await get('?session=nobody')).statusCode).toBe(404);
    const rejected = await get('?session=nobody', {
      ingestRejection: () => ({ code: 'ingest-failing', reason: 'synthetic' }),
    });
    expect(rejected.statusCode).toBe(409);
    expect((await get('', {}, {})).statusCode).toBe(401);
  });
});
