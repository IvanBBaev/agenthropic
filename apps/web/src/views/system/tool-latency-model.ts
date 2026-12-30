/**
 * The pure half of the System page's tool latency panel (LAT-2). A call that was
 * not timed is counted in words and never printed as 0.
 */
import type { ToolLatencyDto } from '../../dto';
import { formatTokens } from '../../format';
import { hookTime } from './hook-health-model';

/** Tools and slowest calls asked for. */
export const LATENCY_ROWS = 50;

/** `41ms`, `1m 05s`, or `not timed`. */
export const latencyTime = (ms: number | null): string =>
  ms === null ? 'not timed' : hookTime(ms);

/** `5 calls of 2 tools: 3 timed, 1 without a result, 1 with no usable result time.` */
export function latencySummary(read: ToolLatencyDto): string {
  const calls = `${formatTokens(read.calls)} ${read.calls === 1 ? 'call' : 'calls'}`;
  const tools = `${formatTokens(read.toolCount)} ${read.toolCount === 1 ? 'tool' : 'tools'}`;
  const untimed =
    read.untimed === 0 ? '' : `, ${formatTokens(read.untimed)} with no usable result time`;
  return `${calls} of ${tools}: ${formatTokens(read.timed)} timed, ${formatTokens(read.withoutResult)} without a result${untimed}.`;
}

/** The calls no period can hold, or null when there are none. */
export const undatedText = ({ undated }: ToolLatencyDto): string | null =>
  undated === 0
    ? null
    : `Not counted here: ${formatTokens(undated)} ${undated === 1 ? 'call' : 'calls'} without a recorded start time, in sessions active in this period.`;

/** The projects to suggest: those of the slowest calls and the one being read. */
export const latencyProjects = ({ project, slowest }: ToolLatencyDto): string[] =>
  [...new Set([project, ...slowest.map((call) => call.project)])]
    .filter((name) => name !== null)
    .sort();
