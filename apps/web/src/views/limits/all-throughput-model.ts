/**
 * The pure half of the Limits page's throughput panel (LIM-1): which figure
 * each bar carries and the prose text alternative.
 *
 * A bar is the BUSIEST MINUTE of its bucket, never the bucket's sum: a limit is
 * about minutes, so a longer window must not draw a higher bar for the same
 * pace. The window's sums are said in words instead.
 */
import type { ThroughputDto, ThroughputMinuteDto } from '../../dto';
import { formatTokens } from '../../format';
import { bucketWidthLabel, measureOf, utcMinuteLabel } from '../session/throughput-model';
import type { Bar, BarSeries } from '../ThroughputBars';

/** What one chart draws: a token kind, requests, or agents working at once. */
export type MinuteMeasure = keyof ThroughputMinuteDto;

/** The windows on offer, in hours; the server's own bound is the last one. */
export const THROUGHPUT_WINDOWS = [
  { hours: 6, label: 'last 6 hours' },
  { hours: 24, label: 'last 24 hours' },
  { hours: 72, label: 'last 3 days' },
  { hours: 168, label: 'last 7 days' },
] as const;

export const DEFAULT_WINDOW_HOURS = 24;

const MEASURE_TITLE: Readonly<Record<MinuteMeasure, string>> = {
  freshInput: 'Fresh input',
  output: 'Output',
  cacheRead: 'Cache reads',
  requests: 'Requests',
  agents: 'Agents at work',
};

export interface MinuteChart {
  readonly series: readonly BarSeries[];
  readonly bars: readonly Bar[];
  readonly max: number;
}

export function buildMinuteChart(throughput: ThroughputDto, measure: MinuteMeasure): MinuteChart {
  const bars = throughput.buckets.map((bucket) => ({
    at: bucket.at,
    values: [bucket.busiest[measure]],
  }));
  return {
    series: [{ className: 'cat-0' }],
    bars,
    max: throughput.buckets.reduce((max, bucket) => Math.max(max, bucket.busiest[measure]), 0),
  };
}

/** `1.2k tokens`, `1 request`, `3 agents`. */
export function minuteFigure(measure: MinuteMeasure, value: number): string {
  if (measure !== 'requests' && measure !== 'agents') return `${formatTokens(value)} tokens`;
  const noun = measure === 'requests' ? 'request' : 'agent';
  return `${formatTokens(value)} ${noun}${value === 1 ? '' : 's'}`;
}

/** The hover text of one bar. */
export function minuteBarTitle(
  throughput: ThroughputDto,
  measure: MinuteMeasure,
  bar: Bar,
  value: number,
): string {
  const where = throughput.bucketSeconds > 60 ? ' in its busiest minute' : '';
  return `${utcMinuteLabel(bar.at)}: ${minuteFigure(measure, value)}${where}`;
}

/** The peak of one measure as a value and its minute; null when there is none. */
export function peakOf(
  throughput: ThroughputDto,
  measure: MinuteMeasure,
): { readonly at: string; readonly value: number } | null {
  const { peakMinute } = throughput;
  if (measure === 'requests') {
    const peak = peakMinute.requests;
    return peak && { at: peak.at, value: peak.requests };
  }
  if (measure === 'agents') {
    const peak = peakMinute.agents;
    return peak && { at: peak.at, value: peak.agents };
  }
  const peak = peakMinute[measure];
  return peak && { at: peak.at, value: peak.tokens };
}

/** What the whole window used; agents have no sum, so they say none. */
function windowTotal(throughput: ThroughputDto, measure: MinuteMeasure): string {
  if (measure === 'agents') return '';
  const value =
    measure === 'requests' ? throughput.requests : measureOf(throughput.tokens, measure);
  return ` The whole window has ${minuteFigure(measure, value)}.`;
}

/** The prose text alternative of one chart: `role="img"` hides the bar titles. */
export function describeMinutes(
  throughput: ThroughputDto,
  measure: MinuteMeasure,
  asOf: string | undefined,
): string {
  const peak = peakOf(throughput, measure);
  const width = bucketWidthLabel(throughput.bucketSeconds);
  const bars =
    throughput.bucketSeconds > 60
      ? `one bar for every ${width}, as high as its busiest minute`
      : 'one bar for every minute';
  const highest =
    peak === null
      ? 'Nothing was recorded in this window.'
      : `The highest is ${minuteFigure(measure, peak.value)}, in the minute from ${utcMinuteLabel(peak.at)}.${windowTotal(throughput, measure)}`;
  return `${MEASURE_TITLE[measure]} per minute, ${bars}. ${highest}${asOf === undefined ? '' : ` As read ${asOf}.`}`;
}
