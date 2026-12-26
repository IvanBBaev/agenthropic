/**
 * Recent-window aggregation over the served `perDay` rows (review item M-9).
 *
 * The server buckets usage as `substr(occurred_at, 1, 10)` where `occurred_at`
 * is the ISO-8601 UTC timestamp of the JSONL line - so a "day" here is a UTC
 * calendar date, full stop. The browser's local timezone plays NO part, and
 * the UI copy must say so: a KPI silently labelled "today" that means UTC-today
 * to the server and local-today to the reader is a quiet lie about boundaries.
 *
 * Definitions (explicit, because M-9 forbids a silent timezone assumption):
 *   - "today"       = the UTC calendar date containing `nowMs`;
 *   - "last 7 days" = the 7 UTC calendar dates ending with today, inclusive
 *     (todayUtc - 6 days .. todayUtc);
 *   - rows dated AFTER todayUtc are excluded from both windows. A future date
 *     is reachable when the machine that wrote the transcript and the machine
 *     viewing it disagree on the clock, and folding it into "last 7 days"
 *     would inflate a window it is not in. AMENDED 2026-09-03 (CA-5): that
 *     spend is now summed into `futureDated` rather than falling out of the
 *     result entirely. The exclusion was right; being unable to SAY it happened
 *     was not. A row dated after today is evidence that the writer's clock and
 *     the reader's disagree, which is precisely the assumption a tile labelled
 *     "today" rests on - so the caller must be able to put it on screen;
 *   - rows with day 'unknown' (no timestamp on any line) sit outside every
 *     window and are returned separately so the view can disclose them.
 *
 * Day strings are compared lexicographically: for the fixed `YYYY-MM-DD`
 * format that IS chronological order, so no Date parsing (and no timezone
 * re-interpretation) happens here.
 *
 * AMENDED 2026-09-23 (lane-M): "for the fixed format" was doing unpaid work in
 * that sentence. `day` is `Type.String()` on the wire, and the client's guards
 * check that a field is a string, not that it is a date - so a row whose day is
 * `''` or `'2026-8-5'` reached this loop and was routed by string comparison
 * anyway. `''` sorts below every boundary and landed in no bucket at all: real
 * tokens and real dollars left the page while four totals that looked like a
 * partition stayed put. `'2026-8-5'` - an August date written without padding -
 * sorts ABOVE `'2026-08-15'` and was filed as future-dated, which had the view
 * telling the reader that the two machines disagree about the calendar on the
 * evidence of a row ten days old. So a day is now READ before it is compared
 * (`isReadableDay`), and anything that is not a UTC date it round-trips lands
 * in `unreadableDay`. Lexicographic ordering is still the whole comparison -
 * it is simply no longer asked to adjudicate strings it cannot order.
 *
 * WHAT THE WINDOWS CANNOT SEE (F-1). The rows are a snapshot, taken when the
 * summary was fetched; the windows are cut against a clock that keeps ticking
 * afterwards. Those are two different times. Once the clock crosses UTC
 * midnight, `todayUtc` names a date that NO row in the snapshot can carry, and
 * the sum over it is zero for a reason that has nothing to do with spending:
 * the window moved past the data. A zero produced that way is indistinguishable
 * - inside `perDay` - from a genuinely idle day, because both are the empty
 * set. So the discriminator cannot come from the rows; it has to come from
 * WHEN they were read. `observedAtMs` carries that, and `todayObserved` is
 * false exactly when the today window has moved past everything the snapshot
 * could cover. Callers must render the difference: a structural zero printed
 * as a measured $0.00 is precisely the class of claim this project exists not
 * to make.
 *
 * WHAT A TOTAL OWES (also lane-M, 2026-09-23). Every sum here is now guarded
 * per figure and carries `rows` / `unreadableRows` beside it, because the two
 * ways of dealing with a figure this module cannot read were both dishonest.
 * Summing it with bare `+` let ONE non-finite value turn a whole window into
 * `NaN` - six readable days destroyed by the seventh, and the tile printing
 * "cost unreadable" over money that was never in doubt. Skipping it quietly
 * would be the older defect wearing a better coat: a total that omits rows and
 * does not say how many. The server settled this shape already - `/api/cost/
 * summary` attaches `coverage.sessionsExcluded` so the number and the statement
 * of what it leaves out travel together - and these buckets follow it. A sum
 * with `unreadableRows > 0` is a LOWER BOUND, and the caller is expected to
 * render it as one.
 *
 * AMENDED 2026-12-23: a NEGATIVE figure is one of those unreadable figures.
 * Tokens and dollars cannot be below zero, so such a value is a broken read,
 * and summing it is worse than skipping it: it cancels real spend recorded on
 * other days and leaves a smaller total with nothing beside it to say so.
 */
import type { DailyCostDto } from '../dto';

/** What the windows add up from a served day; they do not read its token split. */
export type DayTotals = Pick<DailyCostDto, 'day' | 'tokens' | 'costUsd' | 'unpricedTokens'>;

/**
 * One window's summed usage - the three server-shaped figures, plus the two
 * counts that say how much of the window the figures actually cover.
 */
export interface WindowTotals {
  readonly tokens: number;
  readonly costUsd: number;
  readonly unpricedTokens: number;
  /** How many `perDay` rows were filed into this bucket. */
  readonly rows: number;
  /**
   * How many of those rows carried at least one figure that was not a finite,
   * non-negative number. That figure is in none of the sums above.
   *
   * Non-zero makes every figure in this bucket a lower bound. It is the count,
   * not a flag, because "some usage is missing" and "one day of seven is
   * missing" ask the reader for different amounts of doubt - and because a
   * bucket cannot know which figure the reader cares about, it is incremented
   * once per row that was not wholly readable rather than once per bad field.
   */
  readonly unreadableRows: number;
}

export interface CostWindows {
  /** The UTC calendar date of `nowMs`, as `YYYY-MM-DD`. */
  readonly todayUtc: string;
  /** First day of the 7-day window (todayUtc - 6 days), as `YYYY-MM-DD`. */
  readonly weekStartUtc: string;
  /** The UTC calendar date on which `perDay` was read, as `YYYY-MM-DD`. */
  readonly observedUtc: string;
  /**
   * True when the snapshot was read on the day the window names.
   *
   * Read it as exactly that and nothing more. It is NOT "no row is dated
   * today": a writer whose clock runs ahead of the viewer's puts future-dated
   * rows in the snapshot (the same skew the exclusion rule above exists for),
   * so a false flag can still sit over a non-empty `today` bucket. What false
   * does guarantee is that nothing recorded after the read is in there - so
   * `today` is a lower bound, and an EMPTY `today` under a false flag is a
   * structural zero rather than a measured one. Those two cases want different
   * copy, and the caller owes the reader both.
   *
   * True says nothing about ordinary staleness WITHIN the day: a snapshot read
   * this morning still covers today, incompletely, which is an understatement
   * rather than a fiction.
   */
  readonly todayObserved: boolean;
  readonly today: WindowTotals;
  readonly last7Days: WindowTotals;
  /** Usage with no timestamp at all - outside every window, never hidden. */
  readonly unknownDay: WindowTotals;
  /**
   * Usage dated after `todayUtc` - outside every window, and never hidden
   * either. Non-zero here means the corpus carries dates the viewer's clock
   * says have not happened, so "today" and "last 7 days" are cut against a
   * calendar the data does not share.
   */
  readonly futureDated: WindowTotals;
  /**
   * Usage whose `day` is neither 'unknown' nor a UTC calendar date this module
   * can read - outside every window, and disclosed rather than dropped.
   *
   * It is deliberately NOT merged into `unknownDay`. 'unknown' is a value the
   * server chose, and means "these lines carry no timestamp"; a day that does
   * not parse means the day column itself is not what the contract says it is,
   * which is a different fact about a different part of the pipeline and is
   * worth reading as one.
   */
  readonly unreadableDay: WindowTotals;
}

const DAY_MS = 86_400_000;

/** The number of UTC days in the "recent" window, today inclusive. PROVISIONAL. */
export const WEEK_WINDOW_DAYS = 7;

const ZERO: WindowTotals = { tokens: 0, costUsd: 0, unpricedTokens: 0, rows: 0, unreadableRows: 0 };

/** `toISOString` is UTC by definition, so this is the server's day basis. */
function utcDay(ms: number): string {
  return new Date(ms).toISOString().slice(0, 10);
}

/**
 * Can this `day` be ordered against the window boundaries at all?
 *
 * The round-trip is the test, and it is stricter than parsing on purpose.
 * `Date.parse` is lenient - `'2026-02-30'` yields a real timestamp two days
 * into March - so "it parsed" would file a row under a date the server never
 * wrote. Re-deriving the UTC date from the parsed instant and demanding the
 * original string back admits exactly the zero-padded `YYYY-MM-DD` the server
 * emits, and nothing that merely resembles it.
 *
 * AMENDED 2026-09-23 (lane-O): exported, unchanged. The question above is
 * asked in a second place now - the per-day TABLE, which has to decide whether
 * to print a served day as a day or to mark it as one this page cannot read.
 * That decision must be the same decision the windows made, or the table will
 * print a row as placeable that the windows filed under `unreadableDay` and
 * the page's own paragraph counted as unplaceable. Two copies of this
 * predicate would be two answers waiting to diverge, so there is one.
 */
export function isReadableDay(day: string): boolean {
  const ms = Date.parse(`${day}T00:00:00.000Z`);
  return Number.isFinite(ms) && utcDay(ms) === day;
}

/** A figure a sum may take: finite and not negative. */
function isCountable(value: number): boolean {
  return Number.isFinite(value) && value >= 0;
}

/** Add `value` to a running total, or leave the total alone if it is unreadable. */
function addFigure(total: number, value: number): number {
  return isCountable(value) ? total + value : total;
}

/** True when all three figures on the row are countable, so all three counted. */
export function isRowReadable(row: DayTotals): boolean {
  return isCountable(row.tokens) && isCountable(row.costUsd) && isCountable(row.unpricedTokens);
}

function add(totals: WindowTotals, row: DayTotals): WindowTotals {
  return {
    tokens: addFigure(totals.tokens, row.tokens),
    costUsd: addFigure(totals.costUsd, row.costUsd),
    unpricedTokens: addFigure(totals.unpricedTokens, row.unpricedTokens),
    rows: totals.rows + 1,
    // Per row, not per field: one row with two bad figures is one day of this
    // window missing, and that is what the reader is being told.
    unreadableRows: isRowReadable(row) ? totals.unreadableRows : totals.unreadableRows + 1,
  };
}

/**
 * UX-17: the clock reading `computeCostWindows` can be memoised on.
 *
 * The windows read the clock only through the UTC date of the later of
 * `nowMs` and `observedAtMs` (see KK4 below), so the start of that date in
 * place of the tick gives the same windows. The tick changes every
 * CLOCK_INTERVAL_MS; this value changes once a day, which is the only time the
 * windows can.
 */
export function costWindowsClockMs(nowMs: number, observedAtMs: number): number {
  return Math.floor(Math.max(nowMs, observedAtMs) / DAY_MS) * DAY_MS;
}

export function computeCostWindows(
  perDay: readonly DayTotals[],
  nowMs: number,
  observedAtMs: number,
): CostWindows {
  // KK4 (2026-09-25). `nowMs` is the shared clock's tick, which can trail the
  // fetch stamp by up to CLOCK_INTERVAL_MS. Cut from the tick alone, a fetch
  // landing just after UTC midnight had its new-day rows filed as future-dated
  // and the page reporting a clock disagreement that was only the tick's lag.
  // The later of the two readings is the better estimate of now.
  const referenceMs = Math.max(nowMs, observedAtMs);
  const todayUtc = utcDay(referenceMs);
  const weekStartUtc = utcDay(referenceMs - (WEEK_WINDOW_DAYS - 1) * DAY_MS);
  const observedUtc = utcDay(observedAtMs);
  let today = ZERO;
  let last7Days = ZERO;
  let unknownDay = ZERO;
  let futureDated = ZERO;
  let unreadableDay = ZERO;
  for (const row of perDay) {
    // 'unknown' must be routed before any comparison: lexicographically it
    // sorts after every date ('u' > '9'), so a comparison would misfile it.
    if (row.day === 'unknown') {
      unknownDay = add(unknownDay, row);
      continue;
    }
    // Before every comparison, for the same reason one step further: a string
    // that is not a date has no place in an ordering of dates, and letting it
    // take part produced both halves of the M1 defect - the row that fell out
    // of all four buckets and the past date reported as being from the future.
    if (!isReadableDay(row.day)) {
      unreadableDay = add(unreadableDay, row);
      continue;
    }
    // Routed before the window tests for the same reason: a date that has not
    // arrived belongs to no window, and dropping it silently would leave the
    // view unable to disclose the clock disagreement that produced it.
    if (row.day > todayUtc) {
      futureDated = add(futureDated, row);
      continue;
    }
    if (row.day === todayUtc) today = add(today, row);
    if (row.day >= weekStartUtc && row.day <= todayUtc) last7Days = add(last7Days, row);
  }
  return {
    todayUtc,
    weekStartUtc,
    observedUtc,
    // `>=`, not `===`: a snapshot stamped after today still covers today. That
    // needs the two readings to disagree, which they should not - but if they
    // ever do, the safe direction is to keep quiet rather than announce a gap
    // that is not there. A warning that fires when nothing is wrong is spent
    // credibility, and it is spent on the day it is finally right.
    todayObserved: observedUtc >= todayUtc,
    today,
    last7Days,
    unknownDay,
    futureDated,
    unreadableDay,
  };
}
