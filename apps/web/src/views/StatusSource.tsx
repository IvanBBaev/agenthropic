/**
 * How a status and its source are rendered (ST-1). The words come from
 * `statusWithSource` in `provenance.ts`; these two only place them.
 */
import type { AgentNodeDto } from '../dto';
import { agentTypeLabel, shortId } from '../format';
import { statusWithSource, type ServedStatus } from './provenance';

/** A session's status chip, followed by where the status comes from. */
export function StatusChip({
  served,
  nowMs,
  testId,
}: {
  readonly served: ServedStatus;
  readonly nowMs: number;
  readonly testId?: string;
}) {
  const { meta, evidence } = statusWithSource(served, nowMs);
  return (
    <>
      <span className={`session-status ${meta.className}`} data-testid={testId}>
        <span aria-hidden="true">{meta.symbol}</span> {meta.label}
      </span>
      {evidence !== null && <span className="muted status-evidence"> ({evidence})</span>}
    </>
  );
}

/** The agents whose status has something to say beyond its own word. */
export function agentsWithSource(agents: readonly AgentNodeDto[]): readonly AgentNodeDto[] {
  return agents.filter((agent) => agent.statusSource !== null);
}

/**
 * The same words as the hover titles of a graph's nodes, as a list. The picture
 * is `role="img"`, so its titles reach neither assistive technology nor a
 * reader who cannot hover. `agents` is what `agentsWithSource` returned.
 */
export function StatusSourceList({
  agents,
  nowMs,
  id,
  testId,
}: {
  readonly agents: readonly AgentNodeDto[];
  readonly nowMs: number;
  readonly id: string;
  readonly testId: string;
}) {
  return (
    <details className="caveat-details" data-testid={testId}>
      <summary>
        Where the status of {agents.length} agent{agents.length === 1 ? '' : 's'} comes from
      </summary>
      <div className="caveat-body" id={id}>
        <p className="muted">
          The evidence each stored status rests on, in local time. An agent absent from this list
          was last written before the source was recorded. A killed agent is over, but did not
          finish by itself.
        </p>
        <ul className="muted" aria-label="agent status sources">
          {agents.map((agent) => (
            <li key={agent.id}>
              {agentTypeLabel(agent.subagentType, agent.type)} {shortId(agent.id)} -{' '}
              {statusWithSource(agent, nowMs).text}
            </li>
          ))}
        </ul>
      </div>
    </details>
  );
}
