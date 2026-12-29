/**
 * The global agent DAG read and its per-session usage cache.
 *
 * Split out of `api/queries.ts` (ARC-4, 2026-11-19), which stays the public
 * entry point and re-exports this module. The cost and honesty rules that
 * govern every read here are documented at the top of that file.
 */
import {
  type AgentStatus,
  type CredentialKindDto,
  type DagRange,
  type DagScopeDto,
  type DagSessionDto,
  type GlobalDagDto,
} from '@agenthropic/shared';
import type { SqliteDatabase } from '../../db/connection';
import { ledgerDeletes } from '../../db/ledger-deletes';
import { DEFAULT_DAG_RANGE_DAYS } from '../../limits';
import { COST_USD, UNPRICED, canonicalInstant, pricedCte } from './shared';
import {
  type AgentNodeRow,
  EDGE_COLUMNS,
  type EdgeRow,
  agentModelsReader,
  toAgentNode,
  toEdge,
} from './sessions';
import { pricingFingerprint } from './cost';
import { UNSTAMPED } from './savings';

/** An agent row of the global DAG, with its session's change stamp and titles. */
interface DagAgentRow extends Omit<AgentNodeRow, 'total_tokens' | 'cost_usd' | 'unpriced_tokens'> {
  /** `sessions.ingest_seq`, or null when the sessions row is missing. */
  readonly ingest_seq: number | null;
  /** `sessions.title`, or null when none is recorded or the row is missing. */
  readonly session_title: string | null;
  /** `sessions.custom_title`, null under the same rule. */
  readonly session_custom_title: string | null;
  /** `sessions.credential_kind`, or null when the row is missing. */
  readonly session_credential_kind: CredentialKindDto | null;
}

/** One agent's usage rollup inside its own session. */
interface DagAgentUsage {
  readonly total_tokens: number;
  readonly cost_usd: number;
  readonly unpriced_tokens: number;
}

/**
 * What the cache holds for one session: each agent's usage rollup and the
 * models its usage rows name. Both are read from the session's usage rows
 * alone, so one stamp guards both.
 */
interface DagSessionEntry {
  readonly seq: number;
  readonly usage: Map<string, DagAgentUsage>;
  readonly models: Map<string, string[]>;
}

/** Test seam: observes every session whose agent usage is re-priced. */
export interface GlobalDagProbe {
  onSessionPriced(sessionId: string): void;
}

/**
 * Row-1 performance - per-session agent usage behind `/api/dag/global`.
 *
 * Measured 2026-11-13 on the real corpus: the top-1000 agents own ~392k of
 * ~1.21M usage rows, and every one of them runs the correlated pricing
 * subquery on every DAG read. Almost all of those sessions are finished, so
 * the rollup is cached per session and re-priced only when it can have moved.
 *
 * Never-stale contract, the same as the delegation-savings cache:
 *   - a session's entry is served only while its `ingest_seq` stamp is
 *     unchanged - migration 22 bumps it on every value-changing INSERT/UPDATE
 *     of its sessions/agents/token_usage rows;
 *   - DELETEs stamp nothing, so the whole cache is keyed on the ledger delete
 *     counter (migration 39, moved by a delete from any connection), plus the
 *     pricing table (rates are not stamped);
 *   - a session with no sessions row has no stamp and is re-priced every time.
 * The per-session map is rebuilt from the current selection on each read, so
 * it holds at most `nodeLimit` sessions.
 *
 * Each agent's model list rides in the same entry: it is derived from the same
 * usage rows, so everything that can move it moves the stamp or the global
 * key. The agent's `description` and the session's title are NOT cached - they
 * are read with the agent row on every call. Migration 32 keeps the description
 * out of the `ingest_seq` stamp.
 */
const dagUsageCache = new WeakMap<
  SqliteDatabase,
  {
    readonly globalKey: string;
    readonly perSession: Map<string, DagSessionEntry>;
  }
>();

const DAG_SESSION_USAGE_SQL = `WITH ${pricedCte('WHERE tu.session_id = ?')}
  SELECT agent_id, SUM(tokens) AS total_tokens, ${COST_USD} AS cost_usd, ${UNPRICED} AS unpriced_tokens
  FROM priced
  WHERE agent_id IS NOT NULL
  GROUP BY agent_id`;

function dagUsageBySession(
  db: SqliteDatabase,
  agentRows: readonly DagAgentRow[],
  probe: GlobalDagProbe | undefined,
): Map<string, DagSessionEntry> {
  const globalKey = JSON.stringify([ledgerDeletes(db), pricingFingerprint(db)]);
  const cached = dagUsageCache.get(db);
  const previous = cached?.globalKey === globalKey ? cached.perSession : undefined;
  const perSession = new Map<string, DagSessionEntry>();
  const usageStmt = db.prepare(DAG_SESSION_USAGE_SQL);
  const modelsOf = agentModelsReader(db);
  for (const row of agentRows) {
    if (perSession.has(row.session_id)) {
      continue;
    }
    const seq = row.ingest_seq ?? UNSTAMPED;
    const hit = previous?.get(row.session_id);
    if (hit !== undefined && seq !== UNSTAMPED && hit.seq === seq) {
      perSession.set(row.session_id, hit);
      continue;
    }
    probe?.onSessionPriced(row.session_id);
    const usage = new Map<string, DagAgentUsage>();
    for (const u of usageStmt.all(row.session_id) as Array<DagAgentUsage & { agent_id: string }>) {
      usage.set(u.agent_id, {
        total_tokens: u.total_tokens,
        cost_usd: u.cost_usd,
        unpriced_tokens: u.unpriced_tokens,
      });
    }
    perSession.set(row.session_id, {
      seq,
      usage,
      models: modelsOf(row.session_id),
    });
  }
  dagUsageCache.set(db, { globalKey, perSession });
  return perSession;
}

/** The distinct sessions of the selected agents, in the order their first agent appears. */
function sessionsOf(agentRows: readonly DagAgentRow[]): DagSessionDto[] {
  const sessions = new Map(
    agentRows.map((row) => [
      row.session_id,
      {
        id: row.session_id,
        title: row.session_title,
        customTitle: row.session_custom_title,
        credentialKind: row.session_credential_kind ?? 'not_recorded',
      },
    ]),
  );
  return [...sessions.values()];
}

/**
 * The instant of an agent's last recorded activity, in canonical text; NULL
 * when it has none that can be read as a date.
 */
const AGENT_INSTANT = canonicalInstant('COALESCE(ag.last_seen_at, ag.first_seen_at)');

/** Recent-first agent order by instant. */
const AGENT_RECENCY_ORDER = `COALESCE(${AGENT_INSTANT}, '') DESC, ag.id ASC`;

/** What limits the DAG besides the node cap (DAG-2). Every field may be absent. */
export interface GlobalDagFilter {
  /** Exact project slug of the agent's session. */
  readonly project?: string | undefined;
  /** First UTC day of the agent's last activity, inclusive. */
  readonly from?: string | undefined;
  /** Last UTC day of the agent's last activity, inclusive. */
  readonly to?: string | undefined;
  readonly status?: AgentStatus | undefined;
  /** Exact session id. */
  readonly session?: string | undefined;
  /** Substring of the agent's description, subagent type or id. */
  readonly search?: string | undefined;
  /** Read only when neither day is given; `recent` when absent. */
  readonly range?: DagRange | undefined;
}

/** A list of AND-ed SQL conditions over `agents ag LEFT JOIN sessions s`. */
interface DagConditions {
  readonly clauses: readonly string[];
  readonly params: readonly string[];
}

const AGENTS_WITH_SESSION = 'agents ag LEFT JOIN sessions s ON s.id = ag.session_id';

const whereOf = ({ clauses }: DagConditions): string =>
  clauses.length === 0 ? '' : `WHERE ${clauses.join(' AND ')}`;

/**
 * Every condition but the days. The search is `instr`, not `LIKE`, so a `%` or
 * a `_` the reader typed is itself. All values are bound.
 */
function dagConditions(filter: GlobalDagFilter): DagConditions {
  const clauses: string[] = [];
  const params: string[] = [];
  const add = (clause: string, ...values: string[]): void => {
    clauses.push(clause);
    params.push(...values);
  };
  if (filter.project !== undefined) add('s.project_slug = ?', filter.project);
  if (filter.session !== undefined) add('ag.session_id = ?', filter.session);
  if (filter.status !== undefined) add('ag.status = ?', filter.status);
  if (filter.search !== undefined) {
    add(
      "(instr(lower(COALESCE(ag.description, '')), lower(?)) > 0" +
        " OR instr(lower(COALESCE(ag.subagent_type, '')), lower(?)) > 0" +
        ' OR instr(lower(ag.id), lower(?)) > 0)',
      filter.search,
      filter.search,
      filter.search,
    );
  }
  return { clauses, params };
}

/** The UTC days a read is limited to, and which kind of range they came from. */
type DagWindow = Pick<DagScopeDto, 'range' | 'from' | 'to'>;

/**
 * The window of a request. The default one is {@link DEFAULT_DAG_RANGE_DAYS}
 * days ending on the newest day with activity among the agents the other
 * conditions select. It hangs on the data and not on the clock, so a request
 * for a project that has been quiet for a year still shows that project's last
 * month, and the same store always gives the same answer. When none of those
 * agents carries a date there is no day to end on, and no window.
 */
function dagWindow(
  db: SqliteDatabase,
  filter: GlobalDagFilter,
  conditions: DagConditions,
): DagWindow {
  if (filter.from !== undefined || filter.to !== undefined) {
    return { range: 'custom', from: filter.from ?? null, to: filter.to ?? null };
  }
  if (filter.range === 'all') {
    return { range: 'all', from: null, to: null };
  }
  const { from, to } = db
    .prepare(
      `SELECT date(newest, ?) AS "from", date(newest) AS "to"
       FROM (SELECT MAX(${AGENT_INSTANT}) AS newest FROM ${AGENTS_WITH_SESSION} ${whereOf(conditions)})`,
    )
    .get(`-${DEFAULT_DAG_RANGE_DAYS - 1} days`, ...conditions.params) as {
    from: string | null;
    to: string | null;
  };
  return { range: 'recent', from, to };
}

/** `conditions` narrowed to a window. An agent without a date is on no day. */
function withinWindow(conditions: DagConditions, window: DagWindow): DagConditions {
  const clauses = [...conditions.clauses];
  const params = [...conditions.params];
  if (window.from !== null) {
    clauses.push(`${AGENT_INSTANT} >= ?`);
    params.push(window.from);
  }
  if (window.to !== null) {
    // 'U' follows the 'T' of every canonical instant, so this takes the whole
    // of the last day and nothing after it.
    clauses.push(`${AGENT_INSTANT} < ? || 'U'`);
    params.push(window.to);
  }
  return { clauses, params };
}

type DagTotals = Pick<
  GlobalDagDto['counts'],
  'totalSessions' | 'totalAgents' | 'totalEdges' | 'edgesAcrossScope'
>;

/** The totals of a scope, before the node cap. */
function dagTotals(db: SqliteDatabase, scope: DagConditions, recordedAgents: number): DagTotals {
  if (scope.clauses.length === 0) {
    // Nothing limits the read, so the totals are the tables themselves: a
    // session without agents and an edge with neither end recorded count too.
    const count = (table: string): number =>
      (db.prepare(`SELECT COUNT(*) AS c FROM ${table}`).get() as { c: number }).c;
    return {
      totalSessions: count('sessions'),
      totalAgents: recordedAgents,
      totalEdges: count('orchestration_edges'),
      edgesAcrossScope: 0,
    };
  }
  const agents = db
    .prepare(
      `SELECT COUNT(DISTINCT ag.session_id) AS totalSessions, COUNT(*) AS totalAgents
       FROM ${AGENTS_WITH_SESSION} ${whereOf(scope)}`,
    )
    .get(...scope.params) as Pick<DagTotals, 'totalSessions' | 'totalAgents'>;
  const edges = db
    .prepare(
      `WITH scope AS MATERIALIZED (
         SELECT ag.id AS id FROM ${AGENTS_WITH_SESSION} ${whereOf(scope)}
       ), touching AS (
         SELECT
           (e.parent_agent_id NOT IN (SELECT id FROM scope)
             AND EXISTS (SELECT 1 FROM agents p WHERE p.id = e.parent_agent_id))
           OR (e.child_agent_id NOT IN (SELECT id FROM scope)
             AND EXISTS (SELECT 1 FROM agents c WHERE c.id = e.child_agent_id)) AS across
         FROM orchestration_edges e
         WHERE e.parent_agent_id IN (SELECT id FROM scope)
            OR e.child_agent_id IN (SELECT id FROM scope)
       )
       SELECT COUNT(*) FILTER (WHERE NOT across) AS totalEdges,
              COUNT(*) FILTER (WHERE across) AS edgesAcrossScope
       FROM touching`,
    )
    .get(...scope.params) as Pick<DagTotals, 'totalEdges' | 'edgesAcrossScope'>;
  return { ...agents, ...edges };
}

/**
 * The persisted cross-session DAG, capped at `nodeLimit` recent-first agent
 * nodes. Returned edges are those whose BOTH endpoints made the cap, so no
 * returned edge names an agent outside `nodes`. Each node's `parentAgentId`
 * is NOT subject to the cap: it is the persisted data fact served as-is, so a
 * capped read can carry a node whose parent fell outside the returned set
 * (F4, 2026-09-26). That is deliberate - the subagent tree is a data fact,
 * not a UI reconstruction - and the client draws its links from `edges`, which
 * is the capped surface. `counts` carries the full totals and a `truncated`
 * flag so the cap is always visible, never silent.
 *
 * DAG-2: a filter selects agents, and the same rule holds for what it leaves
 * out. An agent whose parent does not match is drawn without that edge: the
 * edge is not returned, because one of its ends is not in `nodes`; the node
 * keeps the `parentAgentId` the store holds; the parent is not pulled in, and
 * the agent is not attached to a grandparent that does match, because the store
 * holds no such edge. `counts.edgesAcrossScope` says how many edges this left
 * out, and `scope` says what the read was limited to, the default range
 * included.
 */
export function getGlobalDag(
  db: SqliteDatabase,
  nodeLimit: number,
  filter: GlobalDagFilter = {},
  probe?: GlobalDagProbe,
): GlobalDagDto {
  const recordedAgents = (db.prepare('SELECT COUNT(*) AS c FROM agents').get() as { c: number }).c;
  const conditions = dagConditions(filter);
  const window = dagWindow(db, filter, conditions);
  const selected = withinWindow(conditions, window);
  const totals = dagTotals(db, selected, recordedAgents);
  const scope: DagScopeDto = {
    ...window,
    project: filter.project ?? null,
    status: filter.status ?? null,
    session: filter.session ?? null,
    q: filter.search ?? null,
    recordedAgents,
  };
  // Resolve WHICH agents make the cap first, then inject the id list into
  // every scan - the sessionSummarySelect idiom. The previous shape priced
  // and grouped the WHOLE token_usage table regardless of nodeLimit (SQLite
  // cannot push the LIMIT through the LEFT JOIN onto the GROUP BY subquery),
  // making the response scale with corpus size instead of response size
  // (measured: 432 ms over a 752k-row usage table for the same payload).
  // The selection reads `agents` and `sessions` only and never touches
  // token_usage. Usage is then priced per SELECTED session
  // through `dagUsageBySession` (cached by ingest_seq). Parameter count is bounded by
  // MAX_DAG_NODE_LIMIT (5000) bound twice per statement - well under
  // SQLite's default variable cap (32766).
  const ids = (
    db
      .prepare(
        // SA-Z1: the cap keeps the most recent agents by INSTANT; a raw-text
        // order would keep an older agent and drop a newer one while
        // `truncated` presents the cap as the recent-first cut it claims.
        `SELECT ag.id AS id FROM ${AGENTS_WITH_SESSION}
         ${whereOf(selected)}
         ORDER BY ${AGENT_RECENCY_ORDER}
         LIMIT ?`,
      )
      .all(...selected.params, nodeLimit) as Array<{ id: string }>
  ).map((row) => row.id);
  const counts = (returnedAgents: number, returnedEdges: number): GlobalDagDto['counts'] => ({
    ...totals,
    returnedAgents,
    returnedEdges,
    // Same arithmetic as before the id-list rewrite: a zero-node selection
    // over a non-empty agents table is honestly truncated.
    truncated: returnedAgents < totals.totalAgents,
  });
  if (ids.length === 0) {
    // An empty IN () list is invalid SQLite - and with no selected nodes
    // there is nothing to price and no edge can have both endpoints.
    return { nodes: [], edges: [], sessions: [], counts: counts(0, 0), scope };
  }
  const idList = `(${ids.map(() => '?').join(', ')})`;
  const agentRows = db
    .prepare(
      `SELECT
         ag.id AS id, ag.session_id AS session_id, ag.type AS type,
         ag.subagent_type AS subagent_type, ag.description AS description,
         ag.status AS status, ag.status_source AS status_source,
         ag.status_at AS status_at, ag.ended_as AS ended_as,
         ag.outcome_cause AS outcome_cause,
         ag.parent_agent_id AS parent_agent_id,
         ag.first_seen_at AS first_seen_at, ag.last_seen_at AS last_seen_at,
         s.ingest_seq AS ingest_seq, s.title AS session_title,
         s.custom_title AS session_custom_title,
         s.credential_kind AS session_credential_kind
       FROM ${AGENTS_WITH_SESSION}
       WHERE ag.id IN ${idList}
       ORDER BY ${AGENT_RECENCY_ORDER}`,
    )
    .all(...ids) as DagAgentRow[];
  const bySession = dagUsageBySession(db, agentRows, probe);
  const nodes = agentRows.map((row) => {
    // Scoped to the agent's OWN session, as the session tree scopes it: a
    // usage row in another session that names this agent id is that
    // session's unattributed usage, never this node's (no FK forbids it).
    const session = bySession.get(row.session_id);
    const used = session?.usage.get(row.id);
    const nodeRow: AgentNodeRow = {
      id: row.id,
      session_id: row.session_id,
      type: row.type,
      subagent_type: row.subagent_type,
      description: row.description,
      status: row.status,
      status_source: row.status_source,
      status_at: row.status_at,
      ended_as: row.ended_as,
      outcome_cause: row.outcome_cause,
      parent_agent_id: row.parent_agent_id,
      first_seen_at: row.first_seen_at,
      last_seen_at: row.last_seen_at,
      total_tokens: used?.total_tokens ?? 0,
      cost_usd: used?.cost_usd ?? 0,
      unpriced_tokens: used?.unpriced_tokens ?? 0,
    };
    return toAgentNode(nodeRow, session?.models.get(row.id));
  });
  // The edge scan reuses the SAME resolved id list instead of re-deriving the
  // selection with a second ORDER BY/LIMIT subquery - nodes and edges can
  // never disagree about membership.
  const edgeRows = db
    .prepare(
      `SELECT ${EDGE_COLUMNS}
       FROM orchestration_edges
       WHERE parent_agent_id IN ${idList}
         AND child_agent_id IN ${idList}
       ORDER BY id ASC`,
    )
    .all(...ids, ...ids) as EdgeRow[];
  return {
    nodes,
    edges: edgeRows.map(toEdge),
    sessions: sessionsOf(agentRows),
    counts: counts(nodes.length, edgeRows.length),
    scope,
  };
}
