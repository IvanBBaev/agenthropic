/**
 * The session detail's "Where it came from" panel (LAT-5): what the records of
 * the selected session say about its origin, and the sessions that name it -
 * the reader of `GET /api/sessions/:id/lineage`.
 *
 * - RESUMED AND COMPACTED ARE FACTS ABOUT THE SESSION, not links: it keeps its
 *   id. The record gives no count and no time, so neither is shown.
 * - NOT RECORDED IS NOT "NO". The panel says what the records cannot tell.
 * - A SESSION THAT IS NOT STORED IS NAMED BY ITS FULL ID and has no link.
 * - FETCHED ONCE, AGED ON SCREEN, like the Git panel.
 */
import { useEffect, useState } from 'react';
import { fetchSessionLineage } from '../../api';
import { readNowMs } from '../../clock';
import type { LineageLinkDto, SessionLineageDto } from '../../dto';
import { CaveatDetails } from '../caveats';
import { sessionRejectionText, type SessionRejectionText } from '../session-rejection';
import { snapshotAge } from '../snapshot';
import { SessionLink } from '../system/HookHealthPanel';
import { receivedText } from './events-model';
import { cutText } from './git-model';
import { lineageFactsText, relationText } from './lineage-model';

type PanelState =
  | { readonly kind: 'loading' }
  | {
      readonly kind: 'error';
      readonly message: string;
      readonly rejection: SessionRejectionText | undefined;
    }
  | { readonly kind: 'ready'; readonly lineage: SessionLineageDto; readonly fetchedAtMs: number };

function Links({
  title,
  links,
  total,
  nowMs,
}: {
  readonly title: string;
  readonly links: readonly LineageLinkDto[];
  readonly total: number;
  readonly nowMs: number;
}) {
  if (links.length === 0) return null;
  const cut = cutText(links.length, total, 'newest');
  return (
    <>
      <h3>{title}</h3>
      {cut !== null && <p className="muted">{cut}</p>}
      <div className="table-scroll">
        <table className="data-table" aria-label={title}>
          <thead>
            <tr>
              <th>Session</th>
              <th>Started</th>
              <th>How</th>
            </tr>
          </thead>
          <tbody>
            {links.map((link) => (
              <tr key={`${link.relation} ${link.sessionId}`}>
                <td>
                  {link.known ? (
                    <SessionLink id={link.sessionId} />
                  ) : (
                    <>
                      <code>{link.sessionId}</code>{' '}
                      <span className="muted">not in this database</span>
                    </>
                  )}
                </td>
                <td>{receivedText(link.startedAt, nowMs)}</td>
                <td>{relationText(link.relation)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  );
}

export function SessionLineagePanel({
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
    void fetchSessionLineage(token, sessionId, controller.signal).then((result) => {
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
        setState({ kind: 'ready', lineage: result.data, fetchedAtMs: readNowMs() });
      }
    });
    return () => controller.abort();
  }, [token, sessionId, reload, onAuthRejected]);

  let body;
  if (state.kind === 'loading') {
    body = <p className="muted">Loading where it came from…</p>;
  } else if (state.kind === 'error') {
    body = (
      <div data-testid="session-lineage-error">
        <p className="empty-state">
          <span className="status-error">✕</span>{' '}
          {state.rejection === undefined
            ? `Could not load where it came from: ${state.message}`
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
    const { lineage } = state;
    const { coverage } = lineage;
    const age = snapshotAge(state.fetchedAtMs, nowMs);
    body = (
      <>
        <div
          className={age.aged ? 'truncation-banner' : 'muted card-provenance'}
          data-testid="session-lineage-provenance"
        >
          Origin read {age.label}
          {age.aged ? ' - remembered, not observed.' : '.'}{' '}
          <button type="button" onClick={refresh}>
            Refresh origin
          </button>
        </div>
        <p data-testid="session-lineage-facts">{lineageFactsText(lineage)}</p>
        <div className="muted" data-testid="session-lineage-limits">
          A fork from another session is not recorded, and many compactions leave no record here.{' '}
          <CaveatDetails summary="what the records say">
            This is what Claude Code writes in a session&apos;s own transcript about the sessions it
            derives from. A resumed or compacted session keeps its id, and the record says neither
            when it happened nor how often. The compactions that were recorded with a time are in
            the Timeline panel. Another session is named only when it started this one as a
            subprocess, or in a way this version does not know. Nothing is guessed from names, times
            or directories.
          </CaveatDetails>
        </div>
        {!coverage.recorded && (
          <p className="truncation-banner" data-testid="session-lineage-not-recorded">
            This session was last read by a version that did not record where it came from, so
            nothing was looked for in its transcript.
          </p>
        )}
        {coverage.partial !== null && (
          <p className="truncation-banner" data-testid="session-lineage-partial">
            This session&apos;s main transcript was too large to read, so what it says about its
            origin is missing here.
          </p>
        )}
        {coverage.latestIngestFailed === true && (
          <p className="truncation-banner" data-testid="session-lineage-stale">
            The latest ingest of this session failed, so this is from an earlier read and may be
            behind its transcripts.
          </p>
        )}
        <Links
          title="Derives from"
          links={lineage.sources}
          total={coverage.sources}
          nowMs={nowMs}
        />
        <Links
          title="Sessions that derive from this one"
          links={lineage.derived}
          total={coverage.derived}
          nowMs={nowMs}
        />
      </>
    );
  }

  return (
    <section aria-label="session origin" data-testid="session-lineage">
      <h2>Where it came from</h2>
      {body}
    </section>
  );
}
