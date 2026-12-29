/**
 * `GET /api/compactions` (LIM-5, 2026-12-29) - how often conversations were
 * compacted, what that dropped and how long it took, per session and per agent.
 *
 * WHAT IS COUNTED. Each compaction Claude Code recorded in a transcript, with
 * the token counts and the duration it wrote there. Dropped tokens are the
 * count before minus the count after. A compaction that recorded no counts, or
 * no duration, is still counted as a compaction; `dropped.compactions` and
 * `duration.compactions` say how many stand behind each sum.
 *
 * WHAT "THRASHING" IS. An agent whose context filled up again within
 * `rule.requests` requests of a compaction, `rule.inARow` times in a row. Such
 * an agent spends its tokens on summaries of what it has just read. The mark
 * belongs to the agent; a session carries the number of its agents that have it.
 */
import { Type, type Static } from '@sinclair/typebox';
import { AgentTypeSchema, nullable } from './common';
import { CostCoverageSchema } from './cost';

/** Tokens dropped by the `compactions` that recorded both counts. */
export const CompactionDroppedSchema = Type.Object(
  {
    /** Below zero only when a summary came out larger than what it replaced. */
    tokens: Type.Integer(),
    compactions: Type.Integer({ minimum: 0 }),
  },
  { additionalProperties: false },
);

export type CompactionDroppedDto = Static<typeof CompactionDroppedSchema>;

/** Time spent by the `compactions` that recorded a duration. */
export const CompactionDurationSchema = Type.Object(
  {
    ms: Type.Integer({ minimum: 0 }),
    compactions: Type.Integer({ minimum: 0 }),
  },
  { additionalProperties: false },
);

export type CompactionDurationDto = Static<typeof CompactionDurationSchema>;

export const CompactionSessionSchema = Type.Object(
  {
    sessionId: Type.String(),
    compactions: Type.Integer({ minimum: 1 }),
    /** Agents of the session that were compacted, the main one included. */
    agents: Type.Integer({ minimum: 1 }),
    thrashingAgents: Type.Integer({ minimum: 0 }),
    lastAt: Type.String(),
    dropped: CompactionDroppedSchema,
    duration: CompactionDurationSchema,
  },
  { additionalProperties: false },
);

export type CompactionSessionDto = Static<typeof CompactionSessionSchema>;

export const CompactionAgentSchema = Type.Object(
  {
    sessionId: Type.String(),
    agentId: Type.String(),
    /** The three label fields are null when the agent is not stored. */
    type: nullable(AgentTypeSchema),
    subagentType: nullable(Type.String()),
    description: nullable(Type.String()),
    compactions: Type.Integer({ minimum: 1 }),
    thrashing: Type.Boolean(),
    dropped: CompactionDroppedSchema,
    duration: CompactionDurationSchema,
    /** Its most recent compaction in the scope; null is "not recorded". */
    latest: Type.Object(
      {
        at: Type.String(),
        /** What started it, in Claude Code's own word. */
        trigger: nullable(Type.String()),
        tokensBefore: nullable(Type.Integer({ minimum: 0 })),
        tokensAfter: nullable(Type.Integer({ minimum: 0 })),
        durationMs: nullable(Type.Integer({ minimum: 0 })),
      },
      { additionalProperties: false },
    ),
  },
  { additionalProperties: false },
);

export type CompactionAgentDto = Static<typeof CompactionAgentSchema>;

export const CompactionsSchema = Type.Object(
  {
    /** Null: every session, inside `from`..`until`. */
    sessionId: nullable(Type.String()),
    /** The period (start inclusive, end exclusive); null for one session, which is read whole. */
    from: nullable(Type.String()),
    until: nullable(Type.String()),
    /** Everything in the scope; the two lists may hold fewer. */
    compactionCount: Type.Integer({ minimum: 0 }),
    sessionCount: Type.Integer({ minimum: 0 }),
    agentCount: Type.Integer({ minimum: 0 }),
    thrashingAgentCount: Type.Integer({ minimum: 0 }),
    dropped: CompactionDroppedSchema,
    duration: CompactionDurationSchema,
    /** What `thrashing` means, in numbers. */
    rule: Type.Object(
      {
        requests: Type.Integer({ minimum: 1 }),
        inARow: Type.Integer({ minimum: 1 }),
      },
      { additionalProperties: false },
    ),
    /** Those with a thrashing agent first, then the most recently compacted; at most `limit`. */
    sessions: Type.Array(CompactionSessionSchema),
    /** The thrashing ones first, then the most recently compacted; at most `limit`. */
    agents: Type.Array(CompactionAgentSchema),
    /** What ingest could not read; absent when the server has no ingest to ask. */
    coverage: Type.Optional(CostCoverageSchema),
  },
  { additionalProperties: false },
);

export type CompactionsDto = Static<typeof CompactionsSchema>;
