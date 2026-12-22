/**
 * Calendar-month run rate over the served `perDay` rows (2026-12-22).
 *
 * Three figures, all cut from the same rows as the today / last-7-days tiles
 * (cost-windows.ts) and on the same day basis - a day is a UTC calendar date,
 * so a month is a UTC calendar month:
 *   - MONTH TO DATE: the sum of this UTC month's days up to and including
 *     today;
 *   - a STRAIGHT-LINE PROJECTION of the month: month to date divided by the
 *     share of the month that had elapsed. It assumes the rest of the month
 *     runs at the rate so far, and that is all it is - not a forecast;
 *   - LAST MONTH's total, for comparison, when the served rows can be shown to
 *     cover it.
 *
 * TODAY'S PARTIAL DAY. The elapsed share is measured in TIME, not in days:
 * `(observedAtMs - monthStart) / (monthEnd - monthStart)`. Counting days
 * instead has no good answer for today. Counted as a whole day, it divides
 * a morning's spend by a full day, so the projection is low all day and then
 * lurches at midnight, when the denominator gains a day at once while the new
 * day's spend is still near zero. Not counted at all, today's spend sits in the
 * numerator with nothing for it in the denominator, so the projection is high
 * and jumps the other way. Elapsed time grows at the same rate the day's spend
 * accrues, so the line moves smoothly across midnight.
 *
 * WHICH INSTANT. The share is measured at `observedAtMs` - when the rows were
 * read - and not at the ticking clock. The rows hold nothing recorded after
 * the read, so dividing them by a share measured later would pull the
 * projection down a little more every minute the tab stays open, for no
 * reason in the data. The month itself is named from the later of the two
 * readings, as in cost-windows.ts (KK4), so the tiles roll over with the clock.
 *
 * THE FLOOR. Under {@link PROJECTION_FLOOR_MS} into the month (24 h), there is
 * no projection, only the words "too early". An hour of usage multiplied by
 * ~720 says whether the reader happened to be working that hour, not what the
 * month will cost. A full day is the shortest sample that holds one whole
 * working rhythm. It is still a small sample, which is why the tile says
 * "straight line" on its face.
 *
 * A figure the month cannot read is counted, never summed. Like cost-windows,
 * a row with a non-finite figure adds nothing and is counted in
 * `unreadableRows`. Here a NEGATIVE figure is treated the same way: tokens and
 * dollars cannot be negative, and the projection multiplies whatever it is
 * given by up to ~30, so a quietly summed negative would come back as a much
 * bigger wrong number.
 *
 * SCOPE. Inside a day window the rows are the window's own. A month is only
 * computed when the window covers all of it that the read could see; otherwise
 * it is `outside-window` and the view says why. A project-only scope keeps
 * every day, so the figures are simply that project's.
 *
 * LAST MONTH, AND WHAT "COVERS" MEANS. The rows cannot tell a month with no
 * usage from a month before recording began; both are an empty set. Last
 * month is shown only when some row is dated before it began, i.e. when there
 * is evidence that recording reached back past its first day. A gap inside the
 * month cannot be detected from the rows either; that assumption is the same
 * one every other total on the page rests on.
 */
import type { CostScopeDto, DailyCostDto } from '../dto';
import { isReadableDay, type WindowTotals } from './cost-windows';

const DAY_MS = 86_400_000;

/** How far into a month a projection is first made: one UTC day. PROVISIONAL. */
export const PROJECTION_FLOOR_MS = DAY_MS;

/** The sum of this UTC month's days up to and including today. */
export type MonthToDate =
  /** The day window does not cover the month so far. */
  | { readonly kind: 'outside-window' }
  /**
   * The rows were read before this month began and none is dated in it, so
   * the sum would be zero because of when the read happened, not because of
   * what was spent.
   */
  | { readonly kind: 'unread' }
  | {
      readonly kind: 'measured';
      readonly totals: WindowTotals;
      /**
       * False when the read happened before today: everything recorded since
       * is missing, so the figures are a lower bound.
       */
      readonly readThroughToday: boolean;
    };

/** The straight-line projection of this UTC month. */
export type MonthProjection =
  /** Month to date is not computed in this window, so nothing is projected. */
  | { readonly kind: 'outside-window' }
  /** The rows were read before this month began. */
  | { readonly kind: 'unread' }
  /** Under {@link PROJECTION_FLOOR_MS} of the month had elapsed at the read. */
  | { readonly kind: 'too-early' }
  | {
      readonly kind: 'projected';
      readonly costUsd: number;
      /** Days of the month elapsed when the rows were read, fractional. */
      readonly elapsedDays: number;
      /** Month to date skipped unreadable rows, so this is a lower bound too. */
      readonly lowerBound: boolean;
      /** Month to date holds unpriced tokens, which no dollar figure counts. */
      readonly pricedOnly: boolean;
    };

/** Last UTC month's total. */
export type LastMonth =
  /** The day window does not cover the whole of last month. */
  | { readonly kind: 'outside-window' }
  /** The rows were read before last month began. */
  | { readonly kind: 'unread' }
  /**
   * No row is dated before last month began, so whether it was recorded from
   * its first day cannot be told. `firstRecordedDay` is the earliest readable
   * day in the rows, or null when no row carries one.
   */
  | { readonly kind: 'not-covered'; readonly firstRecordedDay: string | null }
  | {
      readonly kind: 'measured';
      readonly totals: WindowTotals;
      /**
       * False when the read happened before last month ended (a tab left open
       * across the month boundary): the figures are a lower bound.
       */
      readonly readThroughEnd: boolean;
    };

/** Rows that belong to no month, by reason, and what they hold. */
export interface OutsideEveryMonth {
  /** Day `unknown`: no timestamp on any line. */
  readonly undatedRows: number;
  /** Dated after today by this machine's clock. */
  readonly futureRows: number;
  /** A day that is neither `unknown` nor a UTC calendar date. */
  readonly unreadableDayRows: number;
  readonly totals: WindowTotals;
}

export interface MonthRunRate {
  /** This UTC month, as `YYYY-MM`. */
  readonly monthUtc: string;
  /** Its first day, as `YYYY-MM-DD`. */
  readonly monthStartUtc: string;
  readonly daysInMonth: number;
  /** The UTC date of the later of the clock and the read. */
  readonly todayUtc: string;
  /** The UTC date on which the rows were read. */
  readonly observedUtc: string;
  readonly monthToDate: MonthToDate;
  readonly projection: MonthProjection;
  /** Last UTC month, as `YYYY-MM`, with its first and last day. */
  readonly lastMonthUtc: string;
  readonly lastMonthStartUtc: string;
  readonly lastMonthEndUtc: string;
  readonly lastMonth: LastMonth;
  readonly outsideEveryMonth: OutsideEveryMonth;
}

const ZERO: WindowTotals = { tokens: 0, costUsd: 0, unpricedTokens: 0, rows: 0, unreadableRows: 0 };

function utcDay(ms: number): string {
  return new Date(ms).toISOString().slice(0, 10);
}

/** A figure a sum may take: finite and not negative. */
function isCountable(value: number): boolean {
  return Number.isFinite(value) && value >= 0;
}

/**
 * Add a row to a bucket. A row with any figure that is not countable adds
 * nothing to any sum and is counted instead: per row, because one row is one
 * day of the month that is missing from every figure on the tile.
 */
function add(totals: WindowTotals, row: DailyCostDto): WindowTotals {
  const readable =
    isCountable(row.tokens) && isCountable(row.costUsd) && isCountable(row.unpricedTokens);
  if (!readable) {
    return { ...totals, rows: totals.rows + 1, unreadableRows: totals.unreadableRows + 1 };
  }
  return {
    tokens: totals.tokens + row.tokens,
    costUsd: totals.costUsd + row.costUsd,
    unpricedTokens: totals.unpricedTokens + row.unpricedTokens,
    rows: totals.rows + 1,
    unreadableRows: totals.unreadableRows,
  };
}

/** The earlier of two `YYYY-MM-DD` days. */
function minDay(a: string, b: string): string {
  return a < b ? a : b;
}

export function computeMonthRunRate(
  perDay: readonly DailyCostDto[],
  scope: Pick<CostScopeDto, 'from' | 'to'>,
  nowMs: number,
  observedAtMs: number,
): MonthRunRate {
  const referenceMs = Math.max(nowMs, observedAtMs);
  const reference = new Date(referenceMs);
  const year = reference.getUTCFullYear();
  const month = reference.getUTCMonth();
  // Date.UTC normalises an out-of-range month, so January's "month - 1" is
  // the previous December and December's "month + 1" the next January.
  const monthStartMs = Date.UTC(year, month, 1);
  const nextMonthStartMs = Date.UTC(year, month + 1, 1);
  const lastMonthStartMs = Date.UTC(year, month - 1, 1);
  const monthMs = nextMonthStartMs - monthStartMs;

  const todayUtc = utcDay(referenceMs);
  const observedUtc = utcDay(observedAtMs);
  const monthStartUtc = utcDay(monthStartMs);
  const lastMonthStartUtc = utcDay(lastMonthStartMs);
  const lastMonthEndUtc = utcDay(monthStartMs - DAY_MS);

  let monthTotals = ZERO;
  let lastMonthTotals = ZERO;
  let outside = ZERO;
  let undatedRows = 0;
  let futureRows = 0;
  let unreadableDayRows = 0;
  let firstRecordedDay: string | null = null;
  for (const row of perDay) {
    // Routed in the order cost-windows.ts routes them, for its reasons:
    // 'unknown' and unreadable strings must never take part in a comparison.
    if (row.day === 'unknown') {
      undatedRows += 1;
      outside = add(outside, row);
      continue;
    }
    if (!isReadableDay(row.day)) {
      unreadableDayRows += 1;
      outside = add(outside, row);
      continue;
    }
    // Any readable date is evidence of how far back recording reaches, a
    // future one included - it was recorded, whatever its clock said.
    firstRecordedDay = firstRecordedDay === null ? row.day : minDay(firstRecordedDay, row.day);
    if (row.day > todayUtc) {
      futureRows += 1;
      outside = add(outside, row);
      continue;
    }
    if (row.day >= monthStartUtc) monthTotals = add(monthTotals, row);
    else if (row.day >= lastMonthStartUtc) lastMonthTotals = add(lastMonthTotals, row);
  }

  const { from, to } = scope;
  const readThisMonth = observedAtMs >= monthStartMs;

  let monthToDate: MonthToDate;
  // `to` is held against the READ, not against today: the rows can hold
  // nothing after the read whatever the window says, and a relative period is
  // resolved to end on the read's day (cost/scope.ts). The reference instant is
  // never earlier than the read, so the read's day is never after today.
  if ((from !== null && from > monthStartUtc) || (to !== null && to < observedUtc)) {
    monthToDate = { kind: 'outside-window' };
  } else if (!readThisMonth && monthTotals.rows === 0) {
    monthToDate = { kind: 'unread' };
  } else {
    monthToDate = {
      kind: 'measured',
      totals: monthTotals,
      readThroughToday: observedUtc >= todayUtc,
    };
  }

  let projection: MonthProjection;
  if (monthToDate.kind === 'outside-window') {
    projection = { kind: 'outside-window' };
  } else if (!readThisMonth) {
    projection = { kind: 'unread' };
  } else if (observedAtMs - monthStartMs < PROJECTION_FLOOR_MS) {
    projection = { kind: 'too-early' };
  } else {
    const elapsedMs = observedAtMs - monthStartMs;
    projection = {
      kind: 'projected',
      costUsd: (monthTotals.costUsd * monthMs) / elapsedMs,
      elapsedDays: elapsedMs / DAY_MS,
      lowerBound: monthTotals.unreadableRows > 0,
      pricedOnly: monthTotals.unpricedTokens > 0,
    };
  }

  let lastMonth: LastMonth;
  if (from !== null && from > lastMonthStartUtc) {
    lastMonth = { kind: 'outside-window' };
  } else if (observedAtMs < lastMonthStartMs) {
    lastMonth = { kind: 'unread' };
  } else if (to !== null && to < minDay(lastMonthEndUtc, observedUtc)) {
    lastMonth = { kind: 'outside-window' };
  } else if (firstRecordedDay === null || firstRecordedDay >= lastMonthStartUtc) {
    lastMonth = { kind: 'not-covered', firstRecordedDay };
  } else {
    lastMonth = { kind: 'measured', totals: lastMonthTotals, readThroughEnd: readThisMonth };
  }

  return {
    monthUtc: monthStartUtc.slice(0, 7),
    monthStartUtc,
    daysInMonth: monthMs / DAY_MS,
    todayUtc,
    observedUtc,
    monthToDate,
    projection,
    lastMonthUtc: lastMonthStartUtc.slice(0, 7),
    lastMonthStartUtc,
    lastMonthEndUtc,
    lastMonth,
    outsideEveryMonth: { undatedRows, futureRows, unreadableDayRows, totals: outside },
  };
}
