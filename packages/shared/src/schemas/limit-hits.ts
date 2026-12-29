/**
 * `GET /api/limits/hits` (LIM-3, 2026-12-29) - the usage limits that were
 * reached: when, which window, when it resets, and the state of extra usage.
 *
 * WHAT ONE HIT IS. A limit belongs to the account, so every request it refuses,
 * in any session, is the same hit: one distinct pair of window and reset time.
 * Counting refused requests instead would count parallel agents, not limits.
 *
 * WHAT IS NOT HERE. A refusal recorded without a reset time cannot be told
 * apart from another hit of the same window, so it is counted in
 * `withoutReset` and is in no hit. And a limit is only seen when it refuses a
 * request: a window that ran out while nothing was asked leaves no record.
 */
import { Type, type Static } from '@sinclair/typebox';
import { AgentTypeSchema, nullable } from './common';
import { CostCoverageSchema } from './cost';

/** Extra usage beyond the plan. A null field was not recorded; it is not a "no". */
export const LimitOverageSchema = Type.Object(
  {
    status: nullable(Type.String()),
    disabledReason: nullable(Type.String()),
    using: nullable(Type.Boolean()),
  },
  { additionalProperties: false },
);

export type LimitOverageDto = Static<typeof LimitOverageSchema>;

/** The agent whose request was refused first. */
export const LimitHitAgentSchema = Type.Object(
  {
    sessionId: Type.String(),
    agentId: Type.String(),
    /** The three label fields are null when the agent is not stored. */
    type: nullable(AgentTypeSchema),
    subagentType: nullable(Type.String()),
    description: nullable(Type.String()),
  },
  { additionalProperties: false },
);

export type LimitHitAgentDto = Static<typeof LimitHitAgentSchema>;

export const LimitHitSchema = Type.Object(
  {
    /** The window's name as Claude Code recorded it, or null when it named none. */
    window: nullable(Type.String()),
    resetsAt: Type.String(),
    /** The first and the last request this hit refused. */
    firstAt: Type.String(),
    lastAt: Type.String(),
    refusals: Type.Integer({ minimum: 1 }),
    sessions: Type.Integer({ minimum: 1 }),
    agents: Type.Integer({ minimum: 1 }),
    first: LimitHitAgentSchema,
    /** As the last refusal recorded it. */
    overage: LimitOverageSchema,
  },
  { additionalProperties: false },
);

export type LimitHitDto = Static<typeof LimitHitSchema>;

export const LimitHitsSchema = Type.Object(
  {
    /** All hits ever recorded; `hits` may hold fewer. */
    hitCount: Type.Integer({ minimum: 0 }),
    /** All refused requests, those without a reset time included. */
    refusalCount: Type.Integer({ minimum: 0 }),
    withoutReset: Type.Object(
      {
        refusals: Type.Integer({ minimum: 0 }),
        lastAt: nullable(Type.String()),
      },
      { additionalProperties: false },
    ),
    /** Most recently reached first, at most `limit`. */
    hits: Type.Array(LimitHitSchema),
    /** What ingest could not read; absent when the server has no ingest to ask. */
    coverage: Type.Optional(CostCoverageSchema),
  },
  { additionalProperties: false },
);

export type LimitHitsDto = Static<typeof LimitHitsSchema>;
