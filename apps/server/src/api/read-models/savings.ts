/**
 * M-9 aggregate half: corpus-wide delegation savings and its cache.
 *
 * Split out of `api/queries.ts` (ARC-4, 2026-11-19), which stays the public
 * entry point and re-exports this module. The cost and honesty rules that
 * govern every read here are documented at the top of that file.
 */
import {
  MAX_AGGREGATE_SKIPPED_SAMPLE,
  type AggregateDelegationSavingsDto,
  type AggregateSavingsSkipDto,
} from '@agenthropic/shared';
import { PricingError, computeDelegationSavings } from '@agenthropic/core';
import type { DedupedUsage, ParsedAgent, ParsedSession, PricingEntry } from '@agenthropic/core';
import type { SqliteDatabase } from '../../db/connection';
import { ledgerEpoch } from '../../db/ledger-epoch';
import { byBinary, type CostSummaryFilter } from './cost';

/* -------------------------------------------------------------------------
 * M-9 (aggregate half) — corpus-wide delegation savings.
 *
 * The per-session route answers the same counterfactual from the JSONL
 * substrate. This one answers it from the STORED ROWS, and deliberately so:
 * a KPI on the cost page cannot re-parse every transcript in the corpus on
 * each cold request, and the DB is the project's declared ground truth for
 * token counts. Both paths feed the SAME pure `computeDelegationSavings`, so
 * the only question is whether the reconstruction below is faithful.
 *
 * It is, mechanically, for any session ingested by this server:
 *   - `token_usage` stores a complete (message_id, bucket) matrix — all five
 *     buckets, zero-token ones included — with the message-level settled
 *     `model` and `occurred_at` replicated across the five rows, so grouping
 *     by message_id reproduces a `DedupedUsage` exactly (see db/token-usage.ts);
 *   - the estimator reads only `{id, type, parentAgentId}` off each agent plus
 *     the usage rows — never `startedAt`/`endedAt`/`subagentType`/`edges`;
 *   - the one real translation is the main-agent key (see `mainAgentIds`).
 * `api-aggregate-savings-equivalence.test.ts` proves it end to end: ingest a
 * fixture, then assert this function equals the substrate-parsed per-session
 * figure to the micro-dollar.
 *
 * Where the two CAN diverge is where the database itself lacks the rows, and
 * every such case is either reported or provably zero:
 *   1. M-12 cross-session `message_id` ownership — when two transcripts (fork
 *      or resume) carry the same message id, the earlier-starting session
 *      keeps it (DAT-15; ties to the smaller session id) and the loser's rows
 *      are not written at all, or are deleted when the owner arrives later. The aggregate therefore
 *      counts that usage once, under the owning session; a per-session
 *      substrate analysis of the LOSING session counts it too. This one is not
 *      countable from the DB (the loser leaves no row) — the server's
 *      cross-session collision counter is the place that fact is surfaced.
 *   2. Hand-run retention tooling CAN prune `token_usage` (acknowledgeCostLoss;
 *      the server's signed policy never does) but never `agents`, so such a
 *      session can keep subagents with no usage. Those price to $0 honestly (no rows, no
 *      cost, no hypothetical) rather than erroring.
 *   3. A residual-cycle `parent_agent_id` nulled at ingest makes a subagent's
 *      top-tier model underivable — it self-reports in `subagentsSkipped`.
 *   4. Sessions on disk that were never ingested are outside `sessionsTotal`
 *      entirely, exactly as they are for every other DB-backed figure.
 * ------------------------------------------------------------------------- */

/**
 * The scan's universe, with each session's change stamp. A session with no
 * persisted subagent cannot contribute a cent — the estimator sums over
 * `type = 'subagent'` agents only — so it is left out of the scan and
 * reported as a measured zero (`sessionsTotal - sessionsWithSubagents`),
 * never as a gap.
 *
 * LEFT JOIN, not JOIN: this connection enforces the `agents.session_id`
 * foreign key, but a foreign writer (a hand-run sqlite3 repair) need not, and
 * an agent whose session row is missing must still be counted exactly as it
 * was before the cache existed. Such a session carries a NULL stamp and is
 * never served from the cache (see {@link UNSTAMPED}).
 *
 * The ORDER BY is load-bearing: totals are summed in this order, and binary
 * `session_id` order is the order the pre-cache single-scan reader summed in,
 * so the floating-point totals stay bit-identical to it.
 */
const DELEGATING_SESSIONS_SQL = `
  SELECT d.session_id AS session_id, s.ingest_seq AS ingest_seq
  FROM (SELECT DISTINCT session_id FROM agents WHERE type = 'subagent') d
  LEFT JOIN sessions s ON s.id = d.session_id
  ORDER BY d.session_id ASC
`;

/**
 * A day window as the read below applies it: inclusive UTC days, `YYYY-MM-DD`,
 * already validated by the caller ({@link CostSummaryFilter}).
 */
interface DayWindow {
  readonly from?: string;
  readonly to?: string;
}

/**
 * `token_usage` rows dated inside `window`, as a WHERE fragment over the
 * `occurred_at` index and its bound parameters. Stored timestamps are
 * canonical (`YYYY-MM-DDTHH:MM:SS.sssZ`, migrations 14 and 15), so text order
 * is time order and a row's UTC day is its first ten characters: every instant
 * of day D sorts at or above the bare `D`, and below `D` followed by `U`, the
 * character after the `T` that follows the day. That is the summary's
 * inclusive-day rule, spelled as an index range instead of a `substr`.
 */
function datedInWindowSql(window: DayWindow): { readonly sql: string; readonly params: string[] } {
  const conditions = ['occurred_at IS NOT NULL'];
  const params: string[] = [];
  if (window.from !== undefined) {
    conditions.push('occurred_at >= ?');
    params.push(window.from);
  }
  if (window.to !== undefined) {
    conditions.push('occurred_at < ?');
    params.push(`${window.to}U`);
  }
  return { sql: conditions.join(' AND '), params };
}

/**
 * The scan's universe inside a scope (2026-12-24): {@link DELEGATING_SESSIONS_SQL}
 * narrowed to one project and, inside a day window, to the sessions that hold
 * a usage row dated in the window or one with no date at all. That second
 * narrowing is a superset filter, not the rule: which sessions count as
 * delegating in the window is decided per message in
 * {@link priceDelegatingSession}. It only spares a "today" read from
 * rebuilding every session the corpus ever held; the undated arm keeps the
 * sessions whose undated usage the scope has to report.
 */
function scopedDelegatingSessionsSql(
  project: string | undefined,
  window: DayWindow | null,
): { readonly sql: string; readonly params: string[] } {
  const conditions: string[] = [];
  const params: string[] = [];
  if (project !== undefined) {
    conditions.push('s.project_slug = ?');
    params.push(project);
  }
  if (window !== null) {
    const dated = datedInWindowSql(window);
    conditions.push(
      `d.session_id IN (SELECT session_id FROM token_usage WHERE occurred_at IS NULL
                        UNION SELECT session_id FROM token_usage WHERE ${dated.sql})`,
    );
    params.push(...dated.params);
  }
  return {
    sql: `
  SELECT d.session_id AS session_id, s.ingest_seq AS ingest_seq
  FROM (SELECT DISTINCT session_id FROM agents WHERE type = 'subagent') d
  LEFT JOIN sessions s ON s.id = d.session_id
  WHERE ${conditions.join(' AND ')}
  ORDER BY d.session_id ASC
`,
    params,
  };
}

/**
 * The session rows a scope counts in `sessionsTotal`: those of the project,
 * and inside a day window only those with some usage dated in it. A subquery,
 * so `untypedAgents` is counted over exactly the same sessions.
 */
function sessionsInScopeSql(
  project: string | undefined,
  window: DayWindow | null,
): { readonly sql: string; readonly params: string[] } {
  const conditions: string[] = [];
  const params: string[] = [];
  if (project !== undefined) {
    conditions.push('project_slug = ?');
    params.push(project);
  }
  if (window !== null) {
    const dated = datedInWindowSql(window);
    conditions.push(`id IN (SELECT session_id FROM token_usage WHERE ${dated.sql})`);
    params.push(...dated.params);
  }
  return { sql: `SELECT id FROM sessions WHERE ${conditions.join(' AND ')}`, params };
}

interface DelegatingSessionRow {
  readonly session_id: string;
  readonly ingest_seq: number | null;
}

interface DelegationAgentRow {
  readonly id: string;
  readonly type: ParsedAgent['type'];
  readonly subagent_type: string | null;
  readonly parent_agent_id: string | null;
}

/**
 * Agents of ONE delegating session. The `type IN (...)` filter is not
 * cosmetic: the column is nullable and a NULL type has no meaning in the
 * estimator's tree walk. Such rows are counted separately (`untypedAgents`)
 * so their exclusion is stated rather than silently applied.
 */
const DELEGATION_AGENTS_SQL = `
  SELECT id, type, subagent_type, parent_agent_id
  FROM agents
  WHERE session_id = ? AND type IN ('main', 'subagent')
  ORDER BY id ASC
`;

interface DelegationUsageRow {
  readonly message_id: string;
  readonly agent_id: string | null;
  readonly model: string;
  readonly occurred_at: string;
  readonly undated_rows: number;
  readonly input: number;
  readonly output: number;
  readonly cache_read: number;
  readonly cache_write_5m: number;
  readonly cache_write_1h: number;
}

/**
 * One row per stored message of ONE session — the DB's own dedup, since
 * ingest already collapsed each `message.id` to its per-bucket maximum before
 * writing. Scoped by `session_id`, so it is an `idx_token_usage_session_id`
 * range read bounded by that session's rows, not a corpus-wide GROUP BY.
 *
 * The `MAX()`s over `agent_id`/`model`/`occurred_at` are identities on
 * anything this server wrote (the writer settles all three at MESSAGE level
 * and replicates them across the five bucket rows); they exist so a
 * hand-inserted row set that disagrees resolves deterministically instead of
 * depending on scan order. `undated_rows` counts the timestamps SQLite cannot
 * price against — the session carrying any is excluded and named, never priced
 * from an empty date; inside a day window only those messages are left out,
 * and reported in the scope (see {@link priceDelegatingSession}).
 */
const DELEGATION_USAGE_SQL = `
  SELECT
    message_id,
    MAX(agent_id) AS agent_id,
    MAX(model) AS model,
    COALESCE(MAX(occurred_at), '') AS occurred_at,
    SUM(CASE WHEN occurred_at IS NULL THEN 1 ELSE 0 END) AS undated_rows,
    SUM(CASE WHEN bucket = 'input' THEN tokens ELSE 0 END) AS input,
    SUM(CASE WHEN bucket = 'output' THEN tokens ELSE 0 END) AS output,
    SUM(CASE WHEN bucket = 'cache_read' THEN tokens ELSE 0 END) AS cache_read,
    SUM(CASE WHEN bucket = 'cache_write_5m' THEN tokens ELSE 0 END) AS cache_write_5m,
    SUM(CASE WHEN bucket = 'cache_write_1h' THEN tokens ELSE 0 END) AS cache_write_1h
  FROM token_usage
  WHERE session_id = ?
  GROUP BY message_id
  ORDER BY message_id ASC
`;

/** A prepared statement on {@link SqliteDatabase}. */
type SqliteStatement = ReturnType<SqliteDatabase['prepare']>;

/**
 * What one delegating session contributes to the aggregate. `idle` exists only
 * inside a day window: the session delegated, but none of its subagents' usage
 * falls in the window, so it does not count as delegating there.
 * `undatedTokens` is its subagent usage with no timestamp, which a window
 * leaves out and the scope reports; always 0 outside a window.
 */
type SessionSavingsOutcome = { readonly undatedTokens: number } & (
  | {
      readonly kind: 'priced';
      readonly actualUsd: number;
      readonly hypotheticalUsd: number;
      readonly savingsUsd: number;
      readonly subagentsPriced: number;
      readonly subagentsSkipped: number;
      readonly hypotheticalModels: readonly string[];
    }
  | { readonly kind: 'skipped'; readonly skip: AggregateSavingsSkipDto }
  | { readonly kind: 'idle' }
);

/** A UTC day inside `window`, both ends included; text order is day order. */
function dayInWindow(day: string, window: DayWindow): boolean {
  return (
    (window.from === undefined || day >= window.from) &&
    (window.to === undefined || day <= window.to)
  );
}

/**
 * Rebuild one session as a `ParsedSession`-shaped value straight off the
 * stored rows, and price it. Module-private on purpose: the placeholder
 * timestamps below must never reach a DTO.
 */
function priceDelegatingSession(
  agentsStmt: SqliteStatement,
  usageStmt: SqliteStatement,
  sessionId: string,
  pricing: readonly PricingEntry[],
  savingsOptions: { readonly topTierModel?: string },
  window: DayWindow | null,
): SessionSavingsOutcome {
  const agents: ParsedAgent[] = [];
  // The main-agent ids of THIS session. Scoped per session on purpose (the
  // pre-cache reader used one corpus-wide set): a usage row that names
  // another session's main agent is this session's unattributed usage, never
  // that agent's — the same rule the session tree and the global DAG apply —
  // and per-session scope is what lets one session be repriced alone.
  // Typed to accept the nullable usage column: `has(null)` is false and the
  // false arm returns that same null, so the inversion below needs no separate
  // null guard for usage rows that carry no agent id.
  const mainAgentIds = new Set<string | null>();
  const subagentIds = new Set<string | null>();
  for (const row of agentsStmt.all(sessionId) as DelegationAgentRow[]) {
    agents.push({
      id: row.id,
      type: row.type,
      subagentType: row.subagent_type,
      parentAgentId: row.parent_agent_id,
      // NOT measurements, and never presented as any. `computeDelegationSavings`
      // reads neither field; they exist only to satisfy `ParsedAgent`. Empty
      // strings rather than a fabricated timestamp, so a future core version
      // that starts reading them fails loudly instead of pricing a lie.
      startedAt: '',
      endedAt: '',
    });
    if (row.type === 'main') mainAgentIds.add(row.id);
    else subagentIds.add(row.id);
  }

  let undatedRows = 0;
  const usage: DedupedUsage[] = [];
  // Inside a day window (2026-12-24): the messages that enter the sums, the
  // subagents that own at least one of them, and the subagent tokens no day
  // can claim. A message is undated when any of its rows is - the writer
  // dates all five alike - and dated otherwise, on the UTC day its canonical
  // timestamp starts with.
  const admitted = new Set<string>();
  const activeSubagents = new Set<string | null>();
  let undatedTokens = 0;
  for (const row of usageStmt.all(sessionId) as DelegationUsageRow[]) {
    undatedRows += row.undated_rows;
    // The one mandatory translation. Ingest stores the MAIN agent's usage
    // under that agent's id, while the parser — and therefore the estimator —
    // keys main-transcript usage as `null`. Without inverting it here, every
    // subagent whose nearest usage-bearing ancestor is the main agent would
    // be reported as having no derivable top-tier model.
    const agentId = mainAgentIds.has(row.agent_id) ? null : row.agent_id;
    usage.push({
      messageId: row.message_id,
      model: row.model,
      timestamp: row.occurred_at,
      agentId,
      usage: {
        input: row.input,
        output: row.output,
        cacheRead: row.cache_read,
        cacheWrite5m: row.cache_write_5m,
        cacheWrite1h: row.cache_write_1h,
      },
    });
    if (window === null || !subagentIds.has(agentId)) continue;
    if (row.undated_rows > 0) {
      undatedTokens +=
        row.input + row.output + row.cache_read + row.cache_write_5m + row.cache_write_1h;
    } else if (dayInWindow(row.occurred_at.slice(0, 10), window)) {
      admitted.add(row.message_id);
      activeSubagents.add(agentId);
    }
  }

  if (window !== null && activeSubagents.size === 0) {
    // Delegated, but not in this window: no subagent usage falls in it.
    return { kind: 'idle', undatedTokens };
  }
  if (window === null && undatedRows > 0) {
    // Pricing is date-driven; an empty timestamp has no rate, and inventing
    // one (say, "now") would silently reprice history. Inside a window the
    // undated messages are left out instead and reported in the scope.
    return {
      kind: 'skipped',
      undatedTokens,
      skip: {
        sessionId,
        reason: 'undated-usage',
        detail: `${String(undatedRows)} stored usage row(s) carry no timestamp, so no dated rate applies`,
      },
    };
  }
  try {
    const result = computeDelegationSavings(
      {
        sessionId,
        agents,
        // The estimator walks `parentAgentId`; it never reads `edges`. An
        // equivalence test guards that claim against a core change.
        edges: [],
        usage,
      } satisfies ParsedSession,
      pricing,
      window === null
        ? savingsOptions
        : { ...savingsOptions, pricedUsage: (row) => admitted.has(row.messageId) },
    );
    // Inside a window only the subagents with usage in it are counted; the
    // others priced to exactly $0 above and add nothing to the sums either.
    const perAgent =
      window === null
        ? result.perAgent
        : result.perAgent.filter((agent) => activeSubagents.has(agent.agentId));
    const skippedAgentIds =
      window === null
        ? result.skippedAgentIds
        : result.skippedAgentIds.filter((agentId) => activeSubagents.has(agentId));
    return {
      kind: 'priced',
      undatedTokens,
      actualUsd: result.actualUsd,
      hypotheticalUsd: result.hypotheticalUsd,
      savingsUsd: result.savingsUsd,
      subagentsPriced: perAgent.length,
      subagentsSkipped: skippedAgentIds.length,
      hypotheticalModels: perAgent.map((agent) => agent.hypotheticalModel),
    };
  } catch (error) {
    if (!(error instanceof PricingError)) throw error; // → uniform detail-free 500
    return {
      kind: 'skipped',
      undatedTokens,
      skip: { sessionId, reason: 'unpriceable', detail: error.message },
    };
  }
}

/**
 * Marker for a delegating session whose `sessions` row is missing (see
 * {@link DELEGATING_SESSIONS_SQL}). No real stamp is negative — migration 22
 * CHECKs `ingest_seq >= 0` — so it can never match a cached stamp, and such a
 * session is recomputed on every request instead of trusted.
 */
export const UNSTAMPED = -1;

/** One session's cached outcome, valid only while its stamp is `seq`. */
interface CachedSessionOutcome {
  readonly seq: number;
  readonly outcome: SessionSavingsOutcome;
}

interface DelegationSavingsCacheEntry {
  /** Everything that reprices EVERY session at once; see the cache note. */
  readonly globalKey: string;
  /**
   * Per day window ({@link windowKeyOf}), each session's outcome under it. The
   * all-time map sits under {@link ALL_TIME}; see the cache note for the bound.
   */
  readonly windows: Map<string, Map<string, CachedSessionOutcome>>;
}

/** The cache's view of a day window: JSON over a fixed-order pair. */
function windowKeyOf(window: DayWindow | null): string {
  return JSON.stringify([window?.from ?? null, window?.to ?? null]);
}

/** The key of the all-time map, the one a window can never evict. */
const ALL_TIME = windowKeyOf(null);

/**
 * How many DAY-WINDOW maps one connection keeps besides the all-time map, most
 * recently used first out of the door last. PROVISIONAL, like the summary's one
 * slot: the cost page asks for one window at a time and a reader flips between
 * a handful, so four covers today / 7 days / 30 days / one custom range.
 */
export const MAX_CACHED_SAVINGS_WINDOWS = 4;

/**
 * Incremental cache for the aggregate (row-1 performance work, 2026-11-13).
 *
 * WHY. The pre-cache reader re-priced every delegating session on every
 * request: one corpus-wide GROUP BY over `token_usage` plus the estimator per
 * session. Measured on the owner's real corpus (scratch copy, 2026-11-12)
 * that scan alone took 80-142 s wall under machine load, and the cost-summary
 * style key (`total_changes()`) moves on every ingest tick, so a
 * whole-answer memo would almost never hit on a live server.
 *
 * HOW. Each session's outcome is cached with the session's `ingest_seq`
 * stamp. Migration 22's triggers bump that stamp on every INSERT and every
 * value-changing UPDATE of the session row or of its agents, usage rows or
 * spawn edges — exactly the rows a session's figure reads, because agents and
 * usage rows never move between sessions (both upserts leave `session_id`
 * untouched). A request lists the delegating sessions with their stamps (one
 * index-friendly read of `agents`), recomputes only the sessions whose stamp
 * moved or that are new, drops sessions that stopped delegating, and sums.
 * An actively ingesting server therefore reprices one or two live sessions
 * per request instead of the corpus.
 *
 * WHAT THE STAMP CANNOT SEE, and what covers it — all folded into
 * `globalKey`, any change of which flushes every session:
 * - DELETEs bump no stamp. This process deletes ledger rows only through
 *   retention, which bumps the in-process ledger epoch (`db/ledger-epoch.ts`).
 * - Another connection's INSERTs and UPDATEs do bump stamps (the triggers
 *   live in the schema), but its DELETEs do not and its epoch is not ours;
 *   `PRAGMA data_version` moves on any foreign commit, so it rides in the
 *   key exactly as it does in the cost-summary key.
 * - Pricing and the routing override reprice every session; both ride in the
 *   key verbatim. `pricing` is the caller's argument, not a table read, so
 *   whatever the caller priced with is what the key fingerprints.
 *
 * THE SCOPE (2026-12-24). A project only SELECTS sessions - it never changes
 * what one session contributes - so it is in no key: a project read serves and
 * refreshes the same per-session outcomes an unscoped read does. It also must
 * not evict anything, so a project read updates the sessions it listed in a
 * copy of the map and leaves every other session's entry as it was; only a
 * read over every project rebuilds the map from its listing, which is what
 * drops a session that stopped delegating. A day window DOES change a
 * session's outcome, so each window has its own map, keyed by its bounds. The
 * bound: the all-time map plus at most {@link MAX_CACHED_SAVINGS_WINDOWS}
 * window maps, least recently used evicted first, each holding at most one
 * entry per delegating session. A window read never evicts the all-time map,
 * the one whose cold rebuild is the slow one.
 *
 * The transaction caveat of {@link costSummaryStateKey} applies unchanged: an
 * outcome computed INSIDE a transaction that later rolls back can outlive it.
 * No HTTP handler can run inside ingest's or retention's transaction on this
 * synchronous handle, so it is not reachable through the server.
 */
const delegationSavingsCache = new WeakMap<SqliteDatabase, DelegationSavingsCacheEntry>();

/**
 * Execution-count seam for the cache tests, in the spirit of
 * {@link CostSummaryProbe}: `onSessionPriced` fires exactly when one session
 * is actually rebuilt and priced, and never for a session served from cache.
 */
export interface DelegationSavingsProbe {
  onSessionPriced(sessionId: string): void;
}

export interface AggregateDelegationSavingsOptions {
  /** WP-C5 rule-1 routing override, passed straight through to the estimator. */
  readonly topTierModel?: string;
  /**
   * The cost page's scope (2026-12-24), validated by the caller exactly as the
   * cost summary's is. Absent, or empty, is the whole corpus and all time.
   */
  readonly scope?: CostSummaryFilter;
}

/**
 * Corpus-wide delegation savings (M-9). Never refuses on account of one bad
 * session and never quietly drops one either: a session whose usage cannot be
 * priced is excluded from the sums AND named in `skippedSessions` with the
 * pricing error that caused it, so the reader can see the aggregate's true
 * scope. That follows the house precedent — `getCostSummary` reports
 * `unpricedTokens` rather than withholding the whole figure — and it is the
 * only choice that scales: on a corpus of hundreds of sessions, refusing
 * everything because one names an unknown model would make the KPI useless
 * exactly when it matters.
 */
export function getAggregateDelegationSavings(
  db: SqliteDatabase,
  pricing: readonly PricingEntry[],
  options: AggregateDelegationSavingsOptions = {},
  probe?: DelegationSavingsProbe,
): AggregateDelegationSavingsDto {
  const scope: CostSummaryFilter = options.scope ?? {};
  const { from, to, project } = scope;
  const window: DayWindow | null =
    from === undefined && to === undefined
      ? null
      : { ...(from === undefined ? {} : { from }), ...(to === undefined ? {} : { to }) };
  const scoped = window !== null || project !== undefined;

  const countOf = (sql: string, params: readonly string[] = []): number =>
    (db.prepare(sql).get(...params) as { n: number }).n;
  // Unscoped, the two counters are the statements they always were.
  const inScope = scoped ? sessionsInScopeSql(project, window) : null;
  const sessionsTotal =
    inScope === null
      ? countOf('SELECT COUNT(*) AS n FROM sessions')
      : countOf(`SELECT COUNT(*) AS n FROM (${inScope.sql})`, inScope.params);
  const untypedAgents =
    inScope === null
      ? countOf('SELECT COUNT(*) AS n FROM agents WHERE type IS NULL')
      : countOf(
          `SELECT COUNT(*) AS n FROM agents WHERE type IS NULL AND session_id IN (${inScope.sql})`,
          inScope.params,
        );
  const savingsOptions =
    options.topTierModel === undefined ? {} : { topTierModel: options.topTierModel };

  const dataVersion = db.pragma('data_version', { simple: true }) as number;
  const globalKey = JSON.stringify([
    dataVersion,
    ledgerEpoch(db),
    options.topTierModel ?? null,
    pricing,
  ]);
  const previous = delegationSavingsCache.get(db);
  const windows =
    previous?.globalKey === globalKey
      ? previous.windows
      : new Map<string, Map<string, CachedSessionOutcome>>();
  const windowKey = windowKeyOf(window);
  const cached = windows.get(windowKey) ?? new Map<string, CachedSessionOutcome>();

  const listing = scoped ? scopedDelegatingSessionsSql(project, window) : null;
  const delegating = (
    listing === null
      ? db.prepare(DELEGATING_SESSIONS_SQL).all()
      : db.prepare(listing.sql).all(...listing.params)
  ) as DelegatingSessionRow[];
  const agentsStmt = db.prepare(DELEGATION_AGENTS_SQL);
  const usageStmt = db.prepare(DELEGATION_USAGE_SQL);
  // Over every project the map is rebuilt from the listing, so a session that
  // stopped delegating (or vanished) drops out instead of lingering in the
  // cache. A project read lists one project only, and rebuilding from that
  // would evict every other project's sessions: it updates a copy instead.
  const perSession =
    project === undefined
      ? new Map<string, CachedSessionOutcome>()
      : new Map<string, CachedSessionOutcome>(cached);

  let actualUsd = 0;
  let hypotheticalUsd = 0;
  let savingsUsd = 0;
  let sessionsWithSubagents = 0;
  let sessionsPriced = 0;
  let subagentsPriced = 0;
  let subagentsSkipped = 0;
  let undatedTokens = 0;
  const hypotheticalModels = new Set<string>();
  const skipped: AggregateSavingsSkipDto[] = [];

  for (const { session_id: sessionId, ingest_seq } of delegating) {
    const seq = ingest_seq ?? UNSTAMPED;
    const hit = cached.get(sessionId);
    let outcome: SessionSavingsOutcome;
    if (hit !== undefined && seq !== UNSTAMPED && hit.seq === seq) {
      outcome = hit.outcome;
    } else {
      probe?.onSessionPriced(sessionId);
      outcome = priceDelegatingSession(
        agentsStmt,
        usageStmt,
        sessionId,
        pricing,
        savingsOptions,
        window,
      );
    }
    perSession.set(sessionId, { seq, outcome });

    undatedTokens += outcome.undatedTokens;
    if (outcome.kind === 'idle') continue;
    sessionsWithSubagents += 1;
    if (outcome.kind === 'skipped') {
      skipped.push(outcome.skip);
      continue;
    }
    sessionsPriced += 1;
    actualUsd += outcome.actualUsd;
    hypotheticalUsd += outcome.hypotheticalUsd;
    savingsUsd += outcome.savingsUsd;
    subagentsPriced += outcome.subagentsPriced;
    subagentsSkipped += outcome.subagentsSkipped;
    for (const model of outcome.hypotheticalModels) hypotheticalModels.add(model);
  }
  // Stored only after every session priced: a non-pricing failure above
  // throws out of the loop and leaves the previous entry in place. Re-inserted
  // so the map's order is recency, then trimmed past the bound - oldest window
  // first, never the all-time map.
  windows.delete(windowKey);
  windows.set(windowKey, perSession);
  const windowMaps = (): number => windows.size - (windows.has(ALL_TIME) ? 1 : 0);
  for (const key of windows.keys()) {
    if (windowMaps() <= MAX_CACHED_SAVINGS_WINDOWS) break;
    if (key !== ALL_TIME) windows.delete(key);
  }
  delegationSavingsCache.set(db, { globalKey, windows });

  return {
    actualUsd,
    hypotheticalUsd,
    savingsUsd,
    isEstimate: true,
    basis: 'stored-usage-rows',
    sessionsTotal,
    sessionsWithSubagents,
    sessionsPriced,
    // The COUNT is authoritative and uncapped; the array is a bounded sample so
    // one KPI request cannot turn a broken corpus into a huge payload.
    skippedSessionCount: skipped.length,
    skippedSessions: skipped.slice(0, MAX_AGGREGATE_SKIPPED_SAMPLE),
    subagentsPriced,
    subagentsSkipped,
    untypedAgents,
    hypotheticalModels: [...hypotheticalModels].sort(byBinary),
    scope: {
      from: from ?? null,
      to: to ?? null,
      project: project ?? null,
      // No dated price applies to a message with no date: all of it unpriced,
      // none of it a dollar figure.
      undatedExcluded: { tokens: undatedTokens, costUsd: 0, unpricedTokens: undatedTokens },
    },
  };
}
