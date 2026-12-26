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
import type { DedupedUsage, ParsedSession, PricingEntry } from '@agenthropic/core';
import type { SqliteDatabase } from '../../db/connection';
import { ledgerDeletes } from '../../db/ledger-deletes';
import { byBinary, type CostSummaryFilter } from './cost';
import {
  createDelegatingSessionCache,
  dayInWindow,
  readDelegatingSession,
} from './delegating-sessions';
import { datedInWindowSql, type DayWindow } from './shared';

export { MAX_CACHED_SAVINGS_WINDOWS, UNSTAMPED } from './delegating-sessions';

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

/** Rebuild one session off the stored rows, and price it. */
function priceDelegatingSession(
  db: SqliteDatabase,
  sessionId: string,
  pricing: readonly PricingEntry[],
  savingsOptions: { readonly topTierModel?: string },
  window: DayWindow | null,
): SessionSavingsOutcome {
  const { agents, subagentIds, messages } = readDelegatingSession(db, sessionId);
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
  for (const message of messages) {
    undatedRows += message.undatedRows;
    usage.push(message.usage);
    const { agentId, messageId, timestamp } = message.usage;
    if (window === null || !subagentIds.has(agentId)) continue;
    if (message.undatedRows > 0) {
      undatedTokens += message.tokens;
    } else if (dayInWindow(timestamp.slice(0, 10), window)) {
      admitted.add(messageId);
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
        agents: [...agents],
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
 * - DELETEs bump no stamp. Migration 39's delete counter
 *   (`db/ledger-deletes.ts`) moves on a delete from any connection, and only
 *   on a delete. `PRAGMA data_version` is deliberately not in the key: it moves
 *   on every commit of the ingest worker's own connection, which would flush
 *   every session on every tick.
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
const delegationSavingsCache = createDelegatingSessionCache<SessionSavingsOutcome>();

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

  const globalKey = JSON.stringify([ledgerDeletes(db), options.topTierModel ?? null, pricing]);
  const outcomes = delegationSavingsCache(db, {
    globalKey,
    project,
    window,
    compute: (sessionId) => {
      probe?.onSessionPriced(sessionId);
      return priceDelegatingSession(db, sessionId, pricing, savingsOptions, window);
    },
  });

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

  for (const outcome of outcomes) {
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
