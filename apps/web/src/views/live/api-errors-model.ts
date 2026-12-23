/**
 * The pure half of the Live page's "API errors" section (2026-12-22): words for
 * a failure kind, the rolling windows the timelines draw, and the prose text
 * alternative of each timeline.
 *
 * The server serves a sparse UTC-hour series (`perHour`, hours with at least
 * one failed attempt). The two timelines are ROLLING windows ending at the
 * browser's clock - the last 24 hours by hour, the last 7 days in 6-hour bins -
 * so they are binned here, from the served hours, and never from anything the
 * server did not count. What falls outside a window is not dropped silently:
 * an hour dated after the window's end (the corpus is ahead of this browser's
 * clock) and an hour whose label cannot be read are both counted and said.
 */
import type { ApiErrorClassCountsDto, ApiErrorHourDto } from '../../dto';
import { quoteRawValue } from '../../format';

export const HOUR_MS = 3_600_000;

/** The five classes, in the order the server lists and the chart stacks them. */
export const API_ERROR_CLASSES = [
  'http429',
  'http529',
  'httpOther',
  'connection',
  'unclassified',
] as const satisfies readonly (keyof ApiErrorClassCountsDto)[];

export type ApiErrorClass = (typeof API_ERROR_CLASSES)[number];

/**
 * What each class means on screen. 429 and 529 are the two statuses the Claude
 * API documents for a rate limit and for overload; the code is printed beside
 * the meaning, so the reader sees what was recorded and not only our gloss.
 */
export const API_ERROR_CLASS_LABEL: Readonly<Record<ApiErrorClass, string>> = {
  http429: 'HTTP 429 rate limited',
  http529: 'HTTP 529 overloaded',
  httpOther: 'other HTTP status',
  connection: 'no HTTP answer (connection error)',
  unclassified: 'nothing recorded',
};

/** The bar class per error class: colour comes from `:root` custom properties only. */
export const API_ERROR_CLASS_BAR: Readonly<Record<ApiErrorClass, string>> = {
  http429: 'err-bar err-bar-429',
  http529: 'err-bar err-bar-529',
  httpOther: 'err-bar err-bar-http',
  connection: 'err-bar err-bar-connection',
  unclassified: 'err-bar err-bar-unclassified',
};

/** A known meaning for a recorded status, or null. */
function statusMeaning(status: number): string | null {
  if (status === 429) return 'rate limited';
  if (status === 529) return 'overloaded';
  return null;
}

/**
 * One kind of failure in words: the recorded status (with the API's meaning
 * when it documents one), else the recorded connection word, else the fact that
 * the record carried neither. The connection word is the server's own bytes, so
 * a blank one is quoted rather than printed as nothing.
 */
export function apiErrorKindLabel(status: number | null, connectionCode: string | null): string {
  if (status !== null) {
    const meaning = statusMeaning(status);
    return meaning === null ? `HTTP ${String(status)}` : `HTTP ${String(status)} ${meaning}`;
  }
  if (connectionCode !== null) {
    const word = connectionCode.trim() === '' ? quoteRawValue(connectionCode) : connectionCode;
    return `${word} (no HTTP answer)`;
  }
  return 'nothing recorded (no status, no connection word)';
}

/** One bin of a rolling window. */
export interface ApiErrorBin extends ApiErrorClassCountsDto {
  /** Inclusive start and exclusive end of the bin, epoch ms. */
  readonly startMs: number;
  readonly endMs: number;
  readonly attempts: number;
}

export interface ApiErrorWindow {
  readonly bins: readonly ApiErrorBin[];
  /** Attempts in every bin together. */
  readonly attempts: number;
  /** Attempts in served hours that start at or after the window's end. */
  readonly afterEnd: number;
  /** Served hours whose `hour` label is not a readable instant. */
  readonly unreadableHours: number;
}

/**
 * Bin the served hours into `count` bins of `binHours` hours, the last of which
 * holds the current hour (`nowMs`'s UTC hour). An hour belongs to the bin its
 * start falls in. Hours before the first bin are simply outside the window.
 */
export function rollingWindow(
  perHour: readonly ApiErrorHourDto[],
  nowMs: number,
  binHours: number,
  count: number,
): ApiErrorWindow {
  const binMs = binHours * HOUR_MS;
  const endMs = Math.floor(nowMs / HOUR_MS) * HOUR_MS + HOUR_MS;
  const startMs = endMs - count * binMs;
  const bins = Array.from({ length: count }, (_, index) => ({
    startMs: startMs + index * binMs,
    endMs: startMs + (index + 1) * binMs,
    attempts: 0,
    http429: 0,
    http529: 0,
    httpOther: 0,
    connection: 0,
    unclassified: 0,
  }));
  let afterEnd = 0;
  let unreadableHours = 0;
  for (const hour of perHour) {
    const ms = Date.parse(hour.hour);
    if (Number.isNaN(ms)) {
      unreadableHours += 1;
      continue;
    }
    if (ms >= endMs) {
      afterEnd += hour.attempts;
      continue;
    }
    if (ms < startMs) continue;
    const bin = bins[Math.floor((ms - startMs) / binMs)]!;
    bin.attempts += hour.attempts;
    for (const key of API_ERROR_CLASSES) bin[key] += hour[key];
  }
  return {
    bins,
    attempts: bins.reduce((sum, bin) => sum + bin.attempts, 0),
    afterEnd,
    unreadableHours,
  };
}

function plural(count: number, one: string, many: string): string {
  return `${String(count)} ${count === 1 ? one : many}`;
}

/** `14:00` in UTC - the timelines are drawn on UTC hours, like every server day. */
export function utcClock(ms: number): string {
  return new Date(ms).toISOString().slice(11, 16);
}

/** `12-20 14:00 UTC` - a bin start in a 7-day window. */
export function utcDayClock(ms: number): string {
  const iso = new Date(ms).toISOString();
  return `${iso.slice(5, 10)} ${iso.slice(11, 16)} UTC`;
}

/**
 * The prose text alternative of one timeline: the totals, the class split, and
 * the busiest bin - every fact the bars carry that a reader of the picture can
 * get from it at a glance.
 */
export function describeApiErrorWindow(
  window: ApiErrorWindow,
  title: string,
  binLabel: (startMs: number) => string,
): string {
  const { bins, attempts } = window;
  if (attempts === 0) {
    return `${title}: no failed API attempts recorded in any of the ${String(bins.length)} bins.`;
  }
  const busy = bins.filter((bin) => bin.attempts > 0);
  const peak = busy.reduce((best, bin) => (bin.attempts > best.attempts ? bin : best));
  const split = API_ERROR_CLASSES.map((key) => ({
    key,
    count: bins.reduce((sum, bin) => sum + bin[key], 0),
  }))
    .filter((entry) => entry.count > 0)
    .map((entry) => `${String(entry.count)} ${API_ERROR_CLASS_LABEL[entry.key]}`)
    .join(', ');
  return (
    `${title}: ${plural(attempts, 'failed API attempt', 'failed API attempts')} in ` +
    `${String(busy.length)} of ${String(bins.length)} bins (${split}). ` +
    `The most, ${String(peak.attempts)}, in the bin from ${binLabel(peak.startMs)}.`
  );
}

/** The sum of the five class counts - which the server promises equals `attempts`. */
export function classTotal(counts: ApiErrorClassCountsDto): number {
  return API_ERROR_CLASSES.reduce((sum, key) => sum + counts[key], 0);
}

/** `attempt 2 of 10, next try in 1.2 s` from the recorded retry counters. */
export function retryText(
  retryAttempt: number | null,
  maxRetries: number | null,
  retryInMs: number | null,
): string {
  const attempt =
    retryAttempt === null
      ? 'attempt unrecorded'
      : maxRetries === null
        ? `attempt ${String(retryAttempt)}`
        : `attempt ${String(retryAttempt)} of ${String(maxRetries)}`;
  const wait =
    retryInMs === null
      ? ''
      : `, next try in ${(retryInMs / 1000).toFixed(1).replace(/\.0$/, '')} s`;
  return `${attempt}${wait}`;
}
