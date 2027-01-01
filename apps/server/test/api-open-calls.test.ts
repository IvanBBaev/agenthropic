/**
 * ST-2: what each working agent is inside. Pins which agents have a row (only
 * `working` ones with an unanswered call), which call describes an agent with
 * several, the order, and that the session list and the tree both serve it.
 *
 *   call  agent      status     tool    called  result
 *   m1    s1 (main)  working    Read    10:00   no
 *   m2    s1         working    Bash    10:05   no
 *   m3    s1         working    Grep    10:06   yes
 *   m4    s1         working    Glob    -       no
 *   a1    ag1        working    (null)  -       no
 *   b1    ag2        completed  Bash    10:01   no
 *   c1    ag3        waiting    Bash    10:01   no
 *   d1    ag4        (null)     Bash    10:01   no
 *   e1    ag5        working    Bash    10:01   yes
 *   g1    ghost      (no row)   Bash    10:01   no
 *   x1    s2 (main)  working    Edit    09:00   no
 */
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { Value } from '@sinclair/typebox/value';
import { SessionListResponseSchema, SessionTreeResponseSchema } from '@agenthropic/shared';
import { listOpenToolCalls, listSessions } from '../src/api/queries';
import { buildServer } from '../src/server';
import { createMigratedTempDb, TEST_TOKEN, type TempDb } from './helpers';

const AUTH = { authorization: `Bearer ${TEST_TOKEN}` };

const S1_MAIN = {
  sessionId: 's1',
  agentId: 's1',
  agentType: 'main',
  subagentType: null,
  agentDescription: null,
  tool: 'Bash',
  calledAt: '2026-12-20T10:05:00.000Z',
  openCount: 3,
  waitingOnUser: false,
  waitingSince: null,
};
const S1_CHILD = {
  sessionId: 's1',
  agentId: 'ag1',
  agentType: 'subagent',
  subagentType: 'Explore',
  agentDescription: 'Map the code',
  tool: null,
  calledAt: null,
  openCount: 1,
  waitingOnUser: false,
  waitingSince: null,
};
const S2_MAIN = {
  sessionId: 's2',
  agentId: 's2',
  agentType: 'main',
  subagentType: null,
  agentDescription: null,
  tool: 'Edit',
  calledAt: '2026-12-20T09:00:00.000Z',
  openCount: 1,
  waitingOnUser: false,
  waitingSince: null,
};

let temp: TempDb;

beforeEach(() => {
  temp = createMigratedTempDb();
  temp.db.exec(`
    INSERT INTO sessions (id, project_slug, started_at, last_activity_at, status) VALUES
      ('s1', 'proj-a', '2026-12-20T10:00:00.000Z', '2026-12-20T10:06:00.000Z', 'working'),
      ('s2', 'proj-b', NULL, NULL, 'working');
    INSERT INTO agents (id, session_id, type, subagent_type, status, parent_agent_id,
                        first_seen_at, last_seen_at, description) VALUES
      ('s1', 's1', 'main', NULL, 'working', NULL, NULL, NULL, NULL),
      ('ag1', 's1', 'subagent', 'Explore', 'working', 's1', NULL, NULL, 'Map the code'),
      ('ag2', 's1', 'subagent', 'Explore', 'completed', 's1', NULL, NULL, NULL),
      ('ag3', 's1', 'subagent', 'Explore', 'waiting', 's1', NULL, NULL, NULL),
      ('ag4', 's1', 'subagent', 'Explore', NULL, 's1', NULL, NULL, NULL),
      ('ag5', 's1', 'subagent', 'Explore', 'working', 's1', NULL, NULL, NULL),
      ('s2', 's2', 'main', NULL, 'working', NULL, NULL, NULL, NULL);
    INSERT INTO tool_calls (tool_use_id, session_id, agent_id, tool_name, called_at,
                            result_recorded, is_error, detail_recorded, interrupted,
                            timed_out_after_ms) VALUES
      ('m1', 's1', 's1', 'Read', '2026-12-20T10:00:00.000Z', 0, NULL, 0, NULL, NULL),
      ('m2', 's1', 's1', 'Bash', '2026-12-20T10:05:00.000Z', 0, NULL, 0, NULL, NULL),
      ('m3', 's1', 's1', 'Grep', '2026-12-20T10:06:00.000Z', 1, 0, 0, NULL, NULL),
      ('m4', 's1', 's1', 'Glob', NULL, 0, NULL, 0, NULL, NULL),
      ('a1', 's1', 'ag1', NULL, NULL, 0, NULL, 0, NULL, NULL),
      ('b1', 's1', 'ag2', 'Bash', '2026-12-20T10:01:00.000Z', 0, NULL, 0, NULL, NULL),
      ('c1', 's1', 'ag3', 'Bash', '2026-12-20T10:01:00.000Z', 0, NULL, 0, NULL, NULL),
      ('d1', 's1', 'ag4', 'Bash', '2026-12-20T10:01:00.000Z', 0, NULL, 0, NULL, NULL),
      ('e1', 's1', 'ag5', 'Bash', '2026-12-20T10:01:00.000Z', 1, 0, 0, NULL, NULL),
      ('g1', 's1', 'ghost', 'Bash', '2026-12-20T10:01:00.000Z', 0, NULL, 0, NULL, NULL),
      ('x1', 's2', 's2', 'Edit', '2026-12-20T09:00:00.000Z', 0, NULL, 0, NULL, NULL);
  `);
});

afterEach(() => {
  temp.cleanup();
});

describe('listOpenToolCalls', () => {
  it('has a row only for a working agent with an unanswered call, latest call first named', () => {
    expect(listOpenToolCalls(temp.db, ['s1'])).toEqual([S1_MAIN, S1_CHILD]);
  });

  it('orders by the longest open call across sessions, unknown times last', () => {
    expect(listOpenToolCalls(temp.db, ['s1', 's2'])).toEqual([S2_MAIN, S1_MAIN, S1_CHILD]);
  });

  it('is empty for no session and for an unknown one', () => {
    expect(listOpenToolCalls(temp.db, [])).toEqual([]);
    expect(listOpenToolCalls(temp.db, ['nope'])).toEqual([]);
  });

  it('drops the row once the call is answered', () => {
    temp.db.exec(`UPDATE tool_calls SET result_recorded = 1 WHERE agent_id = 'ag1'`);
    expect(listOpenToolCalls(temp.db, ['s1'])).toEqual([S1_MAIN]);
  });
});

describe('an open question to the user (ST-3)', () => {
  const question = (id: string): void => {
    temp.db.exec(`UPDATE tool_calls SET tool_name = 'AskUserQuestion' WHERE tool_use_id = '${id}'`);
  };
  const flagsOf = (sessionId: string) =>
    listOpenToolCalls(temp.db, [sessionId]).map((call) => [
      call.agentId,
      call.waitingOnUser,
      call.waitingSince,
    ]);
  const waitingFirst = (): string[] =>
    listSessions(temp.db, 50, 0, {}, 'waiting').map((session) => session.id);

  it('flags the agent even when a later call is the one described, with the question instant', () => {
    question('m1');
    expect(listOpenToolCalls(temp.db, ['s1'])).toEqual([
      { ...S1_MAIN, waitingOnUser: true, waitingSince: '2026-12-20T10:00:00.000Z' },
      S1_CHILD,
    ]);
  });

  it('dates the earliest of two open questions', () => {
    question('m1');
    question('m2');
    expect(flagsOf('s1')[0]).toEqual(['s1', true, '2026-12-20T10:00:00.000Z']);
  });

  it('orders waiting agents by their question time even beside a later open tool', () => {
    question('m1');
    question('a1');
    temp.db.exec(
      `UPDATE tool_calls SET called_at = '2026-12-20T10:02:00.000Z' WHERE tool_use_id = 'a1'`,
    );
    // The main agent still names Bash at 10:05, but has waited longer than its child.
    expect(listOpenToolCalls(temp.db, ['s1'])).toEqual([
      { ...S1_MAIN, waitingOnUser: true, waitingSince: '2026-12-20T10:00:00.000Z' },
      {
        ...S1_CHILD,
        tool: 'AskUserQuestion',
        calledAt: '2026-12-20T10:02:00.000Z',
        waitingOnUser: true,
        waitingSince: '2026-12-20T10:02:00.000Z',
      },
    ]);
  });

  it('leaves an undated question after dated waits even beside a timed call', () => {
    question('m4');
    question('a1');
    temp.db.exec(
      `UPDATE tool_calls SET called_at = '2026-12-20T10:06:00.000Z' WHERE tool_use_id = 'a1'`,
    );
    expect(flagsOf('s1')).toEqual([
      ['ag1', true, '2026-12-20T10:06:00.000Z'],
      ['s1', true, null],
    ]);
  });

  it('keeps the flag when the question carries no time, and lists it before older calls', () => {
    question('a1');
    expect(flagsOf('s1')).toEqual([
      ['ag1', true, null],
      ['s1', false, null],
    ]);
  });

  it('does not flag an answered question or one of an agent that is not working', () => {
    question('m3');
    question('b1');
    question('c1');
    question('d1');
    question('g1');
    expect(flagsOf('s1').map(([, waiting]) => waiting)).toEqual([false, false]);
    expect(waitingFirst()).toEqual(['s1', 's2']);
  });

  it('orders a waiting session first, before the page is cut, and leaves the status alone', () => {
    expect(waitingFirst()).toEqual(['s1', 's2']);
    question('x1');
    expect(waitingFirst()).toEqual(['s2', 's1']);
    expect(listSessions(temp.db, 1, 0, {}, 'waiting')).toMatchObject([
      { id: 's2', status: 'working', statusCounts: { working: 1, waiting: 0 } },
    ]);
    expect(listSessions(temp.db, 50, 0, { project: 'proj-a' }, 'waiting')).toHaveLength(1);
    // Both waiting: the tie is broken recent-first.
    question('m2');
    expect(waitingFirst()).toEqual(['s1', 's2']);
  });
});

describe('open calls over HTTP', () => {
  it('serves them with the page of sessions that was asked for, and with the tree', async () => {
    const app = buildServer({ token: TEST_TOKEN, schemaVersion: 7, db: temp.db });
    try {
      const get = async (url: string) => {
        const response = await app.inject({ method: 'GET', url, headers: AUTH });
        expect(response.statusCode, url).toBe(200);
        return response.json();
      };

      const list = await get('/api/sessions');
      expect(Value.Check(SessionListResponseSchema, list)).toBe(true);
      expect(list.openCalls).toEqual([S2_MAIN, S1_MAIN, S1_CHILD]);

      expect(await get('/api/sessions?sort=waiting')).toEqual(list);

      const page = await get('/api/sessions?limit=1');
      expect(page.sessions.map((session: { id: string }) => session.id)).toEqual(['s1']);
      expect(page.openCalls).toEqual([S1_MAIN, S1_CHILD]);

      const tree = await get('/api/sessions/s1/tree');
      expect(Value.Check(SessionTreeResponseSchema, tree)).toBe(true);
      expect(tree).toMatchObject({
        startedAt: '2026-12-20T10:00:00.000Z',
        lastActivityAt: '2026-12-20T10:06:00.000Z',
        openCalls: [S1_MAIN, S1_CHILD],
      });

      // A session with no recorded instant says so; nothing is filled in.
      expect(await get('/api/sessions/s2/tree')).toMatchObject({
        startedAt: null,
        lastActivityAt: null,
      });
    } finally {
      await app.close();
    }
  });
});
