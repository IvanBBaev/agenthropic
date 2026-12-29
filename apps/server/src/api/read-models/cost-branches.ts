/**
 * Cost by git branch (2026-12-19): the per-branch facet of the cost summary.
 *
 * WHERE THE BRANCH COMES FROM. `token_usage.git_branch` is the `gitBranch` of
 * the transcript line a usage record was read from (migration 33), so a session
 * that changed branch is split by where its tokens were actually spent. Nothing
 * here infers a branch; usage with none recorded is its own row.
 *
 * HOW A BRANCH IS PRICED WITHOUT A SECOND PRICING ENGINE.
 * `token_usage_branch_rollup` holds tokens per
 * (session, model, bucket, day, branch) and deliberately no rate. The rate of
 * a (session, model, bucket, day) group is already resolved, once, in
 * `token_usage_rollup`, which the cost summary has just scanned. So this read
 * walks the two tables side by side - both are stored in primary-key order and
 * share that four-column prefix - and for each group one of three things is
 * true:
 *
 *   one rate row        every branch row of the group is priced at that rate;
 *   one branch row      that branch gets each rate row's tokens at its rate;
 *   several of both     a price took effect mid-day AND the session was on
 *                       more than one branch that day. Only then is the group
 *                       split from the ledger itself, by the same dated-rate
 *                       resolution migration 16 performs - one indexed slice of
 *                       one session, and the only ledger read in this module.
 *
 * In all three the terms are added in (branch, rate) order inside the group's
 * primary-key position, which pins the float accumulation order;
 * `test/api-cost-branches.test.ts` re-derives the same terms in the same order
 * straight from `token_usage` and asserts exact equality.
 *
 * NO GUESSING WHEN THE TABLES DISAGREE. The two rollups are maintained by
 * separate triggers over the same ledger, so they must list the same groups
 * with the same token totals, long-prompt tokens included. Every group is
 * checked while it is walked - in scope or not - and on the first mismatch the
 * whole breakdown is WITHHELD: this read returns null, and the summary serves `branches: null`. One of the
 * two tables is wrong and nothing here can say which, so there is no
 * per-branch figure to stand behind, and pricing whatever the branch table
 * holds would hide the broken table behind plausible numbers. The ledger
 * slice is held to both tables the same way.
 *
 * WHY NULL AND NOT A THROWN ERROR, when a rollup that names a missing price
 * does throw (`rateFor`). Every other figure of the summary is computed from
 * `token_usage_rollup` alone and is exactly what it was before this facet
 * existed. A disagreement means that either that table is torn - a state the
 * summary has always served, and that the equivalence suite deliberately
 * builds to show its oracle notices - or the branch table is. Failing the
 * request would add nothing to the first case and, in the second, take the
 * whole Cost page down for a fault in its newest and least central table. A
 * null in the payload is as loud as a field can be: the schema makes a client
 * handle it, and the dashboard says in words that the breakdown is withheld.
 *
 * WHAT IT COSTS. One more ordered scan and one walk per cold cost-summary read.
 * Measured 2026-12-19 on a SYNTHETIC 382,500-row ledger (1,500 sessions, 45,000
 * groups in each rollup; rows inserted directly by a throwaway script, not
 * ingested) on an M4 Mac mini under heavy concurrent load, best of 15 runs on
 * one warm handle: 13 ms for the scan of `token_usage_rollup` alone, 39 ms for
 * this function - its own scan and the walk. Medians under that load were
 * several times higher for both and are not quoted as findings. Treat the
 * ratio as the result: the cold read roughly doubles, and it stays bounded by
 * rollup cardinality rather than by ledger size.
 */
import type { BranchBreakdownDto, CostTotalsDto, CredentialTokensDto } from '@agenthropic/shared';
import type { SqliteDatabase } from '../../db/connection';
import { type TierRates, priceTokens } from './shared';

/** The four columns the two rollups share: one group of usage. */
interface UsageGroup {
  readonly session_id: string;
  readonly model: string;
  readonly bucket: string;
  readonly day: string;
}

/** One `token_usage_rollup` row, as far as this module reads it. */
export interface RatedRollupRow extends UsageGroup {
  readonly rate_effective_from: string;
  readonly tokens: number;
  readonly long_tokens: number;
}

interface BranchRollupRow extends UsageGroup {
  /** '' is the table's encoding of "no branch recorded". */
  readonly git_branch: string;
  readonly tokens: number;
  readonly long_tokens: number;
}

export interface BranchCostsInput {
  /** The whole of `token_usage_rollup`, in its primary-key order. */
  readonly rollup: readonly RatedRollupRow[];
  /**
   * USD per million tokens of the pricing row a rollup row names; null when
   * its rate key is '' (no rate was in force: unpriced). Throws when the row
   * names a rate that does not exist - the cost summary's own torn-rollup
   * tripwire, reused.
   */
  readonly rateOf: (
    row: Pick<RatedRollupRow, 'model' | 'bucket' | 'rate_effective_from'>,
  ) => TierRates | null;
  /** A session's project slug; null when it has none or has no session row. */
  readonly projectOf: (sessionId: string) => string | null;
  /** The `credentialTokens` field a session's usage counts under. */
  readonly credentialOf: (sessionId: string) => keyof CredentialTokensDto;
  /** Is usage of this session on this day inside the scope being summarized? */
  readonly inScope: (sessionId: string, day: string) => boolean;
  /** How many rows of the ranking to return. */
  readonly branchN: number;
}

/** One priced amount: some tokens of one branch under one dated pricing row. */
interface Term {
  readonly gitBranch: string;
  readonly tokens: number;
  /** The part of `tokens` that came from long prompts. */
  readonly longTokens: number;
  readonly rate: TierRates | null;
}

interface BranchBucket {
  readonly projectSlug: string | null;
  readonly gitBranch: string | null;
  tokens: number;
  costUsd: number;
  unpricedTokens: number;
  readonly credentialTokens: CredentialTokensDto;
  readonly sessionIds: Set<string>;
}

function sameGroup(a: UsageGroup, b: UsageGroup): boolean {
  return (
    a.session_id === b.session_id && a.model === b.model && a.bucket === b.bucket && a.day === b.day
  );
}

/** The rows of `rows` from `start` on that belong to `group` - a consecutive run. */
function takeGroup<T extends UsageGroup>(
  rows: readonly T[],
  start: number,
  group: UsageGroup,
): T[] {
  let end = start;
  for (let row = rows[end]; row !== undefined && sameGroup(row, group); row = rows[end]) {
    end += 1;
  }
  return rows.slice(start, end);
}

type Amount = Pick<BranchRollupRow, 'tokens' | 'long_tokens'>;

function sumAmounts(rows: readonly Amount[]): Amount {
  let tokens = 0;
  let longTokens = 0;
  for (const row of rows) {
    tokens += row.tokens;
    longTokens += row.long_tokens;
  }
  return { tokens, long_tokens: longTokens };
}

function sameAmount(a: Amount, b: Amount): boolean {
  return a.tokens === b.tokens && a.long_tokens === b.long_tokens;
}

/**
 * One group of the ledger by (branch, resolved rate). The rate key and the day
 * are derived by migration 16's own expressions, so the rows this returns are
 * the cross product the two rollups each hold one margin of - which the caller
 * verifies instead of trusting.
 */
const LEDGER_SLICE_SQL = `
  SELECT COALESCE(tu.git_branch, '') AS git_branch,
         COALESCE((
           SELECT strftime('%Y-%m-%dT%H:%M:%fZ', mp.effective_from)
             FROM model_pricing mp
            WHERE mp.model = tu.model
              AND mp.bucket = tu.bucket
              AND tu.occurred_at IS NOT NULL
              AND strftime('%Y-%m-%dT%H:%M:%fZ', mp.effective_from)
                  <= COALESCE(strftime('%Y-%m-%dT%H:%M:%fZ', tu.occurred_at), tu.occurred_at)
            ORDER BY strftime('%Y-%m-%dT%H:%M:%fZ', mp.effective_from) DESC
            LIMIT 1
         ), '') AS rate_effective_from,
         SUM(tu.tokens) AS tokens,
         SUM(tu.tokens * tu.long_prompt) AS long_tokens
    FROM token_usage tu
   WHERE tu.session_id = ?
     AND tu.model = ?
     AND tu.bucket = ?
     AND CASE WHEN tu.occurred_at IS NULL THEN 'unknown'
              ELSE substr(COALESCE(strftime('%Y-%m-%dT%H:%M:%fZ', tu.occurred_at),
                                   tu.occurred_at), 1, 10) END = ?
   GROUP BY 1, 2
   ORDER BY 1, 2`;

interface LedgerSliceRow {
  readonly git_branch: string;
  readonly rate_effective_from: string;
  readonly tokens: number;
  readonly long_tokens: number;
}

/**
 * The (branch, rate) split of a group that has several of each, read from the
 * ledger and held to both rollups: per branch it must reproduce the branch
 * rows, per rate the rate rows, with nothing extra on either side. Null when
 * it does not.
 */
function splitFromLedger(
  db: SqliteDatabase,
  group: UsageGroup,
  rateRows: readonly RatedRollupRow[],
  branchRows: readonly BranchRollupRow[],
): LedgerSliceRow[] | null {
  const slice = db
    .prepare(LEDGER_SLICE_SQL)
    .all(group.session_id, group.model, group.bucket, group.day) as LedgerSliceRow[];
  const perBranch = new Map<string, Amount>();
  const perRate = new Map<string, Amount>();
  const none: Amount = { tokens: 0, long_tokens: 0 };
  for (const row of slice) {
    const { git_branch: branch, rate_effective_from: rate } = row;
    perBranch.set(branch, sumAmounts([perBranch.get(branch) ?? none, row]));
    perRate.set(rate, sumAmounts([perRate.get(rate) ?? none, row]));
  }
  // Compared as one serialized value. The slice is ordered by branch, as the
  // branch rows are, so `perBranch` lists them in the same sequence; the rates
  // are looked up by key, and a key the slice lacks serializes as null.
  const seen = JSON.stringify([
    [...perBranch],
    rateRows.map((row) => perRate.get(row.rate_effective_from)),
    perRate.size,
  ]);
  const expected = JSON.stringify([
    branchRows.map((row) => [row.git_branch, sumAmounts([row])]),
    rateRows.map((row) => sumAmounts([row])),
    rateRows.length,
  ]);
  return seen === expected ? slice : null;
}

/** Named values in BINARY order, the missing one after every named one. */
function compareNamed(a: string | null, b: string | null): number {
  if (a === b) {
    return 0;
  }
  if (a === null) {
    return 1;
  }
  if (b === null) {
    return -1;
  }
  return a < b ? -1 : 1;
}

/**
 * The scope's usage by git branch, or null when the branch table and the cost
 * rollup do not list the same usage (see the note at the top of this file).
 */
export function readBranchCosts(
  db: SqliteDatabase,
  input: BranchCostsInput,
): BranchBreakdownDto | null {
  const { rollup, rateOf } = input;
  // ONE ordered scan, in the table's own storage order (WITHOUT ROWID, and the
  // ORDER BY names its primary key): no sorter, and the same group sequence as
  // the `rollup` rows it is walked against.
  const branchTable = db
    .prepare(
      `SELECT session_id, model, bucket, day, git_branch, tokens, long_tokens
         FROM token_usage_branch_rollup
        ORDER BY session_id, model, bucket, day, git_branch`,
    )
    .all() as BranchRollupRow[];

  // Two levels, project then branch, so that no pair of names can be confused
  // with another pair by being joined into one key.
  const byProject = new Map<string | null, Map<string, BranchBucket>>();
  const withoutBranch: CostTotalsDto = { tokens: 0, costUsd: 0, unpricedTokens: 0 };
  let count = 0;

  const add = (sessionId: string, term: Term): void => {
    const projectSlug = input.projectOf(sessionId);
    let branches = byProject.get(projectSlug);
    if (branches === undefined) {
      branches = new Map();
      byProject.set(projectSlug, branches);
    }
    let bucket = branches.get(term.gitBranch);
    if (bucket === undefined) {
      bucket = {
        projectSlug,
        gitBranch: term.gitBranch === '' ? null : term.gitBranch,
        tokens: 0,
        costUsd: 0,
        unpricedTokens: 0,
        credentialTokens: { subscriptionLogin: 0, apiKey: 0, notRecorded: 0 },
        sessionIds: new Set(),
      };
      branches.set(term.gitBranch, bucket);
      count += 1;
    }
    // Unpriced tokens contribute $0 and are counted as unpriced - never
    // guessed at and never dropped, the rule of every cost figure here.
    const { costUsd, unpricedTokens } = priceTokens(term.tokens, term.longTokens, term.rate);
    bucket.tokens += term.tokens;
    bucket.costUsd += costUsd;
    bucket.unpricedTokens += unpricedTokens;
    bucket.credentialTokens[input.credentialOf(sessionId)] += term.tokens;
    bucket.sessionIds.add(sessionId);
    if (bucket.gitBranch === null) {
      withoutBranch.tokens += term.tokens;
      withoutBranch.costUsd += costUsd;
      withoutBranch.unpricedTokens += unpricedTokens;
    }
  };

  let branchIndex = 0;
  let rollupIndex = 0;
  for (let group = rollup[rollupIndex]; group !== undefined; group = rollup[rollupIndex]) {
    const rateRows = takeGroup(rollup, rollupIndex, group);
    const branchRows = takeGroup(branchTable, branchIndex, group);
    rollupIndex += rateRows.length;
    branchIndex += branchRows.length;
    // An absent group sums to 0 over no rows, so it is told apart from a
    // group of zero-token rows by its row count, not by its total.
    if (branchRows.length === 0 || !sameAmount(sumAmounts(branchRows), sumAmounts(rateRows))) {
      return null;
    }
    if (!input.inScope(group.session_id, group.day)) {
      continue;
    }
    if (rateRows.length === 1) {
      const rate = rateOf(group);
      for (const row of branchRows) {
        add(group.session_id, {
          gitBranch: row.git_branch,
          tokens: row.tokens,
          longTokens: row.long_tokens,
          rate,
        });
      }
    } else if (branchRows.length === 1) {
      for (const branch of branchRows) {
        for (const row of rateRows) {
          add(group.session_id, {
            gitBranch: branch.git_branch,
            tokens: row.tokens,
            longTokens: row.long_tokens,
            rate: rateOf(row),
          });
        }
      }
    } else {
      const split = splitFromLedger(db, group, rateRows, branchRows);
      if (split === null) {
        return null;
      }
      for (const row of split) {
        add(group.session_id, {
          gitBranch: row.git_branch,
          tokens: row.tokens,
          longTokens: row.long_tokens,
          rate: rateOf({ ...group, ...row }),
        });
      }
    }
  }
  // Rows left over belong to groups the cost rollup does not list at all.
  if (branchIndex < branchTable.length) {
    return null;
  }

  // Costliest first. Equal cost falls back to the project and then the branch,
  // the missing one of either after every named one - a tie-break that makes
  // the order reproducible, not one that means anything.
  const ranked = [...byProject.values()]
    .flatMap((branches) => [...branches.values()])
    .sort(
      (a, b) =>
        b.costUsd - a.costUsd ||
        compareNamed(a.projectSlug, b.projectSlug) ||
        compareNamed(a.gitBranch, b.gitBranch),
    );
  const top = ranked.slice(0, input.branchN);
  return {
    top: top.map((bucket) => ({
      projectSlug: bucket.projectSlug,
      gitBranch: bucket.gitBranch,
      sessions: bucket.sessionIds.size,
      tokens: bucket.tokens,
      costUsd: bucket.costUsd,
      unpricedTokens: bucket.unpricedTokens,
      credentialTokens: bucket.credentialTokens,
    })),
    count,
    hasMore: count > top.length,
    withoutBranch,
  };
}
