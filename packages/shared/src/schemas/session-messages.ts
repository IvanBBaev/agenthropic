/**
 * `GET /api/sessions/:id/messages` - who messaged whom in one session (LAT-4).
 *
 * NOT THE AGENT TREE. A pair here is two agents that one message or more passed
 * between. It says nothing about which agent started which: that is
 * `parentAgentId` of `/api/sessions/:id/tree`, which no message changes.
 *
 * COUNTED ONCE, WHERE IT WAS SENT. A message can be recorded by its sender and
 * again by its recipient, so the pairs count sends only; what arrived without a
 * send in this session is counted apart in `coverage.arrivals`.
 *
 * WHAT IS NOT HERE. No message text and no address: neither is stored.
 */
import { Type, type Static } from '@sinclair/typebox';
import { AgentTypeSchema, nullable } from './common';
import { SessionPartialSchema } from './cost';

/** The sending agent. The labels are null when the session has no such agent stored. */
export const MessageSenderSchema = Type.Object(
  {
    /** The session id for the main agent. */
    agentId: Type.String(),
    agentType: nullable(AgentTypeSchema),
    subagentType: nullable(Type.String()),
    agentDescription: nullable(Type.String()),
  },
  { additionalProperties: false },
);

export type MessageSenderDto = Static<typeof MessageSenderSchema>;

/** Whom the sender addressed, as far as the record tells. */
export const MessageRecipientSchema = Type.Object(
  {
    /**
     * `agent`: its id is known. `name`: only a name was recorded. `session`:
     * another session, which has no name here on purpose. `parent`: the
     * sender's parent, which is not stored. Null: the recipient was not recorded.
     */
    kind: nullable(
      Type.Union([
        Type.Literal('agent'),
        Type.Literal('name'),
        Type.Literal('session'),
        Type.Literal('parent'),
      ]),
    ),
    /** Set for kind `agent` only. An id with null labels names no stored agent. */
    agentId: nullable(Type.String()),
    agentType: nullable(AgentTypeSchema),
    subagentType: nullable(Type.String()),
    agentDescription: nullable(Type.String()),
    /** Every name the sender used for this recipient, sorted. */
    names: Type.Array(Type.String()),
  },
  { additionalProperties: false },
);

export type MessageRecipientDto = Static<typeof MessageRecipientSchema>;

/** Every message one agent sent to one recipient. */
export const MessagePairSchema = Type.Object(
  {
    sender: MessageSenderSchema,
    recipient: MessageRecipientSchema,
    messages: Type.Integer({ minimum: 1 }),
    /** How many of `messages` handed a result back to the parent. */
    handbacks: Type.Integer({ minimum: 0 }),
    /** What the tool result said. The rest of `messages` has no such statement. */
    delivered: Type.Integer({ minimum: 0 }),
    notDelivered: Type.Integer({ minimum: 0 }),
    firstAt: Type.String(),
    lastAt: Type.String(),
  },
  { additionalProperties: false },
);

export type MessagePairDto = Static<typeof MessagePairSchema>;

/** `GET /api/sessions/:id/messages` response. */
export const SessionMessagesResponseSchema = Type.Object(
  {
    sessionId: Type.String(),
    /**
     * Whether the session was read by a version that records messages. When
     * false, no pair means "not recorded", not "none".
     */
    recorded: Type.Boolean(),
    /** Most messages first; the first ones when `coverage.pairs` is larger. */
    pairs: Type.Array(MessagePairSchema),
    coverage: Type.Object(
      {
        /** Why the session was read only in part; null when it was read whole. */
        partial: nullable(SessionPartialSchema),
        /** Every pair, listed or not. */
        pairs: Type.Integer({ minimum: 0 }),
        /** Every message sent by any agent of the session, listed or not. */
        messages: Type.Integer({ minimum: 0 }),
        /** The messages that agents of this session received; never added to `messages`. */
        arrivals: Type.Object(
          {
            /** The send is in this session too, so it is counted in a pair. */
            matched: Type.Integer({ minimum: 0 }),
            /** It names a send that this session does not have. */
            unmatched: Type.Integer({ minimum: 0 }),
            /** It names no send, so it may be the other end of a counted one. */
            unkeyed: Type.Integer({ minimum: 0 }),
          },
          { additionalProperties: false },
        ),
        /**
         * Whether ingest's latest read of this session failed, so the pairs are
         * from an earlier good read. Omitted when the server cannot tell.
         */
        latestIngestFailed: Type.Optional(Type.Boolean()),
      },
      { additionalProperties: false },
    ),
  },
  { additionalProperties: false },
);

export type SessionMessagesDto = Static<typeof SessionMessagesResponseSchema>;
