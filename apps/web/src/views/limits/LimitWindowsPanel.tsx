/**
 * The Limits page's open usage windows (LIM-4) - the reader of
 * `GET /api/limits/windows`: when the five-hour and the seven-day window began,
 * when they reset, and what this machine used in them.
 *
 * NO REMAINING SHARE. The size of a limit is not recorded. The percentages of
 * the last `/usage` answer are printed with the time they were true at, apart
 * from the windows, and never carried forward.
 */
import { useEffect, useState } from 'react';
import { fetchLimitWindows } from '../../api';
import { readNowMs, useNowMs } from '../../clock';
import type { LimitWindowDto, LimitWindowsDto } from '../../dto';
import { formatTokens, impossibleCountText, isImpossibleCount } from '../../format';
import { utcMinuteLabel } from '../session/throughput-model';
import { snapshotAge } from '../snapshot';
import type { ViewProps } from '../types';
import { limitWindowLabel, resetText } from './limit-hits-model';
import {
  basisText,
  snapshotLimitLabel,
  snapshotResetText,
  windowStateLabel,
} from './limit-windows-model';

type PanelState =
  | { readonly kind: 'loading' }
  | { readonly kind: 'error'; readonly message: string }
  | { readonly kind: 'ready'; readonly read: LimitWindowsDto; readonly fetchedAtMs: number };

const NONE = '-';

function WindowRow({ row, nowMs }: { readonly row: LimitWindowDto; readonly nowMs: number }) {
  const { usage } = row;
  const count = (value: number | undefined) => (
    <td className="num">{value === undefined ? NONE : formatTokens(value)}</td>
  );
  return (
    <tr>
      <td>{limitWindowLabel(row.window)}</td>
      <td>{windowStateLabel(row.state)}</td>
      <td>{row.startsAt === null ? NONE : utcMinuteLabel(row.startsAt)}</td>
      <td>{row.resetsAt === null ? NONE : resetText(row.resetsAt, nowMs)}</td>
      {count(usage?.requests)}
      {count(usage?.tokens.input)}
      {count(usage?.tokens.cacheWrite)}
      {count(usage?.tokens.output)}
      {count(usage?.tokens.cacheRead)}
      <td>{basisText(row)}</td>
    </tr>
  );
}

function WindowsTable({ read, nowMs }: { readonly read: LimitWindowsDto; readonly nowMs: number }) {
  return (
    <div className="table-scroll">
      <table className="data-table" aria-label="usage windows now">
        <thead>
          <tr>
            <th>Window</th>
            <th>State</th>
            <th>Started</th>
            <th>Resets</th>
            <th className="num">Requests</th>
            <th className="num">Input</th>
            <th className="num">Cache write</th>
            <th className="num">Output</th>
            <th className="num">Cache read</th>
            <th>Based on</th>
          </tr>
        </thead>
        <tbody>
          {read.windows.map((row) => (
            <WindowRow key={row.window} row={row} nowMs={nowMs} />
          ))}
        </tbody>
      </table>
    </div>
  );
}

/** The last `/usage` answer, as it was printed. */
function LastUsageAnswer({
  snapshot,
  nowMs,
}: {
  readonly snapshot: LimitWindowsDto['snapshot'];
  readonly nowMs: number;
}) {
  if (snapshot === null) {
    return (
      <p className="muted" data-testid="limits-windows-no-snapshot">
        No answer of the <code>/usage</code> command is recorded, so no percentage is shown.
      </p>
    );
  }
  return (
    <>
      <p data-testid="limits-windows-snapshot">
        Last <code>/usage</code> answer, {utcMinuteLabel(snapshot.at)}. The percentages are as
        printed then; usage since is not in them.
      </p>
      <div className="table-scroll">
        <table className="data-table" aria-label="last /usage answer">
          <thead>
            <tr>
              <th>Limit</th>
              <th className="num">Used then</th>
              <th>Resets</th>
            </tr>
          </thead>
          <tbody>
            {snapshot.limits.map((limit, index) => (
              <tr key={index}>
                <td>{snapshotLimitLabel(limit)}</td>
                <td className="num">{String(limit.percent)}%</td>
                <td>{snapshotResetText(limit.resetsAt, nowMs)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  );
}

/** What the sums leave out; silent when they leave out nothing. */
function Gaps({ read }: { readonly read: LimitWindowsDto }) {
  const excluded = read.coverage?.sessionsExcluded ?? 0;
  return (
    <>
      {excluded !== 0 && (
        <p className="truncation-banner" data-testid="limits-windows-coverage">
          {isImpossibleCount(excluded)
            ? `The count of sessions that could not be ingested is ${impossibleCountText(excluded)}, so usage may be missing here.`
            : `${String(excluded)} ${excluded === 1 ? 'session' : 'sessions'} could not be ingested on the latest attempt, so usage may be missing here.`}
        </p>
      )}
      {read.untimedUsage && (
        <p className="muted" data-testid="limits-windows-untimed">
          Some recorded usage has no time, so it is in no window.
        </p>
      )}
    </>
  );
}

export function LimitWindowsPanel({ token, onAuthRejected, replayEpoch }: ViewProps) {
  const [state, setState] = useState<PanelState>({ kind: 'loading' });
  const [reload, setReload] = useState(0);
  const nowMs = useNowMs();
  const refresh = () => setReload((value) => value + 1);

  useEffect(() => {
    const controller = new AbortController();
    void fetchLimitWindows(token, controller.signal).then((result) => {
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
  }, [token, reload, onAuthRejected, replayEpoch]);

  if (state.kind === 'loading') {
    return <p className="muted">Loading usage windows…</p>;
  }
  if (state.kind === 'error') {
    return (
      <div data-testid="limits-windows-error">
        <p className="empty-state">
          <span className="status-error">✕</span> Could not load the usage windows: {state.message}
        </p>
        <button type="button" onClick={refresh}>
          Retry usage windows
        </button>
      </div>
    );
  }

  const { read } = state;
  const age = snapshotAge(state.fetchedAtMs, nowMs);

  return (
    <section aria-labelledby="limits-windows-heading" data-testid="limits-windows">
      <h2 id="limits-windows-heading">Usage windows now</h2>
      <div
        className={age.aged ? 'truncation-banner' : 'muted card-provenance'}
        data-testid="limits-windows-provenance"
      >
        Worked out for {utcMinuteLabel(read.at)}, read {age.label}
        {age.aged ? ' - remembered, not observed; usage since is not in it.' : '.'}{' '}
        <button type="button" onClick={refresh}>
          Refresh usage windows
        </button>
      </div>
      <p className="muted">
        A window is observed while a reset time that Claude Code recorded is still ahead. After that
        it is an estimate: work on another computer or on claude.ai can open a window that is not
        seen here. The usage is all that is recorded on this machine, API-key sessions included.
      </p>
      <Gaps read={read} />
      <WindowsTable read={read} nowMs={nowMs} />
      <LastUsageAnswer snapshot={read.snapshot} nowMs={nowMs} />
    </section>
  );
}
