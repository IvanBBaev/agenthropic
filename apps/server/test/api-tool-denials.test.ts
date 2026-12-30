/**
 * `GET /api/tools/denials` (LAT-9) over hand-written records: who refused, what is
 * not a refusal, the tool's name, what was never read, the period, and the plan.
 */
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { Value } from '@sinclair/typebox/value';
import { type ToolDenialsDto, ToolDenialsSchema } from '@agenthropic/shared';
import { getToolDenials } from '../src/api/queries';
import { DENIALS_SQL } from '../src/api/read-models/tool-denials';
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
const NONE = {
  refused: 0,
  rule: 0,
  hook: 0,
  user: 0,
  autoMode: 0,
  autoModeUnavailable: 0,
  other: 0,
  interrupted: 0,
  cancelled: 0,
};

let temp: TempDb;
let db: SqliteDatabase;

function call(id: string, toolName: string | null): void {
  db.prepare(
    `INSERT INTO tool_calls (tool_use_id, session_id, agent_id, tool_name, called_at,
                             result_recorded, detail_recorded)
     VALUES (?, 'S', 'S', ?, ?, 0, 0)`,
  ).run(id, toolName, at(0));
}

interface Facts {
  readonly by?: 'config' | 'hook' | null;
  readonly session?: string;
  /** The call's id; `bash` is a stored `Bash` call. */
  readonly call?: string | null;
}

function denial(uuid: string, deniedAt: string, kind: string, facts: Facts = {}): void {
  const { by = null, session = 'S', call: toolUseId = 'bash' } = facts;
  db.prepare(
    `INSERT INTO tool_denials (uuid, session_id, agent_id, denied_at, kind, decided_by, tool_use_id)
     VALUES (?, ?, ?, ?, ?, ?, ?)`,
  ).run(uuid, session, `${session}-agent`, deniedAt, kind, by, toolUseId);
}

function insertSession(id: string, startedAt: string | null, lastActivityAt: string | null): void {
  db.prepare(
    `INSERT INTO sessions (id, project_slug, started_at, last_activity_at, status)
     VALUES (?, 'proj', ?, ?, 'active')`,
  ).run(id, startedAt, lastActivityAt);
}

beforeEach(() => {
  temp = createMigratedTempDb();
  db = openDatabase(temp.path);
  call('bash', 'Bash');
});

afterEach(() => {
  db.close();
  temp.cleanup();
});

describe('getToolDenials', () => {
  it('counts each kind once, and keeps what nobody refused apart', () => {
    denial('a', at(1), 'permission-rule', { by: 'config' });
    denial('b', at(2), 'permission-rule');
    denial('c', at(3), 'permission-rule', { by: 'hook', session: 'T' });
    denial('d', at(4), 'user-rejected');
    denial('e', at(5), 'automode-blocked');
    denial('f', at(6), 'automode-unavailable');
    denial('g', at(7), 'other');
    denial('h', at(8), 'interrupted', { session: 'U' });
    denial('i', at(9), 'cancelled');
    denial('j', at(10), 'cancelled');

    const read = getToolDenials(db, HOUR, 50);
    expect(Value.Check(ToolDenialsSchema, read)).toBe(true);
    const counts = {
      refused: 7,
      rule: 2,
      hook: 1,
      user: 1,
      autoMode: 1,
      autoModeUnavailable: 1,
      other: 1,
      interrupted: 1,
      cancelled: 2,
    };
    const { latest, ...figures } = read;
    expect(figures).toEqual({
      from: at(0),
      until: at(60),
      ...counts,
      sessionCount: 2,
      sessionsNotRecorded: 0,
      toolCount: 1,
      tools: [{ toolName: 'Bash', ...counts }],
    });
    expect(latest.map(({ uuid, by }) => [uuid, by])).toEqual([
      ['g', 'other'],
      ['f', 'autoModeUnavailable'],
      ['e', 'autoMode'],
      ['d', 'user'],
      ['c', 'hook'],
      ['b', 'rule'],
      ['a', 'rule'],
    ]);
    expect(latest[4]).toEqual({
      uuid: 'c',
      refusedAt: at(3),
      by: 'hook',
      toolName: 'Bash',
      sessionId: 'T',
      agentId: 'T-agent',
    });
  });

  it('counts a refusal of an unknown tool: call not stored, not named, or without an id', () => {
    call('nameless', null);
    denial('a', at(1), 'user-rejected', { call: 'gone' });
    denial('b', at(2), 'user-rejected', { call: 'nameless' });
    denial('c', at(3), 'user-rejected', { call: null });
    const read = getToolDenials(db, HOUR, 50);
    expect(read.tools).toEqual([{ ...NONE, toolName: null, refused: 3, user: 3 }]);
    expect(read.latest.map(({ toolName }) => toolName)).toEqual([null, null, null]);
  });

  it('takes the period with its start and without its end', () => {
    denial('before', '2026-12-01T09:59:59.999Z', 'other');
    denial('first', at(0), 'other');
    denial('last', at(59, 59_999), 'other');
    denial('after', at(60), 'other');
    const read = getToolDenials(db, HOUR, 50);
    expect(read.latest.map(({ uuid }) => uuid)).toEqual(['last', 'first']);
    expect(read.refused).toBe(2);
  });

  it('orders tools by refusals, then by calls that did not run, then by name', () => {
    for (const name of ['Edit', 'Read', 'Write', 'Grep']) call(name, name);
    denial('a', at(1), 'interrupted', { call: 'Read' });
    denial('b', at(1), 'cancelled', { call: 'Read' });
    denial('c', at(1), 'interrupted', { call: 'Edit' });
    denial('d', at(1), 'cancelled', { call: 'Grep' });
    denial('e', at(1), 'cancelled', { call: null });
    denial('f', at(1), 'other', { call: 'Write' });
    const { tools, latest } = getToolDenials(db, HOUR, 50);
    expect(tools.map(({ toolName }) => toolName)).toEqual(['Write', 'Read', null, 'Edit', 'Grep']);
    expect(latest).toHaveLength(1);
  });

  it('lists at most `limit` rows, and still counts all of them', () => {
    call('read', 'Read');
    for (const uuid of ['a', 'c', 'b']) denial(uuid, at(1), 'other');
    denial('d', at(0), 'other', { call: 'read' });
    const read = getToolDenials(db, HOUR, 1);
    expect(read).toMatchObject({ refused: 4, toolCount: 2, tools: [{ toolName: 'Bash' }] });
    // Equal instants: by the record's id.
    expect(read.latest.map(({ uuid }) => uuid)).toEqual(['c']);
  });

  it('says how many sessions of the period were never read for refusals', () => {
    insertSession('read', at(0), at(5));
    db.prepare(`INSERT INTO session_durations (session_id) VALUES ('read')`).run();
    insertSession('unread', '2026-12-01T08:00:00-02:00', at(5));
    insertSession('undated', null, null);
    insertSession('earlier', at(-120), at(-60));
    insertSession('later', at(61), at(70));
    expect(getToolDenials(db, HOUR, 50)).toMatchObject({ refused: 0, sessionsNotRecorded: 2 });
  });
});

describe('the query plan', () => {
  it('reads only the period, and each call by its key', () => {
    const steps = db.prepare(`EXPLAIN QUERY PLAN ${DENIALS_SQL}`).all(at(0), at(60)) as {
      detail: string;
    }[];
    expect(steps.map(({ detail }) => detail)).toEqual([
      'SEARCH d USING INDEX idx_tool_denials_denied_at (denied_at>? AND denied_at<?)',
      'SEARCH c USING PRIMARY KEY (tool_use_id=?) LEFT-JOIN',
      'USE TEMP B-TREE FOR LAST TERM OF ORDER BY',
    ]);
  });
});

describe('GET /api/tools/denials', () => {
  async function get(
    query: string,
    options: Pick<BuildServerOptions, 'ingestExclusions'> = {},
    headers: Record<string, string> = AUTH,
  ) {
    const app = buildServer({ token: TEST_TOKEN, schemaVersion: 7, db, ...options });
    try {
      return await app.inject({ method: 'GET', url: `/api/tools/denials${query}`, headers });
    } finally {
      await app.close();
    }
  }

  it('answers a period, with coverage when the server knows it', async () => {
    denial('a', at(1), 'other');
    denial('b', at(2), 'other');
    const query = `?hours=1&until=${UNTIL}&limit=1`;
    const response = await get(query, {
      ingestExclusions: () => ({ failing: 2, quarantined: 1, stale: 1 }),
    });
    expect(response.statusCode).toBe(200);
    const body: ToolDenialsDto = response.json();
    expect(Value.Check(ToolDenialsSchema, body)).toBe(true);
    expect(body).toMatchObject({
      from: at(0),
      refused: 2,
      latest: [{ uuid: 'b' }],
      coverage: { sessionsExcluded: 2, sessionsQuarantined: 1, sessionsStale: 1 },
    });
    expect((await get(query)).json()).not.toHaveProperty('coverage');
  });

  it('reads the last 24 hours when nothing is asked', async () => {
    const body: ToolDenialsDto = (await get('')).json();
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
