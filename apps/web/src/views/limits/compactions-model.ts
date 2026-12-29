/**
 * The pure half of the Limits page's compaction panel (LIM-5): how a sum, a
 * duration and the thrashing mark read. A figure that some compactions did not
 * record says how many stand behind it, and nothing unrecorded is printed as 0.
 */
import type { CompactionAgentDto, CompactionsDto } from '../../dto';
import { formatTokens } from '../../format';

/** Sessions and agents asked for. */
export const COMPACTION_ROWS = 50;

/** `<1s`, `45s`, `2m 05s`, `1h 02m 05s`: a compaction takes seconds to minutes. */
export function compactionTime(ms: number): string {
  const total = Math.round(ms / 1000);
  if (total < 1) return '<1s';
  const [hours, minutes, seconds] = [
    Math.floor(total / 3600),
    Math.floor((total % 3600) / 60),
    total % 60,
  ];
  const pad = (value: number) => String(value).padStart(2, '0');
  if (hours > 0) return `${String(hours)}h ${pad(minutes)}m ${pad(seconds)}s`;
  return minutes > 0 ? `${String(minutes)}m ${pad(seconds)}s` : `${String(seconds)}s`;
}

/** `text`, `text (3 of 5)` when some recorded no figure, or `not recorded`. */
function ofRecorded(text: string, recorded: number, all: number): string {
  if (recorded === 0) return 'not recorded';
  return recorded < all ? `${text} (${formatTokens(recorded)} of ${formatTokens(all)})` : text;
}

type Sums = Pick<CompactionAgentDto, 'compactions' | 'dropped' | 'duration'>;

export const droppedText = ({ compactions, dropped }: Sums): string =>
  ofRecorded(formatTokens(dropped.tokens), dropped.compactions, compactions);

export const durationText = ({ compactions, duration }: Sums): string =>
  ofRecorded(compactionTime(duration.ms), duration.compactions, compactions);

/** `160.0k to 9,000`; a side that was not recorded says so. */
export function latestText({ tokensBefore, tokensAfter }: CompactionAgentDto['latest']): string {
  if (tokensBefore === null && tokensAfter === null) return 'not recorded';
  const side = (tokens: number | null) => (tokens === null ? 'not recorded' : formatTokens(tokens));
  return `${side(tokensBefore)} to ${side(tokensAfter)}`;
}

const counted = (count: number, one: string) =>
  `${formatTokens(count)} ${count === 1 ? one : `${one}s`}`;

/** `5 compactions of 2 agents in 1 session. Tokens dropped: 300.0k. Time spent compacting: 2m 05s.` */
export function compactionsSummary(read: CompactionsDto): string {
  const sums = { ...read, compactions: read.compactionCount };
  return `${counted(read.compactionCount, 'compaction')} of ${counted(read.agentCount, 'agent')} in ${counted(read.sessionCount, 'session')}. Tokens dropped: ${droppedText(sums)}. Time spent compacting: ${durationText(sums)}.`;
}

/** What the mark means, from the numbers the server used. */
export function ruleText({ requests, inARow }: CompactionsDto['rule']): string {
  return `Thrashing marks an agent whose context filled up again within ${counted(requests, 'request')} of a compaction, ${counted(inARow, 'time')} in a row. It spends its tokens on summaries of what it has just read; smaller reads or a split of the work can help.`;
}

/** `Showing 50 of 120 agents, the thrashing ones first, then the most recent.`, or null. */
export function compactionSlice(shown: number, total: number, noun: string): string | null {
  return shown < total
    ? `Showing ${formatTokens(shown)} of ${formatTokens(total)} ${noun}, the thrashing ones first, then the most recent.`
    : null;
}
