/**
 * The System page's MCP server panel (LAT-8): which servers were pending or
 * failed, in how many sessions, and when last - the reader of
 * `GET /api/mcp/problems`.
 *
 * Only trouble is recorded, so the panel never calls a server healthy: what the
 * record cannot show is printed with the figures and without them.
 *
 * Read once per period, on Refresh and when a startup replay ends, like the
 * panels beside it; the read's age is printed.
 */
import { useEffect, useState } from 'react';
import { fetchMcpProblems } from '../../api';
import { readNowMs, useNowMs } from '../../clock';
import type { McpProblemsDto } from '../../dto';
import { formatTokens, impossibleCountText, isImpossibleCount } from '../../format';
import { DEFAULT_WINDOW_HOURS, THROUGHPUT_WINDOWS } from '../limits/all-throughput-model';
import { utcMinuteLabel } from '../session/throughput-model';
import { snapshotAge } from '../snapshot';
import type { ViewProps } from '../types';
import { hookSlice } from './hook-health-model';
import { SessionLink } from './HookHealthPanel';
import { errorCodeText, MCP_ROWS, mcpSummary } from './mcp-problems-model';

type PanelState =
  | { readonly kind: 'loading' }
  | { readonly kind: 'error'; readonly message: string }
  | { readonly kind: 'ready'; readonly read: McpProblemsDto; readonly fetchedAtMs: number };

function Note({ id, text }: { readonly id: string; readonly text: string | null }) {
  if (text === null) return null;
  return (
    <p className="muted" data-testid={`system-mcp-${id}`}>
      {text}
    </p>
  );
}

function ServersTable({ read }: { readonly read: McpProblemsDto }) {
  return (
    <>
      <Note
        id="slice"
        text={hookSlice(read.servers.length, read.serverCount, 'servers', 'the most sessions')}
      />
      <div className="table-scroll">
        <table className="data-table" aria-label="MCP servers pending or failed">
          <thead>
            <tr>
              <th>Server</th>
              <th className="num">Sessions</th>
              <th className="num">Sessions pending</th>
              <th className="num">Sessions failed</th>
              <th className="num">Times pending</th>
              <th className="num">Times failed</th>
              <th>Last error code</th>
              <th>Last recorded</th>
              <th>In session</th>
            </tr>
          </thead>
          <tbody>
            {read.servers.map((row) => (
              <tr key={JSON.stringify(row.server)}>
                <td>{row.server ?? <span className="muted">server not named</span>}</td>
                <td className="num">{formatTokens(row.sessions)}</td>
                <td className="num">{formatTokens(row.pendingSessions)}</td>
                <td className="num">{formatTokens(row.failedSessions)}</td>
                <td className="num">{formatTokens(row.pendingTimes)}</td>
                <td className="num">{formatTokens(row.failedTimes)}</td>
                <td>{errorCodeText(row)}</td>
                <td>{utcMinuteLabel(row.lastAt)}</td>
                <td>
                  <SessionLink id={row.lastSessionId} />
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
function Coverage({ read }: { readonly read: McpProblemsDto }) {
  const excluded = read.coverage?.sessionsExcluded ?? 0;
  if (excluded === 0) return null;
  return (
    <p className="truncation-banner" data-testid="system-mcp-coverage">
      {isImpossibleCount(excluded)
        ? `The count of sessions that could not be ingested is ${impossibleCountText(excluded)}, so MCP server problems may be missing here.`
        : `${String(excluded)} ${excluded === 1 ? 'session' : 'sessions'} could not be ingested on the latest attempt, so MCP server problems may be missing here.`}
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
      MCP server problems in{' '}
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

export function McpProblemsPanel({ token, onAuthRejected, replayEpoch }: ViewProps) {
  const [hours, setHours] = useState(DEFAULT_WINDOW_HOURS);
  const [state, setState] = useState<PanelState>({ kind: 'loading' });
  const [reload, setReload] = useState(0);
  const nowMs = useNowMs();
  const refresh = () => setReload((value) => value + 1);

  useEffect(() => {
    const controller = new AbortController();
    void fetchMcpProblems(token, hours, MCP_ROWS, controller.signal).then((result) => {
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
    return <p className="muted">Loading MCP server problems…</p>;
  }
  if (state.kind === 'error') {
    return (
      <div data-testid="system-mcp-error">
        <p className="empty-state">
          <span className="status-error">✕</span> Could not load MCP server problems:{' '}
          {state.message}
        </p>
        <button type="button" onClick={refresh}>
          Retry MCP server problems
        </button>{' '}
        <PeriodSelect hours={hours} onHours={setHours} />
      </div>
    );
  }

  const { read } = state;
  const age = snapshotAge(state.fetchedAtMs, nowMs);

  return (
    <section aria-labelledby="system-mcp-heading" data-testid="system-mcp-problems">
      <h2 id="system-mcp-heading">MCP server problems</h2>
      <div
        className={age.aged ? 'truncation-banner' : 'muted card-provenance'}
        data-testid="system-mcp-provenance"
      >
        {utcMinuteLabel(read.from)} to {utcMinuteLabel(read.until)}, read {age.label}
        {age.aged ? ' - remembered, not observed; problems since are not in it.' : '.'}{' '}
        <button type="button" onClick={refresh}>
          Refresh MCP server problems
        </button>
      </div>
      <PeriodSelect hours={hours} onHours={setHours} />
      <Coverage read={read} />
      {read.times === 0 ? (
        <Note id="empty" text="No MCP server was recorded as pending or failed here." />
      ) : (
        <>
          <p data-testid="system-mcp-summary">{mcpSummary(read)}</p>
          <Note
            id="times-note"
            text="Compare servers by sessions. Claude Code names a server that stays down again each time it records the state of its tools, so the times count those records and not connection attempts."
          />
          <ServersTable read={read} />
        </>
      )}
      <Note
        id="limits-note"
        text="Only problems are recorded. A server that is not listed has no recorded problem, which does not mean it is healthy or was used. A server waiting for a login is not counted as failed."
      />
    </section>
  );
}
