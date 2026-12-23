/**
 * The pure half of the session Throughput panel (2026-12-22): which series
 * get a colour, how a bucket's cells stack, and the prose text alternative.
 *
 * MEASURES. The server keeps four token kinds apart (see the shared
 * `throughput` schema). The chart draws ONE measure at a time, because the
 * three answer different questions and summing them answers none:
 *  - fresh input = uncached input + cache writes - everything the model read
 *    that did not come from the prompt cache;
 *  - output;
 *  - cache reads - usually far larger than both, which is exactly why they are
 *    never folded into the other two.
 *
 * SERIES. A large session runs hundreds of agents and the palette has eight
 * slots. The seven series with the most of the chosen measure keep a colour
 * each, in the server's order (first active first); the rest are drawn as one
 * neutral "other agents" band whose legend entry says how many it holds. The
 * fold is visible, never silent: every token of every cell is in some band.
 */
import type {
  SessionThroughputDto,
  ThroughputAgentDto,
  ThroughputBucketDto,
  ThroughputPeakDto,
  ThroughputTokensDto,
} from '../../dto';
import { agentDescription, agentTypeLabel, formatTokens, shortId } from '../../format';

export type ThroughputMeasure = 'freshInput' | 'output' | 'cacheRead';

export const THROUGHPUT_MEASURES: ReadonlyArray<{
  readonly key: ThroughputMeasure;
  readonly label: string;
}> = [
  { key: 'freshInput', label: 'Fresh input (uncached input + cache writes)' },
  { key: 'output', label: 'Output' },
  { key: 'cacheRead', label: 'Cache reads' },
];

/** The measure's name at the start of a sentence. */
const MEASURE_TITLE: Readonly<Record<ThroughputMeasure, string>> = {
  freshInput: 'Fresh input',
  output: 'Output',
  cacheRead: 'Cache reads',
};

/** Named series that get a palette slot; `cat-7` is left free on purpose. */
export const NAMED_SERIES_SLOTS = 7;

export function measureOf(tokens: ThroughputTokensDto, measure: ThroughputMeasure): number {
  if (measure === 'freshInput') return tokens.input + tokens.cacheWrite;
  return measure === 'output' ? tokens.output : tokens.cacheRead;
}

/** What a series is called in the legend and in a bar's hover text. */
export function seriesLabel(agent: ThroughputAgentDto): string {
  if (agent.agentId === null) return 'unattributed usage';
  const description = agentDescription(agent.description);
  const name = description ?? agentTypeLabel(agent.subagentType, agent.type);
  return `${name} ${shortId(agent.agentId)}`;
}

export interface ChartSeries {
  /** `agent` names one served series; `other` is the fold of the rest. */
  readonly kind: 'agent' | 'unattributed' | 'other';
  readonly label: string;
  /** CSS class carrying the colour. */
  readonly className: string;
  /** This series' total of the measure over the whole timed session. */
  readonly total: number;
  /** For `other`: how many served series it holds. */
  readonly members: number;
}

export interface ChartBar {
  readonly at: string;
  readonly agents: number;
  readonly total: number;
  /** Value per entry of `series`, same order. */
  readonly values: readonly number[];
}

export interface ThroughputChart {
  readonly series: readonly ChartSeries[];
  readonly bars: readonly ChartBar[];
  readonly max: number;
  readonly total: number;
}

/**
 * The stacked bars for one measure. Series order is the server's, so the main
 * agent - usually first active - sits at the bottom; the fold is on top.
 */
export function buildThroughputChart(
  throughput: SessionThroughputDto,
  measure: ThroughputMeasure,
): ThroughputChart {
  const totals = throughput.agents.map((agent) => measureOf(agent.tokens, measure));
  // The NAMED_SERIES_SLOTS largest by this measure (ties: the earlier one),
  // and only those with any of it - a zero band is not a series to colour.
  const named = new Set(
    totals
      .map((total, index) => ({ total, index }))
      .filter((entry) => entry.total > 0)
      .sort((a, b) => b.total - a.total || a.index - b.index)
      .slice(0, NAMED_SERIES_SLOTS)
      .map((entry) => entry.index),
  );
  const slotOf = new Map<number, number>();
  const series: ChartSeries[] = [];
  throughput.agents.forEach((agent, index) => {
    if (!named.has(index)) return;
    slotOf.set(index, series.length);
    series.push({
      kind: agent.agentId === null ? 'unattributed' : 'agent',
      label: seriesLabel(agent),
      className: agent.agentId === null ? 'throughput-unattributed' : `cat-${series.length}`,
      total: totals[index] as number,
      members: 1,
    });
  });
  const folded = throughput.agents.length - named.size;
  // A cell whose index names no served series is a server bug; it is drawn in
  // the fold too, so every bar stays the sum of every one of its cells.
  const orphaned = throughput.buckets.some((bucket) =>
    bucket.cells.some(
      (cell) =>
        !(Number.isInteger(cell.agent) && cell.agent >= 0 && cell.agent < throughput.agents.length),
    ),
  );
  const otherIndex = series.length;
  if (folded > 0 || orphaned) {
    series.push({
      kind: 'other',
      label: folded > 0 ? `other ${String(folded)} series` : 'usage naming no series',
      className: 'flow-neutral',
      total: 0,
      members: folded,
    });
  }
  const values = (cells: SessionThroughputDto['buckets'][number]['cells']): number[] => {
    const row: number[] = Array.from({ length: series.length }, () => 0);
    for (const cell of cells) {
      const slot = slotOf.get(cell.agent) ?? otherIndex;
      row[slot] = (row[slot] as number) + measureOf(cell, measure);
    }
    return row;
  };
  const bars = throughput.buckets.map((bucket) => {
    const row = values(bucket.cells);
    return {
      at: bucket.at,
      agents: bucket.agents,
      total: row.reduce((sum, value) => sum + value, 0),
      values: row,
    };
  });
  // The fold's total is what was drawn in it, orphans included.
  const other = series[otherIndex];
  if (other !== undefined) {
    series[otherIndex] = {
      ...other,
      total: bars.reduce((sum, bar) => sum + (bar.values[otherIndex] as number), 0),
    };
  }
  return {
    series,
    bars,
    max: bars.reduce((max, bar) => Math.max(max, bar.total), 0),
    total: bars.reduce((sum, bar) => sum + bar.total, 0),
  };
}

/** `2026-12-01 10:00 UTC` for a served instant; the raw value when it is not one. */
export function utcMinuteLabel(at: unknown): string {
  if (typeof at !== 'string' || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/.test(at)) {
    return `unreadable time (${JSON.stringify(at) ?? 'absent'})`;
  }
  return `${at.slice(0, 10)} ${at.slice(11, 16)} UTC`;
}

/** `1 minute`, `10 minutes`, `2 hours`, `1 day`. */
export function bucketWidthLabel(seconds: number): string {
  const unit = (count: number, noun: string) => `${String(count)} ${noun}${count === 1 ? '' : 's'}`;
  if (seconds % 86_400 === 0) return unit(seconds / 86_400, 'day');
  if (seconds % 3_600 === 0) return unit(seconds / 3_600, 'hour');
  return unit(seconds / 60, 'minute');
}

function peakPhrase(noun: string, peak: ThroughputPeakDto | null): string {
  return peak === null
    ? `${noun} had no timed minute with any`
    : `${noun} peaked at ${formatTokens(peak.tokens)} tokens in the minute from ${utcMinuteLabel(peak.at)}`;
}

/**
 * The prose text alternative: everything the picture says, in words, plus
 * what it cannot say (untimed rows). `role="img"` hides the SVG's titles.
 */
export function describeThroughput(
  throughput: SessionThroughputDto,
  chart: ThroughputChart,
  measure: ThroughputMeasure,
  asOf: string | undefined,
): string {
  const { buckets, peakMinute, peakConcurrency } = throughput;
  const parts: string[] = [];
  if (buckets.length === 0) {
    parts.push('No usage row of this session carries a timestamp, so there is nothing to draw.');
  } else {
    const first = buckets[0] as ThroughputBucketDto;
    const last = buckets[buckets.length - 1] as ThroughputBucketDto;
    parts.push(
      `${MEASURE_TITLE[measure]} per ${bucketWidthLabel(throughput.bucketSeconds)}, ${String(buckets.length)} ${buckets.length === 1 ? 'bar' : 'bars'} from ${utcMinuteLabel(first.at)} to ${utcMinuteLabel(last.at)}: ${formatTokens(chart.total)} tokens in all, the tallest bar ${formatTokens(chart.max)}.`,
    );
    const named = chart.series.filter((entry) => entry.kind !== 'other');
    const other = chart.series.find((entry) => entry.kind === 'other');
    parts.push(
      `Stacked by series: ${named.map((entry) => `${entry.label} ${formatTokens(entry.total)}`).join(', ') || 'none with any of it'}${other === undefined ? '' : `; ${other.label} ${formatTokens(other.total)} together`}.`,
    );
  }
  parts.push(
    `Per minute, ${peakPhrase('fresh input', peakMinute.freshInput)}; ${peakPhrase('output', peakMinute.output)}; ${peakPhrase('cache reads', peakMinute.cacheRead)}.`,
  );
  parts.push(
    peakConcurrency === null
      ? 'No minute shows an attributed agent consuming tokens.'
      : `At most ${String(peakConcurrency.agents)} ${peakConcurrency.agents === 1 ? 'agent' : 'agents'} consumed tokens in one minute, first in the minute from ${utcMinuteLabel(peakConcurrency.at)}.`,
  );
  if (asOf !== undefined) parts.push(`As read ${asOf}.`);
  return parts.join(' ');
}
