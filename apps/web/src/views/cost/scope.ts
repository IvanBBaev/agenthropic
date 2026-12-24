/**
 * The scope of the cost page (2026-12-19): an optional window of UTC calendar
 * days and an optional project, chosen in the scope form and answered by
 * `/api/cost/summary` - and, since 2026-12-24, by
 * `/api/cost/delegation-savings` - each echoing what it applied in `scope`.
 *
 * Two different things live here and are kept apart on purpose:
 *
 *  - the CHOICE the reader made in the form (`CostScopeChoice`), which can be
 *    relative - "last 7 days" - and is turned into concrete days against the
 *    clock at the moment a read is issued;
 *  - the SCOPE a served summary was computed in (`CostScopeDto`), which is
 *    always concrete. Every label on the page is written from the second,
 *    never from the first, so a figure can only ever be captioned with the
 *    scope it was actually computed in - also while a newer choice is loading.
 *
 * A day here is a UTC calendar day, the server's day basis (see
 * cost-windows.ts). The copy says "UTC" wherever a day is named.
 */
import type { CostScopeDto } from '../../dto';
import { projectLabel } from '../../format';
import { isReadableDay } from '../cost-windows';

export type CostPeriod = 'all' | 'today' | 'last7' | 'last30' | 'custom';

/** The periods the form offers, in order, with the label each is listed under. */
export const COST_PERIODS: readonly { readonly value: CostPeriod; readonly label: string }[] = [
  { value: 'all', label: 'All time' },
  { value: 'today', label: 'Today (UTC)' },
  { value: 'last7', label: 'Last 7 days (UTC)' },
  { value: 'last30', label: 'Last 30 days (UTC)' },
  { value: 'custom', label: 'Custom days (UTC)' },
];

/** What the reader chose in the scope form. */
export interface CostScopeChoice {
  readonly period: CostPeriod;
  /** Bounds of a `custom` period, `YYYY-MM-DD` or `''` for "no bound". */
  readonly customFrom: string;
  readonly customTo: string;
  /** Exact project slug, or null for every project. */
  readonly project: string | null;
}

/** No window and no project - the page as it was before the filter existed. */
export const WHOLE_CORPUS: CostScopeChoice = {
  period: 'all',
  customFrom: '',
  customTo: '',
  project: null,
};

/** The query parameters one read of the summary is issued with. */
export interface CostSummaryQuery {
  readonly from?: string;
  readonly to?: string;
  readonly project?: string;
}

const DAY_MS = 86_400_000;

/** The UTC calendar day of an instant - `toISOString` is UTC by definition. */
export function utcDayOf(ms: number): string {
  return new Date(ms).toISOString().slice(0, 10);
}

/** The first day of a window of `days` UTC days ending on `todayUtc`, inclusive. */
function daysBack(todayUtc: string, days: number): string {
  return utcDayOf(Date.parse(`${todayUtc}T00:00:00.000Z`) - (days - 1) * DAY_MS);
}

/**
 * Why a custom period cannot be asked for, or null when it can. The server
 * refuses the same two things with a 400; saying so in the form first keeps a
 * typo from costing a round trip and an error page.
 */
export function customPeriodError(from: string, to: string): string | null {
  for (const [name, day] of [
    ['first', from],
    ['last', to],
  ] as const) {
    if (day !== '' && !isReadableDay(day)) {
      return `The ${name} day is not a calendar day (YYYY-MM-DD).`;
    }
  }
  if (from !== '' && to !== '' && from > to) return 'The first day is after the last day.';
  return null;
}

/**
 * The concrete query a choice means on `todayUtc`. Relative periods end on
 * today and include it; a custom period passes through whichever bounds were
 * set. The caller holds `customPeriodError(...) === null` for a custom choice.
 */
export function costQueryOf(choice: CostScopeChoice, todayUtc: string): CostSummaryQuery {
  const project = choice.project === null ? {} : { project: choice.project };
  switch (choice.period) {
    case 'all':
      return project;
    case 'today':
      return { from: todayUtc, to: todayUtc, ...project };
    case 'last7':
      return { from: daysBack(todayUtc, 7), to: todayUtc, ...project };
    case 'last30':
      return { from: daysBack(todayUtc, 30), to: todayUtc, ...project };
    case 'custom':
      return {
        ...(choice.customFrom === '' ? {} : { from: choice.customFrom }),
        ...(choice.customTo === '' ? {} : { to: choice.customTo }),
        ...project,
      };
  }
}

/** True when a query asks for the whole corpus: no bound and no project. */
export function isWholeQuery(query: CostSummaryQuery): boolean {
  return query.from === undefined && query.to === undefined && query.project === undefined;
}

/** True when the summary was computed inside a day window. */
export function isWindowed(scope: CostScopeDto): boolean {
  return scope.from !== null || scope.to !== null;
}

/** True when the summary covers less than the whole corpus. */
export function isScoped(scope: CostScopeDto): boolean {
  return isWindowed(scope) || scope.project !== null;
}

/** The day window in words: `all time`, or the UTC days it runs over. */
export function windowText(scope: CostScopeDto): string {
  const { from, to } = scope;
  if (from === null && to === null) return 'all time';
  if (from === null) return `up to ${String(to)} UTC`;
  if (to === null) return `from ${from} UTC`;
  return from === to ? `on ${from} UTC` : `${from} to ${to} UTC`;
}

/**
 * The caption under a figure computed in `scope`: the window, then the project
 * when one was chosen. `all time` for the whole corpus, as the page always said.
 */
export function scopeNote(scope: CostScopeDto): string {
  const window = windowText(scope);
  return scope.project === null ? window : `${window} · ${projectLabel(scope.project)}`;
}

/**
 * What to call `totals.costUsd` in a sentence. It is the all-time total only
 * when nothing narrowed it; calling a week's spend that would be the exact
 * mislabel the scope echo exists to prevent.
 */
export function totalPhrase(scope: CostScopeDto): string {
  return isScoped(scope) ? 'total in this scope' : 'all-time total';
}
