/**
 * The session detail's "Git and pull requests" panel (DIM-2): the pull requests
 * linked to the selected session and the git operations recorded in it - the
 * reader of `GET /api/sessions/:id/git`.
 *
 * - ABSENT, NOT EMPTY. Most sessions have neither, so the panel shows nothing
 *   while it loads and nothing when there is none. A failed read is shown: it
 *   is not known then whether there is one.
 * - TWO LISTS, NEVER ONE TOTAL. A linked pull request and an operation on a
 *   pull request can be the same one.
 * - A LINK IS CLICKED, NEVER FETCHED. The address is built here from repository
 *   and number and opens in its own tab, without a referrer or an opener.
 * - FETCHED ONCE, AGED ON SCREEN, like the Tools panel.
 */
import { useEffect, useState } from 'react';
import { fetchSessionGit } from '../../api';
import { readNowMs } from '../../clock';
import type { GitOperationDto, SessionGitDto } from '../../dto';
import { agentHash } from '../../router';
import { openAgent } from '../agent/open-agent';
import { CaveatDetails } from '../caveats';
import { sessionRejectionText, type SessionRejectionText } from '../session-rejection';
import { snapshotAge } from '../snapshot';
import { receivedText } from './events-model';
import {
  branchText,
  cutText,
  gitSummaryText,
  hasGitRecords,
  operationText,
  operationTotal,
  pullRequestHref,
  pullRequestLabel,
} from './git-model';
import { agentHeading } from './tools-model';

type PanelState =
  | { readonly kind: 'loading' }
  | {
      readonly kind: 'error';
      readonly message: string;
      readonly rejection: SessionRejectionText | undefined;
    }
  | { readonly kind: 'ready'; readonly git: SessionGitDto; readonly fetchedAtMs: number };

function PullRequest({
  repository,
  number,
}: {
  readonly repository: string | null;
  readonly number: number;
}) {
  const label = pullRequestLabel(repository, number);
  const href = pullRequestHref(repository, number);
  if (href === null) return <>{label}</>;
  return (
    <a href={href} target="_blank" rel="noopener noreferrer">
      {label}
    </a>
  );
}

function AgentCell({
  operation,
  sessionId,
}: {
  readonly operation: GitOperationDto;
  readonly sessionId: string;
}) {
  const { agentId } = operation;
  const name = agentHeading(operation, sessionId);
  // An agent with no row has no node and no drawer to open.
  if (operation.agentType === null) return <td title={agentId}>{name}</td>;
  return (
    <td title={agentId}>
      <button
        type="button"
        className="link-button"
        aria-haspopup="dialog"
        onClick={(event) =>
          openAgent(event.currentTarget, agentHash('sessions', { sessionId, agentId }))
        }
      >
        {name}
      </button>
    </td>
  );
}

function LinkedPullRequests({
  git,
  nowMs,
}: {
  readonly git: SessionGitDto;
  readonly nowMs: number;
}) {
  const cut = cutText(git.pullRequests.length, git.coverage.pullRequests, 'last linked');
  return (
    <>
      <h3>Linked pull requests</h3>
      {cut !== null && <p className="muted">{cut}</p>}
      <div className="table-scroll timeline-scroll">
        <table className="data-table" aria-label="linked pull requests">
          <thead>
            <tr>
              <th>Pull request</th>
              <th>First linked</th>
            </tr>
          </thead>
          <tbody>
            {git.pullRequests.map(({ repository, number, linkedAt }) => (
              <tr key={`${repository}#${String(number)}`}>
                <td>
                  <PullRequest repository={repository} number={number} />
                </td>
                <td>{receivedText(linkedAt, nowMs)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  );
}

function Operations({ git, nowMs }: { readonly git: SessionGitDto; readonly nowMs: number }) {
  const cut = cutText(git.operations.length, operationTotal(git.coverage), 'newest');
  return (
    <>
      <h3>Git operations</h3>
      {cut !== null && <p className="muted">{cut}</p>}
      <div className="table-scroll timeline-scroll">
        <table className="data-table" aria-label="git operations">
          <thead>
            <tr>
              <th>When</th>
              <th>Operation</th>
              <th>Branch or pull request</th>
              <th>Agent</th>
            </tr>
          </thead>
          <tbody>
            {git.operations.map((operation, index) => (
              // The answer carries no id for an operation, and the list is only
              // ever replaced whole.
              <tr key={index}>
                <td>{receivedText(operation.occurredAt, nowMs)}</td>
                <td>{operationText(operation)}</td>
                <td>
                  {operation.pullRequest === null ? (
                    branchText(operation.branch)
                  ) : (
                    <PullRequest {...operation.pullRequest} />
                  )}
                </td>
                <AgentCell operation={operation} sessionId={git.sessionId} />
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  );
}

export function SessionGitPanel({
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
    void fetchSessionGit(token, sessionId, controller.signal).then((result) => {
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
        setState({ kind: 'ready', git: result.data, fetchedAtMs: readNowMs() });
      }
    });
    return () => controller.abort();
  }, [token, sessionId, reload, onAuthRejected]);

  if (state.kind === 'loading') return null;

  let body;
  if (state.kind === 'error') {
    body = (
      <div data-testid="session-git-error">
        <p className="empty-state">
          <span className="status-error">✕</span>{' '}
          {state.rejection === undefined
            ? `Could not load the git operations: ${state.message}`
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
    const { git } = state;
    if (!hasGitRecords(git)) return null;
    const age = snapshotAge(state.fetchedAtMs, nowMs);
    body = (
      <>
        <div
          className={age.aged ? 'truncation-banner' : 'muted card-provenance'}
          data-testid="session-git-provenance"
        >
          Git operations read {age.label}
          {age.aged ? ' - remembered, not observed.' : '.'}{' '}
          <button type="button" onClick={refresh}>
            Refresh git operations
          </button>
        </div>
        <div className="muted" data-testid="session-git-summary">
          {gitSummaryText(git)}{' '}
          <CaveatDetails summary="how to read it">
            The two lists come from different records: Claude Code links a pull request to a
            session, and a tool result reports an operation. Both can name the same pull request, so
            their numbers do not add up to a total. &quot;First linked&quot; is when the pull
            request was linked to the session, not when it was opened. An operation is listed only
            when a tool result reported it, so one that is not here may still have run. The branch
            of a merge or a rebase is the one merged or rebased onto, and it can be a remote one.
            &quot;Not recorded&quot; means that the record names no branch or that its name was not
            stored. No commit id, message or command is stored. The host of a pull request is not
            recorded, so its link assumes github.com.
          </CaveatDetails>
        </div>
        {git.coverage.partial !== null && (
          <p className="truncation-banner" data-testid="session-git-partial">
            This session&apos;s main transcript was too large to read, so the main agent&apos;s pull
            requests and git operations are missing here.
          </p>
        )}
        {git.coverage.latestIngestFailed === true && (
          <p className="truncation-banner" data-testid="session-git-stale">
            The latest ingest of this session failed, so these lists are from an earlier read and
            may be behind its transcripts.
          </p>
        )}
        {git.pullRequests.length > 0 && <LinkedPullRequests git={git} nowMs={nowMs} />}
        {git.operations.length > 0 && <Operations git={git} nowMs={nowMs} />}
      </>
    );
  }

  return (
    <section aria-label="session git and pull requests" data-testid="session-git">
      <h2>Git and pull requests</h2>
      {body}
    </section>
  );
}
