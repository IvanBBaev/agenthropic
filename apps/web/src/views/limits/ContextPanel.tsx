/**
 * The Limits page's context panel (LIM-2): how much context each agent's
 * requests carried, beside the auto-compact window of their model - the reader
 * of `GET /api/context`.
 *
 * "Context" is a sum of recorded tokens (input, cache reads, cache writes). The
 * panel says what a request carried, never what an agent has left.
 *
 * Read once per period, on Refresh and when a startup replay ends, like the
 * throughput panel above it; the read's age is printed.
 */
import { useEffect, useState } from 'react';
import { fetchContext } from '../../api';
import { readNowMs, useNowMs } from '../../clock';
import type { ContextAgentDto, ContextDto, ContextRequestDto } from '../../dto';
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
import { DEFAULT_WINDOW_HOURS, THROUGHPUT_WINDOWS } from './all-throughput-model';
import {
  CONTEXT_ROWS,
  requestText,
  settingsText,
  sliceText,
  windowShare,
  windowText,
} from './context-model';

type PanelState =
  | { readonly kind: 'loading' }
  | { readonly kind: 'error'; readonly message: string }
  | { readonly kind: 'ready'; readonly context: ContextDto; readonly fetchedAtMs: number };

const timeText = (at: string | null) => (at === null ? 'no timestamp' : utcMinuteLabel(at));

function SessionLink({ id }: { readonly id: string }) {
  return (
    <a href={sessionHash(id)} title="Open this session's agent tree">
      <code>{shortId(id)}</code>
    </a>
  );
}

/** A request's context, and its share of the window when there is one. */
function ContextCell({ request }: { readonly request: ContextRequestDto }) {
  const share = windowShare(request);
  return (
    <td className="num" title={timeText(request.at)}>
      {formatTokens(request.context)}
      {share !== null && <span className="muted"> {share}</span>}
    </td>
  );
}

function AgentRow({ agent }: { readonly agent: ContextAgentDto }) {
  const description = agentDescription(agent.description);
  return (
    <tr>
      <td>
        {agent.agentId === null ? (
          <span className="muted">agent not recorded</span>
        ) : (
          <>
            {agentTypeLabel(agent.subagentType, agent.type)}
            {description !== null && <span className="muted"> {description}</span>}
          </>
        )}
      </td>
      <td>
        <SessionLink id={agent.sessionId} />
      </td>
      <td className="num">{formatTokens(agent.requests)}</td>
      <ContextCell request={agent.latest} />
      <ContextCell request={agent.largest} />
      <td>
        {windowText(agent.latest.window)} <span className="muted">{agent.latest.model}</span>
      </td>
    </tr>
  );
}

function AgentsTable({ context }: { readonly context: ContextDto }) {
  const slice = sliceText(context.agents.length, context.agentCount, 'agents');
  return (
    <>
      {slice !== null && (
        <p className="muted" data-testid="limits-context-agents-slice">
          {slice}
        </p>
      )}
      <div className="table-scroll">
        <table className="data-table" aria-label="context per agent">
          <thead>
            <tr>
              <th>Agent</th>
              <th>Session</th>
              <th className="num">Requests</th>
              <th className="num">Latest context</th>
              <th className="num">Largest context</th>
              <th>Window, latest model</th>
            </tr>
          </thead>
          <tbody>
            {context.agents.map((agent) => (
              <AgentRow key={`${agent.sessionId} ${agent.agentId ?? ''}`} agent={agent} />
            ))}
          </tbody>
        </table>
      </div>
    </>
  );
}

function RequestsTable({ context }: { readonly context: ContextDto }) {
  const slice = sliceText(context.requests.length, context.requestCount, 'requests');
  return (
    <details>
      <summary>Newest requests</summary>
      {slice !== null && (
        <p className="muted" data-testid="limits-context-requests-slice">
          {slice}
        </p>
      )}
      <div className="table-scroll">
        <table className="data-table" aria-label="context per request">
          <thead>
            <tr>
              <th>Time</th>
              <th>Session</th>
              <th>Agent</th>
              <th className="num">Input</th>
              <th className="num">Cache reads</th>
              <th className="num">Cache writes</th>
              <th className="num">Context</th>
              <th>Window</th>
            </tr>
          </thead>
          <tbody>
            {context.requests.map((request, index) => (
              <tr key={index}>
                <td>{timeText(request.at)}</td>
                <td>
                  <SessionLink id={request.sessionId} />
                </td>
                <td>
                  {request.agentId === null ? (
                    <span className="muted">agent not recorded</span>
                  ) : (
                    <code>{shortId(request.agentId)}</code>
                  )}
                </td>
                <td className="num">{formatTokens(request.tokens.input)}</td>
                <td className="num">{formatTokens(request.tokens.cacheRead)}</td>
                <td className="num">{formatTokens(request.tokens.cacheWrite)}</td>
                <ContextCell request={request} />
                <td>{windowText(request.window)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </details>
  );
}

/** What the figures leave out; silent when they leave out nothing. */
function Gaps({ context }: { readonly context: ContextDto }) {
  const excluded = context.coverage?.sessionsExcluded ?? 0;
  return (
    <>
      {excluded !== 0 && (
        <p className="truncation-banner" data-testid="limits-context-coverage">
          {isImpossibleCount(excluded)
            ? `The count of sessions that could not be ingested is ${impossibleCountText(excluded)}, so requests may be missing here.`
            : `${String(excluded)} ${excluded === 1 ? 'session' : 'sessions'} could not be ingested on the latest attempt, so requests may be missing here.`}
        </p>
      )}
      {context.untimedUsage && (
        <p className="muted" data-testid="limits-context-untimed">
          Some stored usage has no timestamp, so it is in no period and not in this panel.
        </p>
      )}
    </>
  );
}

export function ContextPanel({ token, onAuthRejected, replayEpoch }: ViewProps) {
  const [state, setState] = useState<PanelState>({ kind: 'loading' });
  const [hours, setHours] = useState<number>(DEFAULT_WINDOW_HOURS);
  const [reload, setReload] = useState(0);
  const nowMs = useNowMs();
  const refresh = () => setReload((value) => value + 1);

  useEffect(() => {
    const controller = new AbortController();
    void fetchContext(token, hours, CONTEXT_ROWS, controller.signal).then((result) => {
      if (controller.signal.aborted) return;
      if (result.kind === 'unauthorized') {
        onAuthRejected();
      } else if (result.kind === 'error') {
        setState({ kind: 'error', message: result.message });
      } else {
        setState({ kind: 'ready', context: result.data, fetchedAtMs: readNowMs() });
      }
    });
    return () => controller.abort();
  }, [token, hours, reload, onAuthRejected, replayEpoch]);

  if (state.kind === 'loading') {
    return <p className="muted">Loading context sizes…</p>;
  }
  if (state.kind === 'error') {
    return (
      <div data-testid="limits-context-error">
        <p className="empty-state">
          <span className="status-error">✕</span> Could not load context sizes: {state.message}
        </p>
        <button type="button" onClick={refresh}>
          Retry context
        </button>
      </div>
    );
  }

  const { context } = state;
  const age = snapshotAge(state.fetchedAtMs, nowMs);

  return (
    <section aria-labelledby="limits-context-heading" data-testid="limits-context">
      <h2 id="limits-context-heading">Context per request, all sessions</h2>
      <div
        className={age.aged ? 'truncation-banner' : 'muted card-provenance'}
        data-testid="limits-context-provenance"
      >
        {timeText(context.from)} to {timeText(context.until)}, read {age.label}
        {age.aged ? ' - remembered, not observed; requests made since are not in it.' : '.'}{' '}
        <button type="button" onClick={refresh}>
          Refresh context
        </button>
      </div>
      <label>
        Period{' '}
        <select value={hours} onChange={(event) => setHours(Number(event.target.value))}>
          {THROUGHPUT_WINDOWS.map((option) => (
            <option key={option.hours} value={option.hours}>
              {option.label}
            </option>
          ))}
        </select>
      </label>
      <Gaps context={context} />
      <p className="muted">
        A request&apos;s context is its input, cache-read and cache-write tokens added together. The
        window is the size at which Claude Code compacts a conversation.
      </p>
      <p className="muted" data-testid="limits-context-settings">
        {settingsText(context.settings)} The settings are read when the server starts. A flag, an
        environment variable, or project or managed settings can set another window, which is not
        seen here, so a request can be above the window shown.
      </p>
      {context.largest === null ? (
        <p className="muted" data-testid="limits-context-empty">
          No request was recorded in this period.
        </p>
      ) : (
        <>
          <p data-testid="limits-context-summary">
            {formatTokens(context.requestCount)}{' '}
            {context.requestCount === 1 ? 'request' : 'requests'} by{' '}
            {formatTokens(context.agentCount)} {context.agentCount === 1 ? 'agent' : 'agents'}. The
            largest carried {requestText(context.largest)}, at {timeText(context.largest.at)}.
          </p>
          <AgentsTable context={context} />
          <RequestsTable context={context} />
        </>
      )}
    </section>
  );
}
