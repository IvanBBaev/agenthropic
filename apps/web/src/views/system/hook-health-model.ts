/**
 * The pure half of the System page's hook panel (HK-1): how a hook, an exit
 * code and a sum of durations read. What a run did not record is said in words
 * and never printed as 0.
 */
import type { HookGroupDto, HookHealthDto, HookTimeDto } from '../../dto';
import { formatTokens } from '../../format';
import { compactionTime } from '../limits/compactions-model';

/** Groups, sessions and tool calls asked for. */
export const HOOK_ROWS = 50;

/** `41ms`, then `2s`, `1m 05s`, `1h 02m 05s`: most hooks take milliseconds. */
export const hookTime = (ms: number): string =>
  ms < 1000 ? `${String(Math.round(ms))}ms` : compactionTime(ms);

/** The time, `(3 of 5 runs)` beside it when some recorded none, or `not recorded`. */
export function timeText(time: HookTimeDto, runs: number): string {
  if (time.runs === 0) return 'not recorded';
  const text = hookTime(time.ms);
  return time.runs < runs
    ? `${text} (${formatTokens(time.runs)} of ${formatTokens(runs)} runs)`
    : text;
}

type Hook = Pick<HookGroupDto, 'label' | 'isAsync'>;

export const hookName = ({ label, isAsync }: Hook): string =>
  label ?? (isAsync ? 'asynchronous, script not recorded' : 'script not named');

/** What a shell means by the exit codes that say a hook never ran. */
const EXIT_MEANINGS: ReadonlyMap<number, string> = new Map([
  [126, 'command not executable'],
  [127, 'command not found'],
]);

export function exitText(exitCode: number | null): string {
  if (exitCode === null) return 'not recorded';
  const meaning = EXIT_MEANINGS.get(exitCode);
  return meaning === undefined ? String(exitCode) : `${String(exitCode)}, ${meaning}`;
}

/** `none`, `3`, or `3 (2 timed out)`. */
export function cancelledText({
  cancelled,
  timedOut,
}: Pick<HookGroupDto, 'cancelled' | 'timedOut'>): string {
  if (cancelled === 0) return 'none';
  return timedOut === 0
    ? formatTokens(cancelled)
    : `${formatTokens(cancelled)} (${formatTokens(timedOut)} timed out)`;
}

const counted = (count: number, one: string) =>
  `${formatTokens(count)} ${count === 1 ? one : `${one}s`}`;

/** `5 runs in 2 sessions: 3 succeeded, 1 failed, 1 cancelled (1 timed out). Time in hooks: 2s (4 of 5 runs).` */
export function hookSummary(read: HookHealthDto): string {
  const cancelled = read.cancelled === 0 ? 'none cancelled' : `cancelled: ${cancelledText(read)}`;
  return `${counted(read.runs, 'run')} in ${counted(read.sessionCount, 'session')}: ${formatTokens(read.succeeded)} succeeded, ${formatTokens(read.errors)} failed, ${cancelled}. Time in hooks: ${timeText(read.time, read.runs)}.`;
}

/**
 * The most frequent failure in one line, or null when nothing failed. The
 * server lists the group with the most errors first.
 */
export function topFailure({ errors, groups }: HookHealthDto): string | null {
  const [top] = groups;
  if (top === undefined || top.errors === 0) return null;
  const on = top.event === null ? '' : ` on ${top.event}`;
  return `Most frequent failure: ${hookName(top)}${on}, exit code ${exitText(top.exitCode)}, ${formatTokens(top.errors)} of ${counted(errors, 'failed run')}.`;
}

/** What the read could not know about some of its runs, or null. */
export function unknownRuns({ asyncRuns, unnamedRuns }: HookHealthDto): string | null {
  const parts = [
    asyncRuns > 0 &&
      `${counted(asyncRuns, 'asynchronous run')}: Claude Code records neither the script nor the duration`,
    unnamedRuns > 0 && `${counted(unnamedRuns, 'run')} whose record names no script`,
  ].filter((part) => part !== false);
  return parts.length === 0 ? null : `${parts.join('. ')}.`;
}

/** `Showing 50 of 120 sessions, the most hook time first.`, or null when all are listed. */
export const hookSlice = (
  shown: number,
  total: number,
  noun: string,
  order: string,
): string | null =>
  shown < total
    ? `Showing ${formatTokens(shown)} of ${formatTokens(total)} ${noun}, ${order} first.`
    : null;
