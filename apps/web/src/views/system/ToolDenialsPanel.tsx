/**
 * The System page's refused tool calls panel (LAT-9): who refused calls of which
 * tool, and the latest refusals with a link to their agent - the reader of
 * `GET /api/tools/denials`.
 *
 * Read once per period, on Refresh and when a startup replay ends, like the panels
 * beside it; the read's age is printed.
 */
import { useEffect, useState } from 'react';
import { fetchToolDenials } from '../../api';
import { readNowMs, useNowMs } from '../../clock';
import type { ToolDenialsDto } from '../../dto';
import { formatTokens, impossibleCountText, isImpossibleCount, shortId } from '../../format';
import { agentHash } from '../../router';
import { DEFAULT_WINDOW_HOURS, THROUGHPUT_WINDOWS } from '../limits/all-throughput-model';
import { utcMinuteLabel } from '../session/throughput-model';
import { snapshotAge } from '../snapshot';
import type { ViewProps } from '../types';
import { hookSlice } from './hook-health-model';
import { SessionLink } from './HookHealthPanel';
import {
  DENIAL_ROWS,
  notRecordedText,
  notRefusedText,
  refusedText,
  refuserLabel,
  REFUSERS,
} from './tool-denials-model';

type PanelState =
  | { readonly kind: 'loading' }
  | { readonly kind: 'error'; readonly message: string }
  | { readonly kind: 'ready'; readonly read: ToolDenialsDto; readonly fetchedAtMs: number };

function Note({ id, text }: { readonly id: string; readonly text: string | null }) {
  if (text === null) return null;
  return (
    <p className="muted" data-testid={`system-denials-${id}`}>
      {text}
    </p>
  );
}

const toolLabel = (name: string | null) => name ?? <span className="muted">unknown tool</span>;

function ToolsTable({ read }: { readonly read: ToolDenialsDto }) {
  if (read.tools.length === 0) return null;
  return (
    <>
      <Note
        id="tools-slice"
        text={hookSlice(read.tools.length, read.toolCount, 'tools', 'the most refused calls')}
      />
      <div className="table-scroll">
        <table className="data-table" aria-label="refused tool calls by tool">
          <thead>
            <tr>
              <th>Tool</th>
              <th className="num">Refused</th>
              {REFUSERS.map(([key, label]) => (
                <th key={key} className="num">
                  {label}
                </th>
              ))}
              <th className="num">Interrupted</th>
              <th className="num">Cancelled</th>
            </tr>
          </thead>
          <tbody>
            {read.tools.map((tool) => (
              <tr key={JSON.stringify(tool.toolName)}>
                <td>{toolLabel(tool.toolName)}</td>
                <td className="num">{formatTokens(tool.refused)}</td>
                {REFUSERS.map(([key]) => (
                  <td key={key} className="num">
                    {formatTokens(tool[key])}
                  </td>
                ))}
                <td className="num">{formatTokens(tool.interrupted)}</td>
                <td className="num">{formatTokens(tool.cancelled)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  );
}

function LatestTable({ read }: { readonly read: ToolDenialsDto }) {
  if (read.latest.length === 0) return null;
  return (
    <>
      <h3>Latest refused calls</h3>
      <Note
        id="latest-slice"
        text={hookSlice(read.latest.length, read.refused, 'refused calls', 'the latest')}
      />
      <div className="table-scroll">
        <table className="data-table" aria-label="latest refused tool calls">
          <thead>
            <tr>
              <th>Refused</th>
              <th>Tool</th>
              <th>By</th>
              <th>Session</th>
              <th>Agent</th>
            </tr>
          </thead>
          <tbody>
            {read.latest.map((call) => (
              <tr key={call.uuid}>
                <td>{utcMinuteLabel(call.refusedAt)}</td>
                <td>{toolLabel(call.toolName)}</td>
                <td>{refuserLabel(call.by)}</td>
                <td>
                  <SessionLink id={call.sessionId} />
                </td>
                <td>
                  <a
                    href={agentHash('sessions', call)}
                    title="Open this agent in its session's tree"
                  >
                    {call.agentId === call.sessionId ? (
                      'main agent'
                    ) : (
                      <code>{shortId(call.agentId)}</code>
                    )}
                  </a>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  );
}

/** The sessions ingest could not read; silent when there are none. */
function Coverage({ read }: { readonly read: ToolDenialsDto }) {
  const excluded = read.coverage?.sessionsExcluded ?? 0;
  if (excluded === 0) return null;
  return (
    <p className="truncation-banner" data-testid="system-denials-coverage">
      {isImpossibleCount(excluded)
        ? `The count of sessions that could not be ingested is ${impossibleCountText(excluded)}, so refused calls may be missing here.`
        : `${String(excluded)} ${excluded === 1 ? 'session' : 'sessions'} could not be ingested on the latest attempt, so refused calls may be missing here.`}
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
      Refused tool calls in{' '}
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

export function ToolDenialsPanel({ token, onAuthRejected, replayEpoch }: ViewProps) {
  const [hours, setHours] = useState<number>(DEFAULT_WINDOW_HOURS);
  const [state, setState] = useState<PanelState>({ kind: 'loading' });
  const [reload, setReload] = useState(0);
  const nowMs = useNowMs();
  const refresh = () => setReload((value) => value + 1);

  useEffect(() => {
    const controller = new AbortController();
    void fetchToolDenials(token, hours, DENIAL_ROWS, controller.signal).then((result) => {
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
    return <p className="muted">Loading refused tool calls…</p>;
  }
  if (state.kind === 'error') {
    return (
      <div data-testid="system-denials-error">
        <p className="empty-state">
          <span className="status-error">✕</span> Could not load refused tool calls: {state.message}
        </p>
        <button type="button" onClick={refresh}>
          Retry refused tool calls
        </button>{' '}
        <PeriodSelect hours={hours} onHours={setHours} />
      </div>
    );
  }

  const { read } = state;
  const age = snapshotAge(state.fetchedAtMs, nowMs);

  return (
    <section aria-labelledby="system-denials-heading" data-testid="system-tool-denials">
      <h2 id="system-denials-heading">Refused tool calls</h2>
      <div
        className={age.aged ? 'truncation-banner' : 'muted card-provenance'}
        data-testid="system-denials-provenance"
      >
        {utcMinuteLabel(read.from)} to {utcMinuteLabel(read.until)}, read {age.label}
        {age.aged ? ' - remembered, not observed; refusals since are not in it.' : '.'}{' '}
        <button type="button" onClick={refresh}>
          Refresh refused tool calls
        </button>
      </div>
      <PeriodSelect hours={hours} onHours={setHours} />
      <Coverage read={read} />
      <Note id="not-recorded" text={notRecordedText(read)} />
      <p data-testid="system-denials-summary">{refusedText(read)}</p>
      <Note id="not-refused" text={notRefusedText(read)} />
      <Note
        id="limits-note"
        text="The reason for a refusal is not stored. Auto mode unavailable means that auto mode could not check the call. A tool is unknown when the record of its call is not stored."
      />
      <ToolsTable read={read} />
      <LatestTable read={read} />
    </section>
  );
}
