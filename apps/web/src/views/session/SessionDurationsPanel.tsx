/**
 * The session detail's "Where the time went" panel (LAT-1): the wall clock of
 * the selected session and the parts of its work that carry a recorded
 * duration - the reader of `GET /api/sessions/:id/durations`.
 *
 * - NOT A BREAKDOWN. The parts are summed over agents that ran side by side and
 *   some lie inside others, so there is no total, no share and no bar, and no
 *   "rest": what is left of the wall clock is not recorded.
 * - NOT RECORDED IS NOT 0. A part without a duration has no row; it is named
 *   under the table.
 * - EVERY PART NAMES ITS SOURCE, because the sources do not cover the same
 *   stretch of the session.
 * - FETCHED ONCE, AGED ON SCREEN, like the Tools panel.
 */
import { useEffect, useState } from 'react';
import { fetchSessionDurations } from '../../api';
import { readNowMs } from '../../clock';
import type { SessionDurationsDto } from '../../dto';
import { CaveatDetails } from '../caveats';
import { sessionRejectionText, type SessionRejectionText } from '../session-rejection';
import { snapshotAge } from '../snapshot';
import { durationParts, wallClockText } from './durations-model';

type PanelState =
  | { readonly kind: 'loading' }
  | {
      readonly kind: 'error';
      readonly message: string;
      readonly rejection: SessionRejectionText | undefined;
    }
  | {
      readonly kind: 'ready';
      readonly durations: SessionDurationsDto;
      readonly fetchedAtMs: number;
    };

function Parts({ durations }: { readonly durations: SessionDurationsDto }) {
  const { recorded, missing } = durationParts(durations);
  return (
    <>
      {recorded.length > 0 && (
        <div className="table-scroll">
          <table className="data-table" aria-label="recorded durations">
            <thead>
              <tr>
                <th>Part</th>
                <th className="num">Time, summed over agents</th>
                <th>Source</th>
              </tr>
            </thead>
            <tbody>
              {recorded.map(({ name, insideModel, time, source }) => (
                <tr key={name}>
                  <td>{insideModel ? `${name} (part of model)` : name}</td>
                  <td className="num">{time}</td>
                  <td className="muted">{source}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {missing.length > 0 && (
        <p className="muted" data-testid="session-durations-missing">
          Not recorded: {missing.join(', ')}.
        </p>
      )}
    </>
  );
}

export function SessionDurationsPanel({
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
    void fetchSessionDurations(token, sessionId, controller.signal).then((result) => {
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
        setState({ kind: 'ready', durations: result.data, fetchedAtMs: readNowMs() });
      }
    });
    return () => controller.abort();
  }, [token, sessionId, reload, onAuthRejected]);

  let body;
  if (state.kind === 'loading') {
    body = <p className="muted">Loading durations…</p>;
  } else if (state.kind === 'error') {
    body = (
      <div data-testid="session-durations-error">
        <p className="empty-state">
          <span className="status-error">✕</span>{' '}
          {state.rejection === undefined
            ? `Could not load the durations: ${state.message}`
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
    const { durations } = state;
    const { coverage } = durations;
    const age = snapshotAge(state.fetchedAtMs, nowMs);
    body = (
      <>
        <div
          className={age.aged ? 'truncation-banner' : 'muted card-provenance'}
          data-testid="session-durations-provenance"
        >
          Durations read {age.label}
          {age.aged ? ' - remembered, not observed.' : '.'}{' '}
          <button type="button" onClick={refresh}>
            Refresh durations
          </button>
        </div>
        <p data-testid="session-durations-wall">{wallClockText(durations)}</p>
        <div className="muted" data-testid="session-durations-summary">
          The parts below do not add up to the wall clock: agents ran side by side, and some parts
          lie inside others.{' '}
          <CaveatDetails summary="how to read it">
            Each part is summed over all agents, so it can be longer than the wall clock. Model is
            the time spent waiting for the model, failed attempts included. Retries are the failed
            attempts and the pauses after them, and thinking is what its answers record as thinking
            time: both are inside the model time. The wall clock, model, retry and tool times are
            running totals that Claude Code writes to the main transcript, taken from the last such
            record. A session that went on after it ran longer than they say. In a few transcripts
            the totals drop back on the way; there they can cover only part of the session.
            Thinking, hooks and compactions are summed over every transcript that was read, so they
            can cover more than the totals do. A hook that ran in the background records no
            duration. What is left of the wall clock is not recorded, and it cannot be worked out
            from parts that overlap, so it is not shown.
          </CaveatDetails>
        </div>
        {!coverage.readForDurations && (
          <p className="truncation-banner" data-testid="session-durations-unread">
            This session was not read again since durations are stored, so most of them are not
            recorded here.
          </p>
        )}
        {coverage.partial !== null && (
          <p className="truncation-banner" data-testid="session-durations-partial">
            This session&apos;s main transcript was too large to read, so the totals and the main
            agent&apos;s own durations are missing here.
          </p>
        )}
        {coverage.latestIngestFailed === true && (
          <p className="truncation-banner" data-testid="session-durations-stale">
            The latest ingest of this session failed, so these figures are from an earlier read and
            may be behind its transcripts.
          </p>
        )}
        <Parts durations={durations} />
      </>
    );
  }

  return (
    <section aria-label="session durations" data-testid="session-durations">
      <h2>Where the time went</h2>
      {body}
    </section>
  );
}
