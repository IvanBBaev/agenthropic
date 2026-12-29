/**
 * The Limits page's log of usage limits that were reached (LIM-3) - the reader
 * of `GET /api/limits/hits`. One row is one limit, not one refused request:
 * agents that run in parallel are each refused by the same limit.
 *
 * Read once, on Refresh and when a startup replay ends, like the panels above
 * it; the read's age is printed.
 */
import { useEffect, useState } from 'react';
import { fetchLimitHits } from '../../api';
import { readNowMs, useNowMs } from '../../clock';
import type { LimitHitDto, LimitHitsDto } from '../../dto';
import {
  agentDescription,
  agentTypeLabel,
  formatTokens,
  impossibleCountText,
  isImpossibleCount,
  shortId,
} from '../../format';
import { sessionHash } from '../../router';
import { utcMinuteLabel } from '../session/throughput-model';
import { snapshotAge } from '../snapshot';
import type { ViewProps } from '../types';
import { sliceText } from './context-model';
import {
  hitsSummary,
  LIMIT_HIT_ROWS,
  limitWindowLabel,
  overageText,
  resetText,
} from './limit-hits-model';

type PanelState =
  | { readonly kind: 'loading' }
  | { readonly kind: 'error'; readonly message: string }
  | { readonly kind: 'ready'; readonly log: LimitHitsDto; readonly fetchedAtMs: number };

/** The agent that met the limit first, and a link to its session. */
function FirstAgent({ first }: { readonly first: LimitHitDto['first'] }) {
  const description = agentDescription(first.description);
  return (
    <>
      {first.type === null ? (
        <span className="muted">agent not stored</span>
      ) : (
        agentTypeLabel(first.subagentType, first.type)
      )}
      {description !== null && <span className="muted"> {description}</span>}{' '}
      <a href={sessionHash(first.sessionId)} title="Open this session's agent tree">
        <code>{shortId(first.sessionId)}</code>
      </a>
    </>
  );
}

function HitsTable({ log, nowMs }: { readonly log: LimitHitsDto; readonly nowMs: number }) {
  const slice = sliceText(log.hits.length, log.hitCount, 'limits');
  return (
    <>
      {slice !== null && (
        <p className="muted" data-testid="limits-hits-slice">
          {slice}
        </p>
      )}
      <div className="table-scroll">
        <table className="data-table" aria-label="limits reached">
          <thead>
            <tr>
              <th>First refusal</th>
              <th>Last refusal</th>
              <th>Window</th>
              <th>Resets</th>
              <th className="num">Requests</th>
              <th className="num">Agents</th>
              <th className="num">Sessions</th>
              <th>First agent refused</th>
              <th>Extra usage</th>
            </tr>
          </thead>
          <tbody>
            {log.hits.map((hit) => (
              <tr key={`${hit.window ?? ''} ${hit.resetsAt}`}>
                <td>{utcMinuteLabel(hit.firstAt)}</td>
                <td>{utcMinuteLabel(hit.lastAt)}</td>
                <td>{limitWindowLabel(hit.window)}</td>
                <td>{resetText(hit.resetsAt, nowMs)}</td>
                <td className="num">{formatTokens(hit.refusals)}</td>
                <td className="num">{formatTokens(hit.agents)}</td>
                <td className="num">{formatTokens(hit.sessions)}</td>
                <td>
                  <FirstAgent first={hit.first} />
                </td>
                <td>{overageText(hit.overage)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  );
}

/** What the log leaves out; silent when it leaves out nothing. */
function Gaps({ log }: { readonly log: LimitHitsDto }) {
  const excluded = log.coverage?.sessionsExcluded ?? 0;
  const { refusals, lastAt } = log.withoutReset;
  return (
    <>
      {excluded !== 0 && (
        <p className="truncation-banner" data-testid="limits-hits-coverage">
          {isImpossibleCount(excluded)
            ? `The count of sessions that could not be ingested is ${impossibleCountText(excluded)}, so limits may be missing here.`
            : `${String(excluded)} ${excluded === 1 ? 'session' : 'sessions'} could not be ingested on the latest attempt, so limits may be missing here.`}
        </p>
      )}
      {refusals !== 0 && (
        <p className="muted" data-testid="limits-hits-without-reset">
          {formatTokens(refusals)} refused {refusals === 1 ? 'request' : 'requests'} recorded no
          reset time, the last at {utcMinuteLabel(lastAt)}. Which limit refused them is not known,
          so they are in no row.
        </p>
      )}
    </>
  );
}

export function LimitHitsPanel({ token, onAuthRejected, replayEpoch }: ViewProps) {
  const [state, setState] = useState<PanelState>({ kind: 'loading' });
  const [reload, setReload] = useState(0);
  const nowMs = useNowMs();
  const refresh = () => setReload((value) => value + 1);

  useEffect(() => {
    const controller = new AbortController();
    void fetchLimitHits(token, LIMIT_HIT_ROWS, controller.signal).then((result) => {
      if (controller.signal.aborted) return;
      if (result.kind === 'unauthorized') {
        onAuthRejected();
      } else if (result.kind === 'error') {
        setState({ kind: 'error', message: result.message });
      } else {
        setState({ kind: 'ready', log: result.data, fetchedAtMs: readNowMs() });
      }
    });
    return () => controller.abort();
  }, [token, reload, onAuthRejected, replayEpoch]);

  if (state.kind === 'loading') {
    return <p className="muted">Loading limits reached…</p>;
  }
  if (state.kind === 'error') {
    return (
      <div data-testid="limits-hits-error">
        <p className="empty-state">
          <span className="status-error">✕</span> Could not load the limits reached: {state.message}
        </p>
        <button type="button" onClick={refresh}>
          Retry limits reached
        </button>
      </div>
    );
  }

  const { log } = state;
  const age = snapshotAge(state.fetchedAtMs, nowMs);

  return (
    <section aria-labelledby="limits-hits-heading" data-testid="limits-hits">
      <h2 id="limits-hits-heading">Limits reached, all sessions</h2>
      <div
        className={age.aged ? 'truncation-banner' : 'muted card-provenance'}
        data-testid="limits-hits-provenance"
      >
        Everything recorded, read {age.label}
        {age.aged ? ' - remembered, not observed; limits reached since are not in it.' : '.'}{' '}
        <button type="button" onClick={refresh}>
          Refresh limits reached
        </button>
      </div>
      <p className="muted">
        A limit belongs to the account, so all requests it refused, in any session, are one row. A
        limit is seen only when it refuses a request.
      </p>
      <Gaps log={log} />
      {log.refusalCount === 0 ? (
        <p className="muted" data-testid="limits-hits-empty">
          No request refused by a usage limit is recorded.
        </p>
      ) : (
        <p data-testid="limits-hits-summary">{hitsSummary(log)}</p>
      )}
      {log.hits.length > 0 && <HitsTable log={log} nowMs={nowMs} />}
    </section>
  );
}
