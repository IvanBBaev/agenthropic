/**
 * WP-U4 - the global cross-session DAG DTO (the moat view): persisted agent
 * nodes + orchestration edges across the whole database, with counts so the
 * client can cap its D3 render (NFR-PERF-01).
 */
import { Type, type Static } from '@sinclair/typebox';
import { AgentStatusSchema } from './common';
import { CredentialKindSchema } from './cost';
import { AgentNodeSchema, OrchestrationEdgeDtoSchema } from './graph';

/**
 * The ranges `GET /api/dag/global` accepts by name (DAG-2). `recent` is what a
 * request that names no range and no day gets; a request that names days gets
 * the third kind, `custom`, which has no name to ask for.
 */
export const DAG_RANGE_KEYS = ['recent', 'all'] as const;

export type DagRange = (typeof DAG_RANGE_KEYS)[number];

/**
 * How many agents and edges the scope of the request holds, and how many of
 * them the node cap let through. Every total is over the scope, not over the
 * whole store: `scope.recordedAgents` is the store's own figure.
 */
export const DagCountsSchema = Type.Object(
  {
    /** Sessions that hold an agent in the scope. */
    totalSessions: Type.Integer({ minimum: 0 }),
    totalAgents: Type.Integer({ minimum: 0 }),
    /**
     * Edges on an agent in the scope, without those of `edgesAcrossScope`. An
     * edge whose other end is not recorded at all is still counted here.
     */
    totalEdges: Type.Integer({ minimum: 0 }),
    /**
     * Edges that join an agent in the scope to a recorded agent outside it.
     * They are never returned: one of their ends is not in `nodes`.
     */
    edgesAcrossScope: Type.Integer({ minimum: 0 }),
    returnedAgents: Type.Integer({ minimum: 0 }),
    returnedEdges: Type.Integer({ minimum: 0 }),
    /** True when the node cap cut the response short - the client must say so. */
    truncated: Type.Boolean(),
  },
  { additionalProperties: false },
);

export type DagCountsDto = Static<typeof DagCountsSchema>;

/** A session the returned nodes belong to, with the titles it is recorded under. */
export const DagSessionSchema = Type.Object(
  {
    id: Type.String(),
    /** Null when the session has no recorded title, or no session row at all. */
    title: Type.Union([Type.String(), Type.Null()]),
    /** The title the person gave it, or null - see `SessionCustomTitleSchema`. */
    customTitle: Type.Union([Type.String(), Type.Null()]),
    /** The basis of its nodes' dollars; `not_recorded` when it has no row. */
    credentialKind: CredentialKindSchema,
  },
  { additionalProperties: false },
);

export type DagSessionDto = Static<typeof DagSessionSchema>;

/**
 * What the response was limited to (DAG-2), echoed so that a default is never
 * silent. A field is null when nothing limited the response by it.
 */
export const DagScopeSchema = Type.Object(
  {
    range: Type.Union([Type.Literal('recent'), Type.Literal('all'), Type.Literal('custom')]),
    /** First UTC day of the window, inclusive. */
    from: Type.Union([Type.String(), Type.Null()]),
    /** Last UTC day of the window, inclusive. */
    to: Type.Union([Type.String(), Type.Null()]),
    project: Type.Union([Type.String(), Type.Null()]),
    status: Type.Union([AgentStatusSchema, Type.Null()]),
    session: Type.Union([Type.String(), Type.Null()]),
    q: Type.Union([Type.String(), Type.Null()]),
    /** Every agent in the store, whatever the scope. */
    recordedAgents: Type.Integer({ minimum: 0 }),
  },
  { additionalProperties: false },
);

export type DagScopeDto = Static<typeof DagScopeSchema>;

/** `GET /api/dag/global` response. */
export const GlobalDagResponseSchema = Type.Object(
  {
    nodes: Type.Array(AgentNodeSchema),
    edges: Type.Array(OrchestrationEdgeDtoSchema),
    /**
     * One entry per distinct `sessionId` in `nodes`, in node order. A title is a
     * fact about the session, so it is served once here, not on every node.
     */
    sessions: Type.Array(DagSessionSchema),
    counts: DagCountsSchema,
    scope: DagScopeSchema,
  },
  { additionalProperties: false },
);

export type GlobalDagDto = Static<typeof GlobalDagResponseSchema>;
