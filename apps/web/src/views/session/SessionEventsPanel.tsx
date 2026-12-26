/**
 * The session detail's "Hook events" panel (SES-3): the timeline of hook events
 * the dashboard's receiver stored for the selected session - the reader of
 * `GET /api/sessions/:id/events`.
 *
 * - LIVENESS ONLY. These rows never build the agent tree, and a session with
 *   none is told apart from a session whose agents did not run.
 * - RECEIPT TIME. The served time is when this server received the event; the
 *   hook itself sends none. The column says "Received".
 * - ONE PAGE AT A TIME. The server serves oldest first and caps a page, so the
 *   panel pages by offset: every row on screen comes from one read, and all
 *   events stay reachable without loading them all.
 * - FETCHED ONCE, AGED ON SCREEN. Like the Models panel: read per selected
 *   session, per page and on Refresh, with the age of the read printed.
 */
import { useEffect, useState } from 'react';
import { fetchSessionEvents } from '../../api';
import { readNowMs } from '../../clock';
import { CaveatDetails } from '../caveats';
import { sessionRejectionText, type SessionRejectionText } from '../session-rejection';
import { snapshotAge } from '../snapshot';
import {
  SESSION_EVENTS_PAGE,
  eventsPaging,
  eventsSummaryText,
  hookAgentText,
  hookMeaning,
  hookName,
  receivedText,
  type SessionEventsPage,
} from './events-model';

type PanelState =
  | { readonly kind: 'loading' }
  | {
      readonly kind: 'error';
      readonly message: string;
      readonly rejection: SessionRejectionText | undefined;
    }
  | { readonly kind: 'ready'; readonly page: SessionEventsPage; readonly fetchedAtMs: number };

function EventsTable({
  page,
  sessionId,
  nowMs,
}: {
  readonly page: SessionEventsPage;
  readonly sessionId: string;
  readonly nowMs: number;
}) {
  return (
    <div className="table-scroll">
      <table className="data-table" aria-label="session hook events">
        <thead>
          <tr>
            <th>Received</th>
            <th>Hook</th>
            <th>Meaning</th>
            <th>Agent</th>
          </tr>
        </thead>
        <tbody>
          {page.events.map((event) => (
            <tr key={event.id}>
              <td title={event.occurredAt ?? undefined}>{receivedText(event.occurredAt, nowMs)}</td>
              <td>{hookName(event.eventType)}</td>
              <td className="muted">{hookMeaning(event.eventType) ?? '-'}</td>
              <td title={event.agentId ?? undefined}>{hookAgentText(event, sessionId)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function PagingButtons({
  page,
  onGo,
}: {
  readonly page: SessionEventsPage;
  readonly onGo: (offset: number) => void;
}) {
  const paging = eventsPaging(page);
  if (paging.earlier === null && paging.later === null) return null;
  const button = (label: string, target: number | null) => (
    <button
      type="button"
      className="load-older"
      disabled={target === null}
      onClick={() => target !== null && onGo(target)}
    >
      {label}
    </button>
  );
  return (
    <div role="group" aria-label="hook event pages">
      {button('Earlier events', paging.earlier)} {button('Later events', paging.later)}{' '}
      {button('Latest events', paging.latest)}
    </div>
  );
}

export function SessionEventsPanel({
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
  const [offset, setOffset] = useState(0);
  const [reload, setReload] = useState(0);
  const refresh = () => setReload((value) => value + 1);

  useEffect(() => {
    // The caller keys the panel by session id, so a newly selected session
    // starts from 'loading' on its first page; paging and Refresh keep the read
    // on screen until the next one lands.
    const controller = new AbortController();
    const page = { limit: SESSION_EVENTS_PAGE, offset };
    void fetchSessionEvents(token, sessionId, page, controller.signal).then((result) => {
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
        setState({ kind: 'ready', page: result.data, fetchedAtMs: readNowMs() });
      }
    });
    return () => controller.abort();
  }, [token, sessionId, offset, reload, onAuthRejected]);

  let body;
  if (state.kind === 'loading') {
    body = <p className="muted">Loading hook events…</p>;
  } else if (state.kind === 'error') {
    body = (
      <div data-testid="session-events-error">
        <p className="empty-state">
          <span className="status-error">✕</span>{' '}
          {state.rejection === undefined
            ? `Could not load hook events: ${state.message}`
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
    const { page } = state;
    const age = snapshotAge(state.fetchedAtMs, nowMs);
    body = (
      <>
        <div
          className={age.aged ? 'truncation-banner' : 'muted card-provenance'}
          data-testid="session-events-provenance"
        >
          Hook events read {age.label}
          {age.aged ? ' - remembered, not observed.' : '.'}{' '}
          <button type="button" onClick={refresh}>
            Refresh hook events
          </button>
        </div>
        <div className="muted" data-testid="session-events-summary">
          {eventsSummaryText(page)}{' '}
          <CaveatDetails summary="what is listed">
            The hook deliveries this server stored for the session. They are liveness signals: the
            agent tree, the tokens and the cost never come from them. Times are when this server
            received the event, in your local time, because a hook sends no time of its own. A
            delivery that never arrived is not listed, so a gap is not proof that nothing happened.
            Stored events are deleted once they are older than the server's retention period, 90
            days unless it is set otherwise, so an old session can look empty or start late.
          </CaveatDetails>
        </div>
        {page.events.length > 0 && <EventsTable page={page} sessionId={sessionId} nowMs={nowMs} />}
        <PagingButtons page={page} onGo={setOffset} />
      </>
    );
  }

  return (
    <section aria-label="session hook events" data-testid="session-events">
      <h2>Hook events</h2>
      {body}
    </section>
  );
}
