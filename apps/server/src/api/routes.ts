/**
 * WP-U2/U3/U4 - the read API plugin. Registered by buildServer ONLY when a
 * database handle was provided, and always INSIDE the app scope whose global
 * onRequest hook auth-gates every /api/* route - this plugin never opens an
 * unauthenticated path.
 *
 * Conventions: TypeBox response schemas on every route, additionalProperties
 * false everywhere, the uniform { error } shape for every non-2xx, and capped
 * limit/offset pagination on anything unbounded. All SQL behind these routes
 * is read-only (queries.ts).
 */
import type { FastifyBaseLogger, FastifyError, FastifyPluginAsync } from 'fastify';
import { Type, type Static, type TypeBoxTypeProvider } from '@fastify/type-provider-typebox';
import {
  AggregateDelegationSavingsSchema,
  DEFAULT_TOP_AGENTS,
  MAX_TOP_AGENTS,
  DelegationLeakageSchema,
  UsageByDimensionSchema,
  USAGE_DIMENSIONS,
  type UsageDimension,
  TopAgentsSchema,
  ApiErrorReportSchema,
  ApiErrorSchema,
  ChangesResponseSchema,
  CostAnalysisSchema,
  CostReconciliationSchema,
  CostSummaryResponseSchema,
  DAG_RANGE_KEYS,
  DEFAULT_API_ERROR_RECENT_N,
  DEFAULT_COST_TOP_BRANCHES,
  DEFAULT_COST_TOP_N,
  DEFAULT_DAG_NODE_LIMIT,
  DEFAULT_PAGE_LIMIT,
  GlobalDagResponseSchema,
  MAX_API_ERROR_RECENT_N,
  MAX_COST_TOP_N,
  MAX_DAG_NODE_LIMIT,
  MAX_PAGE_LIMIT,
  MAX_PAGE_OFFSET,
  SESSION_SORT_KEYS,
  SessionDetailSchema,
  SessionEventsResponseSchema,
  SessionDurationsResponseSchema,
  SessionGitResponseSchema,
  SessionLineageResponseSchema,
  SessionPromptsResponseSchema,
  SessionListResponseSchema,
  SessionMessagesResponseSchema,
  SessionRejectedErrorSchema,
  SessionThroughputSchema,
  SessionTimelineResponseSchema,
  SessionWorkflowsResponseSchema,
  SessionToolsResponseSchema,
  SessionTreeResponseSchema,
  ContextSchema,
  LimitHitsSchema,
  CompactionsSchema,
  LimitWindowsSchema,
  NowSchema,
  HookDeliverySchema,
  HookHealthSchema,
  ToolLatencySchema,
  McpProblemsSchema,
  ToolDenialsSchema,
  PeerSessionsSchema,
  ThroughputSchema,
  type AgentStatus,
  type DagRange,
  type SessionRejectedErrorDto,
  type SessionSort,
} from '@agenthropic/shared';
import {
  PricingError,
  SubstrateError,
  computeCompactionAwareCost,
  computeDelegationSavings,
} from '@agenthropic/core';
import type { SqliteDatabase } from '../db/connection';
import { loadPricing } from '../db/pricing';
import { readSnapshot } from '../db/read-snapshot';
import type { SubstrateLookup, SubstrateProvider } from './substrate-provider';
import { rejectionResponse, type IngestRejection } from './ingest-rejections';
import { getCostReconciliation } from './cost-reconciliation';
import {
  DEFAULT_THROUGHPUT_WINDOW_HOURS,
  MAX_ID_LENGTH,
  MAX_THROUGHPUT_WINDOW_HOURS,
  DEFAULT_CONTEXT_ROWS,
  DEFAULT_CONTEXT_WINDOW_HOURS,
  DEFAULT_LIMIT_HIT_ROWS,
  DEFAULT_COMPACTION_ROWS,
  DEFAULT_COMPACTION_WINDOW_HOURS,
  MAX_COMPACTION_ROWS,
  MAX_COMPACTION_WINDOW_HOURS,
  DEFAULT_HOOK_HEALTH_ROWS,
  DEFAULT_HOOK_HEALTH_WINDOW_HOURS,
  MAX_HOOK_HEALTH_ROWS,
  MAX_HOOK_HEALTH_WINDOW_HOURS,
  DEFAULT_TOOL_LATENCY_ROWS,
  DEFAULT_TOOL_LATENCY_WINDOW_HOURS,
  MAX_TOOL_LATENCY_ROWS,
  MAX_TOOL_LATENCY_WINDOW_HOURS,
  DEFAULT_MCP_PROBLEMS_ROWS,
  DEFAULT_MCP_PROBLEMS_WINDOW_HOURS,
  DEFAULT_PEERS_ROWS,
  DEFAULT_PEERS_WINDOW_HOURS,
  MAX_MCP_PROBLEMS_ROWS,
  MAX_MCP_PROBLEMS_WINDOW_HOURS,
  DEFAULT_TOOL_DENIALS_ROWS,
  DEFAULT_TOOL_DENIALS_WINDOW_HOURS,
  MAX_TOOL_DENIALS_ROWS,
  MAX_TOOL_DENIALS_WINDOW_HOURS,
  MAX_PEERS_ROWS,
  MAX_PEERS_WINDOW_HOURS,
  MAX_CONTEXT_ROWS,
  MAX_CONTEXT_WINDOW_HOURS,
  MAX_LIMIT_HIT_ROWS,
  UTC_DAY_PATTERN,
} from '../limits';
import {
  ISO_INSTANT_PATTERN,
  type CostSummaryFilter,
  countSessions,
  getAggregateDelegationSavings,
  getApiErrorReport,
  getChanges,
  getCostSummary,
  getDelegationLeakage,
  getUsageByDimension,
  getTopAgents,
  getGlobalDag,
  getSessionCredentialKind,
  getSessionDetail,
  getSessionEvents,
  getSessionThroughput,
  getThroughput,
  getContext,
  getLimitHits,
  getCompactions,
  getLimitWindows,
  getNow,
  getHookDelivery,
  getHookHealth,
  getToolLatency,
  getMcpProblems,
  getToolDenials,
  getPeerSessions,
  sessionHasAgent,
  getSessionDurations,
  getSessionGit,
  getSessionLineage,
  getSessionPrompts,
  getSessionMessages,
  getSessionTimeline,
  getSessionWorkflows,
  getSessionTools,
  getSessionTree,
  isUtcDay,
  listOpenToolCalls,
  listPromptCaches,
  listSessions,
  normalizeSinceInstant,
  sessionExists,
  type CompactionScope,
  type ContextScope,
  type PeerSessionsScope,
  type HookScope,
} from './queries';
import {
  type AutoCompactSettings,
  autoCompactWindowFor,
  NO_AUTO_COMPACT_SETTINGS,
} from '../corpus/auto-compact-window';

export interface ApiRoutesOptions {
  readonly db: SqliteDatabase;
  /**
   * Read-only corpus seam for the WP-C4/C5 cost-analysis endpoint. Optional:
   * when absent (e.g. a DB-only deployment or test), the endpoint replies 503
   * instead of guessing at a corpus location.
   */
  readonly substrateProvider?: SubstrateProvider;
  /**
   * How much of the corpus is missing from the database right now, for the
   * `coverage` disclosure on /api/cost/summary. A function, not a snapshot: the
   * set shrinks the moment a price is seeded or a half-written transcript is
   * completed, and a value captured at wiring time would keep asserting a
   * staleness that has already been fixed.
   *
   * Optional because a DB-only server has no ingest to ask; the field is then
   * omitted rather than reported as zero (see {@link CostCoverageSchema}).
   */
  readonly ingestExclusions?: () => {
    readonly failing: number;
    readonly quarantined: number;
    readonly stale: number;
  };
  /**
   * Owner decision (2026-10-01): whether ingest rejected this session, and
   * why. Consulted ONLY where a per-session read would otherwise answer 404,
   * turning "no such session" into 409 "the corpus holds it, ingest refused
   * it". A session with rows from an earlier good pass keeps answering 200 -
   * those rows are still true as of that pass. Optional: a DB-only server has
   * no ingest to ask, and keeps its plain 404.
   */
  readonly ingestRejection?: (sessionId: string) => IngestRejection | undefined;
  /**
   * LIM-2: Claude Code's auto-compact settings as read at boot. Optional: a
   * server built without them compares with Claude Code's documented defaults.
   */
  readonly autoCompact?: AutoCompactSettings;
}

/** Capped limit/offset pagination - /api/sessions and /api/sessions/:id/events. */
const PageQueryProperties = {
  limit: Type.Integer({ minimum: 1, maximum: MAX_PAGE_LIMIT, default: DEFAULT_PAGE_LIMIT }),
  offset: Type.Integer({ minimum: 0, maximum: MAX_PAGE_OFFSET, default: 0 }),
};

const PageQuerySchema = Type.Object(PageQueryProperties, { additionalProperties: false });

/**
 * UX-12: the session list also takes an optional exact `status` and a
 * substring search `q` (session id or project slug); `total` then counts the
 * matching sessions. The events page keeps the bare pagination schema: these
 * filters belong to the list, not to one session's event page.
 *
 * SES-1 (2026-12-26): `project` (an exact slug) and an inclusive `from`/`to`
 * window of UTC days carry the names and the rules they have on the cost
 * summary; here the window is over the session's last activity. `sort` is a
 * closed set, so the read model picks an ordering by key and never sees text
 * from the request.
 */
const SessionListQuerySchema = Type.Object(
  {
    ...PageQueryProperties,
    status: Type.Optional(Type.String({ minLength: 1, maxLength: MAX_ID_LENGTH })),
    q: Type.Optional(Type.String({ minLength: 1, maxLength: MAX_ID_LENGTH })),
    project: Type.Optional(Type.String({ minLength: 1, maxLength: MAX_ID_LENGTH })),
    from: Type.Optional(Type.String({ pattern: UTC_DAY_PATTERN })),
    to: Type.Optional(Type.String({ pattern: UTC_DAY_PATTERN })),
    sort: Type.Optional(Type.Unsafe<SessionSort>({ type: 'string', enum: [...SESSION_SORT_KEYS] })),
  },
  { additionalProperties: false },
);

const SessionParamsSchema = Type.Object(
  {
    id: Type.String({ minLength: 1, maxLength: MAX_ID_LENGTH }),
  },
  { additionalProperties: false },
);

/**
 * `/api/cost/summary` (amended 2026-12-19): besides `topN`, an optional day
 * window and an optional project. `from` and `to` are UTC calendar days, both
 * inclusive, either one alone leaving the other side open; `project` is an
 * exact `project_slug`, matched literally. All three absent is the whole
 * corpus, the answer this route always gave. `branchN` sizes the per-branch
 * ranking the way `topN` sizes the session one, under the same cap.
 */
const CostQuerySchema = Type.Object(
  {
    topN: Type.Integer({ minimum: 1, maximum: MAX_COST_TOP_N, default: DEFAULT_COST_TOP_N }),
    branchN: Type.Integer({
      minimum: 1,
      maximum: MAX_COST_TOP_N,
      default: DEFAULT_COST_TOP_BRANCHES,
    }),
    from: Type.Optional(Type.String({ pattern: UTC_DAY_PATTERN })),
    to: Type.Optional(Type.String({ pattern: UTC_DAY_PATTERN })),
    project: Type.Optional(Type.String({ minLength: 1, maxLength: MAX_ID_LENGTH })),
  },
  { additionalProperties: false },
);

/**
 * The cost filter a request asked for, or the sentence that refuses it. The
 * two checks the schema cannot make: that each bound is a day the calendar
 * has, and that the window is not inside out. An inverted window is refused
 * rather than answered as empty - "nothing was spent" and "you asked for no
 * days" are different answers, and the second is the caller's mistake.
 */
function costFilterOf(query: {
  readonly from?: string;
  readonly to?: string;
  readonly project?: string;
}): CostSummaryFilter | { readonly error: string } {
  const { from, to, project } = query;
  for (const [name, value] of [
    ['from', from],
    ['to', to],
  ] as const) {
    if (value !== undefined && !isUtcDay(value)) {
      return { error: `The \`${name}\` parameter must be a UTC calendar day, YYYY-MM-DD.` };
    }
  }
  if (from !== undefined && to !== undefined && from > to) {
    return { error: 'The `from` day must not be after the `to` day.' };
  }
  return {
    ...(from === undefined ? {} : { from }),
    ...(to === undefined ? {} : { to }),
    ...(project === undefined ? {} : { project }),
  };
}

/**
 * `/api/errors` (2026-12-22): the cost summary's scope - an optional day window
 * and an optional project, validated by the same `costFilterOf` - plus
 * `recentN`, the length of the newest-first list.
 */
const ApiErrorsQuerySchema = Type.Object(
  {
    recentN: Type.Integer({
      minimum: 1,
      maximum: MAX_API_ERROR_RECENT_N,
      default: DEFAULT_API_ERROR_RECENT_N,
    }),
    from: Type.Optional(Type.String({ pattern: UTC_DAY_PATTERN })),
    to: Type.Optional(Type.String({ pattern: UTC_DAY_PATTERN })),
    project: Type.Optional(Type.String({ minLength: 1, maxLength: MAX_ID_LENGTH })),
  },
  { additionalProperties: false },
);

/** The statuses `/api/dag/global` filters by; any other word is a 400. */
const DAG_STATUS_KEYS: readonly AgentStatus[] = [
  'working',
  'waiting',
  'completed',
  'error',
  'unknown',
];

/**
 * `/api/dag/global` (DAG-2, 2026-12-26): `project`, `from` and `to` carry the
 * names and the rules they have on the session list, over the agent's last
 * activity. `session` is an exact session id, `status` one of the agent
 * statuses, and `q` a substring of the agent's name. `range` names a window
 * instead of spelling it out, so it does not go together with `from` or `to`.
 */
const DagQuerySchema = Type.Object(
  {
    project: Type.Optional(Type.String({ minLength: 1, maxLength: MAX_ID_LENGTH })),
    from: Type.Optional(Type.String({ pattern: UTC_DAY_PATTERN })),
    to: Type.Optional(Type.String({ pattern: UTC_DAY_PATTERN })),
    status: Type.Optional(Type.Unsafe<AgentStatus>({ type: 'string', enum: [...DAG_STATUS_KEYS] })),
    session: Type.Optional(Type.String({ minLength: 1, maxLength: MAX_ID_LENGTH })),
    q: Type.Optional(Type.String({ minLength: 1, maxLength: MAX_ID_LENGTH })),
    range: Type.Optional(Type.Unsafe<DagRange>({ type: 'string', enum: [...DAG_RANGE_KEYS] })),
    limit: Type.Integer({
      minimum: 1,
      maximum: MAX_DAG_NODE_LIMIT,
      default: DEFAULT_DAG_NODE_LIMIT,
    }),
  },
  { additionalProperties: false },
);

/**
 * WP-U11 - the changes-since window. `since` is REQUIRED and has no default:
 * a delta endpoint that silently invents its own lower bound answers a
 * different question than the caller asked, with nothing in the reply to say
 * so. Absent or malformed, it is a 400.
 *
 * The `pattern` rejects the ambiguous spellings early (a local-time instant
 * with no zone, most of all); `normalizeSinceInstant` then rejects what a
 * regex cannot see - a date that does not exist on the calendar.
 * `limit`/`offset` reuse the house caps, so this route is as bounded as
 * /api/sessions.
 */
const ChangesQuerySchema = Type.Object(
  {
    since: Type.String({ pattern: ISO_INSTANT_PATTERN }),
    limit: Type.Integer({ minimum: 1, maximum: MAX_PAGE_LIMIT, default: DEFAULT_PAGE_LIMIT }),
    offset: Type.Integer({ minimum: 0, maximum: MAX_PAGE_OFFSET, default: 0 }),
    /**
     * S-1: the `ingestCursor` of the previous answer. Optional - without it the
     * reply is the event-time window alone and `lateIngested` is null.
     */
    after: Type.Optional(Type.Integer({ minimum: 0, maximum: Number.MAX_SAFE_INTEGER })),
  },
  { additionalProperties: false },
);

/**
 * LIM-1 - the window of the all-sessions throughput. `hours` bounds what one
 * request may read. `until` is its end and defaults to now; it takes the
 * spellings `since` takes on the changes route and is checked the same way.
 */
const ThroughputQuerySchema = Type.Object(
  {
    hours: Type.Integer({
      minimum: 1,
      maximum: MAX_THROUGHPUT_WINDOW_HOURS,
      default: DEFAULT_THROUGHPUT_WINDOW_HOURS,
    }),
    until: Type.Optional(Type.String({ pattern: ISO_INSTANT_PATTERN })),
  },
  { additionalProperties: false },
);

/**
 * LIM-2 - the scope of `/api/context`: a period of every session (`hours`,
 * `until`), or one session read whole (`session`), or one agent of it. The
 * handler refuses a mix of the two. `hours` has no default here so that the
 * handler can tell it was sent.
 */
const ContextQuerySchema = Type.Object(
  {
    hours: Type.Optional(Type.Integer({ minimum: 1, maximum: MAX_CONTEXT_WINDOW_HOURS })),
    until: Type.Optional(Type.String({ pattern: ISO_INSTANT_PATTERN })),
    session: Type.Optional(Type.String({ minLength: 1, maxLength: MAX_ID_LENGTH })),
    agent: Type.Optional(Type.String({ minLength: 1, maxLength: MAX_ID_LENGTH })),
    limit: Type.Integer({ minimum: 1, maximum: MAX_CONTEXT_ROWS, default: DEFAULT_CONTEXT_ROWS }),
  },
  { additionalProperties: false },
);

/** LIM-3 - `/api/limits/hits` reads every recorded hit; `limit` bounds the list. */
const LimitHitsQuerySchema = Type.Object(
  {
    limit: Type.Integer({
      minimum: 1,
      maximum: MAX_LIMIT_HIT_ROWS,
      default: DEFAULT_LIMIT_HIT_ROWS,
    }),
  },
  { additionalProperties: false },
);

/** LIM-4 - `until` is the instant `/api/limits/windows` answers for, default now. */
const LimitWindowsQuerySchema = Type.Object(
  { until: Type.Optional(Type.String({ pattern: ISO_INSTANT_PATTERN })) },
  { additionalProperties: false },
);

/** SES-5 - `before` is the exclusive end of the page `/api/sessions/:id/timeline` serves. */
const TimelineQuerySchema = Type.Object(
  { before: Type.Optional(Type.String({ pattern: ISO_INSTANT_PATTERN })) },
  { additionalProperties: false },
);

/**
 * LIM-5 - the scope of `/api/compactions`: a period of every session (`hours`,
 * `until`), or one session read whole (`session`), never both. `hours` has no
 * default here so that the handler can tell it was sent.
 */
const CompactionsQuerySchema = Type.Object(
  {
    hours: Type.Optional(Type.Integer({ minimum: 1, maximum: MAX_COMPACTION_WINDOW_HOURS })),
    until: Type.Optional(Type.String({ pattern: ISO_INSTANT_PATTERN })),
    session: Type.Optional(Type.String({ minLength: 1, maxLength: MAX_ID_LENGTH })),
    limit: Type.Integer({
      minimum: 1,
      maximum: MAX_COMPACTION_ROWS,
      default: DEFAULT_COMPACTION_ROWS,
    }),
  },
  { additionalProperties: false },
);

/** CLI-3 - `/api/now` adds the context of `session` when one is named. */
const NowQuerySchema = Type.Object(
  { session: Type.Optional(Type.String({ minLength: 1, maxLength: MAX_ID_LENGTH })) },
  { additionalProperties: false },
);

/**
 * HK-1 - the scope of `/api/hooks/health`: a period (`hours`, `until`) of every
 * session or of one `project` (`sessions.project_slug`, exact), or one session
 * read whole. `hours` has no default here so that the handler can tell it was sent.
 */
const HookHealthQuerySchema = Type.Object(
  {
    hours: Type.Optional(Type.Integer({ minimum: 1, maximum: MAX_HOOK_HEALTH_WINDOW_HOURS })),
    until: Type.Optional(Type.String({ pattern: ISO_INSTANT_PATTERN })),
    project: Type.Optional(Type.String({ minLength: 1, maxLength: MAX_ID_LENGTH })),
    session: Type.Optional(Type.String({ minLength: 1, maxLength: MAX_ID_LENGTH })),
    limit: Type.Integer({
      minimum: 1,
      maximum: MAX_HOOK_HEALTH_ROWS,
      default: DEFAULT_HOOK_HEALTH_ROWS,
    }),
  },
  { additionalProperties: false },
);

/**
 * LAT-2 - the period of `/api/tools/latency` (`hours`, `until`), of every session
 * or of one `project` (`sessions.project_slug`, exact).
 */
const ToolLatencyQuerySchema = Type.Object(
  {
    hours: Type.Integer({
      minimum: 1,
      maximum: MAX_TOOL_LATENCY_WINDOW_HOURS,
      default: DEFAULT_TOOL_LATENCY_WINDOW_HOURS,
    }),
    until: Type.Optional(Type.String({ pattern: ISO_INSTANT_PATTERN })),
    project: Type.Optional(Type.String({ minLength: 1, maxLength: MAX_ID_LENGTH })),
    limit: Type.Integer({
      minimum: 1,
      maximum: MAX_TOOL_LATENCY_ROWS,
      default: DEFAULT_TOOL_LATENCY_ROWS,
    }),
  },
  { additionalProperties: false },
);

/** LAT-8 - the period of `/api/mcp/problems` (`hours`, `until`), of every session. */
const McpProblemsQuerySchema = Type.Object(
  {
    hours: Type.Integer({
      minimum: 1,
      maximum: MAX_MCP_PROBLEMS_WINDOW_HOURS,
      default: DEFAULT_MCP_PROBLEMS_WINDOW_HOURS,
    }),
    until: Type.Optional(Type.String({ pattern: ISO_INSTANT_PATTERN })),
    limit: Type.Integer({
      minimum: 1,
      maximum: MAX_MCP_PROBLEMS_ROWS,
      default: DEFAULT_MCP_PROBLEMS_ROWS,
    }),
  },
  { additionalProperties: false },
);

/** LAT-9 - the period of `/api/tools/denials` (`hours`, `until`), of every session. */
const ToolDenialsQuerySchema = Type.Object(
  {
    hours: Type.Integer({
      minimum: 1,
      maximum: MAX_TOOL_DENIALS_WINDOW_HOURS,
      default: DEFAULT_TOOL_DENIALS_WINDOW_HOURS,
    }),
    until: Type.Optional(Type.String({ pattern: ISO_INSTANT_PATTERN })),
    limit: Type.Integer({
      minimum: 1,
      maximum: MAX_TOOL_DENIALS_ROWS,
      default: DEFAULT_TOOL_DENIALS_ROWS,
    }),
  },
  { additionalProperties: false },
);

/** LAT-6 - `/api/peers` reads a period (`hours`, `until`) or one `session` whole. */
const PeersQuerySchema = Type.Object(
  {
    hours: Type.Optional(Type.Integer({ minimum: 1, maximum: MAX_PEERS_WINDOW_HOURS })),
    until: Type.Optional(Type.String({ pattern: ISO_INSTANT_PATTERN })),
    session: Type.Optional(Type.String({ minLength: 1, maxLength: MAX_ID_LENGTH })),
    limit: Type.Integer({ minimum: 1, maximum: MAX_PEERS_ROWS, default: DEFAULT_PEERS_ROWS }),
  },
  { additionalProperties: false },
);

const CostAnalysisQuerySchema = Type.Object(
  {
    /**
     * Optional routing alternative for the delegation-savings hypothetical
     * (WP-C5 rule 1); absent → per-subagent ancestor derivation.
     */
    topTierModel: Type.Optional(Type.String({ minLength: 1, maxLength: MAX_ID_LENGTH })),
  },
  { additionalProperties: false },
);

/**
 * `/api/cost/delegation-savings` (amended 2026-12-24): the routing override,
 * plus the cost summary's scope - an optional day window and an optional
 * project, under the same names, validated by the same `costFilterOf` and
 * refused with the same 400 sentences. All absent is the whole corpus and all
 * time, the answer this route always gave. Not `CostAnalysisQuerySchema`: the
 * per-session route shares that one, and one session has no project to pick.
 */
const DelegationSavingsQuerySchema = Type.Object(
  {
    topTierModel: Type.Optional(Type.String({ minLength: 1, maxLength: MAX_ID_LENGTH })),
    from: Type.Optional(Type.String({ pattern: UTC_DAY_PATTERN })),
    to: Type.Optional(Type.String({ pattern: UTC_DAY_PATTERN })),
    project: Type.Optional(Type.String({ minLength: 1, maxLength: MAX_ID_LENGTH })),
  },
  { additionalProperties: false },
);

/** The cost summary's scope and nothing else (CST-5). */
const DelegationLeakageQuerySchema = Type.Object(
  {
    from: Type.Optional(Type.String({ pattern: UTC_DAY_PATTERN })),
    to: Type.Optional(Type.String({ pattern: UTC_DAY_PATTERN })),
    project: Type.Optional(Type.String({ minLength: 1, maxLength: MAX_ID_LENGTH })),
  },
  { additionalProperties: false },
);

/** The label to group by, which has no default, inside the cost summary's scope. */
const UsageByDimensionQuerySchema = Type.Object(
  {
    dimension: Type.Unsafe<UsageDimension>({ type: 'string', enum: [...USAGE_DIMENSIONS] }),
    from: Type.Optional(Type.String({ pattern: UTC_DAY_PATTERN })),
    to: Type.Optional(Type.String({ pattern: UTC_DAY_PATTERN })),
    project: Type.Optional(Type.String({ minLength: 1, maxLength: MAX_ID_LENGTH })),
  },
  { additionalProperties: false },
);

/** The cost summary's scope, and how many agents to list. */
const TopAgentsQuerySchema = Type.Object(
  {
    from: Type.Optional(Type.String({ pattern: UTC_DAY_PATTERN })),
    to: Type.Optional(Type.String({ pattern: UTC_DAY_PATTERN })),
    project: Type.Optional(Type.String({ minLength: 1, maxLength: MAX_ID_LENGTH })),
    topN: Type.Integer({ minimum: 1, maximum: MAX_TOP_AGENTS, default: DEFAULT_TOP_AGENTS }),
  },
  { additionalProperties: false },
);

export const apiRoutes: FastifyPluginAsync<ApiRoutesOptions> = async (app, options) => {
  /**
   * The 409 body for a session ingest rejected, or undefined when the 404 is
   * the truth. 409 Conflict rather than 422: the request is well-formed and
   * names a resource the corpus really holds; it is the resource's STATE
   * (rejected at ingest) that conflicts with serving it, and 422 is about a
   * request's content, which a GET does not have. The reason is path-free (the
   * watcher collapses absolute paths to `<path>`); errno codes are moved to the
   * log, the same division the 503 `session-unreadable` arm below makes.
   */
  const rejectedSession = (
    sessionId: string,
    log: FastifyBaseLogger,
  ): SessionRejectedErrorDto | undefined => {
    const rejection = options.ingestRejection?.(sessionId);
    if (rejection === undefined) {
      return undefined;
    }
    const { body, errno } = rejectionResponse(rejection);
    log.warn(
      { sessionId, code: rejection.code, errno },
      'per-session read of a session ingest rejected',
    );
    return body;
  };

  const { db, substrateProvider } = options;
  const autoCompact = options.autoCompact ?? NO_AUTO_COMPACT_SETTINGS;
  const typed = app.withTypeProvider<TypeBoxTypeProvider>();

  // Scoped to THIS plugin (Fastify encapsulation) - the uniform error shape
  // for validation failures (400) and query errors (500). 5xx details never
  // reach the client; nothing about the request is echoed back on 500.
  app.setErrorHandler((error: FastifyError, _request, reply) => {
    const statusCode = error.statusCode ?? 500;
    const message = statusCode >= 500 ? 'Internal server error.' : error.message;
    void reply.code(statusCode).send({ error: message });
  });

  typed.get(
    '/api/sessions',
    {
      schema: {
        querystring: SessionListQuerySchema,
        response: {
          200: SessionListResponseSchema,
          400: ApiErrorSchema,
          500: ApiErrorSchema,
        },
      },
    },
    async (request, reply) => {
      const { limit, offset, status, q, sort } = request.query;
      const scope = costFilterOf(request.query);
      if ('error' in scope) {
        return reply.code(400).send({ error: scope.error });
      }
      const filter = { status, search: q, ...scope };
      return readSnapshot(db, () => {
        const sessions = listSessions(db, limit, offset, filter, sort);
        return {
          sessions,
          total: countSessions(db, filter),
          limit,
          offset,
          openCalls: listOpenToolCalls(
            db,
            sessions.map((session) => session.id),
          ),
          promptCaches: listPromptCaches(db, sessions),
        };
      });
    },
  );

  typed.get(
    '/api/sessions/:id',
    {
      schema: {
        params: SessionParamsSchema,
        response: {
          200: SessionDetailSchema,
          400: ApiErrorSchema,
          404: ApiErrorSchema,
          409: SessionRejectedErrorSchema,
          500: ApiErrorSchema,
        },
      },
    },
    async (request, reply) => {
      const detail = readSnapshot(db, () => getSessionDetail(db, request.params.id));
      if (detail === undefined) {
        const rejected = rejectedSession(request.params.id, request.log);
        if (rejected !== undefined) {
          return reply.code(409).send(rejected);
        }
        return reply.code(404).send({ error: 'Session not found.' });
      }
      return detail;
    },
  );

  typed.get(
    '/api/sessions/:id/tree',
    {
      schema: {
        params: SessionParamsSchema,
        response: {
          200: SessionTreeResponseSchema,
          400: ApiErrorSchema,
          404: ApiErrorSchema,
          409: SessionRejectedErrorSchema,
          500: ApiErrorSchema,
        },
      },
    },
    async (request, reply) => {
      const tree = readSnapshot(db, () => getSessionTree(db, request.params.id));
      if (tree === undefined) {
        const rejected = rejectedSession(request.params.id, request.log);
        if (rejected !== undefined) {
          return reply.code(409).send(rejected);
        }
        return reply.code(404).send({ error: 'Session not found.' });
      }
      return tree;
    },
  );

  // 2026-12-22 - one session's token throughput over time, per agent, with
  // the per-minute peaks and how many agents consumed at once. A pure read of
  // stored usage rows (see read-models/throughput.ts for the bucket rule and
  // the token split); the same 404 / 409 arms as the tree beside it.
  typed.get(
    '/api/sessions/:id/throughput',
    {
      schema: {
        params: SessionParamsSchema,
        response: {
          200: SessionThroughputSchema,
          400: ApiErrorSchema,
          404: ApiErrorSchema,
          409: SessionRejectedErrorSchema,
          500: ApiErrorSchema,
        },
      },
    },
    async (request, reply) => {
      const throughput = readSnapshot(db, () => getSessionThroughput(db, request.params.id));
      if (throughput === undefined) {
        const rejected = rejectedSession(request.params.id, request.log);
        if (rejected !== undefined) {
          return reply.code(409).send(rejected);
        }
        return reply.code(404).send({ error: 'Session not found.' });
      }
      return throughput;
    },
  );

  // LIM-1 - tokens and requests per minute and the agents working at once,
  // over all sessions in one bounded window (read-models/all-throughput.ts).
  // `coverage` is attached here for the reason it is on the cost summary: what
  // ingest could not read is not knowable from the stored rows.
  typed.get(
    '/api/throughput',
    {
      schema: {
        querystring: ThroughputQuerySchema,
        response: {
          200: ThroughputSchema,
          400: ApiErrorSchema,
          500: ApiErrorSchema,
        },
      },
    },
    async (request, reply) => {
      const { hours, until } = request.query;
      const end = until === undefined ? new Date().toISOString() : normalizeSinceInstant(until);
      if (end === null) {
        return reply.code(400).send({
          error:
            'The `until` parameter must be an ISO-8601 instant with a zone designator (Z or ±hh:mm), or a bare UTC date.',
        });
      }
      const throughput = readSnapshot(db, () => getThroughput(db, Date.parse(end), hours));
      const exclusions = options.ingestExclusions?.();
      return exclusions === undefined
        ? throughput
        : {
            ...throughput,
            coverage: {
              sessionsExcluded: exclusions.failing,
              sessionsQuarantined: exclusions.quarantined,
              sessionsStale: exclusions.stale,
            },
          };
    },
  );

  // LIM-2 - the context each request carried, per request and per agent, beside
  // its model's auto-compact window (read-models/context.ts).
  typed.get(
    '/api/context',
    {
      schema: {
        querystring: ContextQuerySchema,
        response: {
          200: ContextSchema,
          400: ApiErrorSchema,
          404: ApiErrorSchema,
          409: SessionRejectedErrorSchema,
          500: ApiErrorSchema,
        },
      },
    },
    async (request, reply) => {
      const { hours, until, session, agent, limit } = request.query;
      if (session === undefined && agent !== undefined) {
        return reply.code(400).send({ error: 'The `agent` parameter needs a `session`.' });
      }
      if (session !== undefined && (hours !== undefined || until !== undefined)) {
        return reply.code(400).send({
          error: 'A `session` is read whole: send either `session` or `hours` and `until`.',
        });
      }
      const end = until === undefined ? new Date().toISOString() : normalizeSinceInstant(until);
      if (end === null) {
        return reply.code(400).send({
          error:
            'The `until` parameter must be an ISO-8601 instant with a zone designator (Z or ±hh:mm), or a bare UTC date.',
        });
      }
      if (session !== undefined && !sessionExists(db, session)) {
        const rejected = rejectedSession(session, request.log);
        if (rejected !== undefined) {
          return reply.code(409).send(rejected);
        }
        return reply.code(404).send({ error: 'Session not found.' });
      }
      if (session !== undefined && agent !== undefined && !sessionHasAgent(db, session, agent)) {
        return reply.code(404).send({ error: 'Agent not found in this session.' });
      }
      const scope: ContextScope =
        session === undefined
          ? {
              kind: 'period',
              untilMs: Date.parse(end),
              hours: hours ?? DEFAULT_CONTEXT_WINDOW_HOURS,
            }
          : { kind: 'session', sessionId: session, agentId: agent ?? null };
      const context = readSnapshot(db, () =>
        getContext(db, scope, limit, (model) => autoCompactWindowFor(autoCompact, model)),
      );
      const exclusions = options.ingestExclusions?.();
      return {
        ...context,
        settings: { file: autoCompact.file, autoCompact: autoCompact.enabled },
        ...(exclusions !== undefined && {
          coverage: {
            sessionsExcluded: exclusions.failing,
            sessionsQuarantined: exclusions.quarantined,
            sessionsStale: exclusions.stale,
          },
        }),
      };
    },
  );

  // LIM-3 - the usage limits that refused requests, one entry per limit reached
  // and not per request (read-models/limit-hits.ts).
  typed.get(
    '/api/limits/hits',
    {
      schema: {
        querystring: LimitHitsQuerySchema,
        response: { 200: LimitHitsSchema, 400: ApiErrorSchema, 500: ApiErrorSchema },
      },
    },
    async (request) => {
      const { limit } = request.query;
      const hits = readSnapshot(db, () => getLimitHits(db, limit));
      const exclusions = options.ingestExclusions?.();
      return {
        ...hits,
        ...(exclusions !== undefined && {
          coverage: {
            sessionsExcluded: exclusions.failing,
            sessionsQuarantined: exclusions.quarantined,
            sessionsStale: exclusions.stale,
          },
        }),
      };
    },
  );

  // LIM-4 - the five-hour and the seven-day window open now, observed or
  // estimated, and the last `/usage` answer (read-models/limit-windows.ts).
  typed.get(
    '/api/limits/windows',
    {
      schema: {
        querystring: LimitWindowsQuerySchema,
        response: { 200: LimitWindowsSchema, 400: ApiErrorSchema, 500: ApiErrorSchema },
      },
    },
    async (request, reply) => {
      const { until } = request.query;
      const at = until === undefined ? new Date().toISOString() : normalizeSinceInstant(until);
      if (at === null) {
        return reply.code(400).send({
          error:
            'The `until` parameter must be an ISO-8601 instant with a zone designator (Z or ±hh:mm), or a bare UTC date.',
        });
      }
      const windows = readSnapshot(db, () => getLimitWindows(db, Date.parse(at)));
      const exclusions = options.ingestExclusions?.();
      return {
        ...windows,
        ...(exclusions !== undefined && {
          coverage: {
            sessionsExcluded: exclusions.failing,
            sessionsQuarantined: exclusions.quarantined,
            sessionsStale: exclusions.stale,
          },
        }),
      };
    },
  );

  // CLI-3 - this moment in one cheap answer, for hooks and the status line
  // (read-models/now.ts). A session that is not stored is not an error here.
  typed.get(
    '/api/now',
    {
      schema: {
        querystring: NowQuerySchema,
        response: { 200: NowSchema, 400: ApiErrorSchema, 500: ApiErrorSchema },
      },
    },
    async (request) => {
      const { session } = request.query;
      const now = readSnapshot(db, () =>
        getNow(db, Date.now(), session ?? null, (model) =>
          autoCompactWindowFor(autoCompact, model),
        ),
      );
      const exclusions = options.ingestExclusions?.();
      return {
        ...now,
        ...(exclusions !== undefined && {
          coverage: {
            sessionsExcluded: exclusions.failing,
            sessionsQuarantined: exclusions.quarantined,
            sessionsStale: exclusions.stale,
          },
        }),
      };
    },
  );

  // LIM-5 - the compactions of a period or of one session, per session and per
  // agent, with a mark on an agent that is thrashing (read-models/compactions.ts).
  typed.get(
    '/api/compactions',
    {
      schema: {
        querystring: CompactionsQuerySchema,
        response: {
          200: CompactionsSchema,
          400: ApiErrorSchema,
          404: ApiErrorSchema,
          409: SessionRejectedErrorSchema,
          500: ApiErrorSchema,
        },
      },
    },
    async (request, reply) => {
      const { hours, until, session, limit } = request.query;
      if (session !== undefined && (hours !== undefined || until !== undefined)) {
        return reply.code(400).send({
          error: 'A `session` is read whole: send either `session` or `hours` and `until`.',
        });
      }
      const end = until === undefined ? new Date().toISOString() : normalizeSinceInstant(until);
      if (end === null) {
        return reply.code(400).send({
          error:
            'The `until` parameter must be an ISO-8601 instant with a zone designator (Z or ±hh:mm), or a bare UTC date.',
        });
      }
      if (session !== undefined && !sessionExists(db, session)) {
        const rejected = rejectedSession(session, request.log);
        if (rejected !== undefined) {
          return reply.code(409).send(rejected);
        }
        return reply.code(404).send({ error: 'Session not found.' });
      }
      const scope: CompactionScope =
        session === undefined
          ? {
              kind: 'period',
              untilMs: Date.parse(end),
              hours: hours ?? DEFAULT_COMPACTION_WINDOW_HOURS,
            }
          : { kind: 'session', sessionId: session };
      const compactions = readSnapshot(db, () => getCompactions(db, scope, limit));
      const exclusions = options.ingestExclusions?.();
      return {
        ...compactions,
        ...(exclusions !== undefined && {
          coverage: {
            sessionsExcluded: exclusions.failing,
            sessionsQuarantined: exclusions.quarantined,
            sessionsStale: exclusions.stale,
          },
        }),
      };
    },
  );

  /** HK-1, HK-2 - the scope a hook route was asked for, or why it cannot be read. */
  const readHookScope = (
    { hours, until, project, session }: Static<typeof HookHealthQuerySchema>,
    log: FastifyBaseLogger,
  ) => {
    if (
      session !== undefined &&
      (hours !== undefined || until !== undefined || project !== undefined)
    ) {
      return {
        refused: 400,
        body: {
          error:
            'A `session` is read whole: send either `session` or `hours`, `until` and `project`.',
        },
      } as const;
    }
    const end = until === undefined ? new Date().toISOString() : normalizeSinceInstant(until);
    if (end === null) {
      return {
        refused: 400,
        body: {
          error:
            'The `until` parameter must be an ISO-8601 instant with a zone designator (Z or ±hh:mm), or a bare UTC date.',
        },
      } as const;
    }
    if (session !== undefined && !sessionExists(db, session)) {
      const rejected = rejectedSession(session, log);
      return rejected === undefined
        ? ({ refused: 404, body: { error: 'Session not found.' } } as const)
        : ({ refused: 409, body: rejected } as const);
    }
    const scope: HookScope =
      session === undefined
        ? {
            kind: 'period',
            untilMs: Date.parse(end),
            hours: hours ?? DEFAULT_HOOK_HEALTH_WINDOW_HOURS,
            project,
          }
        : { kind: 'session', sessionId: session };
    return { refused: null, scope } as const;
  };

  // HK-1 - how the hooks ran in a period, in one project's part of it, or in one
  // session (read-models/hook-health.ts). A hook is its script's base name: no
  // command line, output or message is stored, so none can be served.
  typed.get(
    '/api/hooks/health',
    {
      schema: {
        querystring: HookHealthQuerySchema,
        response: {
          200: HookHealthSchema,
          400: ApiErrorSchema,
          404: ApiErrorSchema,
          409: SessionRejectedErrorSchema,
          500: ApiErrorSchema,
        },
      },
    },
    async (request, reply) => {
      const read = readHookScope(request.query, request.log);
      if (read.refused === 400) return reply.code(400).send(read.body);
      if (read.refused === 404) return reply.code(404).send(read.body);
      if (read.refused === 409) return reply.code(409).send(read.body);
      const { limit } = request.query;
      const health = readSnapshot(db, () => getHookHealth(db, read.scope, limit));
      const exclusions = options.ingestExclusions?.();
      return {
        ...health,
        ...(exclusions !== undefined && {
          coverage: {
            sessionsExcluded: exclusions.failing,
            sessionsQuarantined: exclusions.quarantined,
            sessionsStale: exclusions.stale,
          },
        }),
      };
    },
  );

  // HK-2 - this dashboard's own hooks: runs in the transcripts (an upper bound)
  // beside the events received (exact); see read-models/hook-delivery.ts.
  typed.get(
    '/api/hooks/delivery',
    {
      schema: {
        querystring: HookHealthQuerySchema,
        response: {
          200: HookDeliverySchema,
          400: ApiErrorSchema,
          404: ApiErrorSchema,
          409: SessionRejectedErrorSchema,
          500: ApiErrorSchema,
        },
      },
    },
    async (request, reply) => {
      const read = readHookScope(request.query, request.log);
      if (read.refused === 400) return reply.code(400).send(read.body);
      if (read.refused === 404) return reply.code(404).send(read.body);
      if (read.refused === 409) return reply.code(409).send(read.body);
      const { limit } = request.query;
      const delivery = readSnapshot(db, () => getHookDelivery(db, read.scope, limit));
      const exclusions = options.ingestExclusions?.();
      return {
        ...delivery,
        ...(exclusions !== undefined && {
          coverage: {
            sessionsExcluded: exclusions.failing,
            sessionsQuarantined: exclusions.quarantined,
            sessionsStale: exclusions.stale,
          },
        }),
      };
    },
  );

  // LAT-2 - how long the tool calls of a period took, per tool, and the slowest
  // (read-models/tool-latency.ts). Names and times only, never input or output.
  typed.get(
    '/api/tools/latency',
    {
      schema: {
        querystring: ToolLatencyQuerySchema,
        response: { 200: ToolLatencySchema, 400: ApiErrorSchema, 500: ApiErrorSchema },
      },
    },
    async (request, reply) => {
      const { hours, until, project, limit } = request.query;
      const end = until === undefined ? new Date().toISOString() : normalizeSinceInstant(until);
      if (end === null) {
        return reply.code(400).send({
          error:
            'The `until` parameter must be an ISO-8601 instant with a zone designator (Z or ±hh:mm), or a bare UTC date.',
        });
      }
      const scope = { untilMs: Date.parse(end), hours, project };
      const latency = readSnapshot(db, () => getToolLatency(db, scope, limit));
      const exclusions = options.ingestExclusions?.();
      return {
        ...latency,
        ...(exclusions !== undefined && {
          coverage: {
            sessionsExcluded: exclusions.failing,
            sessionsQuarantined: exclusions.quarantined,
            sessionsStale: exclusions.stale,
          },
        }),
      };
    },
  );

  // LAT-8 - the MCP servers recorded as pending or failed in a period
  // (read-models/mcp-problems.ts). Names, codes and counts, never an error's text.
  typed.get(
    '/api/mcp/problems',
    {
      schema: {
        querystring: McpProblemsQuerySchema,
        response: { 200: McpProblemsSchema, 400: ApiErrorSchema, 500: ApiErrorSchema },
      },
    },
    async (request, reply) => {
      const { hours, until, limit } = request.query;
      const end = until === undefined ? new Date().toISOString() : normalizeSinceInstant(until);
      if (end === null) {
        return reply.code(400).send({
          error:
            'The `until` parameter must be an ISO-8601 instant with a zone designator (Z or ±hh:mm), or a bare UTC date.',
        });
      }
      const scope = { untilMs: Date.parse(end), hours };
      const problems = readSnapshot(db, () => getMcpProblems(db, scope, limit));
      const exclusions = options.ingestExclusions?.();
      return {
        ...problems,
        ...(exclusions !== undefined && {
          coverage: {
            sessionsExcluded: exclusions.failing,
            sessionsQuarantined: exclusions.quarantined,
            sessionsStale: exclusions.stale,
          },
        }),
      };
    },
  );

  // LAT-9 - the tool calls refused in a period, by refuser and tool, and the latest
  // (read-models/tool-denials.ts). Names and kinds only, never the reason.
  typed.get(
    '/api/tools/denials',
    {
      schema: {
        querystring: ToolDenialsQuerySchema,
        response: { 200: ToolDenialsSchema, 400: ApiErrorSchema, 500: ApiErrorSchema },
      },
    },
    async (request, reply) => {
      const { hours, until, limit } = request.query;
      const end = until === undefined ? new Date().toISOString() : normalizeSinceInstant(until);
      if (end === null) {
        return reply.code(400).send({
          error:
            'The `until` parameter must be an ISO-8601 instant with a zone designator (Z or ±hh:mm), or a bare UTC date.',
        });
      }
      const scope = { untilMs: Date.parse(end), hours };
      const denials = readSnapshot(db, () => getToolDenials(db, scope, limit));
      const exclusions = options.ingestExclusions?.();
      return {
        ...denials,
        ...(exclusions !== undefined && {
          coverage: {
            sessionsExcluded: exclusions.failing,
            sessionsQuarantined: exclusions.quarantined,
            sessionsStale: exclusions.stale,
          },
        }),
      };
    },
  );

  // LAT-6 - which sessions sent messages to each other, in a period or for one
  // session (read-models/peer-sessions.ts). Counts and labels, never a text or a key.
  typed.get(
    '/api/peers',
    {
      schema: {
        querystring: PeersQuerySchema,
        response: {
          200: PeerSessionsSchema,
          400: ApiErrorSchema,
          404: ApiErrorSchema,
          409: SessionRejectedErrorSchema,
          500: ApiErrorSchema,
        },
      },
    },
    async (request, reply) => {
      const { hours, until, session, limit } = request.query;
      if (session !== undefined && (hours !== undefined || until !== undefined)) {
        return reply.code(400).send({
          error: 'A `session` is read whole: send either `session` or `hours` and `until`.',
        });
      }
      const end = until === undefined ? new Date().toISOString() : normalizeSinceInstant(until);
      if (end === null) {
        return reply.code(400).send({
          error:
            'The `until` parameter must be an ISO-8601 instant with a zone designator (Z or ±hh:mm), or a bare UTC date.',
        });
      }
      if (session !== undefined && !sessionExists(db, session)) {
        const rejected = rejectedSession(session, request.log);
        if (rejected !== undefined) {
          return reply.code(409).send(rejected);
        }
        return reply.code(404).send({ error: 'Session not found.' });
      }
      const scope: PeerSessionsScope =
        session === undefined
          ? {
              kind: 'period',
              untilMs: Date.parse(end),
              hours: hours ?? DEFAULT_PEERS_WINDOW_HOURS,
            }
          : { kind: 'session', sessionId: session };
      const peers = readSnapshot(db, () => getPeerSessions(db, scope, limit));
      const exclusions = options.ingestExclusions?.();
      return {
        ...peers,
        ...(exclusions !== undefined && {
          coverage: {
            sessionsExcluded: exclusions.failing,
            sessionsQuarantined: exclusions.quarantined,
            sessionsStale: exclusions.stale,
          },
        }),
      };
    },
  );

  // WP-D5 reader - the hook LIVENESS timeline of one session, normalized
  // from hook deliveries (events_raw -> events). These rows are liveness
  // signals ONLY: they are NOT the DAG, they never influence agents /
  // orchestration_edges / token_usage, and the ABSENCE of events means
  // NOTHING about whether an agent ran - hooks are a secondary best-effort
  // channel; JSONL transcripts are ground truth. A known session with zero
  // hook events is a 200 with an empty list; only an unknown session id is a
  // 404 - the API never conflates those two facts. Pagination is the same
  // capped limit/offset idiom as /api/sessions, with `total` keeping any
  // truncation visible.
  typed.get(
    '/api/sessions/:id/events',
    {
      schema: {
        params: SessionParamsSchema,
        querystring: PageQuerySchema,
        response: {
          200: SessionEventsResponseSchema,
          400: ApiErrorSchema,
          404: ApiErrorSchema,
          409: SessionRejectedErrorSchema,
          500: ApiErrorSchema,
        },
      },
    },
    async (request, reply) => {
      const { limit, offset } = request.query;
      const events = readSnapshot(db, () => getSessionEvents(db, request.params.id, limit, offset));
      if (events === undefined) {
        const rejected = rejectedSession(request.params.id, request.log);
        if (rejected !== undefined) {
          return reply.code(409).send(rejected);
        }
        return reply.code(404).send({ error: 'Session not found.' });
      }
      return events;
    },
  );

  // WP-C4 + WP-C5 over one session, computed from the JSONL substrate (not DB
  // rows): compaction boundaries are not persisted and the savings estimate
  // needs the parsed agent tree. Honesty rules: `isEstimate` stays visible in
  // the DTO, and a priceless model is an explicit 422 — never a silent $0.
  typed.get(
    '/api/sessions/:id/cost-analysis',
    {
      schema: {
        params: SessionParamsSchema,
        querystring: CostAnalysisQuerySchema,
        response: {
          200: CostAnalysisSchema,
          400: ApiErrorSchema,
          404: ApiErrorSchema,
          409: SessionRejectedErrorSchema,
          422: ApiErrorSchema,
          500: ApiErrorSchema,
          503: ApiErrorSchema,
        },
      },
    },
    async (request, reply) => {
      if (substrateProvider === undefined) {
        return reply.code(503).send({ error: 'corpus access is not configured' });
      }

      // The rule of the three database reads, applied BEFORE the corpus is
      // touched: not in the database + a failure on record at ingest = 409.
      // This route is the only one that reads the corpus, where a rejected
      // session is still sitting - so, left to the live read, it answered for
      // that session on its own terms: a 422 for the very price ingest was
      // already reporting, or a 200 for a session every other read refuses.
      if (!sessionExists(db, request.params.id)) {
        const rejected = rejectedSession(request.params.id, request.log);
        if (rejected !== undefined) {
          return reply.code(409).send(rejected);
        }
      }

      let lookup: SubstrateLookup;
      try {
        lookup = substrateProvider.loadSession(request.params.id);
      } catch (error) {
        if (error instanceof SubstrateError) {
          // A poisoned transcript is a data problem, not a server bug; corpus
          // internals (paths, offending lines) are never echoed to the client.
          return reply.code(422).send({ error: 'Session transcripts could not be parsed.' });
        }
        throw error; // e.g. ContainmentError → uniform detail-free 500
      }
      // Six ways to have no substrate, six different answers. They used to
      // share one `404 Session not found.`, which was untrue in most cases:
      // with no corpus root (or one that cannot be read) nothing here knows
      // whether the session exists, and an empty remnant was found — it simply
      // holds nothing to analyse.
      if (lookup.kind === 'no-corpus-root') {
        // 503, not 404: the root is re-resolved per call, so a corpus that
        // appears later fixes this without a restart. That is a server
        // capability gap, exactly like the absent provider above.
        return reply
          .code(503)
          .send({ error: 'no corpus root is present on this machine, so nothing can be analysed' });
      }
      if (lookup.kind === 'unreadable-root') {
        // Also 503 and also retryable — but a DIFFERENT sentence: the root is
        // there, this process just could not read it on this attempt.
        return reply
          .code(503)
          .send({ error: 'the corpus root exists but could not be read; retry shortly' });
      }
      if (lookup.kind === 'session-unreadable') {
        // The unreadable-root fact one level down: the entry that names the
        // session is there (or may be) and could not be probed. Same 503, same
        // "retry", and never the 404 that would assert an absence this request
        // could not establish. The path is corpus-root-relative (a slug or
        // `<slug>/<uuid>.jsonl`, never absolute); the errno goes to the log
        // only — it is an operator fact, not something the body must carry.
        request.log.warn(
          { path: lookup.path, code: lookup.code },
          'corpus entry could not be probed; session existence unknown',
        );
        return reply.code(503).send({
          error: `the corpus could not be read at "${lookup.path}"; whether the session exists is unknown; retry shortly`,
        });
      }
      if (lookup.kind === 'session-unlisted') {
        // Every LISTED session was checked, but some slug directories could
        // not be listed and any of them may hold this one — so the honest
        // answer is "unknown", not "not found".
        request.log.warn(
          { unreadableDirs: lookup.unreadableDirs },
          'session not listed while corpus directories were unreadable; existence unknown',
        );
        return reply.code(503).send({
          error: `the session is not among the listed sessions, but ${lookup.unreadableDirs} of the corpus directories could not be read, so whether it exists is unknown; retry shortly`,
        });
      }
      if (lookup.kind === 'session-not-found') {
        // Reached with a rejection only by a session the database still holds
        // from an earlier good pass and that has since left the corpus: 409
        // again, because "not found" would contradict the reads that serve it.
        const rejected = rejectedSession(request.params.id, request.log);
        if (rejected !== undefined) {
          return reply.code(409).send(rejected);
        }
        return reply.code(404).send({ error: 'Session not found.' });
      }
      if (lookup.kind === 'no-substrate') {
        return reply
          .code(422)
          .send({ error: 'the session transcript holds no analysable records' });
      }
      const resolved = lookup.substrate;

      const pricing = loadPricing(db);
      const { topTierModel } = request.query;
      try {
        return {
          compaction: computeCompactionAwareCost(
            resolved.session.usage,
            resolved.boundaries,
            pricing,
          ),
          delegationSavings: computeDelegationSavings(
            resolved.session,
            pricing,
            topTierModel === undefined ? {} : { topTierModel },
          ),
          credentialKind: getSessionCredentialKind(db, request.params.id),
          partial: resolved.partial,
          usageRecordsDropped: resolved.usageRecordsDropped,
        };
      } catch (error) {
        if (error instanceof PricingError) {
          // The honest no-silent-$0 payload: which model/bucket cannot be
          // priced (the message carries model/message ids only — no paths).
          return reply.code(422).send({ error: error.message });
        }
        throw error; // timestamp/dedup corruption → uniform detail-free 500
      }
    },
  );

  typed.get(
    '/api/cost/summary',
    {
      schema: {
        querystring: CostQuerySchema,
        response: {
          200: CostSummaryResponseSchema,
          400: ApiErrorSchema,
          500: ApiErrorSchema,
        },
      },
    },
    async (request, reply) => {
      const filter = costFilterOf(request.query);
      if ('error' in filter) {
        return reply.code(400).send({ error: filter.error });
      }
      const summary = readSnapshot(db, () =>
        getCostSummary(db, request.query.topN, undefined, filter, request.query.branchN),
      );
      // Attached here rather than inside getCostSummary: the query answers
      // "what do the stored rows say", and what ingest could NOT store is not
      // knowable from those rows. Keeping the seam at the route means the
      // query stays a pure read and the disclosure stays honest about its
      // source.
      //
      // AMENDED 2026-09-23 (lane-P/coverage-claim). This comment used to end
      // "by construction, a session that failed to ingest left none behind",
      // and that is true only of a session that NEVER ingested. A session can
      // ingest cleanly, then have its transcript grow lines naming a model
      // with no price row: from then on every pass halts at the pricing gate
      // BEFORE opening a transaction, the retry budget is spent, and the
      // session is quarantined - with the rows of its last good pass still
      // committed, still summed into `totals` below, and still listed by
      // /api/sessions. Proved in test/ingest-quarantine-coverage.test.ts,
      // which measures $1.00 and 1,000,000 tokens inside `totals` for the very
      // session reported here as excluded and quarantined.
      //
      // So these two counts do NOT mean "this much usage is missing from the
      // number above". They mean "this many sessions are either absent from it
      // or present in it at an older extent than the corpus now holds".
      //
      // AMENDED 2026-11-20 (ARC-5). The route could not tell the reader which
      // of the two, because nothing recorded whether a parked session ever
      // committed a pass. `sessionsStale` now does: it is the subset of
      // `sessionsExcluded` that still has a `sessions` row, i.e. is IN
      // `totals` at an older extent, and `sessionsExcluded - sessionsStale`
      // are absent from it. The watcher asks the database on every call, so
      // the split is as fresh as the rows. `totals` remains a lower bound
      // whenever `sessionsExcluded` is non-zero, and the UI copy says so.
      //
      // AMENDED 2026-12-19 (the scope filter). These counts stay corpus-wide
      // under any filter: a session that never ingested has no project and no
      // day to filter on, so the seam cannot say which scope it would have
      // been in. A filtered total is a lower bound for the same reason.
      const exclusions = options.ingestExclusions?.();
      return exclusions === undefined
        ? summary
        : {
            ...summary,
            coverage: {
              sessionsExcluded: exclusions.failing,
              sessionsQuarantined: exclusions.quarantined,
              sessionsStale: exclusions.stale,
            },
          };
    },
  );

  // The failed API attempts Claude Code recorded (migration 34): totals, kinds,
  // an hourly series and the newest attempts, in the cost summary's scope.
  // `coverage` is attached here for the reason it is on the cost summary: what
  // ingest could not read is not knowable from the stored rows, and a session
  // that never ingested left none of its failed attempts behind either.
  // Bearer-gated by the app scope's global onRequest hook like its neighbours.
  typed.get(
    '/api/errors',
    {
      schema: {
        querystring: ApiErrorsQuerySchema,
        response: {
          200: ApiErrorReportSchema,
          400: ApiErrorSchema,
          500: ApiErrorSchema,
        },
      },
    },
    async (request, reply) => {
      const filter = costFilterOf(request.query);
      if ('error' in filter) {
        return reply.code(400).send({ error: filter.error });
      }
      const report = readSnapshot(db, () => getApiErrorReport(db, filter, request.query.recentN));
      const exclusions = options.ingestExclusions?.();
      return exclusions === undefined
        ? report
        : {
            ...report,
            coverage: {
              sessionsExcluded: exclusions.failing,
              sessionsQuarantined: exclusions.quarantined,
              sessionsStale: exclusions.stale,
            },
          };
    },
  );

  // The tool profile of one session (migration 35): per agent and per tool,
  // calls and how they ended - counters only, from stored rows. Unknown and
  // rejected sessions answer like the tree route: 404, or 409 when ingest
  // refused the session. `latestIngestFailed` is attached here for the reason
  // `coverage` is on /api/errors: what ingest could not read is not knowable
  // from the stored rows. Bearer-gated by the app scope's onRequest hook.
  typed.get(
    '/api/sessions/:id/tools',
    {
      schema: {
        params: SessionParamsSchema,
        response: {
          200: SessionToolsResponseSchema,
          400: ApiErrorSchema,
          404: ApiErrorSchema,
          409: SessionRejectedErrorSchema,
          500: ApiErrorSchema,
        },
      },
    },
    async (request, reply) => {
      const tools = readSnapshot(db, () => getSessionTools(db, request.params.id));
      if (tools === undefined) {
        const rejected = rejectedSession(request.params.id, request.log);
        if (rejected !== undefined) {
          return reply.code(409).send(rejected);
        }
        return reply.code(404).send({ error: 'Session not found.' });
      }
      return options.ingestRejection === undefined
        ? tools
        : {
            ...tools,
            coverage: {
              ...tools.coverage,
              latestIngestFailed: options.ingestRejection(request.params.id) !== undefined,
            },
          };
    },
  );

  // SES-5: one page of the session's tool calls on a time axis, one lane per
  // agent. Unknown and rejected sessions, and `latestIngestFailed`, as above.
  typed.get(
    '/api/sessions/:id/timeline',
    {
      schema: {
        params: SessionParamsSchema,
        querystring: TimelineQuerySchema,
        response: {
          200: SessionTimelineResponseSchema,
          400: ApiErrorSchema,
          404: ApiErrorSchema,
          409: SessionRejectedErrorSchema,
          500: ApiErrorSchema,
        },
      },
    },
    async (request, reply) => {
      const { id } = request.params;
      const { before } = request.query;
      const end = before === undefined ? undefined : normalizeSinceInstant(before);
      if (end === null) {
        return reply.code(400).send({
          error:
            'The `before` parameter must be an ISO-8601 instant with a zone designator (Z or ±hh:mm), or a bare UTC date.',
        });
      }
      const timeline = readSnapshot(db, () => getSessionTimeline(db, id, end));
      if (timeline === undefined) {
        const rejected = rejectedSession(id, request.log);
        if (rejected !== undefined) {
          return reply.code(409).send(rejected);
        }
        return reply.code(404).send({ error: 'Session not found.' });
      }
      return options.ingestRejection === undefined
        ? timeline
        : {
            ...timeline,
            coverage: {
              ...timeline.coverage,
              latestIngestFailed: options.ingestRejection(id) !== undefined,
            },
          };
    },
  );

  // DIM-4: the session's workflow runs, their phases and agents. Unknown and
  // rejected sessions, and `latestIngestFailed`, as above.
  typed.get(
    '/api/sessions/:id/workflows',
    {
      schema: {
        params: SessionParamsSchema,
        response: {
          200: SessionWorkflowsResponseSchema,
          400: ApiErrorSchema,
          404: ApiErrorSchema,
          409: SessionRejectedErrorSchema,
          500: ApiErrorSchema,
        },
      },
    },
    async (request, reply) => {
      const { id } = request.params;
      const workflows = readSnapshot(db, () => getSessionWorkflows(db, id));
      if (workflows === undefined) {
        const rejected = rejectedSession(id, request.log);
        if (rejected !== undefined) {
          return reply.code(409).send(rejected);
        }
        return reply.code(404).send({ error: 'Session not found.' });
      }
      return options.ingestRejection === undefined
        ? workflows
        : {
            ...workflows,
            coverage: {
              ...workflows.coverage,
              latestIngestFailed: options.ingestRejection(id) !== undefined,
            },
          };
    },
  );

  // DIM-2: the pull requests linked to the session and the git operations its
  // tool results reported, counted apart. Unknown and rejected sessions, and
  // `latestIngestFailed`, as above.
  typed.get(
    '/api/sessions/:id/git',
    {
      schema: {
        params: SessionParamsSchema,
        response: {
          200: SessionGitResponseSchema,
          400: ApiErrorSchema,
          404: ApiErrorSchema,
          409: SessionRejectedErrorSchema,
          500: ApiErrorSchema,
        },
      },
    },
    async (request, reply) => {
      const { id } = request.params;
      const git = readSnapshot(db, () => getSessionGit(db, id));
      if (git === undefined) {
        const rejected = rejectedSession(id, request.log);
        if (rejected !== undefined) {
          return reply.code(409).send(rejected);
        }
        return reply.code(404).send({ error: 'Session not found.' });
      }
      return options.ingestRejection === undefined
        ? git
        : {
            ...git,
            coverage: {
              ...git.coverage,
              latestIngestFailed: options.ingestRejection(id) !== undefined,
            },
          };
    },
  );

  // LAT-1: the wall clock of the session and the parts that carry a recorded
  // duration; they overlap and are never added. Unknown and rejected sessions,
  // and `latestIngestFailed`, as above.
  typed.get(
    '/api/sessions/:id/durations',
    {
      schema: {
        params: SessionParamsSchema,
        response: {
          200: SessionDurationsResponseSchema,
          400: ApiErrorSchema,
          404: ApiErrorSchema,
          409: SessionRejectedErrorSchema,
          500: ApiErrorSchema,
        },
      },
    },
    async (request, reply) => {
      const { id } = request.params;
      const durations = readSnapshot(db, () => getSessionDurations(db, id));
      if (durations === undefined) {
        const rejected = rejectedSession(id, request.log);
        if (rejected !== undefined) {
          return reply.code(409).send(rejected);
        }
        return reply.code(404).send({ error: 'Session not found.' });
      }
      return options.ingestRejection === undefined
        ? durations
        : {
            ...durations,
            coverage: {
              ...durations.coverage,
              latestIngestFailed: options.ingestRejection(id) !== undefined,
            },
          };
    },
  );

  // LAT-7: what each prompt of the session spent. Unknown and rejected
  // sessions, and `latestIngestFailed`, as above.
  typed.get(
    '/api/sessions/:id/prompts',
    {
      schema: {
        params: SessionParamsSchema,
        response: {
          200: SessionPromptsResponseSchema,
          400: ApiErrorSchema,
          404: ApiErrorSchema,
          409: SessionRejectedErrorSchema,
          500: ApiErrorSchema,
        },
      },
    },
    async (request, reply) => {
      const { id } = request.params;
      const prompts = readSnapshot(db, () => getSessionPrompts(db, id));
      if (prompts === undefined) {
        const rejected = rejectedSession(id, request.log);
        if (rejected !== undefined) {
          return reply.code(409).send(rejected);
        }
        return reply.code(404).send({ error: 'Session not found.' });
      }
      return options.ingestRejection === undefined
        ? prompts
        : {
            ...prompts,
            coverage: {
              ...prompts.coverage,
              latestIngestFailed: options.ingestRejection(id) !== undefined,
            },
          };
    },
  );

  // LAT-4: who messaged whom in the session. Beside the tree, never in it: no
  // tree or DAG read model reads this table. Unknown and rejected sessions, and
  // `latestIngestFailed`, as above.
  typed.get(
    '/api/sessions/:id/messages',
    {
      schema: {
        params: SessionParamsSchema,
        response: {
          200: SessionMessagesResponseSchema,
          400: ApiErrorSchema,
          404: ApiErrorSchema,
          409: SessionRejectedErrorSchema,
          500: ApiErrorSchema,
        },
      },
    },
    async (request, reply) => {
      const { id } = request.params;
      const messages = readSnapshot(db, () => getSessionMessages(db, id));
      if (messages === undefined) {
        const rejected = rejectedSession(id, request.log);
        if (rejected !== undefined) {
          return reply.code(409).send(rejected);
        }
        return reply.code(404).send({ error: 'Session not found.' });
      }
      return options.ingestRejection === undefined
        ? messages
        : {
            ...messages,
            coverage: {
              ...messages.coverage,
              latestIngestFailed: options.ingestRejection(id) !== undefined,
            },
          };
    },
  );

  // LAT-5: what the session's own records say about where it came from, and the
  // sessions that name it. Unknown and rejected sessions, and
  // `latestIngestFailed`, as above.
  typed.get(
    '/api/sessions/:id/lineage',
    {
      schema: {
        params: SessionParamsSchema,
        response: {
          200: SessionLineageResponseSchema,
          400: ApiErrorSchema,
          404: ApiErrorSchema,
          409: SessionRejectedErrorSchema,
          500: ApiErrorSchema,
        },
      },
    },
    async (request, reply) => {
      const { id } = request.params;
      const lineage = readSnapshot(db, () => getSessionLineage(db, id));
      if (lineage === undefined) {
        const rejected = rejectedSession(id, request.log);
        if (rejected !== undefined) {
          return reply.code(409).send(rejected);
        }
        return reply.code(404).send({ error: 'Session not found.' });
      }
      return options.ingestRejection === undefined
        ? lineage
        : {
            ...lineage,
            coverage: {
              ...lineage.coverage,
              latestIngestFailed: options.ingestRejection(id) !== undefined,
            },
          };
    },
  );

  // M-9 (aggregate half): the same WP-C5 counterfactual as the per-session
  // route, summed across the corpus. It reads STORED ROWS, not transcripts —
  // the per-session route parses one session on demand, which does not scale to
  // a dashboard KPI over every session. Deliberately NO 422 arm: a corpus-wide
  // figure that refuses because one session out of hundreds names an unpriceable
  // model would be useless exactly when it matters, so an unpriceable session is
  // excluded from the sums and NAMED in `skippedSessions` (with the pricing
  // error), alongside the scope counters that say how much of the corpus the
  // figure actually covers. `isEstimate` stays a literal true in the DTO.
  //
  // Registered inside this plugin, which buildServer registers inside the app
  // scope carrying the global `onRequest` auth hook — so this route is
  // Bearer-gated exactly like its neighbours, with no per-route code (see the
  // 401 test in api-aggregate-savings.test.ts).
  //
  // 2026-12-24: it takes the cost page's scope too, and echoes it in `scope`.
  typed.get(
    '/api/cost/delegation-savings',
    {
      schema: {
        querystring: DelegationSavingsQuerySchema,
        response: {
          200: AggregateDelegationSavingsSchema,
          400: ApiErrorSchema,
          500: ApiErrorSchema,
        },
      },
    },
    async (request, reply) => {
      const scope = costFilterOf(request.query);
      if ('error' in scope) {
        return reply.code(400).send({ error: scope.error });
      }
      const { topTierModel } = request.query;
      return readSnapshot(db, () =>
        getAggregateDelegationSavings(db, loadPricing(db), {
          ...(topTierModel === undefined ? {} : { topTierModel }),
          scope,
        }),
      );
    },
  );

  // CST-5 - subagent usage that ran on the model of the subagent's parent, in
  // the cost page's scope. Bearer-gated by the app scope's global hook like its
  // neighbours.
  typed.get(
    '/api/cost/delegation-leakage',
    {
      schema: {
        querystring: DelegationLeakageQuerySchema,
        response: { 200: DelegationLeakageSchema, 400: ApiErrorSchema, 500: ApiErrorSchema },
      },
    },
    async (request, reply) => {
      const scope = costFilterOf(request.query);
      if ('error' in scope) {
        return reply.code(400).send({ error: scope.error });
      }
      return readSnapshot(db, () => getDelegationLeakage(db, loadPricing(db), scope));
    },
  );

  // DIM-5, DIM-6 - the usage of a day window by what its messages were spent under.
  // Uncached: a change that touches only labels moves no `ingest_seq`, so a
  // cache keyed on it would serve the old labels.
  typed.get(
    '/api/cost/by-dimension',
    {
      schema: {
        querystring: UsageByDimensionQuerySchema,
        response: { 200: UsageByDimensionSchema, 400: ApiErrorSchema, 500: ApiErrorSchema },
      },
    },
    async (request, reply) => {
      const scope = costFilterOf(request.query);
      if ('error' in scope) {
        return reply.code(400).send({ error: scope.error });
      }
      const { dimension } = request.query;
      return readSnapshot(db, () => getUsageByDimension(db, dimension, scope, Date.now()));
    },
  );

  // UX-7 - the heaviest agents of the cost page's scope, ranked over every
  // persisted agent rather than over a truncated DAG.
  typed.get(
    '/api/cost/top-agents',
    {
      schema: {
        querystring: TopAgentsQuerySchema,
        response: { 200: TopAgentsSchema, 400: ApiErrorSchema, 500: ApiErrorSchema },
      },
    },
    async (request, reply) => {
      const scope = costFilterOf(request.query);
      if ('error' in scope) {
        return reply.code(400).send({ error: scope.error });
      }
      return readSnapshot(db, () => getTopAgents(db, scope, request.query.topN));
    },
  );

  // DAT-10 - the advisory pricing drift alarm: Claude Code's own cost-state
  // dollar figure against our dated rates applied to ITS OWN token counts,
  // reconciled per request so no stored verdict can outlive a price change.
  // A malformed price table answers 422 with the pricing message, like the
  // per-session cost analysis; everything about the stored snapshots is
  // tolerated and counted in the body instead. Bearer-gated by the app
  // scope's global onRequest hook like its neighbours.
  typed.get(
    '/api/cost/reconciliation',
    {
      schema: {
        response: {
          200: CostReconciliationSchema,
          422: ApiErrorSchema,
          500: ApiErrorSchema,
        },
      },
    },
    async (_request, reply) => {
      try {
        return readSnapshot(db, () => getCostReconciliation(db, loadPricing(db)));
      } catch (error) {
        if (error instanceof PricingError) return reply.code(422).send({ error: error.message });
        throw error;
      }
    },
  );

  typed.get(
    '/api/dag/global',
    {
      schema: {
        querystring: DagQuerySchema,
        response: {
          200: GlobalDagResponseSchema,
          400: ApiErrorSchema,
          500: ApiErrorSchema,
        },
      },
    },
    async (request, reply) => {
      const { limit, status, session, q, range } = request.query;
      const days = costFilterOf(request.query);
      if ('error' in days) return reply.code(400).send({ error: days.error });
      if (range !== undefined && (days.from !== undefined || days.to !== undefined)) {
        return reply
          .code(400)
          .send({ error: 'The `range` parameter cannot be combined with `from` or `to`.' });
      }
      return readSnapshot(db, () =>
        getGlobalDag(db, limit, { ...days, status, session, search: q, range }),
      );
    },
  );

  // WP-U11 - CD-10 question 5, "what changed across sessions". Until this
  // existed the answer had to be stitched client-side out of /api/dag/global
  // and /api/cost/summary's perDay, which cannot express a window boundary at
  // all: a caller could neither ask "since my last look" nor tell whether the
  // answer had missed anything.
  //
  // The reply names its own window - `since`, `until`, and the half-open
  // `interval` between them - so chaining `since=until` never double-counts
  // and misses nothing that was already ingested when the previous call ran.
  // A session ingested LATER with event times at or before that `until` is in
  // no chained window (the window is over event time); passing the previous
  // `ingestCursor` as `after` names it in `lateIngested` instead (S-1, see the
  // shared schema). `until` comes from the DATA,
  // never the clock (see getChanges), because ingest lags event time and a
  // clock boundary would promise rows that have not arrived.
  //
  // Registered inside this plugin, which buildServer registers inside the app
  // scope carrying the global `onRequest` auth hook - so it is Bearer-gated
  // exactly like its eight neighbours, with no per-route code (see the 401
  // test in api-changes.test.ts and GUARDED_ENDPOINTS in the P0 suite).
  typed.get(
    '/api/changes',
    {
      schema: {
        querystring: ChangesQuerySchema,
        response: {
          200: ChangesResponseSchema,
          400: ApiErrorSchema,
          500: ApiErrorSchema,
        },
      },
    },
    async (request, reply) => {
      const { since, limit, offset, after } = request.query;
      const normalized = normalizeSinceInstant(since);
      if (normalized === null) {
        return reply.code(400).send({
          error:
            'The `since` parameter must be an ISO-8601 instant with a zone designator (Z or ±hh:mm), or a bare UTC date.',
        });
      }
      return getChanges(db, normalized, limit, offset, after);
    },
  );
};
