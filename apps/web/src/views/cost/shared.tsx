/**
 * Constants and small helpers shared by the cost view's panels. Split out of
 * CostView.tsx in UX-16 (2026-11-19); the page-level docblock stays there.
 */
import { formatTokens } from '../../format';

/**
 * Label of the re-read control (KK3). A constant because the "not measured"
 * tile names it in prose, and the two must not drift apart.
 */
export const REFRESH_LABEL = 'Refresh costs';

/** Top-N sessions requested from the summary endpoint. */
export const COST_TOP_N = 5;

/** Rows shown in the top-burners table. PROVISIONAL - enough for "who burned
 * the most?" without turning the table into a second DAG view. */
export const TOP_BURNERS_N = 10;

/**
 * Branches the per-branch table opens with. It mirrors the server's default for
 * a summary read without `branchN`, which is how the page asks for this size.
 */
export const TOP_BRANCHES_N = 10;

/**
 * The most rows the server returns for each top-N table: `MAX_COST_TOP_N` for
 * the sessions and the branches, `MAX_TOP_AGENTS` for the burners. Mirrored,
 * not imported - the bridge to `@agenthropic/shared` is type-only so that no
 * schema code reaches the browser bundle - and pinned by a test.
 */
export const COST_ROWS_CAP = 50;
export const BURNERS_ROWS_CAP = 100;

/**
 * Id of the partial-sessions / dropped-usage / unreadable-line note under the
 * totals row. It qualifies every total on the page, so each group, table and
 * figure that prints one names it (F-18) - and only while it is rendered.
 */
export const COST_HONESTY_ID = 'cost-honesty';

/**
 * A dollar difference small enough that both sides of it print identically.
 * The same 1e-4 the layout balances the diagram with, and the same scale as
 * `formatUsd`'s four-decimal floor: below it a notice announcing a gap would
 * quote two figures the reader cannot tell apart.
 */
export const USD_EPSILON = 1e-4;

/** `1 session` / `2 sessions`. One branch, reused by all the scope copy. */
export function plural(count: number, noun: string): string {
  return `${String(count)} ${noun}${count === 1 ? '' : 's'}`;
}

/** Unpriced cell: an explicit `~ n` marker, or a plain zero - never blank. */
export function UnpricedCell({ tokens }: { readonly tokens: number }) {
  if (tokens === 0) return <td className="num muted">0</td>;
  return <td className="num unpriced">~ {formatTokens(tokens)}</td>;
}
