/**
 * The words and figures of the session detail's "Workflow runs" panel (DIM-4).
 *
 * The server stores no name, status or duration of a run. The one span printed
 * is worked out from the agents' own instants, and its text says so.
 */
import type { WorkflowAgentDto, WorkflowPhaseDto, WorkflowRunDto } from '../../dto';
import { formatDuration, nameOrBlank } from '../../format';
import { agentHeading, plural } from './tools-model';

/** What stands in a cell whose fact was not stored; explained under "how to read it". */
export const NOT_STORED = '-';

/** The heading of a group of agents. */
export function phaseText(phase: string | null): string {
  return phase === null ? 'phase not recorded' : nameOrBlank(phase, 'phase name');
}

export function labelText(label: string | null): string {
  return label === null ? NOT_STORED : nameOrBlank(label, 'label');
}

/** A missing result is not a failure, and the word for it must not read as one. */
export function resultText(resultRecorded: boolean | null): string {
  if (resultRecorded === null) return 'not known';
  return resultRecorded ? 'recorded' : 'not recorded';
}

/** The agent's name as the other panels print it. A run's agents are all subagents. */
export function runAgentName(agent: WorkflowAgentDto, sessionId: string): string {
  return agentHeading(
    { ...agent, agentType: agent.agentType ?? (agent.inTree ? 'subagent' : null) },
    sessionId,
  );
}

/** From the first to the last activity of `agents`; null when none has a readable instant. */
export function agentsSpanText(agents: readonly WorkflowAgentDto[]): string | null {
  const instants = agents
    .flatMap((agent) => [agent.firstSeenAt, agent.lastSeenAt])
    .map((instant) => (instant === null ? Number.NaN : Date.parse(instant)))
    .filter((ms) => Number.isFinite(ms));
  if (instants.length === 0) return null;
  const span = formatDuration(Math.max(...instants) - Math.min(...instants));
  return `${span} from first to last agent activity`;
}

/** The line under a run's id. */
export function runSummaryText(run: WorkflowRunDto): string {
  const agents = run.phases.flatMap((group: WorkflowPhaseDto) => group.agents);
  if (agents.length === 0) return 'No agent of this run is recorded.';
  const count = plural(agents.length, 'agent', 'agents');
  const span = agentsSpanText(agents);
  const parts = [span === null ? count : `${count}, ${span}`];
  if (run.journalRecorded) {
    const results = agents.filter((agent) => agent.resultRecorded === true).length;
    parts.push(`a result is recorded for ${String(results)} of ${String(agents.length)}`);
  } else {
    parts.push("the run's journal was not found, so phases, labels and results are not known");
  }
  return `${parts.join('; ')}.`;
}
