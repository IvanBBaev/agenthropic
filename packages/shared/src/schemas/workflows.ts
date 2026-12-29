/**
 * `GET /api/sessions/:id/workflows` - the workflow runs of one session: their
 * phases, the agents of each phase and what those agents used (DIM-4).
 *
 * WHAT IS NOT HERE. A run's own name, status and duration are not stored, so
 * no field pretends to them. The instants are those of the agents.
 *
 * THE TREE IS THE TRUTH. A run groups agents that the session tree already
 * holds; it places none of them. An agent the run's journal names may have no
 * transcript: it is listed with `inTree` false and nothing else about it.
 */
import { Type, type Static } from '@sinclair/typebox';
import { AgentTypeSchema, nullable } from './common';
import { CostTotalsSchema, CredentialKindSchema } from './cost';

/** One agent of a run. */
export const WorkflowAgentSchema = Type.Object(
  {
    agentId: Type.String(),
    /** Whether this session has the agent; false leaves the fields after `resultRecorded` null. */
    inTree: Type.Boolean(),
    /** The label the run gave the agent; null when none is stored. */
    label: nullable(Type.String()),
    /**
     * Whether the journal holds a result of the agent. False is not a failure;
     * null means that the journal does not name the agent.
     */
    resultRecorded: nullable(Type.Boolean()),
    agentType: nullable(AgentTypeSchema),
    subagentType: nullable(Type.String()),
    agentDescription: nullable(Type.String()),
    firstSeenAt: nullable(Type.String()),
    lastSeenAt: nullable(Type.String()),
  },
  { additionalProperties: false },
);

export type WorkflowAgentDto = Static<typeof WorkflowAgentSchema>;

/** The agents of a run that share a phase. */
export const WorkflowPhaseSchema = Type.Object(
  {
    /** The phase's name; null holds the agents with no phase stored. */
    phase: nullable(Type.String()),
    /** What the ledger holds for these agents in this session. */
    usage: CostTotalsSchema,
    /** In the run's order; an agent with no stored position comes last. */
    agents: Type.Array(WorkflowAgentSchema),
  },
  { additionalProperties: false },
);

export type WorkflowPhaseDto = Static<typeof WorkflowPhaseSchema>;

/** One workflow run. */
export const WorkflowRunSchema = Type.Object(
  {
    runId: Type.String(),
    /**
     * Whether the run's journal was found. Without it only the files of the
     * agents are known, so no phase, label or result can be.
     */
    journalRecorded: Type.Boolean(),
    /** In the order of their first agent; the agents with no phase come last. */
    phases: Type.Array(WorkflowPhaseSchema),
  },
  { additionalProperties: false },
);

export type WorkflowRunDto = Static<typeof WorkflowRunSchema>;

export const SessionWorkflowsResponseSchema = Type.Object(
  {
    sessionId: Type.String(),
    /** How the session was paid for: the basis of every phase's dollars. */
    credentialKind: CredentialKindSchema,
    /** By the first activity of their agents; empty for a session with no run. */
    runs: Type.Array(WorkflowRunSchema),
    coverage: Type.Object(
      {
        /**
         * Whether ingest's LATEST read of this session failed, so this is from
         * an earlier good read and may be behind the transcript. Omitted when
         * the server has no ingest seam to ask.
         */
        latestIngestFailed: Type.Optional(Type.Boolean()),
      },
      { additionalProperties: false },
    ),
  },
  { additionalProperties: false },
);

export type SessionWorkflowsDto = Static<typeof SessionWorkflowsResponseSchema>;
