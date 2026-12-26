/**
 * WP-U3/WP-U4 - the graph DTOs shared by the session tree and the global DAG:
 * agent nodes (with ground-truth token/cost rollups) and persisted
 * orchestration edges.
 *
 * Honesty rules encoded here:
 * - `source` is the edge's persisted provenance (one of the five
 *   `OrchestrationEdgeSource` values, `legacy_explore` included) served
 *   verbatim - inferred edges must stay distinguishable.
 * - `costUsd` is always tokens x dated price over PRICED rows only; tokens
 *   that could not be priced are surfaced in `unpricedTokens`, never silently
 *   folded into a dollar figure.
 * - `outcomeCause` is served as the six-valued enum it is persisted as, never
 *   collapsed to a boolean: 19 of the 33 observed causes are
 *   `concurrency_limit`, a scheduling fact with no failed agent in it, and
 *   only 2 are `terminated_early`. Flattening would invent 33 failures.
 * - `models` is what the usage rows say ran, never what a spawn asked for.
 */
import { Type, type Static } from '@sinclair/typebox';
import {
  AgentEndedAsSchema,
  AgentOutcomeCauseSchema,
  AgentStatusSchema,
  AgentTypeSchema,
  OrchestrationEdgeSourceSchema,
  StatusSourceSchema,
  nullable,
} from './common';

/** One agent as a queryable node (agents table row + usage rollup). */
export const AgentNodeSchema = Type.Object(
  {
    id: Type.String(),
    sessionId: Type.String(),
    type: nullable(AgentTypeSchema),
    subagentType: nullable(Type.String()),
    /**
     * The short label the spawner gave this subagent (the `Agent` call's
     * `description`), read from the agent's sidecar file and stored masked,
     * on one line, at most 120 characters. NULL for the main agent, for a
     * spawn whose sidecar carries none, and for a row not re-read since the
     * column was added. It is a name, not a record of the prompt.
     */
    description: nullable(Type.String()),
    /**
     * The models this agent's OWN usage rows name, in its own session - most
     * tokens first, ties by name; a model that used no tokens is not listed.
     * Ground truth from the usage ledger, like every token count here: it is
     * never the alias the spawner requested (`opus`, `inherit`), which is not
     * what ran. Empty when no usage is attributed to the node, which says
     * nothing about the model the agent would have run on.
     */
    models: Type.Array(Type.String()),
    status: nullable(AgentStatusSchema),
    /**
     * The evidence `status` rests on, and the instant that evidence is about.
     * NULL source: the row was not written since the column was added, so
     * nothing is known. A source with a NULL instant had no readable time.
     */
    statusSource: nullable(StatusSourceSchema),
    statusAt: nullable(Type.String()),
    /** How the run ended; NULL while no ending is recorded. */
    endedAs: nullable(AgentEndedAsSchema),
    /**
     * Why the run ended, when a parent-side outcome was observed. NULL means
     * "no outcome was observed" - which is the honest reading for the vast
     * majority of agents, and is NOT a claim that the agent succeeded.
     */
    outcomeCause: nullable(AgentOutcomeCauseSchema),
    /** Self-referential parent - the subagent tree as a data fact. */
    parentAgentId: nullable(Type.String()),
    firstSeenAt: nullable(Type.String()),
    lastSeenAt: nullable(Type.String()),
    totalTokens: Type.Integer({ minimum: 0 }),
    costUsd: Type.Number({ minimum: 0 }),
    unpricedTokens: Type.Integer({ minimum: 0 }),
  },
  { additionalProperties: false },
);

export type AgentNodeDto = Static<typeof AgentNodeSchema>;

/** One persisted orchestration edge, served exactly as stored. */
export const OrchestrationEdgeDtoSchema = Type.Object(
  {
    id: Type.Integer(),
    sessionId: Type.String(),
    parentAgentId: Type.String(),
    childAgentId: Type.String(),
    source: OrchestrationEdgeSourceSchema,
    instance: Type.String(),
    hostId: Type.String(),
    createdAt: nullable(Type.String()),
  },
  { additionalProperties: false },
);

export type OrchestrationEdgeDto = Static<typeof OrchestrationEdgeDtoSchema>;
