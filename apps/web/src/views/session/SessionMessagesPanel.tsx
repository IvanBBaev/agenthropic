/**
 * The session detail's "Messages between agents" panel (LAT-4): who messaged
 * whom in the selected session - the reader of `GET /api/sessions/:id/messages`.
 *
 * - BESIDE THE TREE, NOT IN IT. A row is a message count between two agents. It
 *   is a table of its own with its own words; the agent tree and the DAG do not
 *   read this answer.
 * - NOT RECORDED IS NOT NONE. A session known to have no message has no panel; one
 *   whose messages were never read says so.
 * - AS RECORDED. A recipient that names no stored agent keeps its row.
 * - FETCHED ONCE, AGED ON SCREEN, like the Tools panel.
 */
import { useEffect, useState } from 'react';
import { fetchSessionMessages } from '../../api';
import { readNowMs } from '../../clock';
import type { SessionMessagesDto } from '../../dto';
import { agentHash } from '../../router';
import { openAgent } from '../agent/open-agent';
import { CaveatDetails } from '../caveats';
import { sessionRejectionText, type SessionRejectionText } from '../session-rejection';
import { snapshotAge } from '../snapshot';
import { receivedText } from './events-model';
import { cutText } from './git-model';
import {
  arrivalsText,
  deliveryText,
  hasMessageNews,
  isNotRecorded,
  messageCountText,
  messagesSummaryText,
  recipientText,
} from './messages-model';
import { agentHeading } from './tools-model';

type PanelState =
  | { readonly kind: 'loading' }
  | {
      readonly kind: 'error';
      readonly message: string;
      readonly rejection: SessionRejectionText | undefined;
    }
  | {
      readonly kind: 'ready';
      readonly messages: SessionMessagesDto;
      readonly fetchedAtMs: number;
    };

/** An agent's cell. One with no row in this session has no drawer to open. */
function AgentCell({
  agentId,
  stored,
  text,
  sessionId,
}: {
  readonly agentId: string | null;
  readonly stored: boolean;
  readonly text: string;
  readonly sessionId: string;
}) {
  if (agentId === null) return <td>{text}</td>;
  if (!stored) return <td title={agentId}>{text}</td>;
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
        {text}
      </button>
    </td>
  );
}

function Pairs({
  messages: { sessionId, pairs, coverage },
  nowMs,
}: {
  readonly messages: SessionMessagesDto;
  readonly nowMs: number;
}) {
  const cut = cutText(pairs.length, coverage.pairs, 'busiest');
  return (
    <>
      {cut !== null && <p className="muted">{cut}</p>}
      <div className="table-scroll timeline-scroll">
        <table className="data-table" aria-label="messages by sender and recipient">
          <thead>
            <tr>
              <th>Sender</th>
              <th>Recipient</th>
              <th>Messages</th>
              <th>Delivery</th>
              <th>First</th>
              <th>Last</th>
            </tr>
          </thead>
          <tbody>
            {pairs.map((pair, index) => (
              // Two recipients can print the same words, and the list is only
              // ever replaced whole.
              <tr key={index}>
                <AgentCell
                  agentId={pair.sender.agentId}
                  stored={pair.sender.agentType !== null}
                  text={agentHeading(pair.sender, sessionId)}
                  sessionId={sessionId}
                />
                <AgentCell
                  agentId={pair.recipient.agentId}
                  stored={pair.recipient.agentType !== null}
                  text={recipientText(pair.recipient, sessionId)}
                  sessionId={sessionId}
                />
                <td>{messageCountText(pair)}</td>
                <td>{deliveryText(pair)}</td>
                <td>{receivedText(pair.firstAt, nowMs)}</td>
                <td>{receivedText(pair.lastAt, nowMs)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  );
}

export function SessionMessagesPanel({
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
    void fetchSessionMessages(token, sessionId, controller.signal).then((result) => {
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
        setState({ kind: 'ready', messages: result.data, fetchedAtMs: readNowMs() });
      }
    });
    return () => controller.abort();
  }, [token, sessionId, reload, onAuthRejected]);

  if (state.kind === 'loading') return null;

  let body;
  if (state.kind === 'error') {
    body = (
      <div data-testid="session-messages-error">
        <p className="empty-state">
          <span className="status-error">✕</span>{' '}
          {state.rejection === undefined
            ? `Could not load the messages: ${state.message}`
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
    const { messages } = state;
    if (!hasMessageNews(messages)) return null;
    const age = snapshotAge(state.fetchedAtMs, nowMs);
    const arrivals = arrivalsText(messages);
    body = (
      <>
        <div
          className={age.aged ? 'truncation-banner' : 'muted card-provenance'}
          data-testid="session-messages-provenance"
        >
          Messages read {age.label}
          {age.aged ? ' - remembered, not observed.' : '.'}{' '}
          <button type="button" onClick={refresh}>
            Refresh messages
          </button>
        </div>
        {isNotRecorded(messages) ? (
          <p className="muted" data-testid="session-messages-not-recorded">
            Not recorded: this session was last read by a version that did not record messages, so
            it is not known whether its agents sent any.
          </p>
        ) : (
          <div className="muted" data-testid="session-messages-summary">
            {messagesSummaryText(messages)}{' '}
            <CaveatDetails summary="how to read it">
              This is who wrote to whom, not who started whom: the agent tree shows that, and no
              message changes it. A message is counted once, where it was sent. A hand-back is a
              subagent&apos;s result sent to its parent. &quot;Not said&quot; means that no tool
              result stated whether the message was delivered, which is not a failure; no hand-back
              has such a statement. A recipient is shown as it was recorded, also when this session
              has no such agent stored. Another session has no name here because addresses are not
              stored, so several sessions can share that row. Message text is not stored.
            </CaveatDetails>
          </div>
        )}
        {arrivals !== null && (
          <p className="muted" data-testid="session-messages-arrivals">
            {arrivals}
          </p>
        )}
        {messages.coverage.partial !== null && (
          <p className="truncation-banner" data-testid="session-messages-partial">
            This session&apos;s main transcript was too large to read, so the messages that the main
            agent sent or received are missing here.
          </p>
        )}
        {messages.coverage.latestIngestFailed === true && (
          <p className="truncation-banner" data-testid="session-messages-stale">
            The latest ingest of this session failed, so these messages are from an earlier read and
            may be behind its transcripts.
          </p>
        )}
        {messages.pairs.length > 0 && <Pairs messages={messages} nowMs={nowMs} />}
      </>
    );
  }

  return (
    <section aria-label="messages between agents of the session" data-testid="session-messages">
      <h2>Messages between agents</h2>
      {body}
    </section>
  );
}
