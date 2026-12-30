/**
 * The System page's panel on messages between sessions (LAT-6): which sessions
 * sent messages to each other, how many each way, and when last - the reader of
 * `GET /api/peers` for a period.
 *
 * A peer that is not in the database keeps its row and is called unknown.
 *
 * Read once per period, on Refresh and when a startup replay ends, like the
 * panels beside it; the read's age is printed.
 */
import { useEffect, useState } from 'react';
import { fetchPeerSessions } from '../../api';
import { readNowMs, useNowMs } from '../../clock';
import type { PeerSessionsDto } from '../../dto';
import { impossibleCountText, isImpossibleCount } from '../../format';
import { DEFAULT_WINDOW_HOURS, THROUGHPUT_WINDOWS } from '../limits/all-throughput-model';
import { notRecordedText, PEER_ROWS, peersSummary, unplacedText } from '../peers/peers-model';
import { PeersTable } from '../peers/PeersTable';
import { utcMinuteLabel } from '../session/throughput-model';
import { snapshotAge } from '../snapshot';
import type { ViewProps } from '../types';

type PanelState =
  | { readonly kind: 'loading' }
  | { readonly kind: 'error'; readonly message: string }
  | { readonly kind: 'ready'; readonly read: PeerSessionsDto; readonly fetchedAtMs: number };

function Note({ id, text }: { readonly id: string; readonly text: string | null }) {
  if (text === null) return null;
  return (
    <p className="muted" data-testid={`system-peers-${id}`}>
      {text}
    </p>
  );
}

/** The sessions ingest could not read; silent when there are none. */
function Coverage({ read }: { readonly read: PeerSessionsDto }) {
  const excluded = read.coverage?.sessionsExcluded ?? 0;
  if (excluded === 0) return null;
  return (
    <p className="truncation-banner" data-testid="system-peers-coverage">
      {isImpossibleCount(excluded)
        ? `The count of sessions that could not be ingested is ${impossibleCountText(excluded)}, so messages may be missing here.`
        : `${String(excluded)} ${excluded === 1 ? 'session' : 'sessions'} could not be ingested on the latest attempt, so messages may be missing here.`}
    </p>
  );
}

function PeriodSelect({
  hours,
  onHours,
}: {
  readonly hours: number;
  readonly onHours: (hours: number) => void;
}) {
  return (
    <label>
      Messages between sessions in{' '}
      <select value={hours} onChange={(event) => onHours(Number(event.target.value))}>
        {THROUGHPUT_WINDOWS.map((option) => (
          <option key={option.hours} value={option.hours}>
            {option.label}
          </option>
        ))}
      </select>
    </label>
  );
}

export function PeerSessionsPanel({ token, onAuthRejected, replayEpoch }: ViewProps) {
  const [hours, setHours] = useState(DEFAULT_WINDOW_HOURS);
  const [state, setState] = useState<PanelState>({ kind: 'loading' });
  const [reload, setReload] = useState(0);
  const nowMs = useNowMs();
  const refresh = () => setReload((value) => value + 1);

  useEffect(() => {
    const controller = new AbortController();
    void fetchPeerSessions(token, { hours }, PEER_ROWS, controller.signal).then((result) => {
      if (controller.signal.aborted) return;
      if (result.kind === 'unauthorized') {
        onAuthRejected();
      } else if (result.kind === 'error') {
        setState({ kind: 'error', message: result.message });
      } else {
        setState({ kind: 'ready', read: result.data, fetchedAtMs: readNowMs() });
      }
    });
    return () => controller.abort();
  }, [token, hours, reload, onAuthRejected, replayEpoch]);

  if (state.kind === 'loading') {
    return <p className="muted">Loading messages between sessions…</p>;
  }
  if (state.kind === 'error') {
    return (
      <div data-testid="system-peers-error">
        <p className="empty-state">
          <span className="status-error">✕</span> Could not load messages between sessions:{' '}
          {state.message}
        </p>
        <button type="button" onClick={refresh}>
          Retry messages between sessions
        </button>{' '}
        <PeriodSelect hours={hours} onHours={setHours} />
      </div>
    );
  }

  const { read } = state;
  const age = snapshotAge(state.fetchedAtMs, nowMs);

  return (
    <section aria-labelledby="system-peers-heading" data-testid="system-peers">
      <h2 id="system-peers-heading">Messages between sessions</h2>
      <div
        className={age.aged ? 'truncation-banner' : 'muted card-provenance'}
        data-testid="system-peers-provenance"
      >
        {utcMinuteLabel(read.from)} to {utcMinuteLabel(read.until)}, read {age.label}
        {age.aged ? ' - remembered, not observed; messages since are not in it.' : '.'}{' '}
        <button type="button" onClick={refresh}>
          Refresh messages between sessions
        </button>
      </div>
      <PeriodSelect hours={hours} onHours={setHours} />
      <Coverage read={read} />
      {read.pairCount === 0 ? (
        <Note id="empty" text="No message between two sessions was recorded here." />
      ) : (
        <>
          <p data-testid="system-peers-summary">{peersSummary(read)}</p>
          <PeersTable read={read} />
          <Note
            id="how-note"
            text="A message is counted once, when it was sent. An unknown session is one that is not in this database, for example on another machine; several can share a row. These are messages, not who started whom."
          />
        </>
      )}
      <Note id="unplaced" text={unplacedText(read)} />
      <Note id="not-recorded" text={notRecordedText(read)} />
    </section>
  );
}
