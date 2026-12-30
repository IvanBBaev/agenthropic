/**
 * WP-U3 - session DTOs: the recent-first list, the per-session detail, and
 * the session-scoped subagent tree (served from persisted rows - the tree is
 * a data fact, never a UI reconstruction).
 */
import { Type, type Static } from '@sinclair/typebox';
import { nullable, StatusSourceSchema } from './common';
import { OrchestrationEdgeDtoSchema, SessionTreeAgentSchema } from './graph';
import { CredentialKindSchema, ModelCostSchema, SessionHonestyFields } from './cost';
import { OpenToolCallSchema } from './open-calls';
import { PromptCacheSchema } from './prompt-cache';

/**
 * Per-status agent counts. `unknown` is a first-class bucket: the status
 * board's ATTENTION band depends on it being visible in every rollup.
 */
export const SessionStatusCountsSchema = Type.Object(
  {
    working: Type.Integer({ minimum: 0 }),
    waiting: Type.Integer({ minimum: 0 }),
    completed: Type.Integer({ minimum: 0 }),
    error: Type.Integer({ minimum: 0 }),
    unknown: Type.Integer({ minimum: 0 }),
  },
  { additionalProperties: false },
);

export type SessionStatusCountsDto = Static<typeof SessionStatusCountsSchema>;

/**
 * Per-cause counts of the session's agents whose `outcome_cause` is set
 * (D9, WP-U13 UI half). One bucket per `AgentOutcomeCauseSchema` member, all
 * six always present; agents with a NULL cause are in none of them, because
 * NULL means no outcome was observed, not that the agent succeeded. The
 * buckets do not sum to `agentCount`, and are not meant to.
 */
export const SessionOutcomeCauseCountsSchema = Type.Object(
  {
    concurrency_limit: Type.Integer({ minimum: 0 }),
    user_interrupt: Type.Integer({ minimum: 0 }),
    permission_failed: Type.Integer({ minimum: 0 }),
    dispatch_unavailable: Type.Integer({ minimum: 0 }),
    terminated_early: Type.Integer({ minimum: 0 }),
    unclassified: Type.Integer({ minimum: 0 }),
  },
  { additionalProperties: false },
);

export type SessionOutcomeCauseCountsDto = Static<typeof SessionOutcomeCauseCountsSchema>;

/**
 * A session's title: the one Claude Code generated and wrote into the main
 * transcript (`ai-title`), stored masked, on one line and capped at 120 code
 * points. `null` means none was recorded - an older transcript, a session only
 * a hook has reported so far, or a row not re-read since the column was added.
 * It is a NAME for the reader, never an identity: two sessions can share one,
 * so every consumer still keys on the session id.
 */
export const SessionTitleSchema = nullable(Type.String());

/**
 * The last title the person gave the session in Claude Code, stored under the
 * same rule as the generated one, or null when they gave none. `title` stays
 * the generated title. A reader of either shows this one first and the
 * generated one when it is null.
 */
export const SessionCustomTitleSchema = nullable(Type.String());

/**
 * The last agent name recorded for the session, or null. It says which named
 * agent the session ran as. It is shown beside a session's name and is never
 * the name itself.
 */
export const SessionAgentNameSchema = nullable(Type.String());

export const SessionSummarySchema = Type.Object(
  {
    id: Type.String(),
    title: SessionTitleSchema,
    customTitle: SessionCustomTitleSchema,
    agentName: SessionAgentNameSchema,
    projectSlug: nullable(Type.String()),
    status: nullable(Type.String()),
    /** The evidence `status` rests on and its instant - see `AgentNodeSchema`. */
    statusSource: nullable(StatusSourceSchema),
    statusAt: nullable(Type.String()),
    startedAt: nullable(Type.String()),
    lastActivityAt: nullable(Type.String()),
    agentCount: Type.Integer({ minimum: 0 }),
    totalTokens: Type.Integer({ minimum: 0 }),
    totalCostUsd: Type.Number({ minimum: 0 }),
    /** How the session was paid for, which is what its dollars are read by. */
    credentialKind: CredentialKindSchema,
    unpricedTokens: Type.Integer({ minimum: 0 }),
    statusCounts: SessionStatusCountsSchema,
    outcomeCauseCounts: SessionOutcomeCauseCountsSchema,
    ...SessionHonestyFields,
  },
  { additionalProperties: false },
);

export type SessionSummaryDto = Static<typeof SessionSummarySchema>;

/**
 * The orders `GET /api/sessions` can answer in (SES-1), largest first and
 * `recent` when the request names none. `waiting` (ST-3) puts the sessions with
 * an open question to the user first, the rest recent-first. A closed set: the
 * server maps each key to its own ordering, so no text from a request reaches
 * the SQL.
 */
export const SESSION_SORT_KEYS = ['recent', 'waiting', 'tokens', 'agents', 'duration'] as const;

export type SessionSort = (typeof SESSION_SORT_KEYS)[number];

/** `GET /api/sessions` response (recent-first by default, capped limit/offset). */
export const SessionListResponseSchema = Type.Object(
  {
    sessions: Type.Array(SessionSummarySchema),
    total: Type.Integer({ minimum: 0 }),
    limit: Type.Integer({ minimum: 1 }),
    offset: Type.Integer({ minimum: 0 }),
    /** What the working agents of the listed sessions are inside (ST-2). */
    openCalls: Type.Array(OpenToolCallSchema),
    /** When the prompt cache of each listed live session runs out (LAT-10). */
    promptCaches: Type.Array(PromptCacheSchema),
  },
  { additionalProperties: false },
);

export type SessionListDto = Static<typeof SessionListResponseSchema>;

/** `GET /api/sessions/:id` response: the summary plus per-model cost rollups. */
export const SessionDetailSchema = Type.Composite(
  [
    SessionSummarySchema,
    Type.Object({
      edgeCount: Type.Integer({ minimum: 0 }),
      models: Type.Array(ModelCostSchema),
    }),
  ],
  { additionalProperties: false },
);

export type SessionDetailDto = Static<typeof SessionDetailSchema>;

/**
 * `GET /api/sessions/:id/tree` response. `unattributed` carries token usage
 * whose `agent_id` is null or points at no materialized agent row - shown,
 * never dropped. Main-agent turns are NOT here: ingest writes them onto the
 * main node (agent id === session id).
 */
export const SessionTreeResponseSchema = Type.Object(
  {
    sessionId: Type.String(),
    /** How the session was paid for: the basis of every dollar in this tree. */
    credentialKind: CredentialKindSchema,
    /** The session's own first and last recorded instants, as on the summary. */
    startedAt: nullable(Type.String()),
    lastActivityAt: nullable(Type.String()),
    agents: Type.Array(SessionTreeAgentSchema),
    edges: Type.Array(OrchestrationEdgeDtoSchema),
    agentCount: Type.Integer({ minimum: 0 }),
    edgeCount: Type.Integer({ minimum: 0 }),
    /** What each working agent of this tree is inside (ST-2). */
    openCalls: Type.Array(OpenToolCallSchema),
    unattributed: Type.Object(
      {
        totalTokens: Type.Integer({ minimum: 0 }),
        costUsd: Type.Number({ minimum: 0 }),
        unpricedTokens: Type.Integer({ minimum: 0 }),
      },
      { additionalProperties: false },
    ),
    ...SessionHonestyFields,
  },
  { additionalProperties: false },
);

export type SessionTreeDto = Static<typeof SessionTreeResponseSchema>;
