/**
 * The System page's tool latency panel (LAT-2): how long tool calls took, per
 * tool, and the slowest of them with a link to their agent - the reader of
 * `GET /api/tools/latency`.
 *
 * Read once per scope, on Refresh and when a startup replay ends, like the hook
 * panels beside it; the read's age is printed.
 */
import { useEffect, useState } from 'react';
import { fetchToolLatency, type ToolLatencyScope } from '../../api';
import { readNowMs, useNowMs } from '../../clock';
import type { ToolLatencyDto } from '../../dto';
import { formatTokens, impossibleCountText, isImpossibleCount, shortId } from '../../format';
import { agentHash } from '../../router';
import { DEFAULT_WINDOW_HOURS, THROUGHPUT_WINDOWS } from '../limits/all-throughput-model';
import { utcMinuteLabel } from '../session/throughput-model';
import { snapshotAge } from '../snapshot';
import type { ViewProps } from '../types';
import { hookSlice } from './hook-health-model';
import { SessionLink } from './HookHealthPanel';
import {
  LATENCY_ROWS,
  latencyProjects,
  latencySummary,
  latencyTime,
  undatedText,
} from './tool-latency-model';

type PanelState =
  | { readonly kind: 'loading' }
  | { readonly kind: 'error'; readonly message: string }
  | { readonly kind: 'ready'; readonly read: ToolLatencyDto; readonly fetchedAtMs: number };

function Note({ id, text }: { readonly id: string; readonly text: string | null }) {
  if (text === null) return null;
  return (
    <p className="muted" data-testid={`system-latency-${id}`}>
      {text}
    </p>
  );
}

const toolLabel = (name: string | null) => name ?? <span className="muted">tool not named</span>;

function ToolsTable({ read }: { readonly read: ToolLatencyDto }) {
  return (
    <>
      <Note
        id="tools-slice"
        text={hookSlice(read.tools.length, read.toolCount, 'tools', 'the most calls')}
      />
      <div className="table-scroll">
        <table className="data-table" aria-label="tool latency by tool">
          <thead>
            <tr>
              <th>Tool</th>
              <th className="num">Calls</th>
              <th className="num">Timed</th>
              <th className="num">Without a result</th>
              <th className="num">p50</th>
              <th className="num">p95</th>
              <th className="num">Longest</th>
            </tr>
          </thead>
          <tbody>
            {read.tools.map((tool) => (
              <tr key={JSON.stringify(tool.toolName)}>
                <td>{toolLabel(tool.toolName)}</td>
                <td className="num">{formatTokens(tool.calls)}</td>
                <td className="num">{formatTokens(tool.timed)}</td>
                <td className="num">{formatTokens(tool.withoutResult)}</td>
                <td className="num">{latencyTime(tool.p50Ms)}</td>
                <td className="num">{latencyTime(tool.p95Ms)}</td>
                <td className="num">{latencyTime(tool.longestMs)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  );
}

function SlowestTable({ read }: { readonly read: ToolLatencyDto }) {
  if (read.slowest.length === 0) return null;
  return (
    <>
      <h3>Slowest calls</h3>
      <Note
        id="slowest-slice"
        text={hookSlice(read.slowest.length, read.timed, 'timed calls', 'the longest')}
      />
      <div className="table-scroll">
        <table className="data-table" aria-label="slowest tool calls">
          <thead>
            <tr>
              <th>Tool</th>
              <th className="num">Time</th>
              <th>Called</th>
              <th>Project</th>
              <th>Session</th>
              <th>Agent</th>
            </tr>
          </thead>
          <tbody>
            {read.slowest.map((call) => (
              <tr key={call.toolUseId}>
                <td>{toolLabel(call.toolName)}</td>
                <td className="num">{latencyTime(call.durationMs)}</td>
                <td>{utcMinuteLabel(call.calledAt)}</td>
                <td>{call.project ?? <span className="muted">session not stored</span>}</td>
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
function Coverage({ read }: { readonly read: ToolLatencyDto }) {
  const excluded = read.coverage?.sessionsExcluded ?? 0;
  if (excluded === 0) return null;
  return (
    <p className="truncation-banner" data-testid="system-latency-coverage">
      {isImpossibleCount(excluded)
        ? `The count of sessions that could not be ingested is ${impossibleCountText(excluded)}, so tool calls may be missing here.`
        : `${String(excluded)} ${excluded === 1 ? 'session' : 'sessions'} could not be ingested on the latest attempt, so tool calls may be missing here.`}
    </p>
  );
}

function Figures({ read }: { readonly read: ToolLatencyDto }) {
  return (
    <>
      <Note id="undated" text={undatedText(read)} />
      {read.calls === 0 ? (
        <Note id="empty" text="No tool call was recorded here." />
      ) : (
        <>
          <p data-testid="system-latency-summary">{latencySummary(read)}</p>
          <Note
            id="time-note"
            text="The time runs from the call to its result, so it includes the wait for a permission. A tool started in the background answers at once: its time is the launch, not the work. Calls without a result are counted, not timed."
          />
          <Note
            id="rule"
            text="p50 and p95 are nearest-rank percentiles: at least 50% or 95% of a tool's timed calls took that long or less. Each is the time of a real call, and below 20 timed calls p95 is the longest one."
          />
          <ToolsTable read={read} />
          <SlowestTable read={read} />
        </>
      )}
    </>
  );
}

function ScopeForm({
  scope,
  projects,
  onScope,
}: {
  readonly scope: ToolLatencyScope;
  readonly projects: readonly string[];
  readonly onScope: (scope: ToolLatencyScope) => void;
}) {
  const [draft, setDraft] = useState(scope.project ?? '');
  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        onScope({ ...scope, project: draft === '' ? null : draft });
      }}
    >
      <label>
        Tools called in{' '}
        <select
          value={scope.hours}
          onChange={(event) => onScope({ ...scope, hours: Number(event.target.value) })}
        >
          {THROUGHPUT_WINDOWS.map((option) => (
            <option key={option.hours} value={option.hours}>
              {option.label}
            </option>
          ))}
        </select>
      </label>{' '}
      <label>
        Tool calls of project{' '}
        <input
          type="text"
          list="system-latency-projects"
          placeholder="exact name, empty for all"
          value={draft}
          onChange={(event) => setDraft(event.target.value)}
        />
      </label>
      <datalist id="system-latency-projects">
        {projects.map((project) => (
          <option key={project} value={project} />
        ))}
      </datalist>{' '}
      <button type="submit">Apply project</button>
    </form>
  );
}

export function ToolLatencyPanel({ token, onAuthRejected, replayEpoch }: ViewProps) {
  const [scope, setScope] = useState<ToolLatencyScope>({
    hours: DEFAULT_WINDOW_HOURS,
    project: null,
  });
  const [state, setState] = useState<PanelState>({ kind: 'loading' });
  const [reload, setReload] = useState(0);
  const nowMs = useNowMs();
  const refresh = () => setReload((value) => value + 1);

  useEffect(() => {
    const controller = new AbortController();
    void fetchToolLatency(token, scope, LATENCY_ROWS, controller.signal).then((result) => {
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
    return <p className="muted">Loading tool latency…</p>;
  }
  if (state.kind === 'error') {
    return (
      <div data-testid="system-latency-error">
        <p className="empty-state">
          <span className="status-error">✕</span> Could not load tool latency: {state.message}
        </p>
        <button type="button" onClick={refresh}>
          Retry tool latency
        </button>
        <ScopeForm scope={scope} projects={[]} onScope={setScope} />
      </div>
    );
  }

  const { read } = state;
  const age = snapshotAge(state.fetchedAtMs, nowMs);

  return (
    <section aria-labelledby="system-latency-heading" data-testid="system-tool-latency">
      <h2 id="system-latency-heading">Tool latency</h2>
      <div
        className={age.aged ? 'truncation-banner' : 'muted card-provenance'}
        data-testid="system-latency-provenance"
      >
        {read.project !== null && `Project ${read.project}, `}
        {utcMinuteLabel(read.from)} to {utcMinuteLabel(read.until)}, read {age.label}
        {age.aged ? ' - remembered, not observed; tool calls since are not in it.' : '.'}{' '}
        <button type="button" onClick={refresh}>
          Refresh tool latency
        </button>
      </div>
      <ScopeForm scope={scope} projects={latencyProjects(read)} onScope={setScope} />
      <Coverage read={read} />
      <Figures read={read} />
    </section>
  );
}
