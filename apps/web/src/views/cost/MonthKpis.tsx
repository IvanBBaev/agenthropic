/**
 * The calendar-month tiles of the cost view (2026-12-22): this UTC month so
 * far, its straight-line projection, and last UTC month for comparison, with
 * the paragraph stating their basis. The figures come from cost-month.ts; this
 * module only words them.
 *
 * Unlike the today / last-7-days tiles, the group is not left out wholesale
 * inside a day window: a month can be covered by a window (last 30 days covers
 * the month so far for most of the month). Each tile says on its own face when
 * its window does not cover it, and only when none of the three is covered is
 * the group replaced by one sentence saying why.
 */
import { useMemo } from 'react';
import type { CostSummaryDto } from '../../dto';
import { formatTokens, formatUsd, projectLabel } from '../../format';
import { computeMonthRunRate } from '../cost-month';
import type { MonthRunRate, OutsideEveryMonth } from '../cost-month';
import { costWindowsClockMs } from '../cost-windows';
import { BasisTag, LedFigures } from './money';
import { basisOfDays, type MoneyBasis } from './money-basis';
import { WindowCoverageNote } from './KpiStrip';
import { windowText } from './scope';
import { plural, REFRESH_LABEL } from './shared';

/** ` · project` under a project filter, nothing otherwise. */
function projectSuffix(project: string | null): string {
  return project === null ? '' : ` · ${projectLabel(project)}`;
}

function MonthToDateTile({
  run,
  project,
  basis,
  windowLabel,
}: {
  readonly run: MonthRunRate;
  readonly project: string | null;
  readonly basis: MoneyBasis;
  readonly windowLabel: string;
}) {
  const mtd = run.monthToDate;
  return (
    <div className="kpi" data-testid="kpi-month">
      <span className="kpi-label">This month (UTC)</span>
      {mtd.kind === 'outside-window' ? (
        <>
          <span className="kpi-value unpriced" data-testid="kpi-month-outside">
            not computed
          </span>
          <span className="muted kpi-note">
            the day window ({windowLabel}) does not cover {run.monthStartUtc} → {run.todayUtc} -
            part of a month is not shown as the month
          </span>
        </>
      ) : mtd.kind === 'unread' ? (
        // The today tile's structural zero, a month wide: the read predates
        // the month, so the empty sum says when the page was read, not what
        // was spent.
        <>
          <span className="kpi-value unpriced" data-testid="kpi-month-unread">
            not measured
          </span>
          <span className="muted kpi-note">
            {run.monthUtc} · no usage was dated in this month when this page was read on{' '}
            {run.observedUtc} - use {REFRESH_LABEL} to measure it
          </span>
        </>
      ) : (
        <>
          <LedFigures
            {...mtd.totals}
            period={`${run.monthStartUtc} → ${run.todayUtc}`}
            suffix={projectSuffix(project)}
            basis={basis}
          />
          <WindowCoverageNote totals={mtd.totals} testId="kpi-month-coverage" />
          {!mtd.readThroughToday && (
            <span className="kpi-note unpriced" data-testid="kpi-month-partial">
              read on {run.observedUtc} · a lower bound, anything since is unread
            </span>
          )}
        </>
      )}
    </div>
  );
}

function ProjectionTile({
  run,
  project,
  basis,
}: {
  readonly run: MonthRunRate;
  readonly project: string | null;
  readonly basis: MoneyBasis;
}) {
  const projection = run.projection;
  return (
    <div className="kpi" data-testid="kpi-projection">
      <span className="kpi-label">Straight-line projection (UTC)</span>
      {projection.kind === 'outside-window' ? (
        <>
          <span className="kpi-value unpriced" data-testid="kpi-projection-outside">
            not computed
          </span>
          <span className="muted kpi-note">
            a projection needs the whole month so far, which this window does not cover
          </span>
        </>
      ) : projection.kind === 'unread' ? (
        <>
          <span className="kpi-value unpriced" data-testid="kpi-projection-unread">
            not projected
          </span>
          <span className="muted kpi-note">
            this page was read on {run.observedUtc}, before {run.monthUtc} began - use{' '}
            {REFRESH_LABEL} to project it
          </span>
        </>
      ) : projection.kind === 'too-early' ? (
        <>
          <span className="kpi-value unpriced" data-testid="kpi-projection-early">
            too early to project
          </span>
          <span className="muted kpi-note">
            under 24 h of {run.monthUtc} had elapsed when this page was read - that little usage
            stretched over {String(run.daysInMonth)} days would be noise, not a rate
          </span>
        </>
      ) : (
        <>
          <span className="kpi-value">{formatUsd(projection.costUsd)}</span>
          <span className="muted kpi-note">
            {run.monthUtc}
            {projectSuffix(project)} · month to date over {projection.elapsedDays.toFixed(1)} of{' '}
            {String(run.daysInMonth)} days
            {run.observedUtc < run.todayUtc ? `, as read on ${run.observedUtc}` : ''} - a straight
            line, not a forecast
          </span>
          <BasisTag basis={basis} />
          {projection.lowerBound && (
            <span className="muted kpi-note" data-testid="kpi-projection-lower">
              built on a month to date that is a lower bound, so this is one too
            </span>
          )}
          {projection.pricedOnly && (
            <span className="muted kpi-note" data-testid="kpi-projection-priced-only">
              priced tokens only
            </span>
          )}
        </>
      )}
    </div>
  );
}

function LastMonthTile({
  run,
  project,
  basis,
  windowLabel,
}: {
  readonly run: MonthRunRate;
  readonly project: string | null;
  readonly basis: MoneyBasis;
  readonly windowLabel: string;
}) {
  const last = run.lastMonth;
  return (
    <div className="kpi" data-testid="kpi-last-month">
      <span className="kpi-label">Last month (UTC)</span>
      {last.kind === 'outside-window' ? (
        <>
          <span className="kpi-value unpriced" data-testid="kpi-last-month-outside">
            not computed
          </span>
          <span className="muted kpi-note">
            the day window ({windowLabel}) does not cover {run.lastMonthStartUtc} →{' '}
            {run.lastMonthEndUtc}
          </span>
        </>
      ) : last.kind === 'unread' ? (
        <>
          <span className="kpi-value unpriced" data-testid="kpi-last-month-unread">
            not measured
          </span>
          <span className="muted kpi-note">
            this page was read on {run.observedUtc}, before {run.lastMonthUtc} began - use{' '}
            {REFRESH_LABEL} to measure it
          </span>
        </>
      ) : last.kind === 'not-covered' ? (
        // No row predates the month, so an empty or thin month and a month
        // before recording began look the same. A total printed here would
        // invite the comparison the tile exists for, on a figure that may be
        // a few days of a month presented as all of it.
        <>
          <span className="kpi-value unpriced" data-testid="kpi-last-month-not-covered">
            not covered
          </span>
          <span className="muted kpi-note">
            {last.firstRecordedDay === null
              ? 'no usage here carries a date, so there is no month to compare with'
              : last.firstRecordedDay >= run.monthStartUtc
                ? `the earliest usage here is dated ${last.firstRecordedDay} - there is no earlier month to compare with`
                : `the recorded usage here starts on ${last.firstRecordedDay}, inside ${run.lastMonthUtc} - part of a month is not shown as the month`}
          </span>
        </>
      ) : (
        <>
          <LedFigures
            {...last.totals}
            period={`${run.lastMonthStartUtc} → ${run.lastMonthEndUtc}`}
            suffix={projectSuffix(project)}
            basis={basis}
          />
          <WindowCoverageNote totals={last.totals} testId="kpi-last-month-coverage" />
          {!last.readThroughEnd && (
            <span className="kpi-note unpriced" data-testid="kpi-last-month-partial">
              read on {run.observedUtc} · a lower bound, the rest of that month is unread
            </span>
          )}
        </>
      )}
    </div>
  );
}

/** What sits in no month, in one sentence - or nothing when every row has a month. */
function outsideSentence(outside: OutsideEveryMonth): string {
  if (outside.totals.rows === 0) return '';
  const reasons = [
    outside.undatedRows > 0 ? plural(outside.undatedRows, 'undated row') : null,
    outside.futureRows > 0 ? `${plural(outside.futureRows, 'row')} dated after today` : null,
    outside.unreadableDayRows > 0
      ? `${plural(outside.unreadableDayRows, 'row')} with a date this page cannot read`
      : null,
  ].filter((reason) => reason !== null);
  const lower =
    outside.totals.unreadableRows > 0
      ? ` ${plural(outside.totals.unreadableRows, 'row')} of those could not be read, so that figure is a lower bound.`
      : '';
  return ` ${formatUsd(outside.totals.costUsd)} across ${formatTokens(outside.totals.tokens)} tokens is in no month (${reasons.join(', ')}).${lower}`;
}

/** The three calendar-month tiles and the paragraph stating their basis. */
export function MonthKpis({
  summary,
  observedAtMs,
  nowMs,
  costHonestyDescribedBy,
}: {
  readonly summary: CostSummaryDto;
  readonly observedAtMs: number;
  readonly nowMs: number;
  readonly costHonestyDescribedBy: string | undefined;
}) {
  // UX-17's memo key, for the same reason: the month can only change when the
  // UTC day does, and the projection reads the clock only through the read.
  const clockMs = costWindowsClockMs(nowMs, observedAtMs);
  const { from, to, project } = summary.scope;
  const run = useMemo(
    () => computeMonthRunRate(summary.perDay, { from, to }, clockMs, observedAtMs),
    [summary.perDay, from, to, clockMs, observedAtMs],
  );
  const windowLabel = windowText(summary.scope);
  // CST-4: the projection stretches the month to date, so it carries its label.
  const monthBasis = basisOfDays(summary.perDay, run.monthStartUtc, run.todayUtc);
  const lastMonthBasis = basisOfDays(summary.perDay, run.lastMonthStartUtc, run.lastMonthEndUtc);
  if (run.monthToDate.kind === 'outside-window' && run.lastMonth.kind === 'outside-window') {
    return (
      <p className="muted windows-note" data-testid="month-outside">
        The calendar-month tiles are left out: the day window ({windowLabel}) covers neither{' '}
        {run.monthUtc} so far nor all of {run.lastMonthUtc}, and part of a month is not shown as the
        month.
      </p>
    );
  }
  return (
    <>
      <div
        className="kpis"
        role="group"
        aria-label="calendar month"
        aria-describedby={costHonestyDescribedBy}
      >
        <MonthToDateTile run={run} project={project} basis={monthBasis} windowLabel={windowLabel} />
        <ProjectionTile run={run} project={project} basis={monthBasis} />
        <LastMonthTile
          run={run}
          project={project}
          basis={lastMonthBasis}
          windowLabel={windowLabel}
        />
      </div>
      <p className="muted windows-note" data-testid="month-basis">
        Months are UTC calendar months over the recorded usage timestamps
        {project === null ? '' : `, for ${projectLabel(project)} only`}. The projection divides the
        month to date by the share of the month that had elapsed when this page was read, counted in
        hours rather than whole days - a straight line that assumes the rest of the month runs at
        the rate so far, not a forecast. Dollars are the recorded tokens at the dated price table;
        on a subscription plan they are notional, not what you are billed.
        {outsideSentence(run.outsideEveryMonth)}
      </p>
    </>
  );
}
