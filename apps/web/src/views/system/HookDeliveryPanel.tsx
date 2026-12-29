/**
 * The System page's delivery check (HK-2): do this dashboard's own hooks reach
 * the dashboard? The reader of `GET /api/hooks/delivery`, beside the hook runs
 * of HK-1 and with the same scopes.
 *
 * The read scans the receiver's whole log, so it happens once per scope, on
 * Refresh and when a startup replay ends, never on a timer.
 */
import { useEffect, useState } from 'react';
import { fetchHookDelivery, type HookHealthScope } from '../../api';
import { readNowMs, useNowMs } from '../../clock';
import type { HookDeliveryDto } from '../../dto';
import { formatTokens, shortId } from '../../format';
import { DEFAULT_WINDOW_HOURS, THROUGHPUT_WINDOWS } from '../limits/all-throughput-model';
import { utcMinuteLabel } from '../session/throughput-model';
import { snapshotAge } from '../snapshot';
import type { ViewProps } from '../types';
import {
  countedRuns,
  deliveryVerdict,
  receiverHistory,
  withoutSession,
} from './hook-delivery-model';
import { HOOK_ROWS, hookSlice } from './hook-health-model';
import { Coverage, Scope, SessionLink } from './HookHealthPanel';

type PanelState =
  | { readonly kind: 'loading' }
  | { readonly kind: 'error'; readonly message: string }
  | { readonly kind: 'ready'; readonly read: HookDeliveryDto; readonly fetchedAtMs: number };

interface FiguresProps {
  readonly read: HookDeliveryDto;
  readonly hours: number;
  readonly onScope: (scope: HookHealthScope) => void;
}

function RowsTable({ read, hours, onScope }: FiguresProps) {
  const slice = hookSlice(read.rows.length, read.rowCount, 'rows', 'the largest gap');
  return (
    <>
      {slice !== null && (
        <p className="muted" data-testid="system-delivery-slice">
          {slice}
        </p>
      )}
      <div className="table-scroll">
        <table className="data-table" aria-label="own hook delivery by session and event">
          <thead>
            <tr>
              <th>Session</th>
              <th>Project</th>
              <th>Event</th>
              <th className="num">Runs, at most</th>
              <th className="num">Events received</th>
              <th className="num">Gap</th>
              <th>Last seen</th>
              <th>Narrow to</th>
            </tr>
          </thead>
          <tbody>
            {read.rows.map(({ sessionId, project, ...row }) => (
              <tr key={`${sessionId} ${row.event}`}>
                <td>
                  <SessionLink id={sessionId} />
                </td>
                <td>{project ?? <span className="muted">session not stored</span>}</td>
                <td>{row.event}</td>
                <td className="num">{formatTokens(row.runs)}</td>
                <td className="num">{formatTokens(row.received)}</td>
                <td className="num">
                  {row.gap === 0 ? 'none' : <strong>{formatTokens(row.gap)}</strong>}
                </td>
                <td>{utcMinuteLabel(row.lastAt)}</td>
                <td>
                  {project !== null && (
                    <>
                      <button
                        type="button"
                        aria-label={`Delivery of session ${shortId(sessionId)}, ${row.event} row`}
                        onClick={() => onScope({ kind: 'session', sessionId })}
                      >
                        session
                      </button>{' '}
                      <button
                        type="button"
                        aria-label={`Delivery of project ${project}, ${row.event} row`}
                        onClick={() => onScope({ kind: 'period', hours, project })}
                      >
                        project
                      </button>
                    </>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  );
}

function Figures(props: FiguresProps) {
  const { read } = props;
  const verdict = deliveryVerdict(read);
  const counted = countedRuns(read);
  const unplaced = withoutSession(read);
  return (
    <>
      <p
        className={verdict.warns ? 'truncation-banner' : undefined}
        data-testid="system-delivery-verdict"
      >
        {verdict.text}
      </p>
      {counted !== null && (
        <p className="muted" data-testid="system-delivery-counted">
          {counted}
        </p>
      )}
      {unplaced !== null && (
        <p className="muted" data-testid="system-delivery-unplaced">
          {unplaced}
        </p>
      )}
      <p className="muted" data-testid="system-delivery-history">
        {receiverHistory(read)}
      </p>
      <p className="muted" data-testid="system-delivery-note">
        Compared are the hook events UserPromptSubmit, Stop, SubagentStop and PreCompact. Events are
        counted in the receiver&apos;s log, which is never pruned, so age makes no gap. A run at the
        edge of a period can have its event just outside it.
      </p>
      {read.rows.length > 0 && <RowsTable {...props} />}
    </>
  );
}

export function HookDeliveryPanel({ token, onAuthRejected, replayEpoch }: ViewProps) {
  const [hours, setHours] = useState<number>(DEFAULT_WINDOW_HOURS);
  const [scope, setScope] = useState<HookHealthScope>({ kind: 'period', hours, project: null });
  const [state, setState] = useState<PanelState>({ kind: 'loading' });
  const [reload, setReload] = useState(0);
  const nowMs = useNowMs();
  const refresh = () => setReload((value) => value + 1);

  useEffect(() => {
    const controller = new AbortController();
    void fetchHookDelivery(token, scope, HOOK_ROWS, controller.signal).then((result) => {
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
  }, [token, scope, reload, onAuthRejected, replayEpoch]);

  if (state.kind === 'loading') {
    return <p className="muted">Loading the delivery check…</p>;
  }
  const narrowed = scope.kind === 'session' || scope.project !== null;
  const showAll = narrowed && (
    <button type="button" onClick={() => setScope({ kind: 'period', hours, project: null })}>
      Check all deliveries
    </button>
  );
  if (state.kind === 'error') {
    return (
      <div data-testid="system-delivery-error">
        <p className="empty-state">
          <span className="status-error">✕</span> Could not load the delivery check: {state.message}
        </p>
        <button type="button" onClick={refresh}>
          Retry delivery check
        </button>{' '}
        {showAll}
      </div>
    );
  }

  const { read } = state;
  const age = snapshotAge(state.fetchedAtMs, nowMs);

  return (
    <section aria-labelledby="system-delivery-heading" data-testid="system-delivery">
      <h2 id="system-delivery-heading">Own delivery check</h2>
      <div
        className={age.aged ? 'truncation-banner' : 'muted card-provenance'}
        data-testid="system-delivery-provenance"
      >
        <Scope read={read} />, read {age.label}
        {age.aged ? ' - remembered, not observed; events since are not in it.' : '.'}{' '}
        <button type="button" onClick={refresh}>
          Refresh delivery check
        </button>{' '}
        {showAll}
      </div>
      {scope.kind === 'period' && (
        <label>
          Deliveries in{' '}
          <select
            value={hours}
            onChange={(event) => {
              const period = Number(event.target.value);
              setHours(period);
              setScope({ ...scope, hours: period });
            }}
          >
            {THROUGHPUT_WINDOWS.map((option) => (
              <option key={option.hours} value={option.hours}>
                {option.label}
              </option>
            ))}
          </select>
        </label>
      )}
      <Coverage read={read} testId="system-delivery-coverage" />
      <Figures read={read} hours={hours} onScope={setScope} />
    </section>
  );
}
