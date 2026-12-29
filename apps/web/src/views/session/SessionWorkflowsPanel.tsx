/**
 * The session detail's "Workflow runs" panel (DIM-4): the runs of the selected
 * session, their phases and the agents in each - the reader of
 * `GET /api/sessions/:id/workflows`.
 *
 * - ABSENT, NOT EMPTY. Few sessions run a workflow, so the panel shows nothing
 *   while it loads and nothing when there is no run. A failed read is shown:
 *   it is not known then whether there is one.
 * - LINKED, NOT REPEATED. An agent's facts are in its drawer; its name here
 *   opens it. An agent the session tree does not have is plain text.
 * - FETCHED ONCE, AGED ON SCREEN, like the Tools panel. A session whose first
 *   run starts after the read shows it when it is selected again.
 */
import { useEffect, useState } from 'react';
import { fetchSessionWorkflows } from '../../api';
import { readNowMs } from '../../clock';
import type { SessionWorkflowsDto, WorkflowAgentDto, WorkflowRunDto } from '../../dto';
import { formatTokens, formatUsd } from '../../format';
import { agentHash } from '../../router';
import { openAgent } from '../agent/open-agent';
import { CaveatDetails } from '../caveats';
import { BasisTag } from '../cost/money';
import { basisOfKind } from '../cost/money-basis';
import { sessionRejectionText, type SessionRejectionText } from '../session-rejection';
import { snapshotAge } from '../snapshot';
import { UnpricedNote } from '../unpriced';
import {
  agentsSpanText,
  labelText,
  phaseText,
  resultText,
  runAgentName,
  runSummaryText,
} from './workflows-model';

type PanelState =
  | { readonly kind: 'loading' }
  | {
      readonly kind: 'error';
      readonly message: string;
      readonly rejection: SessionRejectionText | undefined;
    }
  | {
      readonly kind: 'ready';
      readonly workflows: SessionWorkflowsDto;
      readonly fetchedAtMs: number;
    };

function AgentCell({
  agent,
  sessionId,
}: {
  readonly agent: WorkflowAgentDto;
  readonly sessionId: string;
}) {
  const name = runAgentName(agent, sessionId);
  if (!agent.inTree) return <td title={agent.agentId}>{name}</td>;
  return (
    <td title={agent.agentId}>
      <button
        type="button"
        className="link-button"
        aria-haspopup="dialog"
        onClick={(event) =>
          openAgent(
            event.currentTarget,
            agentHash('sessions', { sessionId, agentId: agent.agentId }),
          )
        }
      >
        {name}
      </button>
    </td>
  );
}

function Run({
  run,
  workflows: { sessionId, credentialKind },
}: {
  readonly run: WorkflowRunDto;
  readonly workflows: SessionWorkflowsDto;
}) {
  return (
    <>
      <h3>Run {run.runId}</h3>
      <p className="muted">{runSummaryText(run)}</p>
      {run.phases.length > 0 && (
        <div className="table-scroll">
          <table className="data-table" aria-label={`workflow run ${run.runId}`}>
            <thead>
              <tr>
                <th>Agent</th>
                <th>Label</th>
                <th>Result</th>
              </tr>
            </thead>
            {run.phases.map((group) => {
              const span = agentsSpanText(group.agents);
              return (
                <tbody key={group.phase === null ? 'none' : `phase-${group.phase}`}>
                  <tr>
                    <th scope="rowgroup" colSpan={3}>
                      {phaseText(group.phase)}{' '}
                      <span className="muted">
                        {formatTokens(group.usage.tokens)} tokens, {formatUsd(group.usage.costUsd)}{' '}
                        <BasisTag basis={basisOfKind(credentialKind)} />
                        <UnpricedNote tokens={group.usage.unpricedTokens} lead=", " />
                        {span !== null && `, ${span}`}
                      </span>
                    </th>
                  </tr>
                  {group.agents.map((agent) => (
                    <tr key={agent.agentId}>
                      <AgentCell agent={agent} sessionId={sessionId} />
                      <td>{labelText(agent.label)}</td>
                      <td>{resultText(agent.resultRecorded)}</td>
                    </tr>
                  ))}
                </tbody>
              );
            })}
          </table>
        </div>
      )}
    </>
  );
}

export function SessionWorkflowsPanel({
  token,
  sessionId,
  nowMs,
  onAuthRejected,
}: {
  readonly token: string;
  readonly sessionId: string;
  readonly nowMs: number;
  readonly onAuthRejected: () => void;
}) {
  const [state, setState] = useState<PanelState>({ kind: 'loading' });
  const [reload, setReload] = useState(0);
  const refresh = () => setReload((value) => value + 1);

  useEffect(() => {
    // The caller keys the panel by session id, so a newly selected session
    // starts from 'loading'; Refresh keeps the read on screen until the next.
    const controller = new AbortController();
    void fetchSessionWorkflows(token, sessionId, controller.signal).then((result) => {
      if (controller.signal.aborted) return;
      if (result.kind === 'unauthorized') {
        onAuthRejected();
      } else if (result.kind === 'error') {
        setState({
          kind: 'error',
          message: result.message,
          rejection: sessionRejectionText(result),
        });
      } else {
        setState({ kind: 'ready', workflows: result.data, fetchedAtMs: readNowMs() });
      }
    });
    return () => controller.abort();
  }, [token, sessionId, reload, onAuthRejected]);

  if (state.kind === 'loading') return null;

  let body;
  if (state.kind === 'error') {
    body = (
      <div data-testid="session-workflows-error">
        <p className="empty-state">
          <span className="status-error">✕</span>{' '}
          {state.rejection === undefined
            ? `Could not load the workflow runs: ${state.message}`
            : state.rejection.text}
        </p>
        {state.rejection?.retryable !== false && (
          <button type="button" onClick={refresh}>
            Retry
          </button>
        )}
      </div>
    );
  } else {
    const { workflows } = state;
    if (workflows.runs.length === 0) return null;
    const age = snapshotAge(state.fetchedAtMs, nowMs);
    body = (
      <>
        <div
          className={age.aged ? 'truncation-banner' : 'muted card-provenance'}
          data-testid="session-workflows-provenance"
        >
          Workflow runs read {age.label}
          {age.aged ? ' - remembered, not observed.' : '.'}{' '}
          <button type="button" onClick={refresh}>
            Refresh workflow runs
          </button>
        </div>
        <div className="muted" data-testid="session-workflows-summary">
          A run&apos;s name, status and duration are not recorded.{' '}
          <CaveatDetails summary="how to read it">
            A run is shown by its id and by the agents it started, in their phases. They are the
            agents of the tree above; open one for its details. One marked &quot;agent not
            stored&quot; left no transcript. The times are the agents&apos; own, from the first
            activity of any of them to the last, not the length of the run. Tokens and cost are what
            the agents of a phase used. A result that is not recorded is not a failure: the agent
            may still be working, or was stopped. A dash means that no label is stored. No result
            text is stored.
          </CaveatDetails>
        </div>
        {workflows.coverage.latestIngestFailed === true && (
          <p className="truncation-banner" data-testid="session-workflows-stale">
            The latest ingest of this session failed, so these runs are from an earlier read and may
            be behind its transcripts.
          </p>
        )}
        {workflows.runs.map((run) => (
          <Run key={run.runId} run={run} workflows={workflows} />
        ))}
      </>
    );
  }

  return (
    <section aria-label="session workflow runs" data-testid="session-workflows">
      <h2>Workflow runs</h2>
      {body}
    </section>
  );
}
