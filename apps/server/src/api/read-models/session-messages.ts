/**
 * Who messaged whom in one session (LAT-4): `GET /api/sessions/:id/messages`
 * over `agent_messages`.
 *
 * A pair is counted from `sent` rows only, because the same message can have a
 * `received` row as well. `agents` is joined for labels and to find a sender's
 * parent; nothing is written, and an id that names no stored agent is served as
 * it was recorded.
 *
 * Read-only, uncached: every statement reads one session through an index.
 */
import type { AgentType, MessageRecipientDto, SessionMessagesDto } from '@agenthropic/shared';
import type { SqliteDatabase } from '../../db/connection';
import { MAX_SESSION_MESSAGE_PAIRS } from '../../limits';
import { toHonesty } from './sessions';

interface PairRow {
  readonly senderId: string;
  readonly senderType: AgentType | null;
  readonly senderSubagentType: string | null;
  readonly senderDescription: string | null;
  readonly kind: MessageRecipientDto['kind'];
  readonly recipientId: string | null;
  readonly recipientType: AgentType | null;
  readonly recipientSubagentType: string | null;
  readonly recipientDescription: string | null;
  /** A JSON array of the distinct names. */
  readonly names: string;
  readonly messages: number;
  readonly handbacks: number;
  readonly delivered: number;
  readonly notDelivered: number;
  readonly firstAt: string;
  readonly lastAt: string;
  readonly totalPairs: number;
  readonly totalMessages: number;
}

/**
 * The message pairs of the session, or undefined when no session row exists
 * (the route turns that into its 404 / 409).
 */
export function getSessionMessages(
  db: SqliteDatabase,
  sessionId: string,
  maxPairs: number = MAX_SESSION_MESSAGE_PAIRS,
):
  | (Omit<SessionMessagesDto, 'coverage'> & {
      readonly coverage: Omit<SessionMessagesDto['coverage'], 'latestIngestFailed'>;
    })
  | undefined {
  // Every session read since migration 44 has a `session_durations` row, even
  // one with no figure in it. Without it the session's messages were never read.
  const session = db
    .prepare(
      `SELECT partial_reason, partial_skipped_bytes,
              EXISTS (SELECT 1 FROM session_durations WHERE session_id = sessions.id) AS recorded
         FROM sessions WHERE id = ?`,
    )
    .get(sessionId) as
    | {
        readonly partial_reason: string | null;
        readonly partial_skipped_bytes: number | null;
        readonly recorded: 0 | 1;
      }
    | undefined;
  if (session === undefined) return undefined;

  // A recipient with an id is one recipient under every name it was sent to; one
  // without an id is only as distinct as its name. The totals ride on every row.
  const rows = db
    .prepare(
      `WITH sent AS (
         SELECT m.agent_id AS senderId, m.peer_kind AS peerKind, m.peer_name AS name,
                m.kind, m.delivered, m.occurred_at AS occurredAt,
                CASE m.peer_kind
                  WHEN 'main' THEN m.session_id
                  WHEN 'parent' THEN COALESCE(m.peer_agent_id, s.parent_agent_id)
                  WHEN 'session' THEN NULL
                  ELSE m.peer_agent_id
                END AS recipientId
           FROM agent_messages m
           LEFT JOIN agents s ON s.id = m.agent_id AND s.session_id = m.session_id
          WHERE m.session_id = @sessionId AND m.direction = 'sent'
       ),
       pairs AS (
         SELECT senderId, recipientId,
                CASE WHEN recipientId IS NOT NULL THEN 'agent'
                     WHEN peerKind = 'agent' THEN NULL
                     ELSE peerKind END AS recipientKind,
                json_group_array(DISTINCT name) FILTER (WHERE name IS NOT NULL) AS names,
                COUNT(*) AS messages,
                SUM(kind = 'handback') AS handbacks,
                COUNT(*) FILTER (WHERE delivered = 1) AS delivered,
                COUNT(*) FILTER (WHERE delivered = 0) AS notDelivered,
                MIN(occurredAt) AS firstAt,
                MAX(occurredAt) AS lastAt
           FROM sent
          GROUP BY senderId, recipientId, recipientKind,
                   CASE WHEN recipientId IS NULL THEN name END
       )
       SELECT p.senderId, a.type AS senderType, a.subagent_type AS senderSubagentType,
              a.description AS senderDescription,
              p.recipientKind AS kind, p.recipientId, b.type AS recipientType,
              b.subagent_type AS recipientSubagentType, b.description AS recipientDescription,
              p.names, p.messages, p.handbacks, p.delivered, p.notDelivered,
              p.firstAt, p.lastAt,
              COUNT(*) OVER () AS totalPairs, SUM(p.messages) OVER () AS totalMessages
         FROM pairs p
         LEFT JOIN agents a ON a.id = p.senderId AND a.session_id = @sessionId
         LEFT JOIN agents b ON b.id = p.recipientId AND b.session_id = @sessionId
        ORDER BY p.messages DESC, p.lastAt DESC, p.senderId, p.recipientId, kind, p.names
        LIMIT @maxPairs`,
    )
    .all({ sessionId, maxPairs }) as PairRow[];

  const arrivals = db
    .prepare(
      `SELECT COUNT(*) FILTER (WHERE match_key IS NULL) AS unkeyed,
              COUNT(*) FILTER (WHERE match_key IS NOT NULL AND here) AS matched,
              COUNT(*) FILTER (WHERE match_key IS NOT NULL AND NOT here) AS unmatched
         FROM (SELECT r.match_key,
                      EXISTS (SELECT 1 FROM agent_messages s
                               WHERE s.match_key = r.match_key
                                 AND s.session_id = r.session_id
                                 AND s.direction = 'sent') AS here
                 FROM agent_messages r
                WHERE r.session_id = ? AND r.direction = 'received')`,
    )
    .get(sessionId) as SessionMessagesDto['coverage']['arrivals'];

  return {
    sessionId,
    recorded: session.recorded === 1,
    pairs: rows.map((row) => ({
      sender: {
        agentId: row.senderId,
        agentType: row.senderType,
        subagentType: row.senderSubagentType,
        agentDescription: row.senderDescription,
      },
      recipient: {
        kind: row.kind,
        agentId: row.recipientId,
        agentType: row.recipientType,
        subagentType: row.recipientSubagentType,
        agentDescription: row.recipientDescription,
        names: (JSON.parse(row.names) as string[]).sort(),
      },
      messages: row.messages,
      handbacks: row.handbacks,
      delivered: row.delivered,
      notDelivered: row.notDelivered,
      firstAt: row.firstAt,
      lastAt: row.lastAt,
    })),
    coverage: {
      partial: toHonesty(session.partial_reason, session.partial_skipped_bytes, 0).partial,
      pairs: rows[0]?.totalPairs ?? 0,
      messages: rows[0]?.totalMessages ?? 0,
      arrivals,
    },
  };
}
