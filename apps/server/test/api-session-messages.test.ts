/**
 * `GET /api/sessions/:id/messages` (LAT-4): who messaged whom in a session.
 * Pins that a message is counted once, that a recipient is served as recorded,
 * that "not recorded" differs from "none" - and that a message never adds a
 * node to the tree or the DAG and never changes a parent. The 409 for a
 * rejected session is pinned in `api-session-rejected.test.ts`.
 */
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { Value } from '@sinclair/typebox/value';
import { SessionMessagesResponseSchema, type SessionMessagesDto } from '@agenthropic/shared';
import {
  getFixture,
  SESSION_RECORDS_AGENT_ID as CHILD,
  SESSION_RECORDS_SESSION_ID as MAIN,
} from '@agenthropic/test-fixtures';
import { getGlobalDag, getSessionMessages, getSessionTree } from '../src/api/queries';
import { ingestSession } from '../src/ingest/ingest-session';
import { buildServer } from '../src/server';
import { createMigratedTempDb, TEST_TOKEN, type TempDb } from './helpers';

const AUTH = { authorization: `Bearer ${TEST_TOKEN}` };
/** 10:MM on the test day, in the stored form. */
const at = (minute: number) => `2026-12-20T10:${String(minute).padStart(2, '0')}:00.000Z`;

let temp: TempDb;
let nextId = 0;

interface Message {
  readonly session?: string;
  readonly from: string;
  readonly direction?: 'sent' | 'received';
  readonly kind?: 'message' | 'handback';
  readonly minute?: number;
  readonly peer: string | null;
  readonly id?: string;
  readonly name?: string;
  readonly key?: string;
  readonly delivered?: 0 | 1;
}

function store(...messages: readonly Message[]): void {
  const insert = temp.db.prepare(
    `INSERT INTO agent_messages (id, session_id, agent_id, direction, kind, occurred_at,
                                 peer_kind, peer_agent_id, peer_name, match_key, delivered)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  );
  for (const message of messages) {
    insert.run(
      `msg-${String(nextId++)}`,
      message.session ?? 's1',
      message.from,
      message.direction ?? 'sent',
      message.kind ?? 'message',
      at(message.minute ?? 1),
      message.peer,
      message.id ?? null,
      message.name ?? null,
      message.key ?? null,
      message.delivered ?? null,
    );
  }
}

beforeEach(() => {
  nextId = 0;
  temp = createMigratedTempDb();
  temp.db.exec(`
    INSERT INTO sessions (id, project_slug, started_at, last_activity_at, status) VALUES
      ('s1', 'proj-a', '${at(0)}', '${at(59)}', 'working'),
      ('s2', 'proj-b', '${at(0)}', '${at(59)}', 'working'),
      ('old', 'proj-b', '${at(0)}', '${at(59)}', 'working');
    UPDATE sessions SET partial_reason = 'main-transcript-oversize', partial_skipped_bytes = 999
     WHERE id = 's2';
    INSERT INTO session_durations (session_id) VALUES ('s1'), ('s2');
    INSERT INTO agents (id, session_id, type, subagent_type, status, parent_agent_id,
                        first_seen_at, last_seen_at, description) VALUES
      ('s1', 's1', 'main', NULL, 'working', NULL, NULL, NULL, NULL),
      ('ag1', 's1', 'subagent', 'Explore', 'working', 's1', NULL, NULL, 'Map the code'),
      ('ag2', 's1', 'subagent', 'Plan', 'working', 'ag1', NULL, NULL, NULL);
  `);
});

afterEach(() => {
  temp.cleanup();
});

/** `sender > recipient` for each pair, in the order served. */
const pairNames = (messages: SessionMessagesDto | undefined) =>
  messages?.pairs.map(
    ({ sender, recipient }) =>
      `${sender.agentId} > ${recipient.agentId ?? String(recipient.kind)} ${recipient.names.join()}`,
  );

describe('getSessionMessages', () => {
  it('is undefined for a session with no row', () => {
    expect(getSessionMessages(temp.db, 'nope')).toBeUndefined();
  });

  it('tells a session with no message from one whose messages were never read', () => {
    const none = {
      pairs: [],
      coverage: {
        partial: null,
        pairs: 0,
        messages: 0,
        arrivals: { matched: 0, unmatched: 0, unkeyed: 0 },
      },
    };
    expect(getSessionMessages(temp.db, 's1')).toEqual({ sessionId: 's1', recorded: true, ...none });
    expect(getSessionMessages(temp.db, 'old')).toEqual({
      sessionId: 'old',
      recorded: false,
      ...none,
    });
  });

  it('makes one pair of a sender and a recipient, under every name it was sent to', () => {
    store(
      { from: 's1', peer: 'agent', id: 'ag1', minute: 5, delivered: 1 },
      { from: 's1', peer: 'name', id: 'ag1', name: 'mapper', minute: 2, delivered: 0 },
      { from: 's1', peer: 'name', id: 'ag1', name: 'cartographer', minute: 9 },
      { session: 's2', from: 's2', peer: 'agent', id: 'ag1' },
    );
    expect(getSessionMessages(temp.db, 's1')?.pairs).toEqual([
      {
        sender: { agentId: 's1', agentType: 'main', subagentType: null, agentDescription: null },
        recipient: {
          kind: 'agent',
          agentId: 'ag1',
          agentType: 'subagent',
          subagentType: 'Explore',
          agentDescription: 'Map the code',
          names: ['cartographer', 'mapper'],
        },
        messages: 3,
        handbacks: 0,
        delivered: 1,
        notDelivered: 1,
        firstAt: at(2),
        lastAt: at(9),
      },
    ]);
  });

  it('finds the main agent and the parent, and counts the hand-backs', () => {
    store(
      { from: 'ag2', peer: 'main', minute: 1 },
      { from: 'ag2', peer: 'parent', kind: 'handback', minute: 2 },
      { from: 'ag2', peer: 'agent', id: 'ag1', minute: 3 },
    );
    const messages = getSessionMessages(temp.db, 's1');
    expect(pairNames(messages)).toEqual(['ag2 > ag1 ', 'ag2 > s1 ']);
    expect(messages?.pairs.map((pair) => [pair.messages, pair.handbacks])).toEqual([
      [2, 1],
      [1, 0],
    ]);
  });

  it('serves a recipient that names no stored agent as it was recorded', () => {
    store(
      { from: 's1', peer: 'agent', id: 'ghost', minute: 9 },
      { from: 's1', peer: 'name', name: 'gadget-buyer', minute: 8 },
      { from: 's1', peer: 'name', name: 'gadget-seller', minute: 7 },
      { from: 's1', peer: 'session', minute: 6 },
      { from: 'ghost', peer: 'parent', kind: 'handback', minute: 5 },
      { from: 's1', peer: 'agent', minute: 4 },
      { from: 's1', peer: null, minute: 3 },
    );
    const messages = getSessionMessages(temp.db, 's1');
    expect(pairNames(messages)).toEqual([
      's1 > null ',
      's1 > ghost ',
      's1 > name gadget-buyer',
      's1 > name gadget-seller',
      's1 > session ',
      'ghost > parent ',
    ]);
    expect(messages?.pairs[1]?.recipient).toEqual({
      kind: 'agent',
      agentId: 'ghost',
      agentType: null,
      subagentType: null,
      agentDescription: null,
      names: [],
    });
  });

  it('counts a message once, and what arrived without a send in this session apart', () => {
    store(
      { from: 's1', peer: 'agent', id: 'ag1', key: 'key-1' },
      { from: 'ag1', direction: 'received', peer: 'main', key: 'key-1' },
      { from: 's1', direction: 'received', peer: 'session', name: 'gadget-buyer', key: 'key-2' },
      { session: 's2', from: 's2', peer: 'session', key: 'key-2' },
      { from: 'ag1', direction: 'received', peer: null },
      { from: 'ag1', direction: 'received', peer: null },
    );
    const messages = getSessionMessages(temp.db, 's1');
    expect(messages?.coverage).toEqual({
      partial: null,
      pairs: 1,
      messages: 1,
      arrivals: { matched: 1, unmatched: 1, unkeyed: 2 },
    });
  });

  it('cuts the list at its cap and still says how many there are', () => {
    store(
      { from: 's1', peer: 'agent', id: 'ag1', minute: 1 },
      { from: 's1', peer: 'agent', id: 'ag2', minute: 2 },
      { from: 'ag1', peer: 'main', minute: 3 },
      { from: 's1', peer: 'agent', id: 'ag1', minute: 4 },
    );
    const messages = getSessionMessages(temp.db, 's1', 1);
    expect(pairNames(messages)).toEqual(['s1 > ag1 ']);
    expect(messages?.coverage).toMatchObject({ pairs: 3, messages: 4 });
  });
});

describe('a message never adds a node or changes a parent', () => {
  const rows = (sql: string) => temp.db.prepare(sql).all();
  /** Everything that draws who started whom. */
  const lineage = (sessionId: string) => ({
    tree: getSessionTree(temp.db, sessionId),
    dag: getGlobalDag(temp.db, 100),
    agents: rows('SELECT * FROM agents ORDER BY id'),
    edges: rows('SELECT * FROM orchestration_edges ORDER BY parent_agent_id, child_agent_id'),
  });

  it('leaves the tree, the DAG and the parents as they were', () => {
    const before = lineage('s1');
    store(
      { from: 's1', peer: 'agent', id: 'ghost' },
      { from: 's1', peer: 'name', name: 'gadget-buyer' },
      // The other way round and across: neither is a parent of the other.
      { from: 'ag2', peer: 'main' },
      { from: 's1', peer: 'agent', id: 'ag2' },
      { from: 'ghost', peer: 'parent', kind: 'handback' },
      { from: 'ag1', direction: 'received', peer: 'agent', id: 'ag2' },
    );
    expect(getSessionMessages(temp.db, 's1')?.coverage.messages).toBe(5);
    expect(lineage('s1')).toEqual(before);
  });

  it('holds for an ingested session: the same nodes and parents with and without', () => {
    const { files } = getFixture('session-records');
    const readParents = (rename: boolean) => {
      // A database of its own: a second ingest would keep the rows of the first.
      const own = createMigratedTempDb();
      const result = ingestSession(
        {
          files: files.map((file) => ({
            ...file,
            lines: rename
              ? file.lines.map((line) =>
                  line.replaceAll(/"(SendMessage|SubagentHandback)"/g, '"OtherTool"'),
                )
              : file.lines,
          })),
        },
        {
          db: own.db,
          pricing: [],
          instance: 'local',
          hostId: 'test-host',
          projectSlug: 'test-slug',
          now: () => at(59),
          partial: null,
        },
      );
      expect(result.ok).toBe(true);
      const read = {
        messages: getSessionMessages(own.db, MAIN)?.coverage.messages,
        parents: own.db
          .prepare(
            'SELECT id, parent_agent_id AS parent FROM agents WHERE session_id = ? ORDER BY parent',
          )
          .all(MAIN),
      };
      own.cleanup();
      return read;
    };
    const parents = [
      { id: MAIN, parent: null },
      { id: CHILD, parent: MAIN },
    ];
    expect(readParents(false)).toEqual({ messages: 2, parents });
    expect(readParents(true)).toEqual({ messages: 0, parents });
  });
});

describe('GET /api/sessions/:id/messages', () => {
  beforeEach(() => {
    store({ from: 's1', peer: 'name', name: 'gadget-buyer', key: 'key-1' });
  });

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
    const response = await get('/api/sessions/s1/messages', { headers: {} });
    expect(response.statusCode).toBe(401);
    expect(response.body).not.toContain('gadget-buyer');
  });

  it('serves the read model, with no ingest note when the server has no ingest seam', async () => {
    const response = await get('/api/sessions/s1/messages');
    expect(response.statusCode).toBe(200);
    const body = response.json<SessionMessagesDto>();
    expect(Value.Check(SessionMessagesResponseSchema, body)).toBe(true);
    expect(body).toEqual(getSessionMessages(temp.db, 's1'));
  });

  it('serves no record id and no match key', async () => {
    const response = await get('/api/sessions/s1/messages');
    expect(response.body).not.toContain('msg-');
    expect(response.body).not.toContain('key-');
  });

  it('says why the session was read only in part', async () => {
    const response = await get('/api/sessions/s2/messages');
    expect(response.json<SessionMessagesDto>().coverage.partial).toMatchObject({
      reason: 'main-transcript-oversize',
    });
  });

  it.each([false, true])('reports a failed latest read as %s', async (rejected) => {
    const response = await get('/api/sessions/s1/messages', { rejected });
    expect(response.statusCode).toBe(200);
    expect(response.json<SessionMessagesDto>().coverage.latestIngestFailed).toBe(rejected);
  });

  it('answers 404 for an unknown session', async () => {
    const response = await get('/api/sessions/nope/messages');
    expect(response.statusCode).toBe(404);
    expect(response.json()).toEqual({ error: 'Session not found.' });
  });
});
