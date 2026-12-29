/**
 * Session list, detail, tree and hook-event reads.
 *
 * Split out of `api/queries.ts` (ARC-4, 2026-11-19), which stays the public
 * entry point and re-exports this module. The cost and honesty rules that
 * govern every read here are documented at the top of that file.
 */
import {
  type AgentNodeDto,
  type AgentSpawnDto,
  type CredentialKindDto,
  type ModelCostDto,
  type OrchestrationEdgeDto,
  type SessionDetailDto,
  type SessionEventsDto,
  type SessionPartialDto,
  type SessionSort,
  type SessionSummaryDto,
  type SessionTreeDto,
} from '@agenthropic/shared';
import type { SqliteDatabase } from '../../db/connection';
import { SESSION_WAITS_ON_USER, listOpenToolCalls } from './open-calls';
import { COST_USD, PRICED_CTE, UNPRICED, canonicalInstant, pricedCte } from './shared';

/**
 * Session-summary projection for an explicit set of session ids.
 *
 * The restriction is injected into every scan rather than applied once at the
 * end. SQLite cannot push an outer predicate through the `LEFT JOIN` onto a
 * `GROUP BY` subquery, so the previous shape priced and grouped the WHOLE
 * `token_usage` table and then discarded all but the requested rows - making a
 * single-session read scale with corpus size instead of session size (measured:
 * 627 ms vs 9 ms over a 752k-row usage table, same result).
 *
 * Takes three id lists' worth of parameters, in scan order: `priced`, then
 * `agents_by_session`, then the driving `sessions` scan.
 */
function sessionSummarySelect(idCount: number): string {
  const ids = `(${Array.from({ length: idCount }, () => '?').join(', ')})`;
  return `
  WITH ${pricedCte(`WHERE tu.session_id IN ${ids}`)},
  usage_by_session AS (
    SELECT
      session_id,
      SUM(tokens) AS total_tokens,
      ${COST_USD} AS cost_usd,
      ${UNPRICED} AS unpriced_tokens
    FROM priced
    GROUP BY session_id
  ),
  agents_by_session AS (
    SELECT
      session_id,
      COUNT(*) AS agent_count,
      SUM(CASE WHEN status = 'working' THEN 1 ELSE 0 END) AS working_count,
      SUM(CASE WHEN status = 'waiting' THEN 1 ELSE 0 END) AS waiting_count,
      SUM(CASE WHEN status = 'completed' THEN 1 ELSE 0 END) AS completed_count,
      SUM(CASE WHEN status = 'error' THEN 1 ELSE 0 END) AS error_count,
      SUM(CASE WHEN status IS NULL OR status = 'unknown' THEN 1 ELSE 0 END) AS unknown_count,
      SUM(CASE WHEN outcome_cause = 'concurrency_limit' THEN 1 ELSE 0 END) AS cause_concurrency_limit,
      SUM(CASE WHEN outcome_cause = 'user_interrupt' THEN 1 ELSE 0 END) AS cause_user_interrupt,
      SUM(CASE WHEN outcome_cause = 'permission_failed' THEN 1 ELSE 0 END) AS cause_permission_failed,
      SUM(CASE WHEN outcome_cause = 'dispatch_unavailable' THEN 1 ELSE 0 END) AS cause_dispatch_unavailable,
      SUM(CASE WHEN outcome_cause = 'terminated_early' THEN 1 ELSE 0 END) AS cause_terminated_early,
      SUM(CASE WHEN outcome_cause = 'unclassified' THEN 1 ELSE 0 END) AS cause_unclassified
    FROM agents
    WHERE session_id IN ${ids}
    GROUP BY session_id
  )
  SELECT
    s.id AS id,
    s.title AS title,
    s.custom_title AS custom_title,
    s.agent_name AS agent_name,
    s.credential_kind AS credential_kind,
    s.project_slug AS project_slug,
    s.status AS status,
    s.status_source AS status_source,
    s.status_at AS status_at,
    s.started_at AS started_at,
    s.last_activity_at AS last_activity_at,
    COALESCE(a.agent_count, 0) AS agent_count,
    COALESCE(a.working_count, 0) AS working_count,
    COALESCE(a.waiting_count, 0) AS waiting_count,
    COALESCE(a.completed_count, 0) AS completed_count,
    COALESCE(a.error_count, 0) AS error_count,
    COALESCE(a.unknown_count, 0) AS unknown_count,
    COALESCE(a.cause_concurrency_limit, 0) AS cause_concurrency_limit,
    COALESCE(a.cause_user_interrupt, 0) AS cause_user_interrupt,
    COALESCE(a.cause_permission_failed, 0) AS cause_permission_failed,
    COALESCE(a.cause_dispatch_unavailable, 0) AS cause_dispatch_unavailable,
    COALESCE(a.cause_terminated_early, 0) AS cause_terminated_early,
    COALESCE(a.cause_unclassified, 0) AS cause_unclassified,
    COALESCE(u.total_tokens, 0) AS total_tokens,
    COALESCE(u.cost_usd, 0) AS cost_usd,
    COALESCE(u.unpriced_tokens, 0) AS unpriced_tokens,
    s.partial_reason AS partial_reason,
    s.partial_skipped_bytes AS partial_skipped_bytes,
    s.usage_records_dropped AS usage_records_dropped
  FROM sessions s
  LEFT JOIN agents_by_session a ON a.session_id = s.id
  LEFT JOIN usage_by_session u ON u.session_id = s.id
  WHERE s.id IN ${ids}
`;
}

interface SessionSummaryRow {
  readonly id: string;
  readonly title: string | null;
  readonly custom_title: string | null;
  readonly agent_name: string | null;
  readonly credential_kind: CredentialKindDto;
  readonly project_slug: string | null;
  readonly status: string | null;
  readonly status_source: string | null;
  readonly status_at: string | null;
  readonly started_at: string | null;
  readonly last_activity_at: string | null;
  readonly agent_count: number;
  readonly working_count: number;
  readonly waiting_count: number;
  readonly completed_count: number;
  readonly error_count: number;
  readonly unknown_count: number;
  readonly cause_concurrency_limit: number;
  readonly cause_user_interrupt: number;
  readonly cause_permission_failed: number;
  readonly cause_dispatch_unavailable: number;
  readonly cause_terminated_early: number;
  readonly cause_unclassified: number;
  readonly total_tokens: number;
  readonly cost_usd: number;
  readonly unpriced_tokens: number;
  readonly partial_reason: string | null;
  readonly partial_skipped_bytes: number | null;
  readonly usage_records_dropped: number;
}

/**
 * The per-session honesty columns (owner decisions 1 and 2), as their DTO
 * fields. `partial_reason` is CHECK-constrained to the one reason the schema
 * knows, so the cast only restates what the migration enforces; a null reason
 * is a whole read whatever the byte column says.
 */
export function toHonesty(
  reason: string | null,
  skippedBytes: number | null,
  usageRecordsDropped: number,
): { partial: SessionPartialDto | null; usageRecordsDropped: number } {
  return {
    partial:
      reason === null ? null : { reason: reason as SessionPartialDto['reason'], skippedBytes },
    usageRecordsDropped,
  };
}

export interface HonestyRow {
  readonly partial_reason: string | null;
  readonly partial_skipped_bytes: number | null;
  readonly usage_records_dropped: number;
}

function toSessionSummary(row: SessionSummaryRow): SessionSummaryDto {
  return {
    id: row.id,
    title: row.title,
    customTitle: row.custom_title,
    agentName: row.agent_name,
    projectSlug: row.project_slug,
    status: row.status,
    statusSource: row.status_source as SessionSummaryDto['statusSource'],
    statusAt: row.status_at,
    startedAt: row.started_at,
    lastActivityAt: row.last_activity_at,
    agentCount: row.agent_count,
    totalTokens: row.total_tokens,
    totalCostUsd: row.cost_usd,
    credentialKind: row.credential_kind,
    unpricedTokens: row.unpriced_tokens,
    statusCounts: {
      working: row.working_count,
      waiting: row.waiting_count,
      completed: row.completed_count,
      error: row.error_count,
      unknown: row.unknown_count,
    },
    // D9: one bucket per persisted cause; NULL-cause agents count nowhere.
    outcomeCauseCounts: {
      concurrency_limit: row.cause_concurrency_limit,
      user_interrupt: row.cause_user_interrupt,
      permission_failed: row.cause_permission_failed,
      dispatch_unavailable: row.cause_dispatch_unavailable,
      terminated_early: row.cause_terminated_early,
      unclassified: row.cause_unclassified,
    },
    ...toHonesty(row.partial_reason, row.partial_skipped_bytes, row.usage_records_dropped),
  };
}

/**
 * UX-12: optional narrowing of the session list. `status` is an exact match on
 * the stored session status; `search` is a case-insensitive substring of the
 * session id, the project slug, either title (the names a reader actually
 * remembers a session by) OR the agent name. Both titles match, although only
 * one is shown: the reader may remember the other. `instr` rather than `LIKE`, so a `%` or `_` the
 * reader types is matched literally instead of as a wildcard. `lower()` folds
 * ASCII only, so a non-ASCII title matches in the case it was written in.
 *
 * SES-1: `project` is the exact slug. `from` and `to` are UTC calendar days,
 * both inclusive, over the instant the list is ordered by - the last activity,
 * or the start when no activity is recorded. A session with neither is on no
 * day, so either bound leaves it out.
 */
export interface SessionListFilter {
  readonly status?: string;
  readonly search?: string;
  readonly project?: string;
  readonly from?: string;
  readonly to?: string;
}

/**
 * The instant a session was last seen active, in canonical text. SA-Z1: these
 * columns are not canonicalized (see the timestamp-regime note at the top of
 * `changes.ts`), and as raw text '...T00:00:00Z' sorts above
 * '...T00:00:00.500Z' and an offset spelling sorts by its local wall clock.
 * NULL when there is no timestamp, or one strftime cannot parse.
 */
const ACTIVITY_INSTANT = canonicalInstant('COALESCE(s.last_activity_at, s.started_at)');

function sessionFilterWhere(filter: SessionListFilter): { sql: string; params: string[] } {
  const clauses: string[] = [];
  const params: string[] = [];
  if (filter.status !== undefined) {
    clauses.push('s.status = ?');
    params.push(filter.status);
  }
  if (filter.search !== undefined) {
    clauses.push(
      "(instr(lower(s.id), lower(?)) > 0 OR instr(lower(COALESCE(s.project_slug, '')), lower(?)) > 0" +
        " OR instr(lower(COALESCE(s.title, '')), lower(?)) > 0" +
        " OR instr(lower(COALESCE(s.custom_title, '')), lower(?)) > 0" +
        " OR instr(lower(COALESCE(s.agent_name, '')), lower(?)) > 0)",
    );
    params.push(...Array.from({ length: 5 }, () => filter.search as string));
  }
  if (filter.project !== undefined) {
    clauses.push('s.project_slug = ?');
    params.push(filter.project);
  }
  if (filter.from !== undefined) {
    clauses.push(`${ACTIVITY_INSTANT} >= ?`);
    params.push(filter.from);
  }
  if (filter.to !== undefined) {
    // 'U' is the character after the 'T' every canonical instant carries, so
    // this keeps the whole of the last day and nothing of the next.
    clauses.push(`${ACTIVITY_INSTANT} < ? || 'U'`);
    params.push(filter.to);
  }
  return { sql: clauses.length === 0 ? '' : `WHERE ${clauses.join(' AND ')}`, params };
}

/** Sessions matching `filter` (all of them when it is empty). */
export function countSessions(db: SqliteDatabase, filter: SessionListFilter = {}): number {
  const where = sessionFilterWhere(filter);
  const row = db
    .prepare(`SELECT COUNT(*) AS c FROM sessions s ${where.sql}`)
    .get(...where.params) as { c: number };
  return row.c;
}

// SA-Z1: recent-first by INSTANT, not by stored text, or the list head would
// not be the latest session. NULL sorts last under DESC. The id settles a tie,
// so two pages never share a session or skip one.
const RECENT_FIRST = `${ACTIVITY_INSTANT} DESC, s.id ASC`;

// Milliseconds from the first record to the last; NULL (sorted last) when an
// end is missing, unreadable or before the start.
const SESSION_SPAN = 'ROUND((julianday(s.last_activity_at) - julianday(s.started_at)) * 86400000)';

/**
 * The ordering behind each sort key (SES-1), ties broken recent-first. Every
 * leading key is index seeks per session - the rollup's primary key, the
 * agents' session index, the calls of a working agent - so a sorted page never reads `token_usage`.
 */
const SESSION_ORDERS: Readonly<Record<SessionSort, string>> = {
  recent: RECENT_FIRST,
  waiting: `${SESSION_WAITS_ON_USER} DESC, ${RECENT_FIRST}`,
  tokens: `COALESCE((SELECT SUM(r.tokens) FROM token_usage_rollup r WHERE r.session_id = s.id), 0) DESC, ${RECENT_FIRST}`,
  agents: `(SELECT COUNT(*) FROM agents n WHERE n.session_id = s.id) DESC, ${RECENT_FIRST}`,
  duration: `CASE WHEN ${SESSION_SPAN} >= 0 THEN ${SESSION_SPAN} END DESC, ${RECENT_FIRST}`,
};

/** One page of session summaries, recent-first unless `sort` says otherwise (WP-U3). */
export function listSessions(
  db: SqliteDatabase,
  limit: number,
  offset: number,
  filter: SessionListFilter = {},
  sort: SessionSort = 'recent',
): SessionSummaryDto[] {
  // Resolve WHICH sessions are on this page before pricing anything: no
  // ordering reads a `token_usage` row, so the page is knowable without one.
  // Pricing the whole usage table only to return one page of it is what made
  // this endpoint scale with corpus size instead of page size.
  const where = sessionFilterWhere(filter);
  const order = SESSION_ORDERS[sort];
  const ids = (
    db
      .prepare(`SELECT s.id AS id FROM sessions s ${where.sql} ORDER BY ${order} LIMIT ? OFFSET ?`)
      .all(...where.params, limit, offset) as Array<{ id: string }>
  ).map((row) => row.id);
  if (ids.length === 0) {
    return [];
  }
  const rows = db
    .prepare(`${sessionSummarySelect(ids.length)} ORDER BY ${order}`)
    .all(...ids, ...ids, ...ids) as SessionSummaryRow[];
  return rows.map(toSessionSummary);
}

function getSessionSummary(db: SqliteDatabase, sessionId: string): SessionSummaryDto | undefined {
  const row = db.prepare(sessionSummarySelect(1)).get(sessionId, sessionId, sessionId) as
    SessionSummaryRow | undefined;
  return row === undefined ? undefined : toSessionSummary(row);
}

interface ModelCostRow {
  readonly model: string;
  readonly tokens: number;
  readonly cost_usd: number;
  readonly unpriced_tokens: number;
}

function toModelCost(row: ModelCostRow): ModelCostDto {
  return {
    model: row.model,
    tokens: row.tokens,
    costUsd: row.cost_usd,
    unpricedTokens: row.unpriced_tokens,
  };
}

/** Session summary + edge count + per-model cost rollup, or undefined. */
export function getSessionDetail(
  db: SqliteDatabase,
  sessionId: string,
): SessionDetailDto | undefined {
  const summary = getSessionSummary(db, sessionId);
  if (summary === undefined) {
    return undefined;
  }
  const edgeCount = (
    db
      .prepare('SELECT COUNT(*) AS c FROM orchestration_edges WHERE session_id = ?')
      .get(sessionId) as {
      c: number;
    }
  ).c;
  const models = db
    .prepare(
      `WITH ${PRICED_CTE}
       SELECT model, SUM(tokens) AS tokens, ${COST_USD} AS cost_usd, ${UNPRICED} AS unpriced_tokens
       FROM priced
       WHERE session_id = ?
       GROUP BY model
       ORDER BY cost_usd DESC, model ASC`,
    )
    .all(sessionId) as ModelCostRow[];
  return { ...summary, edgeCount, models: models.map(toModelCost) };
}

export interface AgentNodeRow {
  readonly id: string;
  readonly session_id: string;
  readonly type: string | null;
  readonly subagent_type: string | null;
  readonly description: string | null;
  readonly status: string | null;
  readonly status_source: string | null;
  readonly status_at: string | null;
  readonly ended_as: string | null;
  readonly outcome_cause: string | null;
  readonly parent_agent_id: string | null;
  readonly first_seen_at: string | null;
  readonly last_seen_at: string | null;
  readonly total_tokens: number;
  readonly cost_usd: number;
  readonly unpriced_tokens: number;
}

/** No usage row names a model for this agent - a fact about the ledger, not the agent. */
const NO_MODELS: readonly string[] = [];

/**
 * `models` is the agent's entry in {@link agentModelsReader} for its OWN
 * session; absent means no usage is attributed to the node.
 */
export function toAgentNode(
  row: AgentNodeRow,
  models: readonly string[] = NO_MODELS,
): AgentNodeDto {
  return {
    id: row.id,
    sessionId: row.session_id,
    type: row.type as AgentNodeDto['type'],
    subagentType: row.subagent_type,
    description: row.description,
    models: [...models],
    status: row.status as AgentNodeDto['status'],
    // CHECK-constrained by migration 40; NULL is served as NULL, never guessed.
    statusSource: row.status_source as AgentNodeDto['statusSource'],
    statusAt: row.status_at,
    endedAs: row.ended_as as AgentNodeDto['endedAs'],
    // Served as persisted. NULL is "no outcome was observed", not "succeeded",
    // and the six causes stay distinct - see AgentNodeSchema.
    outcomeCause: row.outcome_cause as AgentNodeDto['outcomeCause'],
    parentAgentId: row.parent_agent_id,
    firstSeenAt: row.first_seen_at,
    lastSeenAt: row.last_seen_at,
    totalTokens: row.total_tokens,
    costUsd: row.cost_usd,
    unpricedTokens: row.unpriced_tokens,
  };
}

/**
 * The models each agent of ONE session ran on, read from the usage ledger.
 *
 * GROUND TRUTH, the same as the token counts: `token_usage.model` is the model
 * the API reported for the turn. The sidecar's `model` key is deliberately not
 * a source - it is the alias the spawner requested (`opus`, `inherit`, ...),
 * which is not what ran.
 *
 * Scoped to the session, as the usage rollup beside it is: a usage row in
 * another session that names this agent id is that session's unattributed
 * usage, never this node's. A model whose rows sum to zero tokens is left out
 * - it names nothing the agent consumed. Ordered most tokens first, ties by
 * model name, so the list is stable across reads.
 */
const AGENT_MODELS_SQL = `SELECT agent_id, model, SUM(tokens) AS tokens
  FROM token_usage
  WHERE session_id = ? AND agent_id IS NOT NULL
  GROUP BY agent_id, model
  HAVING SUM(tokens) > 0
  ORDER BY agent_id ASC, tokens DESC, model ASC`;

/**
 * Prepares the model read once and returns it as a per-session lookup, so a
 * caller that asks for many sessions (the global DAG) compiles one statement.
 */
export function agentModelsReader(
  db: SqliteDatabase,
): (sessionId: string) => Map<string, string[]> {
  const statement = db.prepare(AGENT_MODELS_SQL);
  return (sessionId) => {
    const byAgent = new Map<string, string[]>();
    for (const row of statement.all(sessionId) as Array<{ agent_id: string; model: string }>) {
      const models = byAgent.get(row.agent_id);
      if (models === undefined) {
        byAgent.set(row.agent_id, [row.model]);
      } else {
        models.push(row.model);
      }
    }
    return byAgent;
  };
}

export interface EdgeRow {
  readonly id: number;
  readonly session_id: string;
  readonly parent_agent_id: string;
  readonly child_agent_id: string;
  readonly source: string;
  readonly instance: string;
  readonly host_id: string;
  readonly created_at: string | null;
}

export function toEdge(row: EdgeRow): OrchestrationEdgeDto {
  return {
    id: row.id,
    sessionId: row.session_id,
    parentAgentId: row.parent_agent_id,
    childAgentId: row.child_agent_id,
    source: row.source as OrchestrationEdgeDto['source'],
    instance: row.instance,
    hostId: row.host_id,
    createdAt: row.created_at,
  };
}

export const EDGE_COLUMNS =
  'id, session_id, parent_agent_id, child_agent_id, source, instance, host_id, created_at';

interface SessionSpanRow {
  readonly started_at: string | null;
  readonly last_activity_at: string | null;
}

interface AgentSpawnRow {
  readonly agent_id: string;
  readonly asked_background: number | null;
  readonly ran_background: number | null;
  readonly asked_model: string | null;
  readonly asked_effort: string | null;
  readonly asked_isolation: string | null;
  readonly is_fork: number;
  readonly spawn_depth: number | null;
  readonly worktree_path: string | null;
  readonly worktree_branch: string | null;
  readonly worktree_removed: number;
}

const toFlag = (stored: number | null): boolean | null => (stored === null ? null : stored === 1);

/**
 * How each subagent of one session was started, as stored (DIM-3). It says
 * nothing about where a node belongs: the tree is read without it.
 */
function readAgentSpawns(db: SqliteDatabase, sessionId: string): Map<string, AgentSpawnDto> {
  const rows = db
    .prepare(
      `SELECT agent_id, asked_background, ran_background, asked_model, asked_effort,
              asked_isolation, is_fork, spawn_depth, worktree_path, worktree_branch,
              worktree_removed
         FROM agent_spawns WHERE session_id = ?`,
    )
    .all(sessionId) as AgentSpawnRow[];
  return new Map(
    rows.map((row) => [
      row.agent_id,
      {
        askedBackground: toFlag(row.asked_background),
        ranBackground: toFlag(row.ran_background),
        askedModel: row.asked_model,
        askedEffort: row.asked_effort,
        askedIsolation: row.asked_isolation,
        isFork: row.is_fork === 1,
        spawnDepth: row.spawn_depth,
        worktreePath: row.worktree_path,
        worktreeBranch: row.worktree_branch,
        worktreeRemoved: row.worktree_removed === 1,
      },
    ]),
  );
}

/**
 * The session's persisted subagent tree: every agent row (with its usage
 * rollup), every orchestration edge as stored, plus the `unattributed` usage
 * bucket - rows whose agent_id is NULL or points outside this session's agents.
 * Main-agent turns are NOT in that bucket: the writer resolves them onto the
 * main node (agents.id === sessionId), so a root reporting $0 means it really
 * spent nothing. What remains unattributed is usage whose owner could not be
 * joined to a materialized node - shown, never dropped and never guessed onto
 * an agent. Undefined for an unknown session.
 */
export function getSessionTree(db: SqliteDatabase, sessionId: string): SessionTreeDto | undefined {
  const session = db
    .prepare(
      `SELECT started_at, last_activity_at, credential_kind,
              partial_reason, partial_skipped_bytes, usage_records_dropped
         FROM sessions WHERE id = ?`,
    )
    .get(sessionId) as
    (HonestyRow & SessionSpanRow & Pick<SessionSummaryRow, 'credential_kind'>) | undefined;
  if (session === undefined) {
    return undefined;
  }
  const agentRows = db
    .prepare(
      `WITH ${PRICED_CTE},
       usage_by_agent AS (
         SELECT agent_id, SUM(tokens) AS total_tokens, ${COST_USD} AS cost_usd, ${UNPRICED} AS unpriced_tokens
         FROM priced
         WHERE session_id = ? AND agent_id IS NOT NULL
         GROUP BY agent_id
       )
       SELECT
         ag.id AS id, ag.session_id AS session_id, ag.type AS type,
         ag.subagent_type AS subagent_type, ag.description AS description,
         ag.status AS status, ag.status_source AS status_source,
         ag.status_at AS status_at, ag.ended_as AS ended_as,
         ag.outcome_cause AS outcome_cause,
         ag.parent_agent_id AS parent_agent_id,
         ag.first_seen_at AS first_seen_at, ag.last_seen_at AS last_seen_at,
         COALESCE(u.total_tokens, 0) AS total_tokens,
         COALESCE(u.cost_usd, 0) AS cost_usd,
         COALESCE(u.unpriced_tokens, 0) AS unpriced_tokens
       FROM agents ag
       LEFT JOIN usage_by_agent u ON u.agent_id = ag.id
       WHERE ag.session_id = ?
       ORDER BY COALESCE(${canonicalInstant('ag.first_seen_at')}, '') ASC, ag.id ASC`,
    )
    .all(sessionId, sessionId) as AgentNodeRow[];
  const models = agentModelsReader(db)(sessionId);
  const spawns = readAgentSpawns(db, sessionId);
  const edgeRows = db
    .prepare(`SELECT ${EDGE_COLUMNS} FROM orchestration_edges WHERE session_id = ? ORDER BY id ASC`)
    .all(sessionId) as EdgeRow[];
  const unattributed = db
    .prepare(
      `WITH ${PRICED_CTE}
       SELECT
         COALESCE(SUM(tokens), 0) AS total_tokens,
         COALESCE(${COST_USD}, 0) AS cost_usd,
         COALESCE(${UNPRICED}, 0) AS unpriced_tokens
       FROM priced
       WHERE session_id = ?
         AND (agent_id IS NULL OR agent_id NOT IN (SELECT id FROM agents WHERE session_id = ?))`,
    )
    .get(sessionId, sessionId) as {
    total_tokens: number;
    cost_usd: number;
    unpriced_tokens: number;
  };
  return {
    sessionId,
    credentialKind: session.credential_kind,
    startedAt: session.started_at,
    lastActivityAt: session.last_activity_at,
    agents: agentRows.map((row) => ({
      ...toAgentNode(row, models.get(row.id)),
      spawn: spawns.get(row.id) ?? null,
    })),
    edges: edgeRows.map(toEdge),
    agentCount: agentRows.length,
    edgeCount: edgeRows.length,
    openCalls: listOpenToolCalls(db, [sessionId]),
    unattributed: {
      totalTokens: unattributed.total_tokens,
      costUsd: unattributed.cost_usd,
      unpricedTokens: unattributed.unpriced_tokens,
    },
    ...toHonesty(
      session.partial_reason,
      session.partial_skipped_bytes,
      session.usage_records_dropped,
    ),
  };
}

interface HookEventRow {
  readonly id: number;
  readonly raw_event_id: number;
  readonly agent_id: string | null;
  readonly event_type: string | null;
  readonly occurred_at: string | null;
}

/**
 * WP-D5 reader - one session's hook LIVENESS timeline, oldest first with
 * `id` as the stable tiebreaker for equal timestamps. Undefined for an
 * unknown session (404 at the route); a known session with zero hook events
 * is the honest `{ events: [], total: 0 }` - those are different facts.
 *
 * `occurredAtSource` is 'receipt' on every row: the projection writes the
 * server receive time because the hook envelope contract carries no
 * event-originated timestamp (see db/event-store.ts) - surfaced here so a
 * consumer can never mistake receipt time for event time. Rows whose
 * `session_id` could not be extracted (NULL) belong to no session timeline
 * and are reachable only through `events_raw`.
 */
export function getSessionEvents(
  db: SqliteDatabase,
  sessionId: string,
  limit: number,
  offset: number,
): SessionEventsDto | undefined {
  const exists = db.prepare('SELECT 1 AS one FROM sessions WHERE id = ?').get(sessionId);
  if (exists === undefined) {
    return undefined;
  }
  const total = (
    db.prepare('SELECT COUNT(*) AS c FROM events WHERE session_id = ?').get(sessionId) as {
      c: number;
    }
  ).c;
  const rows = db
    .prepare(
      `SELECT id, raw_event_id, agent_id, event_type, occurred_at
       FROM events
       WHERE session_id = ?
       ORDER BY occurred_at ASC, id ASC
       LIMIT ? OFFSET ?`,
    )
    .all(sessionId, limit, offset) as HookEventRow[];
  return {
    sessionId,
    events: rows.map((row) => ({
      id: row.id,
      rawEventId: row.raw_event_id,
      agentId: row.agent_id,
      eventType: row.event_type,
      occurredAt: row.occurred_at,
      occurredAtSource: 'receipt' as const,
    })),
    total,
    limit,
    offset,
  };
}
