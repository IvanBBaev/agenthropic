/**
 * The sessions that sent messages to each other (LAT-6, 2026-12-31), in one
 * period or for one session. What a pair can and cannot say is written down in
 * the shared schema, `peer-sessions.ts`.
 *
 * THE TWO ENDS. Both queries start from one end of a message and look for the
 * other by its key. In a period an arrival whose send is stored is left to the
 * send, also when that lies outside the period, so no message counts twice.
 *
 * COST. The scope comes from an index and each other end from the index on the
 * key; the table is never read whole.
 * Measured on 400,000 synthetic ends in 2,000 sessions, on a busy machine: 197 ms
 * for seven days (15,556 messages), 16 ms for one day and 1.2 ms for a session.
 */
import type { PeerSessionPairDto, PeerSessionRefDto, PeerSessionsDto } from '@agenthropic/shared';
import type { SqliteDatabase } from '../../db/connection';
import { MINUTE_MS } from './throughput';

const HOUR_MS = 60 * MINUTE_MS;

export type PeerSessionsScope =
  | { readonly kind: 'period'; readonly untilMs: number; readonly hours: number }
  | { readonly kind: 'session'; readonly sessionId: string };

/** One end of a message, in the column order of {@link sentSql} and {@link receivedSql}. */
type EndRow = readonly [
  message: string,
  sessionId: string,
  peerKind: 'agent' | 'name' | 'session' | 'main' | 'parent' | null,
  senderName: string | null,
  at: string,
  delivered: 0 | 1 | null,
  otherSessionId: string | null,
];

const WITHIN = {
  period: 'm.occurred_at >= ? AND m.occurred_at < ?',
  session: 'm.session_id = ?',
} as const;

/** A message without a key is known by its record alone. */
const MESSAGE = `COALESCE(m.match_key, '#' || m.id)`;

export const sentSql = (scope: keyof typeof WITHIN): string =>
  `SELECT ${MESSAGE}, m.session_id, m.peer_kind, o.peer_name,
    m.occurred_at, m.delivered, o.session_id
  FROM agent_messages m
    LEFT JOIN agent_messages o ON o.match_key = m.match_key AND o.direction = 'received'
  WHERE ${WITHIN[scope]} AND m.direction = 'sent'`;

export const receivedSql = (scope: keyof typeof WITHIN): string =>
  `SELECT ${MESSAGE}, m.session_id, m.peer_kind, m.peer_name,
    COALESCE(o.occurred_at, m.occurred_at), o.delivered, o.session_id
  FROM agent_messages m
    LEFT JOIN agent_messages o ON o.match_key = m.match_key AND o.direction = 'sent'
  WHERE ${WITHIN[scope]} AND m.direction = 'received'`;

const NO_ROW = `NOT EXISTS (SELECT 1 FROM session_durations d WHERE d.session_id = s.id)`;

/** Every session read since migration 44 has a row of durations; an older one has none. */
const NOT_RECORDED_SQL = {
  period: `SELECT COUNT(*) FROM sessions s
    WHERE (julianday(s.last_activity_at) >= julianday(?)) IS NOT 0
      AND (julianday(s.started_at) < julianday(?)) IS NOT 0 AND ${NO_ROW}`,
  session: `SELECT COUNT(*) FROM sessions s WHERE s.id = ? AND ${NO_ROW}`,
} as const;

const compare = (a: string, b: string): number => (a === b ? 0 : a < b ? -1 : 1);

interface Pair {
  readonly session: PeerSessionRefDto;
  readonly peer: PeerSessionRefDto | null;
  readonly peerName: string | null;
  readonly sent: Set<string>;
  readonly received: Set<string>;
  readonly notDelivered: Set<string>;
  lastAt: string;
}

/** Orders pairs that are equal otherwise: an unknown peer first, then the ids and the name. */
const tieKey = ({ session, peer, peerName }: PeerSessionPairDto): string =>
  JSON.stringify([session.sessionId, peer?.sessionId ?? '', peerName ?? '']);

/** The scope's pairs of sessions, with at most `limit` of them listed. */
export function getPeerSessions(
  db: SqliteDatabase,
  scope: PeerSessionsScope,
  limit: number,
): Omit<PeerSessionsDto, 'coverage'> {
  let from: string | null = null;
  let until: string | null = null;
  let bounds: string[];
  if (scope.kind === 'period') {
    // The window of `all-throughput`: it ends with the whole minute of `untilMs`.
    const endMs = (Math.floor(scope.untilMs / MINUTE_MS) + 1) * MINUTE_MS;
    from = new Date(endMs - scope.hours * HOUR_MS).toISOString();
    until = new Date(endMs).toISOString();
    bounds = [from, until];
  } else {
    bounds = [scope.sessionId];
  }

  const labels = db.prepare(
    `SELECT id AS sessionId, project_slug AS project, title, custom_title AS customTitle
     FROM sessions WHERE id = ?`,
  );
  const refs = new Map<string, PeerSessionRefDto | null>();
  /** Null for a session that is not in the database. */
  const refOf = (id: string): PeerSessionRefDto | null => {
    let ref = refs.get(id);
    if (ref === undefined) {
      ref = (labels.get(id) as PeerSessionRefDto | undefined) ?? null;
      refs.set(id, ref);
    }
    return ref;
  };

  const messages = new Set<string>();
  const unplaced = { sent: new Set<string>(), received: new Set<string>() };
  const pairs = new Map<string, Pair>();

  const read = (sql: string, direction: 'sent' | 'received'): void => {
    const rows = db
      .prepare(sql)
      .raw()
      .iterate(...bounds);
    for (const row of rows as IterableIterator<EndRow>) {
      const [message, sessionId, peerKind, senderName, at, delivered, otherId] = row;
      if (otherId === sessionId) continue;
      // The send owns the period even when its session record is gone.
      if (scope.kind === 'period' && direction === 'received' && otherId !== null) continue;
      if (otherId === null && peerKind !== 'session') {
        if (peerKind === null || peerKind === 'name') unplaced[direction].add(message);
        continue;
      }
      const own = refOf(sessionId);
      const other = otherId === null ? null : refOf(otherId);
      // Lead with the known session, or the lower id when both are known.
      const turned =
        scope.kind === 'period' &&
        other !== null &&
        (own === null || other.sessionId < own.sessionId);
      const session = turned ? other : own;
      if (session === null) continue;
      const peer = turned ? own : other;
      const side = (direction === 'sent') === turned ? 'received' : 'sent';
      const name = peer === null && side === 'received' ? senderName : null;
      const key = JSON.stringify([session.sessionId, peer?.sessionId, name]);
      let pair = pairs.get(key);
      if (pair === undefined) {
        pair = {
          session,
          peer,
          peerName: name,
          sent: new Set(),
          received: new Set(),
          notDelivered: new Set(),
          lastAt: at,
        };
        pairs.set(key, pair);
      }
      messages.add(message);
      pair[side].add(message);
      if (delivered === 0) pair.notDelivered.add(message);
      if (at > pair.lastAt) pair.lastAt = at;
    }
  };
  read(sentSql(scope.kind), 'sent');
  read(receivedSql(scope.kind), 'received');

  return {
    sessionId: scope.kind === 'session' ? scope.sessionId : null,
    from,
    until,
    messages: messages.size,
    pairCount: pairs.size,
    pairs: [...pairs.values()]
      .map((pair): PeerSessionPairDto => ({
        ...pair,
        sent: pair.sent.size,
        received: pair.received.size,
        notDelivered: pair.notDelivered.size,
      }))
      .sort(
        (a, b) =>
          b.sent + b.received - (a.sent + a.received) ||
          compare(b.lastAt, a.lastAt) ||
          compare(tieKey(a), tieKey(b)),
      )
      .slice(0, limit),
    unplaced: { sent: unplaced.sent.size, received: unplaced.received.size },
    sessionsNotRecorded: db
      .prepare(NOT_RECORDED_SQL[scope.kind])
      .pluck()
      .get(...bounds) as number,
  };
}
