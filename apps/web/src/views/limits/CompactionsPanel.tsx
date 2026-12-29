/**
 * The Limits page's compaction panel (LIM-5): how often conversations were
 * compacted, what that dropped and how long it took - the reader of
 * `GET /api/compactions`. An agent that refills its context right after each
 * compaction is marked, and so is its session.
 *
 * Read once per period, on Refresh and when a startup replay ends, like the
 * panels above it; the read's age is printed.
 */
import { useEffect, useState } from 'react';
import { fetchCompactions } from '../../api';
import { readNowMs, useNowMs } from '../../clock';
import type { CompactionAgentDto, CompactionsDto } from '../../dto';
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
  COMPACTION_ROWS,
  compactionSlice,
  compactionsSummary,
  droppedText,
  durationText,
  latestText,
  ruleText,
} from './compactions-model';

type PanelState =
  | { readonly kind: 'loading' }
  | { readonly kind: 'error'; readonly message: string }
  | { readonly kind: 'ready'; readonly read: CompactionsDto; readonly fetchedAtMs: number };

function SessionLink({ id }: { readonly id: string }) {
  return (
    <a href={sessionHash(id)} title="Open this session's agent tree">
      <code>{shortId(id)}</code>
    </a>
  );
}

function AgentName({ agent }: { readonly agent: CompactionAgentDto }) {
  const description = agentDescription(agent.description);
  return (
    <>
      {agent.type === null ? (
        <span className="muted">agent not stored</span>
      ) : (
        agentTypeLabel(agent.subagentType, agent.type)
      )}
      {description !== null && <span className="muted"> {description}</span>}
      {agent.thrashing && <strong> thrashing</strong>}
    </>
  );
}

function SessionsTable({ read }: { readonly read: CompactionsDto }) {
  const slice = compactionSlice(read.sessions.length, read.sessionCount, 'sessions');
  return (
    <>
      {slice !== null && (
        <p className="muted" data-testid="limits-compactions-sessions-slice">
          {slice}
        </p>
      )}
      <div className="table-scroll">
        <table className="data-table" aria-label="compactions per session">
          <thead>
            <tr>
              <th>Session</th>
              <th className="num">Compactions</th>
              <th className="num">Agents</th>
              <th className="num">Agents thrashing</th>
              <th className="num">Tokens dropped</th>
              <th className="num">Time compacting</th>
              <th>Last compaction</th>
            </tr>
          </thead>
          <tbody>
            {read.sessions.map((session) => (
              <tr key={session.sessionId}>
                <td>
                  <SessionLink id={session.sessionId} />
                </td>
                <td className="num">{formatTokens(session.compactions)}</td>
                <td className="num">{formatTokens(session.agents)}</td>
                <td className="num">
                  {session.thrashingAgents === 0 ? (
                    'none'
                  ) : (
                    <strong>{formatTokens(session.thrashingAgents)}</strong>
                  )}
                </td>
                <td className="num">{droppedText(session)}</td>
                <td className="num">{durationText(session)}</td>
                <td>{utcMinuteLabel(session.lastAt)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  );
}

function AgentsTable({ read }: { readonly read: CompactionsDto }) {
  const slice = compactionSlice(read.agents.length, read.agentCount, 'agents');
  return (
    <>
      {slice !== null && (
        <p className="muted" data-testid="limits-compactions-agents-slice">
          {slice}
        </p>
      )}
      <div className="table-scroll">
        <table className="data-table" aria-label="compactions per agent">
          <thead>
            <tr>
              <th>Agent</th>
              <th>Session</th>
              <th className="num">Compactions</th>
              <th className="num">Tokens dropped</th>
              <th className="num">Time compacting</th>
              <th>Last compaction</th>
              <th>Last tokens, before and after</th>
              <th>Last trigger</th>
            </tr>
          </thead>
          <tbody>
            {read.agents.map((agent) => (
              <tr key={`${agent.sessionId} ${agent.agentId}`}>
                <td>
                  <AgentName agent={agent} />
                </td>
                <td>
                  <SessionLink id={agent.sessionId} />
                </td>
                <td className="num">{formatTokens(agent.compactions)}</td>
                <td className="num">{droppedText(agent)}</td>
                <td className="num">{durationText(agent)}</td>
                <td>{utcMinuteLabel(agent.latest.at)}</td>
                <td>{latestText(agent.latest)}</td>
                <td>{agent.latest.trigger ?? 'not recorded'}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  );
}

/** The sessions ingest could not read; silent when there are none. */
function Coverage({ read }: { readonly read: CompactionsDto }) {
  const excluded = read.coverage?.sessionsExcluded ?? 0;
  if (excluded === 0) return null;
  return (
    <p className="truncation-banner" data-testid="limits-compactions-coverage">
      {isImpossibleCount(excluded)
        ? `The count of sessions that could not be ingested is ${impossibleCountText(excluded)}, so compactions may be missing here.`
        : `${String(excluded)} ${excluded === 1 ? 'session' : 'sessions'} could not be ingested on the latest attempt, so compactions may be missing here.`}
    </p>
  );
}

export function CompactionsPanel({ token, onAuthRejected, replayEpoch }: ViewProps) {
  const [hours, setHours] = useState<number>(DEFAULT_WINDOW_HOURS);
  const [state, setState] = useState<PanelState>({ kind: 'loading' });
  const [reload, setReload] = useState(0);
  const nowMs = useNowMs();
  const refresh = () => setReload((value) => value + 1);

  useEffect(() => {
    const controller = new AbortController();
    void fetchCompactions(token, hours, COMPACTION_ROWS, controller.signal).then((result) => {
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
    return <p className="muted">Loading compactions…</p>;
  }
  if (state.kind === 'error') {
    return (
      <div data-testid="limits-compactions-error">
        <p className="empty-state">
          <span className="status-error">✕</span> Could not load compactions: {state.message}
        </p>
        <button type="button" onClick={refresh}>
          Retry compactions
        </button>
      </div>
    );
  }

  const { read } = state;
  const age = snapshotAge(state.fetchedAtMs, nowMs);

  return (
    <section aria-labelledby="limits-compactions-heading" data-testid="limits-compactions">
      <h2 id="limits-compactions-heading">Compactions, all sessions</h2>
      <div
        className={age.aged ? 'truncation-banner' : 'muted card-provenance'}
        data-testid="limits-compactions-provenance"
      >
        {utcMinuteLabel(read.from)} to {utcMinuteLabel(read.until)}, read {age.label}
        {age.aged ? ' - remembered, not observed; compactions since are not in it.' : '.'}{' '}
        <button type="button" onClick={refresh}>
          Refresh compactions
        </button>
      </div>
      <label>
        Compacted in{' '}
        <select value={hours} onChange={(event) => setHours(Number(event.target.value))}>
          {THROUGHPUT_WINDOWS.map((option) => (
            <option key={option.hours} value={option.hours}>
              {option.label}
            </option>
          ))}
        </select>
      </label>
      <Coverage read={read} />
      {read.compactionCount === 0 ? (
        <p className="muted" data-testid="limits-compactions-empty">
          No compaction was recorded in this period.
        </p>
      ) : (
        <>
          <p data-testid="limits-compactions-summary">{compactionsSummary(read)}</p>
          <p
            className={read.thrashingAgentCount === 0 ? 'muted' : 'truncation-banner'}
            data-testid="limits-compactions-thrashing"
          >
            {read.thrashingAgentCount === 0 ? 'No' : formatTokens(read.thrashingAgentCount)}{' '}
            {read.thrashingAgentCount === 1 ? 'agent is' : 'agents are'} thrashing in this period.{' '}
            {ruleText(read.rule)}
          </p>
          <SessionsTable read={read} />
          <AgentsTable read={read} />
        </>
      )}
    </section>
  );
}
