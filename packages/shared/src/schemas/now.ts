/**
 * `GET /api/now` (CLI-3, 2026-12-29) - the state of this moment in one cheap
 * answer, for a hook or a status line that asks every few seconds: what is
 * active, the usage of today, the last limit reached and, when a session is
 * named, that session's context.
 *
 * WHAT IS NOT HERE. A session that is not stored is not an error: a session
 * that has just started is not ingested yet, and its status line still wants
 * the other figures. `session.stored` says so. Usage recorded without a time
 * belongs to no day and is not in `today`; `/api/cost/summary` reports it.
 */
import { Type, type Static } from '@sinclair/typebox';
import { AgentStatusSchema, nullable } from './common';
import { ContextRequestSchema } from './context';
import { CostCoverageSchema } from './cost';
import { LimitHitSchema } from './limit-hits';

/** How many rows are active, by their own stored status. */
export const NowActivitySchema = Type.Object(
  {
    working: Type.Integer({ minimum: 0 }),
    waiting: Type.Integer({ minimum: 0 }),
  },
  { additionalProperties: false },
);

export type NowActivityDto = Static<typeof NowActivitySchema>;

export const NowTodaySchema = Type.Object(
  {
    /** The current UTC day, `YYYY-MM-DD`. */
    day: Type.String(),
    tokens: Type.Integer({ minimum: 0 }),
    /** Of the priced tokens only: a lower bound when `unpricedTokens` is not 0. */
    costUsd: Type.Number({ minimum: 0 }),
    /**
     * The label of `costUsd`, in the words of `BASIS_LABEL`; empty when there is
     * no usage today. Served as text so that a hook, which imports nothing, does
     * not need the rule.
     */
    costBasis: Type.String(),
    unpricedTokens: Type.Integer({ minimum: 0 }),
    /** Sessions with usage today. */
    sessions: Type.Integer({ minimum: 0 }),
  },
  { additionalProperties: false },
);

export type NowTodayDto = Static<typeof NowTodaySchema>;

export const NowSessionSchema = Type.Object(
  {
    sessionId: Type.String(),
    /** False for a session the server has not stored; the rest is null then. */
    stored: Type.Boolean(),
    status: nullable(AgentStatusSchema),
    /** The latest request of the session's main agent; null before the first. */
    context: nullable(ContextRequestSchema),
  },
  { additionalProperties: false },
);

export type NowSessionDto = Static<typeof NowSessionSchema>;

export const NowSchema = Type.Object(
  {
    at: Type.String(),
    sessions: NowActivitySchema,
    /** Every agent, the main agent of each session included. */
    agents: NowActivitySchema,
    /** The agents above that are not a main agent. */
    subagents: NowActivitySchema,
    today: NowTodaySchema,
    limits: Type.Object(
      {
        lastHit: nullable(LimitHitSchema),
        /** The last refusal without a reset time, which is in no hit. */
        lastWithoutResetAt: nullable(Type.String()),
      },
      { additionalProperties: false },
    ),
    /** Null when the request named no session. */
    session: nullable(NowSessionSchema),
    /** What ingest could not read; absent when the server has no ingest to ask. */
    coverage: Type.Optional(CostCoverageSchema),
  },
  { additionalProperties: false },
);

export type NowDto = Static<typeof NowSchema>;
