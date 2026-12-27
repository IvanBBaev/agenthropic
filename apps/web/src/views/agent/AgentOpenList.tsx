/**
 * The agents of a picture as real buttons that open the drawer (SES-4). The
 * pictures are `role="img"`, so a node in them is a pointer shortcut only.
 */
import type { AgentNodeDto } from '../../dto';
import { shortId } from '../../format';
import { agentHash, type AgentHostView } from '../../router';
import { agentName } from './agent-model';
import { openAgent } from './open-agent';

export function AgentOpenList({
  view,
  agents,
  testId,
}: {
  readonly view: AgentHostView;
  readonly agents: readonly AgentNodeDto[];
  readonly testId: string;
}) {
  if (agents.length === 0) return null;
  return (
    <details className="caveat-details" data-testid={testId}>
      <summary>
        Details of one agent ({agents.length} agent{agents.length === 1 ? '' : 's'})
      </summary>
      <ul className="fold-list">
        {agents.map((agent) => (
          <li key={agent.id}>
            <button
              type="button"
              className="link-button"
              aria-haspopup="dialog"
              onClick={(event) =>
                openAgent(
                  event.currentTarget,
                  agentHash(view, { sessionId: agent.sessionId, agentId: agent.id }),
                )
              }
            >
              {agentName(agent)}
              {view === 'dag' && ` - session ${shortId(agent.sessionId)}`}
            </button>
          </li>
        ))}
      </ul>
    </details>
  );
}
