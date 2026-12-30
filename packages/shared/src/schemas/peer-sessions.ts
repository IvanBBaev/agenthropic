/**
 * `GET /api/peers` (LAT-6, 2026-12-31) - which sessions sent messages to each
 * other, in one period or for one session.
 *
 * WHAT IS COUNTED. A message has two ends, a send and an arrival. They are one
 * message when both carry the same key, and only then: a name or an instant is
 * never evidence. A message counts at the instant of its send, or of its arrival
 * when no send is stored. Messages between agents of one session are not here,
 * and a message is never an edge of the agent tree.
 *
 * AN UNKNOWN PEER. `peer` is null when Claude Code recorded that the other end is
 * a session, but that session is not in the database. Its messages are counted.
 * One entry can stand for several sessions, since only a name could tell them apart.
 *
 * WHAT IT CANNOT SAY. A message with one stored end and no record of what the
 * other end was is in `unplaced`: it may have gone to an agent of its own session.
 */
import { Type, type Static } from '@sinclair/typebox';
import { nullable } from './common';
import { CostCoverageSchema } from './cost';

const count = Type.Integer({ minimum: 0 });

/** A stored session, with what its label is made of. */
export const PeerSessionRefSchema = Type.Object(
  {
    sessionId: Type.String(),
    project: nullable(Type.String()),
    title: nullable(Type.String()),
    customTitle: nullable(Type.String()),
  },
  { additionalProperties: false },
);

export type PeerSessionRefDto = Static<typeof PeerSessionRefSchema>;

export const PeerSessionPairSchema = Type.Object(
  {
    /** The session asked for; in a period, the lower id of the two known ones. */
    session: PeerSessionRefSchema,
    /** Null for a session that is not in the database. */
    peer: nullable(PeerSessionRefSchema),
    /** What an unknown sender called itself; null when no name was recorded. */
    peerName: nullable(Type.String()),
    /** Messages from `session` to the peer, and the other way. */
    sent: count,
    received: count,
    /** Those of `sent` and `received` whose send was answered with a failure. */
    notDelivered: count,
    lastAt: Type.String(),
  },
  { additionalProperties: false },
);

export type PeerSessionPairDto = Static<typeof PeerSessionPairSchema>;

export const PeerSessionsSchema = Type.Object(
  {
    /** The session that was read whole; null for a period. */
    sessionId: nullable(Type.String()),
    /** The period, `from` included and `until` not; both null for a session. */
    from: nullable(Type.String()),
    until: nullable(Type.String()),
    /** Messages between sessions, each counted once. */
    messages: count,
    /** How many pairs there are, listed or not. */
    pairCount: count,
    /** Most messages first. */
    pairs: Type.Array(PeerSessionPairSchema),
    unplaced: Type.Object({ sent: count, received: count }, { additionalProperties: false }),
    /**
     * Sessions of the scope read before messages were recorded: theirs are not
     * known, which is not the same as none.
     */
    sessionsNotRecorded: count,
    /** Sessions left out of the figures; absent when the server cannot say. */
    coverage: Type.Optional(CostCoverageSchema),
  },
  { additionalProperties: false },
);

export type PeerSessionsDto = Static<typeof PeerSessionsSchema>;
