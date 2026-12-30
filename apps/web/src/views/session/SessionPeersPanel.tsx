/**
 * The session detail's "Messages with other sessions" panel (LAT-6): the peers
 * of the selected session - the reader of `GET /api/peers?session=`.
 *
 * A session known to have no peer has no panel; one whose messages were never
 * read says so. Fetched once, aged on screen, like the Tools panel.
 */
import { useEffect, useState } from 'react';
import { fetchPeerSessions } from '../../api';
import { readNowMs } from '../../clock';
import type { PeerSessionsDto } from '../../dto';
import { hasPeerNews, PEER_ROWS, sessionPeersSummary, unplacedText } from '../peers/peers-model';
import { PeersTable } from '../peers/PeersTable';
import { sessionRejectionText, type SessionRejectionText } from '../session-rejection';
import { snapshotAge } from '../snapshot';

type PanelState =
  | { readonly kind: 'loading' }
  | {
      readonly kind: 'error';
      readonly message: string;
      readonly rejection: SessionRejectionText | undefined;
    }
  | { readonly kind: 'ready'; readonly read: PeerSessionsDto; readonly fetchedAtMs: number };

export function SessionPeersPanel({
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
    void fetchPeerSessions(token, { sessionId }, PEER_ROWS, controller.signal).then((result) => {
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
        setState({ kind: 'ready', read: result.data, fetchedAtMs: readNowMs() });
      }
    });
    return () => controller.abort();
  }, [token, sessionId, reload, onAuthRejected]);

  if (state.kind === 'loading') return null;

  let body;
  if (state.kind === 'error') {
    body = (
      <div data-testid="session-peers-error">
        <p className="empty-state">
          <span className="status-error">✕</span>{' '}
          {state.rejection === undefined
            ? `Could not load the messages with other sessions: ${state.message}`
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
    const { read } = state;
    if (!hasPeerNews(read)) return null;
    const age = snapshotAge(state.fetchedAtMs, nowMs);
    const unplaced = unplacedText(read);
    body = (
      <>
        <div
          className={age.aged ? 'truncation-banner' : 'muted card-provenance'}
          data-testid="session-peers-provenance"
        >
          Peers read {age.label}
          {age.aged ? ' - remembered, not observed.' : '.'}{' '}
          <button type="button" onClick={refresh}>
            Refresh peers
          </button>
        </div>
        {read.sessionsNotRecorded > 0 ? (
          <p className="muted" data-testid="session-peers-not-recorded">
            Not recorded: this session was last read by a version that did not record messages, so
            it is not known whether it has peers.
          </p>
        ) : (
          <p className="muted" data-testid="session-peers-summary">
            {read.pairCount === 0
              ? 'No message with another session is known.'
              : `${sessionPeersSummary(read)} An unknown session is one that is not in this database; several can share a row.`}
          </p>
        )}
        {read.pairs.length > 0 && <PeersTable read={read} />}
        {unplaced !== null && (
          <p className="muted" data-testid="session-peers-unplaced">
            {unplaced}
          </p>
        )}
      </>
    );
  }

  return (
    <section aria-label="messages with other sessions" data-testid="session-peers">
      <h2>Messages with other sessions</h2>
      {body}
    </section>
  );
}
