/**
 * The words of the session "Tools" panel (2026-12-23), kept apart from the
 * component so each rule below is pinned by a plain test.
 *
 * The rule every cell keeps: A MISSING FLAG IS NOT FALSE. Claude Code does not
 * write every outcome fact for every call - most tools never write an
 * `interrupted` flag, and many results, most of all in subagent transcripts,
 * carry no detail at all - so a bare `0` would claim "never interrupted" about calls that could
 * not have said. Each counter is therefore printed against the calls that
 * recorded it, and a counter nothing recorded says "not recorded".
 */
import type { AgentToolsDto, ToolCallCountsDto } from '../../dto';
import {
  agentDescription,
  agentTypeLabel,
  impossibleCountText,
  isImpossibleCount,
  nameOrBlank,
  shortId,
} from '../../format';

/** `1 call` / `2 calls`. */
export function plural(count: number, one: string, many: string): string {
  if (isImpossibleCount(count)) return `${impossibleCountText(count)} ${many}`;
  return `${String(count)} ${count === 1 ? one : many}`;
}

/** A count as a cell prints it, or the sentence for one no real read can produce. */
export function countText(count: number): string {
  return isImpossibleCount(count) ? impossibleCountText(count) : String(count);
}

/** Calls that some transcript answers - the denominator of every outcome counter. */
export function answered(counts: ToolCallCountsDto): number {
  return counts.calls - counts.noResult;
}

/**
 * What every outcome cell says when no call in its row was answered: there is
 * no outcome to count, which is not a count of zero.
 */
export const NO_ANSWER = 'no result yet';

/** The errors cell: flagged errors, and the answered calls that carried no flag at all. */
export function errorsText(counts: ToolCallCountsDto): string {
  if (answered(counts) <= 0) return NO_ANSWER;
  const base = countText(counts.errors);
  return counts.errorFlagMissing > 0
    ? `${base} (${countText(counts.errorFlagMissing)} unflagged)`
    : base;
}

/** The interrupted cell: against the calls whose result recorded the flag either way. */
export function interruptedText(counts: ToolCallCountsDto): string {
  if (answered(counts) <= 0) return NO_ANSWER;
  if (counts.interruptFlagRecorded === 0) return 'not recorded';
  const base = countText(counts.interrupted);
  return counts.interruptFlagRecorded < answered(counts)
    ? `${base} of ${countText(counts.interruptFlagRecorded)} recorded`
    : base;
}

/** The timed-out cell: against the answered calls that carried a result detail. */
export function timedOutText(counts: ToolCallCountsDto): string {
  if (answered(counts) <= 0) return NO_ANSWER;
  const withDetail = answered(counts) - counts.detailMissing;
  if (withDetail <= 0) return 'not recorded';
  const base = countText(counts.timedOut);
  return counts.detailMissing > 0 ? `${base} of ${countText(withDetail)} recorded` : base;
}

/** A tool's name as the cell prints it; null is the group whose name could not be stored. */
export function toolLabel(tool: string | null): string {
  return tool === null ? 'unnamed tool' : nameOrBlank(tool, 'tool name');
}

/** The heading of one agent's table: the main agent, or the subagent's type, name and id. */
export function agentHeading(
  agent: Omit<AgentToolsDto, 'totals' | 'tools'>,
  sessionId: string,
): string {
  if (agent.agentId === sessionId) return 'Main agent';
  const name = agentDescription(agent.agentDescription);
  const type =
    agent.agentType === null && agent.subagentType === null
      ? 'agent not stored'
      : agentTypeLabel(agent.subagentType, agent.agentType);
  return `${type}${name === null ? '' : ` "${name}"`} ${shortId(agent.agentId)}`;
}

/** The one-line summary under the panel heading. */
export function sessionSummaryText(
  totals: ToolCallCountsDto,
  toolCount: number,
  agentCount: number,
): string {
  if (totals.calls === 0) {
    return 'No tool call recorded for this session in the transcripts ingested so far.';
  }
  const parts = [
    `${plural(totals.calls, 'call', 'calls')} to ${plural(toolCount, 'tool', 'tools')} by ${plural(agentCount, 'agent', 'agents')}`,
    `${plural(totals.errors, 'flagged error', 'flagged errors')}`,
  ];
  if (totals.noResult > 0) {
    parts.push(`${plural(totals.noResult, 'call', 'calls')} with no result recorded`);
  }
  return `${parts.join(', ')}.`;
}
