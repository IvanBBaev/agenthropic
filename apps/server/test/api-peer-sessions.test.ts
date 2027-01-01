/**
 * `GET /api/peers` (LAT-6) over hand-written ends of messages: what makes two of
 * them one message, which peers are unknown, what stays unplaced, and the plans.
 */
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { Value } from '@sinclair/typebox/value';
import { type PeerSessionsDto, PeerSessionsSchema } from '@agenthropic/shared';
import { getPeerSessions } from '../src/api/queries';
import { arrivalSql, receivedSql, sentSql } from '../src/api/read-models/peer-sessions';
import { openDatabase, type SqliteDatabase } from '../src/db/connection';
import { buildServer, type BuildServerOptions } from '../src/server';
import { createMigratedTempDb, TEST_TOKEN, type TempDb } from './helpers';

const AUTH = { authorization: `Bearer ${TEST_TOKEN}` };
/** Mid-minute on purpose: the period must end with this whole minute. */
const UNTIL = '2026-12-01T10:59:20.000Z';
const HOUR = { kind: 'period', untilMs: Date.parse(UNTIL), hours: 1 } as const;
const of = (sessionId: string) => ({ kind: 'session', sessionId }) as const;
/** `10:MM` of the test day, and some milliseconds. */
const at = (minute: number, ms = 0): string =>
  new Date(Date.UTC(2026, 11, 1, 10, minute, 0, ms)).toISOString();

let temp: TempDb;
let db: SqliteDatabase;

/** A session of the test day; `recorded: false` is one read before migration 44. */
function session(id: string, { recorded = true, day = '2026-12-01' } = {}): void {
  db.prepare(
    `INSERT INTO sessions (id, project_slug, title, custom_title, started_at, last_activity_at)
     VALUES (?, 'demo', ?, NULL, ?, ?)`,
  ).run(id, `Title ${id}`, `${day}T10:00:00.000Z`, `${day}T10:30:00.000Z`);
  if (recorded) db.prepare('INSERT INTO session_durations (session_id) VALUES (?)').run(id);
}

const ref = (id: string) => ({
  sessionId: id,
  project: 'demo',
  title: `Title ${id}`,
  customTitle: null,
});

interface Facts {
  readonly key?: string | null;
  readonly kind?: 'agent' | 'name' | 'session' | 'main' | 'parent' | null;
  readonly name?: string;
  readonly delivered?: 0 | 1;
}

let ends = 0;

function end(
  direction: 'sent' | 'received',
  sessionId: string,
  occurredAt: string,
  facts: Facts = {},
): void {
  ends += 1;
  db.prepare(
    `INSERT INTO agent_messages (id, session_id, agent_id, direction, kind, occurred_at,
       peer_kind, peer_name, match_key, delivered)
     VALUES (?, ?, ?, ?, 'message', ?, ?, ?, ?, ?)`,
  ).run(
    `m${String(ends)}`,
    sessionId,
    sessionId,
    direction,
    occurredAt,
    facts.kind === undefined ? 'name' : facts.kind,
    facts.name ?? null,
    facts.key ?? null,
    facts.delivered ?? null,
  );
}

const sent = (id: string, when: string, facts?: Facts) => end('sent', id, when, facts);
const received = (id: string, when: string, facts?: Facts) =>
  end('received', id, when, { kind: 'session', ...facts });

beforeEach(() => {
  temp = createMigratedTempDb();
  db = openDatabase(temp.path);
  for (const id of ['A', 'B', 'C']) session(id);
});

afterEach(() => {
  db.close();
  temp.cleanup();
});

describe('getPeerSessions', () => {
  it('makes one message of two ends with one key, and one pair of two sessions', () => {
    sent('A', at(1), { key: 'k1', delivered: 1 });
    received('B', at(2), { key: 'k1', name: 'a-name' });
    sent('B', at(3), { key: 'k2', delivered: 1 });
    received('A', at(4), { key: 'k2' });
    sent('B', at(5), { key: 'k3', delivered: 0 });
    received('A', at(6), { key: 'k3' });

    const period = getPeerSessions(db, HOUR, 50);
    expect(Value.Check(PeerSessionsSchema, period)).toBe(true);
    const pair = { peerName: null, notDelivered: 1, lastAt: at(5) };
    expect(period).toEqual({
      sessionId: null,
      from: at(0),
      until: at(60),
      messages: 3,
      pairCount: 1,
      pairs: [{ session: ref('A'), peer: ref('B'), sent: 1, received: 2, ...pair }],
      unplaced: { sent: 0, received: 0 },
      sessionsNotRecorded: 0,
    });
    // The session asked for stands first, whatever its id.
    expect(getPeerSessions(db, of('B'), 50)).toEqual({
      ...period,
      sessionId: 'B',
      from: null,
      until: null,
      pairs: [{ session: ref('B'), peer: ref('A'), sent: 2, received: 1, ...pair }],
    });
    expect(getPeerSessions(db, of('C'), 50)).toMatchObject({ messages: 0, pairs: [] });
  });

  it('counts a repeated end once', () => {
    sent('A', at(1), { key: 'k1' });
    received('B', at(2), { key: 'k1' });
    received('B', at(3), { key: 'k1' });
    for (const scope of [HOUR, of('A'), of('B')]) {
      const { messages, pairs } = getPeerSessions(db, scope, 50);
      expect(messages).toBe(1);
      expect((pairs[0]?.sent ?? 0) + (pairs[0]?.received ?? 0)).toBe(1);
    }
  });

  it('counts an arrival without a send in its first hour only, even when replayed', () => {
    received('A', at(61), { key: 'again', name: 'desk' });
    received('A', at(59), { key: 'again' });
    const first = {
      messages: 1,
      pairCount: 1,
      pairs: [{ session: ref('A'), peer: null, peerName: 'desk', received: 1, lastAt: at(59) }],
    };
    expect(getPeerSessions(db, HOUR, 50)).toMatchObject(first);
    expect(getPeerSessions(db, of('A'), 50)).toMatchObject(first);
    const next = { ...HOUR, untilMs: Date.parse(at(119)) };
    expect(getPeerSessions(db, next, 50)).toMatchObject({ messages: 0, pairs: [] });
  });

  it('does not split one keyed arrival across names or count it as unplaced too', () => {
    received('A', at(1), { key: 'again', kind: null });
    received('A', at(2), { key: 'again', name: 'desk' });
    received('A', at(3), { key: 'again', name: 'laptop' });
    for (const scope of [HOUR, of('A')]) {
      expect(getPeerSessions(db, scope, 50)).toMatchObject({
        messages: 1,
        pairCount: 1,
        pairs: [{ peerName: null, received: 1, lastAt: at(1) }],
        unplaced: { sent: 0, received: 0 },
      });
    }
  });

  it('counts an unplaced replay only once without a receiver session record', () => {
    received('gone', at(60), { key: 'again', kind: 'name' });
    received('gone', at(59, 59_999), { key: 'again', kind: null });
    const next = { ...HOUR, untilMs: Date.parse(at(119)) };
    expect(getPeerSessions(db, HOUR, 50).unplaced).toEqual({ sent: 0, received: 1 });
    expect(getPeerSessions(db, next, 50).unplaced).toEqual({ sent: 0, received: 0 });
  });

  it('omits a repeated arrival identified by a later copy as internal', () => {
    received('A', at(1), { key: 'inside', kind: 'name' });
    received('A', at(61), { key: 'inside', kind: 'agent' });
    received('A', at(2), { key: 'unknown', kind: 'name' });
    for (const scope of [HOUR, of('A')]) {
      expect(getPeerSessions(db, scope, 50)).toMatchObject({
        messages: 0,
        pairs: [],
        unplaced: { sent: 0, received: 1 },
      });
    }
  });

  it('keeps one sender label for a named and an unnamed copy with a stored send', () => {
    sent('ghost', at(1), { key: 'again', delivered: 0 });
    received('A', at(2), { key: 'again' });
    received('A', at(3), { key: 'again', name: 'desk' });
    for (const scope of [HOUR, of('A')]) {
      expect(getPeerSessions(db, scope, 50)).toMatchObject({
        messages: 1,
        pairCount: 1,
        pairs: [{ peerName: 'desk', received: 1, notDelivered: 1, lastAt: at(1) }],
      });
    }
  });

  it('places a message at its send, the edges of the period included', () => {
    sent('A', at(0, -1), { key: 'before' });
    received('B', at(0), { key: 'before' });
    sent('A', at(0), { key: 'first' });
    received('B', at(1), { key: 'first' });
    sent('A', at(59, 59_999), { key: 'last' });
    received('B', at(61), { key: 'last' });
    sent('A', at(60), { key: 'after' });
    received('B', at(61), { key: 'after' });
    expect(getPeerSessions(db, HOUR, 50)).toMatchObject({
      messages: 2,
      pairs: [{ sent: 2, received: 0, lastAt: at(59, 59_999) }],
    });
  });

  it('counts a peer that is not in the database, by the name it gave', () => {
    received('A', at(1), { name: 'laptop' });
    received('A', at(3), { name: 'laptop', key: 'never-sent-here' });
    received('A', at(2), { name: 'desk' });
    received('A', at(4));
    sent('A', at(5), { kind: 'session', key: 'never-arrived', delivered: 0 });
    const unknown = { session: ref('A'), peer: null };
    const expected = {
      messages: 5,
      pairCount: 3,
      pairs: [
        { ...unknown, peerName: null, sent: 1, received: 1, notDelivered: 1, lastAt: at(5) },
        { ...unknown, peerName: 'laptop', sent: 0, received: 2, notDelivered: 0, lastAt: at(3) },
        { ...unknown, peerName: 'desk', sent: 0, received: 1, notDelivered: 0, lastAt: at(2) },
      ],
      unplaced: { sent: 0, received: 0 },
    };
    expect(getPeerSessions(db, HOUR, 50)).toMatchObject(expected);
    expect(getPeerSessions(db, of('A'), 50)).toMatchObject(expected);
  });

  it('treats a session with messages but no record of its own as unknown', () => {
    sent('ghost', at(1), { key: 'k1' });
    received('A', at(2), { key: 'k1', name: 'was-here' });
    sent('A', at(3), { key: 'k2' });
    received('ghost', at(4), { key: 'k2', name: 'known-sender' });
    for (const scope of [HOUR, of('A')]) {
      expect(getPeerSessions(db, scope, 50)).toMatchObject({
        messages: 2,
        pairs: [
          { session: ref('A'), peer: null, peerName: null, sent: 1, received: 0 },
          { session: ref('A'), peer: null, peerName: 'was-here', sent: 0, received: 1 },
        ],
      });
    }
  });

  it('places a late arrival at its stored send even without the sender session', () => {
    sent('ghost', at(0, -1), { key: 'before' });
    received('A', at(0), { key: 'before', name: 'was-here' });
    expect(getPeerSessions(db, HOUR, 50)).toMatchObject({ messages: 0, pairs: [] });

    const lastAt = at(59, 59_999);
    sent('ghost', lastAt, { key: 'last', delivered: 0 });
    received('A', at(61), { key: 'last', name: 'was-here' });
    received('A', at(62), { key: 'last', name: 'was-here' });
    const pair = {
      session: ref('A'),
      peer: null,
      peerName: 'was-here',
      sent: 0,
      notDelivered: 1,
      lastAt,
    };
    expect(getPeerSessions(db, HOUR, 50)).toMatchObject({
      messages: 1,
      pairCount: 1,
      pairs: [{ ...pair, received: 1 }],
      unplaced: { sent: 0, received: 0 },
    });
    const next = { ...HOUR, untilMs: Date.parse(at(119)) };
    expect(getPeerSessions(db, next, 50)).toMatchObject({ messages: 0, pairs: [] });
    expect(getPeerSessions(db, of('A'), 50)).toMatchObject({
      messages: 2,
      pairs: [{ ...pair, received: 2 }],
    });
  });

  it('cannot form a pair when both session records are missing', () => {
    sent('absent', at(1), { key: 'k' });
    received('gone', at(2), { key: 'k' });
    expect(getPeerSessions(db, HOUR, 50)).toMatchObject({
      messages: 0,
      pairs: [],
      unplaced: { sent: 0, received: 0 },
    });
  });

  it('never guesses the other end, and leaves out what stayed in its session', () => {
    // No arrival: the name may be an agent of A itself, or another session.
    sent('A', at(1), { key: 'lost' });
    sent('A', at(1), { key: null });
    received('B', at(1), { kind: 'name', name: 'A' });
    received('B', at(1), { kind: null });
    received('B', at(1), { kind: null, key: 'k9' });
    // Inside one session: by the key, or by what was recorded of the other end.
    sent('A', at(2), { key: 'inside' });
    received('A', at(2), { key: 'inside' });
    sent('A', at(3), { kind: 'parent', key: 'call' });
    sent('A', at(3), { kind: 'main' });
    received('A', at(3), { kind: 'agent' });
    expect(getPeerSessions(db, HOUR, 50)).toMatchObject({
      messages: 0,
      pairCount: 0,
      pairs: [],
      unplaced: { sent: 2, received: 3 },
    });
    expect(getPeerSessions(db, of('B'), 50).unplaced).toEqual({ sent: 0, received: 3 });
  });

  it('orders by messages, then the latest, then the ids and the name, and cuts only the list', () => {
    const arrive = (id: string, minute: number, name?: string) =>
      received(id, at(minute), name === undefined ? {} : { name });
    arrive('C', 1, 'many');
    arrive('C', 1, 'many');
    arrive('C', 3, 'late');
    session('D');
    sent('B', at(1), { key: 'k0' });
    received('D', at(1), { key: 'k0' });
    arrive('B', 1, 'z');
    arrive('B', 1, 'y');
    arrive('B', 1);
    sent('B', at(1), { key: 'k1' });
    received('C', at(1), { key: 'k1' });
    arrive('A', 1, 'z');
    const names = (limit: number) =>
      getPeerSessions(db, HOUR, limit).pairs.map(
        ({ session: { sessionId }, peer, peerName }) =>
          `${sessionId}-${peer?.sessionId ?? peerName ?? '?'}`,
      );
    expect(names(50)).toEqual(['C-many', 'C-late', 'A-z', 'B-?', 'B-y', 'B-z', 'B-C', 'B-D']);
    expect(names(1)).toEqual(['C-many']);
    expect(getPeerSessions(db, HOUR, 1)).toMatchObject({ pairCount: 8, messages: 9 });
  });

  it('says how many sessions of the scope have no record of messages', () => {
    session('old', { recorded: false });
    session('older', { recorded: false, day: '2026-11-01' });
    expect(getPeerSessions(db, HOUR, 50).sessionsNotRecorded).toBe(1);
    expect(getPeerSessions(db, of('old'), 50).sessionsNotRecorded).toBe(1);
    expect(getPeerSessions(db, of('A'), 50).sessionsNotRecorded).toBe(0);
  });

  it('adds nothing to the agent tree', () => {
    sent('A', at(1), { key: 'k1' });
    received('B', at(2), { key: 'k1' });
    getPeerSessions(db, HOUR, 50);
    expect(db.prepare('SELECT COUNT(*) FROM orchestration_edges').pluck().get()).toBe(0);
  });
});

describe('the query plans', () => {
  const OTHER = 'SEARCH o USING INDEX idx_agent_messages_match_key (match_key=?) LEFT-JOIN';

  it('finds repeated arrivals through the key index', () => {
    const steps = db.prepare(`EXPLAIN QUERY PLAN ${arrivalSql}`).all('again', 'A') as {
      detail: string;
    }[];
    expect(steps.map(({ detail }) => detail)).toEqual([
      'SEARCH agent_messages USING INDEX idx_agent_messages_match_key (match_key=?)',
    ]);
  });

  it.each([
    [
      'period' as const,
      'SEARCH m USING INDEX idx_agent_messages_occurred_at (occurred_at>? AND occurred_at<?)',
    ],
    ['session' as const, 'SEARCH m USING INDEX idx_agent_messages_session (session_id=?)'],
  ])('read a %s through its index, and the other end by the key', (scope, first) => {
    for (const sql of [sentSql(scope), receivedSql(scope)]) {
      const steps = db
        .prepare(`EXPLAIN QUERY PLAN ${sql}`)
        .all(...(scope === 'period' ? [at(0), at(60)] : ['A'])) as { detail: string }[];
      expect(steps.map(({ detail }) => detail)).toEqual([first, OTHER]);
    }
  });
});

describe('GET /api/peers', () => {
  async function get(
    query: string,
    options: Pick<BuildServerOptions, 'ingestExclusions'> = {},
    headers: Record<string, string> = AUTH,
  ) {
    const app = buildServer({ token: TEST_TOKEN, schemaVersion: 7, db, ...options });
    try {
      return await app.inject({ method: 'GET', url: `/api/peers${query}`, headers });
    } finally {
      await app.close();
    }
  }

  it('answers a period and a session, with coverage when the server can say', async () => {
    sent('A', at(1), { key: 'secret-key' });
    received('B', at(2), { key: 'secret-key' });
    received('B', at(3), { name: 'laptop' });
    const period = await get(`?hours=1&until=${UNTIL}&limit=1`, {
      ingestExclusions: () => ({ failing: 2, quarantined: 1, stale: 1 }),
    });
    expect(period.statusCode).toBe(200);
    const body: PeerSessionsDto = period.json();
    expect(Value.Check(PeerSessionsSchema, body)).toBe(true);
    expect(body).toMatchObject({
      from: at(0),
      pairCount: 2,
      coverage: { sessionsExcluded: 2, sessionsQuarantined: 1, sessionsStale: 1 },
    });
    expect(body.pairs).toHaveLength(1);
    expect(period.body).not.toContain('secret-key');

    const whole = await get('?session=B');
    expect(whole.json()).toMatchObject({ sessionId: 'B', pairCount: 2 });
    expect(whole.json()).not.toHaveProperty('coverage');
  });

  it('reads the last 24 hours when nothing is asked', async () => {
    const body: PeerSessionsDto = (await get('')).json();
    expect(Date.parse(body.until ?? '') - Date.parse(body.from ?? '')).toBe(86_400_000);
  });

  it.each([
    '?until=2026-13-45',
    '?until=yesterday',
    '?hours=0',
    '?hours=169',
    '?limit=0',
    '?limit=201',
    '?session=',
    '?session=A&hours=1',
    `?session=A&until=${UNTIL}`,
  ])('refuses %s', async (query) => {
    expect((await get(query)).statusCode).toBe(400);
  });

  it('does not know a session that is not stored', async () => {
    expect((await get('?session=nobody')).statusCode).toBe(404);
  });

  it('needs the token', async () => {
    expect((await get('', {}, {})).statusCode).toBe(401);
  });
});
