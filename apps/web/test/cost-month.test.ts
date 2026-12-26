/**
 * computeMonthRunRate (2026-12-22): month to date, the straight-line
 * projection and last month, over the served perDay rows. The clock is
 * injected - every instant below is a fixed UTC timestamp - so the suite pins
 * the month boundaries (year rollover, Feb 29), the 24 h floor, the read-time
 * basis of the projection, and the window and coverage refusals.
 */
import { describe, expect, it } from 'vitest';
import { computeMonthRunRate, PROJECTION_FLOOR_MS } from '../src/views/cost-month';
import type { DayTotals } from '../src/views/cost-windows';

const HOUR_MS = 3_600_000;
const DAY_MS = 24 * HOUR_MS;
const WHOLE = { from: null, to: null } as const;
const EMPTY_BUCKET = { tokens: 0, costUsd: 0, unpricedTokens: 0, rows: 0, unreadableRows: 0 };

function day(dayUtc: string, costUsd: number, tokens = 1000, unpricedTokens = 0): DayTotals {
  return { day: dayUtc, tokens, costUsd, unpricedTokens };
}

/** 2026-12-22 12:00 UTC: 21.5 of December's 31 days have elapsed. */
const DEC_22_NOON = Date.UTC(2026, 11, 22, 12);

/** Usage that predates November, so last month is evidenced as recorded. */
const OCTOBER = day('2026-10-31', 9);

describe('computeMonthRunRate', () => {
  it('sums this month and last month, and projects on elapsed time', () => {
    const run = computeMonthRunRate(
      [
        day('2026-12-01', 1, 100),
        day('2026-12-22', 2, 200, 50),
        day('2026-11-30', 4, 400),
        day('2026-11-01', 8, 800),
        OCTOBER,
      ],
      WHOLE,
      DEC_22_NOON,
      DEC_22_NOON,
    );
    expect(run.monthUtc).toBe('2026-12');
    expect(run.monthStartUtc).toBe('2026-12-01');
    expect(run.daysInMonth).toBe(31);
    expect(run.todayUtc).toBe('2026-12-22');
    expect(run.observedUtc).toBe('2026-12-22');
    expect(run.monthToDate).toEqual({
      kind: 'measured',
      totals: { tokens: 300, costUsd: 3, unpricedTokens: 50, rows: 2, unreadableRows: 0 },
      readThroughToday: true,
    });
    expect(run.projection).toEqual({
      kind: 'projected',
      costUsd: (3 * 31) / 21.5,
      elapsedDays: 21.5,
      lowerBound: false,
      pricedOnly: true,
    });
    expect(run.lastMonthUtc).toBe('2026-11');
    expect(run.lastMonthStartUtc).toBe('2026-11-01');
    expect(run.lastMonthEndUtc).toBe('2026-11-30');
    expect(run.lastMonth).toEqual({
      kind: 'measured',
      totals: { tokens: 1200, costUsd: 12, unpricedTokens: 0, rows: 2, unreadableRows: 0 },
      readThroughEnd: true,
    });
    expect(run.outsideEveryMonth).toEqual({
      undatedRows: 0,
      futureRows: 0,
      unreadableDayRows: 0,
      totals: EMPTY_BUCKET,
    });
  });

  it('keeps undated, future-dated and unreadable-day rows out of every month, and counts them', () => {
    const run = computeMonthRunRate(
      [
        day('unknown', 1, 10),
        day('2026-12-23', 2, 20),
        day('2026-8-5', 4, 40),
        day('', Number.NaN, 80),
        day('2026-12-05', 1),
      ],
      WHOLE,
      DEC_22_NOON,
      DEC_22_NOON,
    );
    expect(run.outsideEveryMonth).toEqual({
      undatedRows: 1,
      futureRows: 1,
      unreadableDayRows: 2,
      totals: { tokens: 70, costUsd: 7, unpricedTokens: 0, rows: 4, unreadableRows: 1 },
    });
    expect(run.monthToDate).toMatchObject({ totals: { costUsd: 1, rows: 1 } });
  });

  it('names negative and non-finite figures as unreadable rows instead of summing them', () => {
    const run = computeMonthRunRate(
      [
        day('2026-12-02', 1),
        day('2026-12-03', -5),
        day('2026-12-04', Number.NaN),
        { day: '2026-12-05', tokens: -1, costUsd: 1, unpricedTokens: 0 },
        { day: '2026-12-06', tokens: 1, costUsd: 1, unpricedTokens: Number.POSITIVE_INFINITY },
        { day: '2026-11-10', tokens: 1, costUsd: 1, unpricedTokens: -3 },
        OCTOBER,
      ],
      WHOLE,
      DEC_22_NOON,
      DEC_22_NOON,
    );
    expect(run.monthToDate).toEqual({
      kind: 'measured',
      totals: { tokens: 1000, costUsd: 1, unpricedTokens: 0, rows: 5, unreadableRows: 4 },
      readThroughToday: true,
    });
    expect(run.projection).toMatchObject({
      kind: 'projected',
      lowerBound: true,
      pricedOnly: false,
    });
    expect(run.lastMonth).toMatchObject({
      kind: 'measured',
      totals: { costUsd: 0, rows: 1, unreadableRows: 1 },
    });
  });

  describe('the projection floor and the partial day', () => {
    const JAN_1 = Date.UTC(2027, 0, 1);

    it('refuses to project under 24 h into the month, and rolls the year back for last month', () => {
      const run = computeMonthRunRate(
        [day('2027-01-01', 5)],
        WHOLE,
        JAN_1 + 30 * 60_000,
        JAN_1 + 30 * 60_000,
      );
      expect(run.monthUtc).toBe('2027-01');
      expect(run.lastMonthUtc).toBe('2026-12');
      expect(run.lastMonthStartUtc).toBe('2026-12-01');
      expect(run.lastMonthEndUtc).toBe('2026-12-31');
      expect(run.monthToDate).toMatchObject({ kind: 'measured', totals: { costUsd: 5 } });
      expect(run.projection).toEqual({ kind: 'too-early' });
    });

    it('is still too early a millisecond before the floor, and projects at it', () => {
      expect(PROJECTION_FLOOR_MS).toBe(DAY_MS);
      const before = JAN_1 + PROJECTION_FLOOR_MS - 1;
      expect(computeMonthRunRate([], WHOLE, before, before).projection).toEqual({
        kind: 'too-early',
      });
      const at = JAN_1 + PROJECTION_FLOOR_MS;
      expect(computeMonthRunRate([day('2027-01-01', 2)], WHOLE, at, at).projection).toEqual({
        kind: 'projected',
        costUsd: 2 * 31,
        elapsedDays: 1,
        lowerBound: false,
        pricedOnly: false,
      });
    });

    it('does not jump at UTC midnight: the share grows in time, not in whole days', () => {
      // The same spend read a second either side of midnight: with whole days
      // the second read would divide by one more day and drop by ~10%.
      const rows = [day('2026-12-10', 10)];
      const midnight = Date.UTC(2026, 11, 11);
      const before = computeMonthRunRate(rows, WHOLE, midnight - 1000, midnight - 1000);
      const after = computeMonthRunRate(rows, WHOLE, midnight + 1000, midnight + 1000);
      expect(before.projection.kind).toBe('projected');
      expect(after.projection.kind).toBe('projected');
      const ratio =
        (after.projection as { costUsd: number }).costUsd /
        (before.projection as { costUsd: number }).costUsd;
      expect(ratio).toBeGreaterThan(0.9999);
      expect(ratio).toBeLessThan(1);
    });

    it('measures the elapsed share at the read, not at the ticking clock', () => {
      const rows = [day('2026-12-01', 3)];
      const read = Date.UTC(2026, 11, 4);
      const atRead = computeMonthRunRate(rows, WHOLE, read, read);
      const later = computeMonthRunRate(rows, WHOLE, read + 5 * DAY_MS, read);
      expect(later.projection).toEqual(atRead.projection);
      expect(later.projection).toMatchObject({ costUsd: (3 * 31) / 3, elapsedDays: 3 });
      // The month to date is then older than today, and says so.
      expect(later.todayUtc).toBe('2026-12-09');
      expect(later.observedUtc).toBe('2026-12-04');
      expect(later.monthToDate).toMatchObject({ kind: 'measured', readThroughToday: false });
    });
  });

  describe('month lengths', () => {
    it('reads February 29 as a day of a 29-day month', () => {
      const leap = Date.UTC(2028, 1, 29, 12);
      const run = computeMonthRunRate(
        [day('2028-02-29', 1), day('2028-02-01', 1), day('2028-01-31', 4), day('2027-12-31', 0)],
        WHOLE,
        leap,
        leap,
      );
      expect(run.daysInMonth).toBe(29);
      expect(run.todayUtc).toBe('2028-02-29');
      expect(run.monthToDate).toMatchObject({ totals: { costUsd: 2, rows: 2 } });
      expect(run.projection).toMatchObject({ costUsd: (2 * 29) / 28.5, elapsedDays: 28.5 });
      expect(run.lastMonth).toMatchObject({ kind: 'measured', totals: { costUsd: 4 } });
    });

    it('ends last month on February 29 in a leap March, and on the 28th otherwise', () => {
      const march2028 = Date.UTC(2028, 2, 5);
      expect(computeMonthRunRate([], WHOLE, march2028, march2028).lastMonthEndUtc).toBe(
        '2028-02-29',
      );
      const march2027 = Date.UTC(2027, 2, 5);
      expect(computeMonthRunRate([], WHOLE, march2027, march2027).lastMonthEndUtc).toBe(
        '2027-02-28',
      );
      const feb2027 = Date.UTC(2027, 1, 10);
      expect(computeMonthRunRate([], WHOLE, feb2027, feb2027).daysInMonth).toBe(28);
    });
  });

  describe('a read from an earlier month', () => {
    const READ = Date.UTC(2026, 10, 30, 23);
    const NOW = Date.UTC(2026, 11, 1, 1);

    it('calls an empty month unread, does not project, and bounds last month from below', () => {
      const run = computeMonthRunRate([day('2026-11-30', 6), OCTOBER], WHOLE, NOW, READ);
      expect(run.monthUtc).toBe('2026-12');
      expect(run.monthToDate).toEqual({ kind: 'unread' });
      expect(run.projection).toEqual({ kind: 'unread' });
      expect(run.lastMonth).toMatchObject({
        kind: 'measured',
        totals: { costUsd: 6 },
        readThroughEnd: false,
      });
    });

    it('keeps a figure a fast writer clock dated into the month, as a lower bound', () => {
      const run = computeMonthRunRate([day('2026-12-01', 2)], WHOLE, NOW, READ);
      expect(run.monthToDate).toMatchObject({
        kind: 'measured',
        totals: { costUsd: 2 },
        readThroughToday: false,
      });
      expect(run.projection).toEqual({ kind: 'unread' });
    });

    it('calls last month unread when the read predates it too', () => {
      const run = computeMonthRunRate([OCTOBER], WHOLE, NOW, Date.UTC(2026, 9, 20));
      expect(run.lastMonth).toEqual({ kind: 'unread' });
    });
  });

  describe('last month coverage', () => {
    it('is not covered when recording starts inside last month', () => {
      const run = computeMonthRunRate(
        [day('2026-11-20', 1), day('2026-11-15', 1), day('2026-12-01', 1)],
        WHOLE,
        DEC_22_NOON,
        DEC_22_NOON,
      );
      expect(run.lastMonth).toEqual({ kind: 'not-covered', firstRecordedDay: '2026-11-15' });
    });

    it('is not covered when recording starts this month', () => {
      const run = computeMonthRunRate(
        [day('2026-12-02', 1), day('2026-12-03', 1)],
        WHOLE,
        DEC_22_NOON,
        DEC_22_NOON,
      );
      expect(run.lastMonth).toEqual({ kind: 'not-covered', firstRecordedDay: '2026-12-02' });
    });

    it('is not covered, with no first day, when no row carries a date', () => {
      const run = computeMonthRunRate([day('unknown', 1)], WHOLE, DEC_22_NOON, DEC_22_NOON);
      expect(run.lastMonth).toEqual({ kind: 'not-covered', firstRecordedDay: null });
    });

    it('is covered by one row from before it began, and an empty month is then a measured zero', () => {
      const run = computeMonthRunRate([OCTOBER], WHOLE, DEC_22_NOON, DEC_22_NOON);
      expect(run.lastMonth).toEqual({
        kind: 'measured',
        totals: EMPTY_BUCKET,
        readThroughEnd: true,
      });
    });
  });

  describe('a day window', () => {
    const ROWS = [day('2026-12-10', 1), day('2026-11-10', 2), day('2026-10-10', 4)];

    it('computes both months when the window covers them', () => {
      const run = computeMonthRunRate(
        ROWS,
        { from: '2026-10-01', to: null },
        DEC_22_NOON,
        DEC_22_NOON,
      );
      expect(run.monthToDate.kind).toBe('measured');
      expect(run.projection.kind).toBe('projected');
      expect(run.lastMonth.kind).toBe('measured');
    });

    it('covers the month so far but not last month from a start inside last month', () => {
      // "Last 30 days" read on 2026-12-22.
      const run = computeMonthRunRate(
        [day('2026-12-10', 1), day('2026-11-25', 2)],
        { from: '2026-11-23', to: '2026-12-22' },
        DEC_22_NOON,
        DEC_22_NOON,
      );
      expect(run.monthToDate).toMatchObject({ kind: 'measured', totals: { costUsd: 1 } });
      expect(run.lastMonth).toEqual({ kind: 'outside-window' });
    });

    it('covers neither from a start inside this month', () => {
      const run = computeMonthRunRate(
        ROWS,
        { from: '2026-12-22', to: '2026-12-22' },
        DEC_22_NOON,
        DEC_22_NOON,
      );
      expect(run.monthToDate).toEqual({ kind: 'outside-window' });
      expect(run.projection).toEqual({ kind: 'outside-window' });
      expect(run.lastMonth).toEqual({ kind: 'outside-window' });
    });

    it('does not cover the month so far when the window ends before the read', () => {
      const run = computeMonthRunRate(
        ROWS,
        { from: '2026-10-01', to: '2026-12-10' },
        DEC_22_NOON,
        DEC_22_NOON,
      );
      expect(run.monthToDate).toEqual({ kind: 'outside-window' });
      expect(run.lastMonth.kind).toBe('measured');
    });

    it('does not cover last month when the window ends inside it', () => {
      const run = computeMonthRunRate(
        ROWS,
        { from: '2026-10-01', to: '2026-11-15' },
        DEC_22_NOON,
        DEC_22_NOON,
      );
      expect(run.lastMonth).toEqual({ kind: 'outside-window' });
    });

    it('holds the window end against the read when the read was inside last month', () => {
      // A "last 30 days" read on 2026-11-30 and left open into December: the
      // window ends on the read's day, which is all the rows can hold anyway.
      const read = Date.UTC(2026, 10, 30, 12);
      const run = computeMonthRunRate(
        ROWS,
        { from: '2026-10-01', to: '2026-11-30' },
        Date.UTC(2026, 11, 1, 1),
        read,
      );
      expect(run.lastMonth).toMatchObject({ kind: 'measured', readThroughEnd: false });
      expect(run.monthToDate).toEqual({ kind: 'unread' });
    });

    it('is not covered when the window starts on the first of last month', () => {
      // Nothing before the window can be served, so nothing shows the month
      // was recorded from its first day.
      const run = computeMonthRunRate(
        [day('2026-11-10', 2)],
        { from: '2026-11-01', to: null },
        DEC_22_NOON,
        DEC_22_NOON,
      );
      expect(run.lastMonth).toEqual({ kind: 'not-covered', firstRecordedDay: '2026-11-10' });
    });
  });
});
