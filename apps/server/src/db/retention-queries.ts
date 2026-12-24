/**
 * WP-D10 - the SQL behind retention pruning. SELECT + bounded DELETE only, on
 * the two PROJECTION tables; nothing here can reach the append-only substrate
 * or the persisted DAG (see `retention/policy.ts`
 * `RETENTION_PROTECTED_TABLES`).
 *
 * POLICY STATUS: the v1.0 policy is signed (D3, 2026-09-08) - `events` rows
 * older than 90 days expire, `token_usage` is never pruned - and the daily
 * backup timer runs it (L9). Nothing in this file runs unless a rule is
 * configured; `DASHBOARD_RETENTION_EVENTS_DAYS=0` makes the events half a
 * no-op again.
 *
 * BOUNDING. A run must never hold the write lock for an unbounded time on a
 * multi-gigabyte database, so every statement works on a WINDOW: the first
 * `limit` expired rows in `id` order. The window is identified by its greatest
 * id, and the DELETE re-states the same predicate with `id <= maxId`. That set
 * is exactly the window - matches below `maxId` are by construction the ones
 * the window selected - so no id list, and therefore no SQLite host-parameter
 * limit, is involved.
 *
 * EXPIRY. Only rows with a KNOWN timestamp can expire: `occurred_at IS NOT
 * NULL AND occurred_at < cutoff`. A row of unknown age is never deleted by an
 * age rule. ISO-8601 UTC strings compare correctly as text (the same property
 * `api/queries.ts` relies on for dated pricing), so no date parsing is needed.
 *
 * INDEXES. Migration 10 (`retention-scan-indexes`) indexes both tables on
 * `(occurred_at, id)`, so locating expired rows is an index range read, not a
 * table scan. The window SELECT still orders by bare `id`, which that index
 * does not provide, so the engine sorts every expired match: that step is
 * bounded by the expired BACKLOG, not by `@limit`. Reordering the window to
 * `(occurred_at, id)` would remove the sort but also change which rows fill a
 * budget-limited run first - a semantics decision, not a comment fix, so the
 * id-order contract stands until it is made deliberately.
 */
import type { SqliteDatabase } from './connection';
import { bumpLedgerEpoch } from './ledger-epoch';

/** The only tables retention may delete from. */
export type PrunableTable = 'events' | 'token_usage';

/** The bounded set of expired rows a single run will act on. */
export interface ExpiredWindow {
  /** Rows in the window (0 when nothing expired). */
  readonly rowsMatched: number;
  /** Greatest id in the window, or null when the window is empty. */
  readonly maxId: number | null;
  /**
   * True when at least one more expired row lies past the window. It is probed,
   * not inferred from a full window: exactly `limit` expired rows fill the
   * window and leave nothing behind.
   */
  readonly budgetExhausted: boolean;
}

/** Per-model dollar impact of removing a window of `token_usage` rows. */
export interface ModelCostImpact {
  readonly model: string;
  readonly tokens: number;
  readonly costUsd: number;
  readonly unpricedTokens: number;
}

/**
 * What a `token_usage` prune takes off the books. `sessionsPartiallyPruned` is
 * the dangerous case worth naming: a session whose rows straddle the cutoff
 * keeps reporting a total, but a SMALLER one - the exact shape of a silently
 * wrong number, so it is counted and journalled rather than left to be noticed.
 */
export interface CostImpact {
  readonly tokens: number;
  readonly costUsd: number;
  readonly unpricedTokens: number;
  readonly byModel: readonly ModelCostImpact[];
  readonly sessionsAffected: number;
  readonly sessionsPartiallyPruned: number;
}

export const ZERO_COST_IMPACT: CostImpact = {
  tokens: 0,
  costUsd: 0,
  unpricedTokens: 0,
  byModel: [],
  sessionsAffected: 0,
  sessionsPartiallyPruned: 0,
};

/** Expiry predicate, written once and reused so window and DELETE cannot drift. */
const EXPIRED = 'occurred_at IS NOT NULL AND occurred_at < @cutoff';

/**
 * Statements per table, built from literal table names only. The table is a
 * closed union and is never interpolated from a caller-supplied string.
 */
const TABLE_SQL: Record<PrunableTable, { readonly window: string; readonly remove: string }> = {
  events: {
    window: `SELECT COUNT(*) AS rows_matched, MAX(id) AS max_id,
               (SELECT COUNT(*) FROM (SELECT id FROM events WHERE ${EXPIRED}
                                      ORDER BY id LIMIT 1 OFFSET @limit)) AS more_remain
             FROM (SELECT id FROM events WHERE ${EXPIRED} ORDER BY id LIMIT @limit)`,
    remove: `DELETE FROM events WHERE id <= @maxId AND ${EXPIRED}`,
  },
  token_usage: {
    window: `SELECT COUNT(*) AS rows_matched, MAX(id) AS max_id,
               (SELECT COUNT(*) FROM (SELECT id FROM token_usage WHERE ${EXPIRED}
                                      ORDER BY id LIMIT 1 OFFSET @limit)) AS more_remain
             FROM (SELECT id FROM token_usage WHERE ${EXPIRED} ORDER BY id LIMIT @limit)`,
    remove: `DELETE FROM token_usage WHERE id <= @maxId AND ${EXPIRED}`,
  },
};

/**
 * The same dated-rate resolution `api/queries.ts` uses, restricted to the
 * window. Sharing the rule (not the module - that one is the read API's) is
 * what makes the journalled dollars equal the dollars the dashboard reported
 * for those rows before they were deleted.
 */
const WINDOW_COST_SQL = `
  WITH priced AS (
    SELECT
      tu.model AS model,
      tu.tokens AS tokens,
      (
        -- Same rate rule as the dashboard's priced CTE (api/queries.ts): the
        -- LATEST dated row decides, and a rate that is not a finite,
        -- non-negative number is UNPRICED - never a negative, infinite or
        -- text-coerced receipt figure, and never a fallback to an older row.
        -- A row flagged long_prompt is charged at the long-prompt rate of that
        -- same dated row, under the same validity rule; with none recorded it
        -- is unpriced, never charged at the base rate.
        SELECT CASE
          WHEN tu.long_prompt = 1 THEN
            CASE
              WHEN typeof(mp.usd_per_mtok_long) IN ('integer', 'real')
                AND mp.usd_per_mtok_long >= 0
                AND mp.usd_per_mtok_long < 9e999
              THEN mp.usd_per_mtok_long
            END
          WHEN typeof(mp.usd_per_mtok) IN ('integer', 'real')
            AND mp.usd_per_mtok >= 0
            AND mp.usd_per_mtok < 9e999
          THEN mp.usd_per_mtok
        END
        FROM model_pricing mp
        WHERE mp.model = tu.model
          AND mp.bucket = tu.bucket
          AND tu.occurred_at IS NOT NULL
          AND mp.effective_from <= tu.occurred_at
        ORDER BY mp.effective_from DESC
        LIMIT 1
      ) AS rate
    FROM token_usage tu
    WHERE tu.id <= @maxId AND tu.occurred_at IS NOT NULL AND tu.occurred_at < @cutoff
  )
  SELECT
    model,
    SUM(tokens) AS tokens,
    SUM(CASE WHEN rate IS NOT NULL THEN tokens * rate / 1000000.0 ELSE 0 END) AS cost_usd,
    SUM(CASE WHEN rate IS NULL THEN tokens ELSE 0 END) AS unpriced_tokens
  FROM priced
  GROUP BY model
  ORDER BY cost_usd DESC, model ASC
`;

const WINDOW_SESSIONS_SQL = `
  WITH victims AS (
    SELECT DISTINCT session_id
    FROM token_usage
    WHERE id <= @maxId AND occurred_at IS NOT NULL AND occurred_at < @cutoff
  )
  SELECT
    (SELECT COUNT(*) FROM victims) AS sessions_affected,
    (
      SELECT COUNT(*)
      FROM victims v
      WHERE EXISTS (
        SELECT 1 FROM token_usage t
        WHERE t.session_id = v.session_id
          AND NOT (t.id <= @maxId AND t.occurred_at IS NOT NULL AND t.occurred_at < @cutoff)
      )
    ) AS sessions_partially_pruned
`;

/** Locate the bounded window of expired rows. Read-only. */
export function findExpiredWindow(
  db: SqliteDatabase,
  table: PrunableTable,
  cutoff: string,
  limit: number,
): ExpiredWindow {
  const row = db.prepare(TABLE_SQL[table].window).get({ cutoff, limit }) as {
    rows_matched: number;
    max_id: number | null;
    more_remain: number;
  };
  return {
    rowsMatched: row.rows_matched,
    maxId: row.max_id,
    budgetExhausted: row.more_remain > 0,
  };
}

/**
 * Price a `token_usage` window WITHOUT touching it. Called before the delete
 * (and instead of it, in a dry run), so the receipt is computed from the rows
 * that are still there.
 */
export function measureWindowCost(db: SqliteDatabase, cutoff: string, maxId: number): CostImpact {
  const rows = db.prepare(WINDOW_COST_SQL).all({ cutoff, maxId }) as Array<{
    model: string;
    tokens: number;
    cost_usd: number;
    unpriced_tokens: number;
  }>;
  const sessions = db.prepare(WINDOW_SESSIONS_SQL).get({ cutoff, maxId }) as {
    sessions_affected: number;
    sessions_partially_pruned: number;
  };
  let tokens = 0;
  let costUsd = 0;
  let unpricedTokens = 0;
  const byModel: ModelCostImpact[] = [];
  for (const row of rows) {
    tokens += row.tokens;
    costUsd += row.cost_usd;
    unpricedTokens += row.unpriced_tokens;
    byModel.push({
      model: row.model,
      tokens: row.tokens,
      costUsd: row.cost_usd,
      unpricedTokens: row.unpriced_tokens,
    });
  }
  return {
    tokens,
    costUsd,
    unpricedTokens,
    byModel,
    sessionsAffected: sessions.sessions_affected,
    sessionsPartiallyPruned: sessions.sessions_partially_pruned,
  };
}

/**
 * Delete exactly the measured window. Returns the number of rows removed.
 *
 * Bumps the ledger epoch BEFORE deleting, for every table: a DELETE moves no
 * `ingest_seq` (migration 22), so this is the only signal an incremental read
 * cache gets that stored rows went away. Bumping first means a delete that
 * throws midway still invalidates; an events-only prune costs one recompute.
 */
export function deleteExpiredWindow(
  db: SqliteDatabase,
  table: PrunableTable,
  cutoff: string,
  maxId: number,
): number {
  bumpLedgerEpoch(db);
  return db.prepare(TABLE_SQL[table].remove).run({ cutoff, maxId }).changes;
}
