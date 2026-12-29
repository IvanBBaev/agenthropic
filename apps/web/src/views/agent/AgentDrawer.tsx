/**
 * The agent detail drawer (SES-4): one agent of the session tree or the global
 * DAG, with everything the store serves about it in one place.
 *
 * It composes two reads that exist already, the session's tree and the
 * session's tool calls. Every figure is printed as served; nothing is added up
 * here. No prompt, tool input or output is shown, because none is served.
 *
 * The drawer is not modal: the picture beside it stays usable, and another node
 * switches it. The URL hash holds which agent is open, so it can be linked and
 * reloaded, and only the hash closes it: a live update changes what it shows
 * and neither closes nor scrolls it.
 */
import { useEffect, useId, useRef, type KeyboardEvent } from 'react';
import { useNowMs } from '../../clock';
import type { SessionTreeAgentDto, SessionTreeDto } from '../../dto';
import {
  agentModels,
  formatTokens,
  formatUsd,
  openCallText,
  sessionWhenText,
  shortId,
} from '../../format';
import { agentHash, sessionHash, viewHash, type AgentHostView, type AgentRef } from '../../router';
import { BasisTag } from '../cost/money';
import { basisOfKind } from '../cost/money-basis';
import { outcomeCauseText } from '../outcome-cause';
import { statusWithSource } from '../provenance';
import { AgentTable } from '../session/SessionToolsPanel';
import { useSessionTools } from '../session/use-session-tools';
import { lastTreeRead, type SessionTreeRead } from '../session/use-session-tree';
import { DroppedUsageNote, PartialBadge } from '../session-honesty';
import { snapshotAge } from '../snapshot';
import { StatusChip } from '../StatusSource';
import { UnpricedNote } from '../unpriced';
import { agentName, childrenOf, parentsOf, type Relative } from './agent-model';
import { AgentSpawn } from './AgentSpawn';
import { agentNodeId } from './open-agent';

function RelativeList({
  view,
  sessionId,
  relatives,
  none,
  pageAgentIds,
  nowMs,
  label,
}: {
  readonly view: AgentHostView;
  readonly sessionId: string;
  readonly relatives: readonly Relative[];
  readonly none: string;
  readonly pageAgentIds: ReadonlySet<string> | null;
  readonly nowMs: number;
  readonly label: string;
}) {
  if (relatives.length === 0) return <p className="muted">{none}</p>;
  return (
    <ul aria-label={label}>
      {relatives.map(({ id, agent, edges }) => (
        <li key={id}>
          {agent === null ? (
            <code>{shortId(id)}</code>
          ) : (
            <a href={agentHash(view, { sessionId, agentId: id })}>{agentName(agent)}</a>
          )}{' '}
          <span className="muted">
            {agent === null
              ? 'no row in the tree of this session'
              : statusWithSource(agent, nowMs).text}
            {' · '}
            {edges.length === 0
              ? 'named by the parent field, no edge stored'
              : `edge ${edges.join(', ')}`}
            {pageAgentIds !== null &&
              !pageAgentIds.has(id) &&
              ' · not in the DAG read on this page'}
          </span>
        </li>
      ))}
    </ul>
  );
}

function AgentTools({
  token,
  sessionId,
  agentId,
  nowMs,
  onAuthRejected,
}: {
  readonly token: string;
  readonly sessionId: string;
  readonly agentId: string;
  readonly nowMs: number;
  readonly onAuthRejected: () => void;
}) {
  const { state, refresh } = useSessionTools(token, sessionId, onAuthRejected);
  if (state.kind === 'loading') return <p className="muted">Loading tool calls…</p>;
  if (state.kind === 'error') {
    return (
      <>
        <p className="empty-state">
          <span className="status-error">✕</span>{' '}
          {state.rejection === undefined
            ? `Could not load tool calls: ${state.message}`
            : state.rejection.text}
        </p>
        {state.rejection?.retryable !== false && (
          <button type="button" onClick={refresh}>
            Retry tools
          </button>
        )}
      </>
    );
  }
  const { coverage, agents } = state.profile;
  const own = agents.find((agent) => agent.agentId === agentId);
  const age = snapshotAge(state.fetchedAtMs, nowMs);
  return (
    <>
      <p className={age.aged ? 'truncation-banner' : 'muted card-provenance'}>
        Tool calls read {age.label}
        {age.aged ? ' - remembered, not observed.' : '.'}{' '}
        <button type="button" onClick={refresh}>
          Refresh tools
        </button>
      </p>
      {coverage.partial !== null && agentId === sessionId && (
        <p className="truncation-banner">
          This session&apos;s main transcript was too large to read, so calls of the main agent are
          missing here.
        </p>
      )}
      {coverage.latestIngestFailed === true && (
        <p className="truncation-banner">
          The latest ingest of this session failed, so these counts are from an earlier read and may
          be behind its transcripts.
        </p>
      )}
      {own === undefined ? (
        <p className="muted">No tool call of this agent is recorded.</p>
      ) : (
        <AgentTable agent={own} sessionId={sessionId} />
      )}
    </>
  );
}

function AgentFacts({
  view,
  tree,
  agent,
  pageAgentIds,
  nowMs,
}: {
  readonly view: AgentHostView;
  readonly tree: SessionTreeDto;
  readonly agent: SessionTreeAgentDto;
  readonly pageAgentIds: ReadonlySet<string> | null;
  readonly nowMs: number;
}) {
  // The call was read with the tree and a status frame may have moved the agent
  // since; only a working agent is inside a call (ST-2).
  const call =
    agent.status === 'working'
      ? tree.openCalls.find((candidate) => candidate.agentId === agent.id)
      : undefined;
  const cause = outcomeCauseText(agent.outcomeCause);
  const models = agentModels(agent.models);
  const relation = { view, sessionId: tree.sessionId, pageAgentIds, nowMs };
  return (
    <>
      <h3>Status</h3>
      <p>
        <StatusChip served={agent} nowMs={nowMs} testId="agent-drawer-status" />
      </p>
      {call !== undefined && (
        <p className={call.waitingOnUser ? 'waits-on-user' : undefined}>
          Now {openCallText(call, nowMs)}
        </p>
      )}
      {cause !== null && <p>Recorded outcome: {cause}</p>}
      <h3>Times</h3>
      <p>
        {sessionWhenText(agent.firstSeenAt, agent.lastSeenAt, nowMs) ?? 'No start is recorded.'}
      </p>
      <h3>Models</h3>
      {models.length === 0 ? (
        <p className="muted">Its usage names no model.</p>
      ) : (
        <ul aria-label="models of this agent">
          {models.map((model) => (
            <li key={model}>
              <code>{model}</code>
            </li>
          ))}
        </ul>
      )}
      <h3>Usage</h3>
      <p>
        {formatTokens(agent.totalTokens)} tokens · {formatUsd(agent.costUsd)}{' '}
        <BasisTag basis={basisOfKind(tree.credentialKind)} />
        <UnpricedNote tokens={agent.unpricedTokens} lead=" · " />
      </p>
      {(tree.partial !== null || tree.usageRecordsDropped !== 0) && (
        <p className="muted" data-testid="agent-drawer-honesty">
          For the whole session: <PartialBadge partial={tree.partial} lead="" />
          <DroppedUsageNote
            count={tree.usageRecordsDropped}
            lead={tree.partial === null ? '' : ' · '}
          />
        </p>
      )}
      <AgentSpawn agent={agent} />
      <h3>Parent</h3>
      <RelativeList
        {...relation}
        label="parent of this agent"
        relatives={parentsOf(tree, agent)}
        none={
          agent.id === tree.sessionId
            ? 'The main agent of its session has no parent.'
            : 'No parent is recorded.'
        }
      />
      <h3>Children</h3>
      <RelativeList
        {...relation}
        label="children of this agent"
        relatives={childrenOf(tree, agent)}
        none="No child is recorded."
      />
    </>
  );
}

export function AgentDrawer({
  view,
  agent: { sessionId, agentId },
  tree: { state, refresh },
  token,
  onAuthRejected,
  pageAgentIds,
}: {
  readonly view: AgentHostView;
  readonly agent: AgentRef;
  readonly tree: SessionTreeRead;
  readonly token: string;
  readonly onAuthRejected: () => void;
  /**
   * The agents of the DAG read behind the drawer, so a relative the filter or
   * the node limit left out is named as such. Null when there is nothing to
   * compare with.
   */
  readonly pageAgentIds: ReadonlySet<string> | null;
}) {
  const nowMs = useNowMs();
  const headingId = useId();
  const rootRef = useRef<HTMLElement>(null);
  const headingRef = useRef<HTMLHeadingElement>(null);
  const openerRef = useRef<(Element & HTMLOrSVGElement) | null>(null);
  const agentIdRef = useRef(agentId);

  // A newly opened agent takes the focus and starts at the top. Its opener is
  // whatever held the focus outside the drawer; a link inside the drawer keeps
  // the first one.
  useEffect(() => {
    agentIdRef.current = agentId;
    const root = rootRef.current!;
    const active = document.activeElement;
    if (active !== document.body && !root.contains(active)) {
      openerRef.current = active as (Element & HTMLOrSVGElement) | null;
    }
    root.scrollTop = 0;
    headingRef.current!.focus({ preventScroll: true });
  }, [sessionId, agentId]);

  // Closing gives the focus back, unless the reader has already put it
  // somewhere else. A drawer opened from a link has no opener; the agent's own
  // node stands in when it is drawn.
  useEffect(() => {
    const root = rootRef.current!;
    return () => {
      const active = document.activeElement;
      if (active !== document.body && !root.contains(active)) return;
      const opener =
        openerRef.current?.isConnected === true
          ? openerRef.current
          : (document.getElementById(agentNodeId(agentIdRef.current)) as HTMLElement | null);
      opener?.focus({ preventScroll: true });
    };
  }, []);

  const close = () => {
    window.location.hash = view === 'dag' ? viewHash('dag') : sessionHash(sessionId);
  };
  const onKeyDown = (event: KeyboardEvent) => {
    if (event.key === 'Escape') close();
  };

  const read = lastTreeRead(state, sessionId);
  const agent = read?.tree.agents.find((candidate) => candidate.id === agentId);
  const age = read === null ? null : snapshotAge(read.fetchedAtMs, nowMs);

  return (
    <aside
      ref={rootRef}
      role="dialog"
      aria-labelledby={headingId}
      className="agent-drawer"
      data-testid="agent-drawer"
      onKeyDown={onKeyDown}
    >
      <div className="agent-drawer-head">
        <h2 id={headingId} ref={headingRef} tabIndex={-1}>
          Agent {agent === undefined ? shortId(agentId) : agentName(agent)}
        </h2>
        <button type="button" onClick={close}>
          Close
        </button>
      </div>
      <p className="muted">
        Agent id <code>{agentId}</code>, session{' '}
        {view === 'dag' ? (
          <a href={sessionHash(sessionId)}>{shortId(sessionId)}</a>
        ) : (
          <code>{shortId(sessionId)}</code>
        )}
      </p>
      {state.kind === 'error' && (
        <div data-testid="agent-drawer-error">
          <p className="empty-state">
            <span className="status-error">✕</span>{' '}
            {state.rejection === undefined
              ? `Could not load the agent: ${state.message}`
              : state.rejection.text}
          </p>
          {state.rejection?.retryable !== false && (
            <button type="button" onClick={refresh}>
              Retry agent
            </button>
          )}
        </div>
      )}
      {read === null || age === null ? (
        state.kind !== 'error' && <p className="muted">Loading agent…</p>
      ) : (
        <>
          <p
            className={age.aged ? 'truncation-banner' : 'muted card-provenance'}
            data-testid="agent-drawer-provenance"
          >
            Agent read {age.label}
            {age.aged ? ' - remembered, not observed.' : '.'}
            {read.livePatches > 0 &&
              ' Statuses follow the stream; tokens and dollars are as read.'}{' '}
            <button type="button" onClick={refresh}>
              Refresh agent
            </button>
          </p>
          {pageAgentIds !== null && !pageAgentIds.has(agentId) && (
            <p className="muted" data-testid="agent-drawer-outside">
              This agent is not in the DAG read on this page: its filter or its node limit left the
              agent out.
            </p>
          )}
          {agent === undefined ? (
            <p className="empty-state">The tree of this session holds no agent with this id.</p>
          ) : (
            <AgentFacts
              view={view}
              tree={read.tree}
              agent={agent}
              pageAgentIds={pageAgentIds}
              nowMs={nowMs}
            />
          )}
        </>
      )}
      <h3>Tools</h3>
      <AgentTools
        key={sessionId}
        token={token}
        sessionId={sessionId}
        agentId={agentId}
        nowMs={nowMs}
        onAuthRejected={onAuthRejected}
      />
    </aside>
  );
}
