/**
 * (b) Session-scoped subagent tree (WP-U7): pick a session, see its agent
 * hierarchy exactly as PERSISTED - the layout only places the nodes and
 * edges the API served, it never reconstructs relationships client-side.
 * Provenance is always visible: solid edges are observed (`tool_use`),
 * dashed edges are inferred (`directory` / `task_notification` /
 * `queue_operation` / `legacy_explore` / `prompt_id`), and the session's unattributed usage
 * bucket is shown even when it is zero.
 *
 * AMENDED 2026-09-23 (lane-EP): the list in that sentence was exhaustive of
 * what the SCHEMA can hold, not of what can arrive, and this view used to draw
 * anything outside it dashed and title it `inferred (<raw>)` - naming a
 * derivation on the sole evidence that the word was not `tool_use`. A source
 * this build cannot place now gets a third, dotted stroke and says so. The
 * vocabulary and the legend both live in `views/provenance.ts`.
 *
 * Review item M-9: every listed session can open the same per-session cost
 * analysis the cost view offers for its top-5, so cost analysability is not
 * limited to the sessions that happen to rank.
 *
 * AMENDED 2026-11-19 (UX-11): that action used to be a second button on every
 * row, with its own "analysed" selection beside the tree's, so the page could
 * show the tree of one session over the cost analysis of another. Now the one
 * selected session drives both: its tree, then an opt-in "Analyse cost" for the
 * same session under it. The "Changed since" reader (Q5) moved to the Live
 * view, so this route answers one question - what happened in this session.
 *
 * AMENDED 2026-09-02 (F-3): the paragraph above says provenance is "always
 * visible", and that was believed to be true because the EDGE provenance is.
 * It was not true of the figures. Both fetches here run once - the list on
 * mount, the tree on selection - and nothing re-ran either, so the view kept
 * painting the status of an agent as a hard claim about the present: a
 * session selected while it was running showed its subagents `working` for as
 * long as the tab stayed open, while the live board one click away showed them
 * finished or errored. Two views of one database disagreeing, with the wrong
 * one looking more authoritative for being the drill-down. The session rows'
 * dollars and the tree's unattributed totals froze the same way.
 *
 * What is true now: each fetch stamps `fetchedAtMs` from the event clock, both
 * panes age that stamp on screen against the shared clock, and once a snapshot
 * outlives the app's own "just now" window (see `snapshot.ts` - the boundary is
 * borrowed, not invented) the pane says its figures are remembered rather than
 * observed. Each pane also carries a refresh control, because before this the
 * only way to re-read was an unsignposted full page reload. The view still does
 * NOT subscribe to SSE: making these views live is an open owner decision, and
 * this wave only makes their staleness visible and actionable.
 *
 * AMENDED 2026-09-09 (L5, WP-U13): the panel also says WHY a run ended, when
 * the server observed an outcome. `outcomeCause` had been persisted and served
 * on every agent node since WP-U10 and rendered nowhere - the database knew the
 * reason and the reader was never told. See `outcomeCauseText` below for what
 * each of the six causes renders as, why a NULL one renders as nothing at all,
 * and why the surface is not filtered to `status === 'error'`.
 *
 * AMENDED 2026-11-14 (R21). Three things changed. UX-1: the selection is the
 * route - `#/sessions/<id>` opens this view on that session, and picking a row
 * writes it - so a drill-down survives a reload and can be linked from a Live
 * card. UX-3: the "does NOT subscribe to SSE" sentence above is retired. The
 * open tree now follows the stream: an `agent-status-changed` frame for the
 * selected session patches that node's status in place (and the pane counts
 * the patches, the way a Live card does, because tokens and dollars are not in
 * the frame and stay as read), and a `session-ingested` frame for it re-reads
 * the tree without blanking it. The list is not live; its age line still
 * stands. UX-5/UX-6: each node prints its tokens and dollars under its label,
 * and each list row says when the session started (local time) and how long
 * it ran, grouped under local-day headings.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { fetchSessions, fetchSessionTree } from '../api';
import { readNowMs, useNowMs } from '../clock';
import { createCoalescer } from '../coalesce';
import type {
  AgentNodeDto,
  OpenToolCallDto,
  SessionSort,
  SessionSummaryDto,
  SessionTreeDto,
} from '../dto';
import {
  agentDescription,
  agentDescriptionTitlePart,
  agentModelsText,
  agentModelsTitlePart,
  agentTypeLabel,
  formatTokens,
  formatUsd,
  impossibleCountText,
  isImpossibleCount,
  localDayLabel,
  openCallElapsed,
  openCallText,
  openCallTool,
  projectLabel,
  quoteRawValue,
  sessionWhenText,
  shortId,
  truncateLabel,
} from '../format';
import { sessionHash, useRoute } from '../router';
import { isAgentStatusChangedEvent } from './live-model';
import { describeAgentGraph } from './chart-summary';
import { computeLayeredLayout, fallbackLayerNotice } from './layout/layered';
import { memoizeOnPayload } from './layout/memo';
import { edgeProvenance, EDGE_PROVENANCE_LEGEND, statusWithSource } from './provenance';
import { customPeriodError } from './cost/scope';
import { SessionCostAnalysis } from './SessionCostAnalysis';
import { ThroughputPanel } from './session/ThroughputPanel';
import { snapshotAge } from './snapshot';
import { UNRECOGNISED_STATUS_LABEL } from './status';
import { agentsWithSource, StatusChip, StatusSourceList } from './StatusSource';
import type { ViewProps } from './types';
import { CaveatDetails, caveatCountLabel } from './caveats';
import { DroppedUsageNote, PartialBadge } from './session-honesty';
import { sessionRejectionText, type SessionRejectionText } from './session-rejection';
import { SessionName } from './SessionName';
import { SessionEventsPanel } from './session/SessionEventsPanel';
import { SessionModelsPanel } from './session/SessionModelsPanel';
import { SessionToolsPanel } from './session/SessionToolsPanel';
import { UnpricedNote, unpricedTitleSuffix } from './unpriced';

/** Page size for the selectable session list. */
export const SESSION_LIST_LIMIT = 50;

/**
 * UX-12: the most rows one list read may ask for - the server's
 * MAX_PAGE_LIMIT, mirrored because the web bundle has no runtime dependency on
 * the shared package (see dto.ts). "Load older" grows the ONE read up to this
 * cap rather than appending offset pages, so every row on screen still comes
 * from a single response with a single age; past the cap, a narrower filter is
 * the way to reach the other sessions.
 */
export const SESSION_LIST_MAX = 200;

/** Rows to request after `pages` presses of "Load older" (1 = first page). */
export function sessionListLimit(pages: number): number {
  return Math.min(pages * SESSION_LIST_LIMIT, SESSION_LIST_MAX);
}

/** UX-12: the applied list filter; an empty string means "not filtered". */
export interface SessionFilter {
  readonly search: string;
  readonly status: string;
  /** SES-1: the exact project slug. */
  readonly project: string;
  /** SES-1: first and last UTC day of the last activity, both inclusive. */
  readonly from: string;
  readonly to: string;
}

const NO_FILTER: SessionFilter = { search: '', status: '', project: '', from: '', to: '' };

/**
 * SES-1: the orders the list offers. `wording` finishes "the server orders
 * them by ..." for the orders whose head is not the newest session.
 */
const SESSION_SORTS: Readonly<
  Record<SessionSort, { readonly label: string; readonly wording: string }>
> = {
  recent: { label: 'Most recent activity', wording: 'most recent activity first' },
  waiting: {
    label: 'Waiting for your answer',
    wording: 'an open question to you first, then most recent activity',
  },
  tokens: { label: 'Most tokens', wording: 'tokens, most first' },
  agents: { label: 'Most agents', wording: 'agent count, most first' },
  duration: { label: 'Longest duration', wording: 'duration, longest first' },
};

/** The session statuses the filter offers, in the board's order. */
const FILTER_STATUSES = ['working', 'waiting', 'completed', 'error', 'unknown'] as const;

function isFiltered(filter: SessionFilter): boolean {
  return Object.values(filter).some((value) => value !== '');
}

/** "matching “abc” with status error in project x" - the filter as the reader set it. */
export function filterText(filter: SessionFilter): string {
  const parts: string[] = [];
  if (filter.search !== '') parts.push(`matching “${filter.search}”`);
  if (filter.status !== '') parts.push(`with status ${filter.status}`);
  if (filter.project !== '') parts.push(`in project ${filter.project}`);
  if (filter.from !== '' || filter.to !== '') {
    const from = filter.from === '' ? '' : ` from ${filter.from}`;
    const to = filter.to === '' ? '' : ` up to ${filter.to}`;
    parts.push(`last active${from}${to} (UTC)`);
  }
  return parts.join(' ');
}

function SessionFilterForm({
  applied,
  projects,
  onApply,
}: {
  readonly applied: SessionFilter;
  /** SES-1: the slugs of the rows on screen, offered as suggestions. */
  readonly projects: readonly string[];
  readonly onApply: (filter: SessionFilter) => void;
}) {
  const [search, setSearch] = useState(applied.search);
  const [status, setStatus] = useState(applied.status);
  const [project, setProject] = useState(applied.project);
  const [from, setFrom] = useState(applied.from);
  const [to, setTo] = useState(applied.to);
  const [error, setError] = useState<string | null>(null);
  return (
    <form
      className="session-filter"
      aria-label="filter sessions"
      onSubmit={(event) => {
        event.preventDefault();
        const refusal = customPeriodError(from, to);
        setError(refusal);
        if (refusal === null) {
          onApply({ search: search.trim(), status, project: project.trim(), from, to });
        }
      }}
    >
      <input
        type="search"
        aria-label="search sessions by title, id or project"
        placeholder="Title, session id or project"
        maxLength={256}
        value={search}
        onChange={(event) => setSearch(event.target.value)}
      />{' '}
      <select
        aria-label="filter sessions by status"
        value={status}
        onChange={(event) => setStatus(event.target.value)}
      >
        <option value="">Any status</option>
        {FILTER_STATUSES.map((value) => (
          <option key={value} value={value}>
            {value}
          </option>
        ))}
      </select>{' '}
      <input
        type="text"
        aria-label="filter sessions by project"
        placeholder="Exact project"
        list="session-filter-projects"
        maxLength={256}
        value={project}
        onChange={(event) => setProject(event.target.value)}
      />
      <datalist id="session-filter-projects">
        {projects.map((slug) => (
          <option key={slug} value={slug} />
        ))}
      </datalist>{' '}
      <label>
        Active from (UTC){' '}
        <input type="date" value={from} onChange={(event) => setFrom(event.target.value)} />
      </label>{' '}
      <label>
        to (UTC) <input type="date" value={to} onChange={(event) => setTo(event.target.value)} />
      </label>{' '}
      <button type="submit">Filter</button>
      {isFiltered(applied) && (
        <>
          {' '}
          <button
            type="button"
            onClick={() => {
              setSearch('');
              setStatus('');
              setProject('');
              setFrom('');
              setTo('');
              setError(null);
              onApply(NO_FILTER);
            }}
          >
            Clear filter
          </button>
        </>
      )}
      {error !== null && (
        <p role="alert" className="empty-state session-filter-error">
          {error}
        </p>
      )}
    </form>
  );
}

type ListState =
  | { readonly kind: 'loading' }
  | { readonly kind: 'error'; readonly message: string }
  | {
      readonly kind: 'ready';
      readonly sessions: readonly SessionSummaryDto[];
      readonly total: number;
      /** UX-12: the filter this read was taken under (not the one being typed). */
      readonly filter: SessionFilter;
      /** SES-1: the order this read was asked for. */
      readonly sort: SessionSort;
      /** UX-12: the row count this read asked for. */
      readonly limit: number;
      /**
       * When these rows were read from the server. Stamped with `readNowMs`
       * (the event clock) rather than the render clock, because a reading up to
       * CLOCK_INTERVAL_MS old would date the snapshot before it arrived - and
       * this number's whole job is to be compared against now.
       */
      readonly fetchedAtMs: number;
    };

type TreeState =
  | { readonly kind: 'idle' }
  | { readonly kind: 'loading' }
  | {
      readonly kind: 'error';
      readonly message: string;
      /** Set when the 409 named an ingest rejection (see session-rejection.ts). */
      readonly rejection?: SessionRejectionText;
    }
  | {
      readonly kind: 'ready';
      readonly tree: SessionTreeDto;
      readonly fetchedAtMs: number;
      /** UX-3: status frames applied to this read since it landed. */
      readonly livePatches: number;
    };

/**
 * UX-3: the tree after one `agent-status-changed` frame. Only the named node's
 * status moves - the frame carries no tokens or dollars, so those stay as read
 * and the caller counts the patch. The frame does not name its evidence either,
 * and the source, instant and ending of the read belong to the old status, so
 * they are cleared: the node says no source until the next read. `null` when the
 * frame names no node in this tree (an agent first seen after the read): there
 * is nothing to patch, and the caller re-reads instead of drawing a node it has
 * no row for.
 */
export function patchTreeStatus(
  tree: SessionTreeDto,
  agentId: string,
  status: AgentNodeDto['status'],
): SessionTreeDto | null {
  if (!tree.agents.some((agent) => agent.id === agentId)) return null;
  return {
    ...tree,
    agents: tree.agents.map((agent) =>
      agent.id === agentId
        ? { ...agent, status, statusSource: null, statusAt: null, endedAs: null }
        : agent,
    ),
  };
}

function frameSessionId(data: unknown): string | null {
  if (typeof data !== 'object' || data === null) return null;
  const sessionId = (data as Record<string, unknown>)['sessionId'];
  return typeof sessionId === 'string' ? sessionId : null;
}

/**
 * UX-6: the session list split under local-day headings, keyed by each row's
 * last activity - the order the server pages in - so every day is one
 * contiguous run. A row with no readable activity goes under `No recorded
 * activity` rather than being filed under a day it never named.
 */
export function groupSessionsByLocalDay(
  sessions: readonly SessionSummaryDto[],
  nowMs: number,
): { readonly label: string; readonly sessions: readonly SessionSummaryDto[] }[] {
  const groups: { label: string; sessions: SessionSummaryDto[] }[] = [];
  for (const session of sessions) {
    const at = session.lastActivityAt === null ? Number.NaN : Date.parse(session.lastActivityAt);
    const label = Number.isNaN(at) ? 'No recorded activity' : localDayLabel(at, nowMs);
    const last = groups.at(-1);
    if (last !== undefined && last.label === label) last.sessions.push(session);
    else groups.push({ label, sessions: [session] });
  }
  return groups;
}

function agentLabel(agent: AgentNodeDto): string {
  return agentTypeLabel(agent.subagentType, agent.type);
}

/**
 * How many characters of a description fit under one tree node: the layered
 * layout puts neighbours 130px apart and the label is drawn at 11px.
 */
export const NODE_LABEL_MAX_CHARS = 22;

/**
 * The line drawn under a tree node: the spawn's description when one was
 * recorded - it is what tells five `general-purpose` nodes apart - cut to the
 * slot's width, otherwise the type. The type and the whole description are
 * never lost to the cut: both are in the node's title and in the names list
 * under the tree.
 */
export function nodeLabel(agent: AgentNodeDto): string {
  const description = agentDescription(agent.description);
  return description === null
    ? agentLabel(agent)
    : truncateLabel(description, NODE_LABEL_MAX_CHARS);
}

/**
 * ST-2: the line under a working node's figures, `in Bash +1 · 4m`, held to the
 * slot's width by cutting the tool name and never the count or the time. The
 * whole name and the clock time are in the node's title and in the list under
 * the tree. ST-3: an open question reads `asks you · 4m`.
 */
export function nodeOpenCallLabel(call: OpenToolCallDto, nowMs: number): string {
  const elapsed = openCallElapsed(call.waitingOnUser ? call.waitingSince : call.calledAt, nowMs);
  const others = call.openCount - 1;
  const tail = `${others > 0 ? ` +${String(others)}` : ''}${elapsed === null ? '' : ` · ${elapsed}`}`;
  if (call.waitingOnUser) return `asks you${tail}`;
  const room = NODE_LABEL_MAX_CHARS - 'in '.length - tail.length;
  return `in ${truncateLabel(openCallTool(call.tool), room)}${tail}`;
}

/** Extra drawing height when a node of the last row may carry a third line. */
const OPEN_CALL_LINE_HEIGHT = 14;

/**
 * Every outcome cause the server can persist, mirroring
 * `AgentOutcomeCauseSchema` in @agenthropic/shared. Typed off the DTO field
 * instead of a hand-written union, so a cause renamed in the schema fails the
 * build here rather than quietly reaching a reader as `unrecognised`.
 */
type OutcomeCause = NonNullable<AgentNodeDto['outcomeCause']>;

const AGENT_OUTCOME_CAUSES: readonly OutcomeCause[] = [
  'concurrency_limit',
  'user_interrupt',
  'permission_failed',
  'dispatch_unavailable',
  'terminated_early',
  'unclassified',
];

/** Parenthetical naming a payload that carried no cause field at all. */
export const ABSENT_OUTCOME_CAUSE_REASON = 'no cause word sent';

/**
 * L5 (2026-09-09), WP-U13 / decision D4: "the cause as text on error rows in
 * the Live view and the session tree, no new view, no colour".
 *
 * The text one persisted outcome cause renders as - or `null`, meaning render
 * nothing at all.
 *
 * WHY THIS IS NOT FILTERED TO `status === 'error'`. A literal reading of D4
 * would show exactly ONE of the six causes, because `ERROR_CAUSES` in
 * `apps/server/src/ingest/normalize-session.ts` is the one-element set
 * `{ terminated_early }` on purpose: on the measured corpus 19 of 33 observed
 * outcomes are `concurrency_limit` (a spawn that was REFUSED - the agent never
 * ran) and 7 are `user_interrupt` (a person stopped it), and promoting those
 * would invent 33 failures where there are 2. "Error rows" names where these
 * outcomes come from - a parent-side `is_error` tool_result - not a filter that
 * throws five sixths of them away. So the cause is rendered for ANY agent that
 * carries one, whatever its status.
 *
 * The four answers, kept apart the way `status.ts` keeps its three words apart:
 *  - `null` -> nothing at all. NULL means no outcome was observed, which is
 *    explicitly NOT a claim that the agent succeeded (see the `outcomeCause`
 *    docblock in the shared graph schema), so it must never render as "ok", as
 *    "succeeded", or as a dash a reader could take for a zero.
 *  - a known cause -> the persisted token, VERBATIM. A friendlier paraphrase
 *    would have to decide whether a refused spawn is a failure; it is not, and
 *    the token says only what was recorded.
 *  - a string this build does not know -> `unrecognised (<raw>)`, reusing the
 *    word `status.ts` already owns for this condition. Shown with its raw
 *    value, never folded into a known cause and never dropped.
 *  - anything that is not a string -> the field did not arrive. `dto-guards.ts`
 *    deliberately does not narrow this enum at the boundary, so a server that
 *    stops sending it reaches this function with `undefined`; "no cause word
 *    was sent" is a different fact from "no outcome was observed", and the two
 *    must not be spelled the same way.
 *
 * AMENDED 2026-09-23 (lane-P). The third bullet said "shown with its raw
 * value", and that held for every raw value that has something to show. The
 * guards check containers and load-bearing numbers and deliberately NOT
 * strings, so `''` and `'  '` are causes this function receives - and they
 * rendered as `unrecognised ()` in a list titled "observed agent outcomes":
 * a row that exists solely to name a cause, naming none. The raw value is now
 * quoted through the shared `quoteRawValue`, which is exactly what `status.ts`
 * does with an unrecognised status word - one convention, not two.
 *
 * The fourth bullet's parenthetical stays UNQUOTED on purpose: it states a
 * condition this build wrote itself, and the quotes mean "these are the
 * server's own bytes".
 */
export function outcomeCauseText(cause: unknown): string | null {
  if (cause === null) return null;
  if (typeof cause !== 'string') {
    return `${UNRECOGNISED_STATUS_LABEL} (${ABSENT_OUTCOME_CAUSE_REASON})`;
  }
  return (AGENT_OUTCOME_CAUSES as readonly string[]).includes(cause)
    ? cause
    : `${UNRECOGNISED_STATUS_LABEL} (${quoteRawValue(cause)})`;
}

/** SVG tree of the persisted agents + edges; a pure render of the layout. */
/**
 * WEB-7 (2026-10-10): the persisted counts a tree payload carries, checked
 * against the rows served beside them. The picture is drawn from the rows and
 * the line under it quotes the counts, and nothing compared the two - the
 * session list and the global DAG both name such a split, this pane did not.
 * An unreadable count (`NaN` passes the guard's number check) is named as
 * unreadable; a readable one that the rows do not match is quoted beside them.
 * W-7 (2026-10-12): a negative is a count no read can produce and is named as
 * one, the way every other count on these pages names it, rather than quoted
 * as a measurement ("says -1 agents").
 */
export function treeCountDisagreement(tree: SessionTreeDto): string | null {
  const clauses: string[] = [];
  if (tree.agentCount !== tree.agents.length) {
    clauses.push(countClause(tree.agentCount, tree.agents.length, 'agent'));
  }
  if (tree.edgeCount !== tree.edges.length) {
    clauses.push(countClause(tree.edgeCount, tree.edges.length, 'edge'));
  }
  if (clauses.length === 0) return null;
  return `The persisted ${clauses.join(', and the persisted ')}, so the served counts and the served rows disagree - the picture above is drawn from the rows, the counts are quoted as served.`;
}

function countClause(persisted: number, served: number, noun: string): string {
  const servedText = `${String(served)} ${noun}${served === 1 ? ' was' : 's were'} served`;
  return isImpossibleCount(persisted)
    ? `${noun} count came back as ${impossibleCountText(persisted)}, while ${servedText}`
    : `${noun} count says ${String(persisted)} ${noun}${persisted === 1 ? '' : 's'} while ${servedText}`;
}

/**
 * UX-17: laid out once per tree. The panel re-renders on every clock tick to
 * age its snapshot label; a live patch rebuilds the tree object, and with it
 * the layout.
 */
const layoutOfTree = memoizeOnPayload((tree: SessionTreeDto) =>
  computeLayeredLayout(
    tree.agents,
    tree.edges.map((edge) => ({
      parentId: edge.parentAgentId,
      childId: edge.childAgentId,
      payload: edge,
    })),
  ),
);

function TreePanel({
  tree,
  fetchedAtMs,
  livePatches,
  nowMs,
  onRefresh,
}: {
  readonly tree: SessionTreeDto;
  readonly fetchedAtMs: number;
  readonly livePatches: number;
  readonly nowMs: number;
  readonly onRefresh: () => void;
}) {
  const layout = layoutOfTree(tree);
  const age = snapshotAge(fetchedAtMs, nowMs);
  const countDisagreement = treeCountDisagreement(tree);
  // Appended to each node's hover text only once the snapshot is aged. A node
  // read a second ago needs no qualifier, and a qualifier on every node in
  // every state is the kind of uniform caveat that stops being read.
  const asOf = age.aged ? ` - as recorded ${age.label}` : '';
  // SV-2 (2026-09-07): the SAME qualifier, in the prose that stands in for
  // those hidden titles. role="img" hides the SVG subtree, so a reader who
  // cannot hover gets the status mix from the summary alone - and until this
  // line existed that summary stated a two-minute-old tally in the present
  // tense while the hover text beside it was dated. The caveat was carried on
  // exactly the channel that assistive tech cannot reach.
  //
  // AMENDED 2026-09-08 (CS-4). That clause was a string built here and printed
  // after the summary, so the sentence `describeAgentGraph` returned was an
  // undated tally and this panel was the only reason the rendered paragraph
  // was not one. It is now an argument: same wording, same position in the
  // paragraph, but a caller can no longer produce the claim without the
  // qualification attached to it. Whether the read is old enough to date is
  // still decided here - that is a fact about this panel's clock, not about
  // the payload.
  //
  // role="img" hides the SVG subtree (its <title> elements included) from
  // assistive tech, so the same facts are published as prose next to it and
  // pointed at with aria-describedby.
  const summary = describeAgentGraph(tree.agents, tree.edges, {
    asOf: age.aged ? age.label : undefined,
  });
  const summaryId = `tree-chart-summary-${tree.sessionId}`;
  // DG-3 (2026-09-08): the summary was the whole accessible description of
  // this tree, and it says nothing about cycles - so a reader who cannot see
  // the notice below was told the status mix of a picture in which some agents
  // are not where the hierarchy would put them, but parked on a fallback
  // layer. For a view whose stated promise is the tree "exactly as PERSISTED",
  // a stand-in position that only sighted readers hear about is the picture
  // being quietly wrong for those nodes. `aria-describedby` takes a
  // space-separated id list, so the notice is added to the summary rather than
  // displacing it, and it is named first because it qualifies what the diagram
  // is before the summary counts what is in it. The id is referenced only
  // while the notice is rendered: an idref that resolves to nothing describes
  // nothing, and reads to an auditor as though the caveat had been given.
  const cycleNoticeId = `tree-cycle-notice-${tree.sessionId}`;
  // W-5 (2026-10-12): the count-disagreement notice (WEB-7) says the picture
  // is drawn from the rows and not from the counts - a statement about this
  // chart, which hides its subtree - and it was rendered with no id, so a
  // reader of the description never heard it. Same rule as DG-3: named only
  // while rendered, and in document order, which puts it before the cycle
  // notice.
  const countDisagreementId = `tree-count-disagreement-${tree.sessionId}`;
  const chartDescribedBy = [
    ...(countDisagreement === null ? [] : [countDisagreementId]),
    ...(layout.cyclicNodes > 0 ? [cycleNoticeId] : []),
    summaryId,
  ].join(' ');
  // L5 (2026-09-09): the observed outcomes as their own rows, one per agent
  // that has one. They are not drawn INSIDE the diagram: role="img" hides the
  // SVG subtree, so a cause that lived only in a node's <title> would be a fact
  // the picture knows and this reader is never told - the defect class this
  // file keeps fixing. The rows are read from `tree.agents` (the payload as
  // served) rather than from the layout, so an agent the layout could not place
  // still has its outcome said. The node titles carry the same text for a
  // reader who hovers.
  //
  // AMENDED 2026-09-09 (L5): `chartDescribedBy` above is no longer what the
  // chart is described by - `describedBy` is. Same rule as DG-3: the id is
  // named only while the block is rendered, because an idref that resolves to
  // nothing describes nothing and reads to an auditor as though the fact had
  // been given.
  const outcomes = tree.agents.flatMap((agent) => {
    const cause = outcomeCauseText(agent.outcomeCause);
    return cause === null ? [] : [{ agent, cause }];
  });
  const outcomesId = `tree-outcomes-${tree.sessionId}`;
  // The names and models as their own rows, for the reason the outcomes are:
  // role="img" hides the SVG subtree, so a description that lived only on a
  // node label or in its <title> would be a fact this reader is never told -
  // and the label is cut to the slot's width, so it is also the only place a
  // sighted reader sees the whole text without a hover. Read from
  // `tree.agents` as served; an agent with neither fact has no row, because
  // there is nothing to say about it that the summary does not already count.
  const named = tree.agents.flatMap((agent) => {
    const description = agentDescription(agent.description);
    const models = agentModelsText(agent.models);
    return description === null && models === null ? [] : [{ agent, description, models }];
  });
  const namesId = `tree-agent-names-${tree.sessionId}`;
  // ST-2: what each working agent is inside. The calls were read with the tree,
  // and a status frame may have moved a node since, so the node's status as it
  // stands now decides: an agent that is no longer working is not inside a tool.
  const callOf = new Map(tree.openCalls.map((call) => [call.agentId, call]));
  const inside = tree.agents.flatMap((agent) => {
    const call = agent.status === 'working' ? callOf.get(agent.id) : undefined;
    return call === undefined ? [] : [{ agent, call }];
  });
  const insideOf = new Map(inside.map(({ agent, call }) => [agent.id, call]));
  const insideId = `tree-open-calls-${tree.sessionId}`;
  const timed = tree.agents.flatMap((agent) => {
    const when = sessionWhenText(agent.firstSeenAt, agent.lastSeenAt, nowMs);
    return when === null ? [] : [{ agent, when }];
  });
  const sourced = agentsWithSource(tree.agents);
  const sourcesId = `tree-status-sources-${tree.sessionId}`;
  const whenOf = new Map(timed.map(({ agent, when }) => [agent.id, when]));
  const timesId = `tree-agent-times-${tree.sessionId}`;
  const sessionWhen = sessionWhenText(tree.startedAt, tree.lastActivityAt, nowMs);
  const height = layout.height + (inside.length > 0 ? OPEN_CALL_LINE_HEIGHT : 0);
  // Owner decisions 1 and 2: the honesty line is below the outcomes, so it is
  // named last, and - the DG-3 rule again - only while it is rendered.
  const hasHonesty = tree.partial !== null || tree.usageRecordsDropped !== 0;
  const honestyId = `tree-honesty-${tree.sessionId}`;
  // The blocks under the chart, in document order.
  const describedBy = [
    chartDescribedBy,
    ...(inside.length > 0 ? [insideId] : []),
    ...(sourced.length > 0 ? [sourcesId] : []),
    ...(named.length > 0 ? [namesId] : []),
    ...(timed.length > 0 ? [timesId] : []),
    ...(outcomes.length > 0 ? [outcomesId] : []),
    ...(hasHonesty ? [honestyId] : []),
  ].join(' ');
  const pictureCaveats =
    (countDisagreement === null ? 0 : 1) +
    (layout.droppedEdges > 0 ? 1 : 0) +
    (layout.cyclicNodes > 0 ? 1 : 0);
  return (
    <div>
      {/* The caveat escalates with the fact rather than sitting at one volume:
          quiet while the read is inside the app's own "just now" window (where
          it is a truism), promoted to the warning banner once it is outside
          (where it marks real drift the reader is about to act on). */}
      {/* R21 (UX-9): the aged headline stays in the banner; its full wording
          folds into a disclosure that keeps every word in the document. */}
      <div
        className={age.aged ? 'truncation-banner' : 'muted card-provenance'}
        data-testid="tree-provenance"
      >
        Tree read {age.label}
        {age.aged ? ' - remembered, not observed.' : '.'}{' '}
        <button type="button" onClick={onRefresh}>
          Refresh tree
        </button>
        {age.aged && (
          <CaveatDetails summary="what is remembered">
            Everything below is remembered, not observed: each agent status, token count and dollar
            figure, and how many agents there were. An agent still drawn as working may have
            finished or failed since.
          </CaveatDetails>
        )}
      </div>
      {livePatches > 0 && (
        <p className="muted card-provenance" data-testid="tree-live-patches">
          {livePatches} live status update{livePatches === 1 ? '' : 's'} applied since this read -
          node statuses are current, tokens and dollars are as read.
        </p>
      )}
      <p className="muted">
        {tree.agentCount} agent{tree.agentCount === 1 ? '' : 's'}, {tree.edgeCount} edge
        {tree.edgeCount === 1 ? '' : 's'} (persisted).
      </p>
      {sessionWhen !== null && (
        <p className="muted" data-testid="tree-when">
          Session {sessionWhen}
        </p>
      )}
      {/* R21 (UX-9): the notes about how the picture was drawn sit under one
          disclosure whose label counts them, so the tree is the first thing
          below the counts. Each note keeps its id: `aria-describedby` reaches
          into a closed <details> just the same. */}
      {pictureCaveats > 0 && (
        <CaveatDetails
          summary={caveatCountLabel(pictureCaveats, 'about this picture')}
          testId="tree-caveats"
        >
          {countDisagreement !== null && (
            <p className="muted" id={countDisagreementId} data-testid="tree-count-disagreement">
              {countDisagreement}
            </p>
          )}
          {layout.droppedEdges > 0 && (
            <p className="muted">
              {layout.droppedEdges} edge{layout.droppedEdges === 1 ? '' : 's'} reference agents
              outside this payload and are not drawn.
            </p>
          )}
          {/* DG-3 (2026-09-08): rendered under exactly the condition that puts
              `cycleNoticeId` into `aria-describedby`, so the reference and the
              element can never disagree. */}
          {layout.cyclicNodes > 0 && (
            <p className="muted" id={cycleNoticeId}>
              {fallbackLayerNotice(layout.cyclicNodes, layout.belowCycleNodes)}
            </p>
          )}
        </CaveatDetails>
      )}
      <div className="chart-scroll">
        <svg
          role="img"
          aria-label={`agent tree for session ${tree.sessionId}`}
          aria-describedby={describedBy}
          width={layout.width}
          height={height}
          viewBox={`0 0 ${String(layout.width)} ${String(height)}`}
        >
          {layout.edges.map((edge) => {
            const sourceProvenance = edgeProvenance(edge.payload.source);
            return (
              <line
                key={edge.payload.id}
                className={sourceProvenance.className}
                x1={edge.x1}
                y1={edge.y1}
                x2={edge.x2}
                y2={edge.y2}
              >
                <title>{sourceProvenance.title}</title>
              </line>
            );
          })}
          {layout.nodes.map((placed) => {
            const agent = placed.node;
            const { meta, text: statusText } = statusWithSource(agent, nowMs);
            const cause = outcomeCauseText(agent.outcomeCause);
            const call = insideOf.get(agent.id);
            const when = whenOf.get(agent.id);
            return (
              <g key={agent.id} className={meta.className} data-testid={`tree-node-${agent.id}`}>
                <title>
                  {`${agentLabel(agent)} ${shortId(agent.id)}${agentDescriptionTitlePart(agent.description)} - ${statusText}${call === undefined ? '' : `${call.waitingOnUser ? ', ' : ' '}${openCallText(call, nowMs)}`} - ${formatTokens(agent.totalTokens)} tokens, ${formatUsd(agent.costUsd)}${unpricedTitleSuffix(agent.unpricedTokens)}${agentModelsTitlePart(agent.models)}${when === undefined ? '' : ` - ${when}`}${cause === null ? '' : ` - outcome ${cause}`}${asOf}`}
                </title>
                <circle cx={placed.x} cy={placed.y} r={8} fill="currentColor" />
                <text className="node-symbol" x={placed.x} y={placed.y + 4} textAnchor="middle">
                  {meta.symbol}
                </text>
                <text className="node-label" x={placed.x} y={placed.y + 24} textAnchor="middle">
                  {nodeLabel(agent)}
                </text>
                {/* UX-5: the figures a reader came for, without a hover. */}
                <text className="node-figures" x={placed.x} y={placed.y + 38} textAnchor="middle">
                  {`${formatTokens(agent.totalTokens)} · ${formatUsd(agent.costUsd)}${agent.unpricedTokens > 0 ? '+' : ''}`}
                </text>
                {call !== undefined && (
                  <text
                    className="node-figures"
                    x={placed.x}
                    y={placed.y + 38 + OPEN_CALL_LINE_HEIGHT}
                    textAnchor="middle"
                    data-testid={`node-open-call-${agent.id}`}
                  >
                    {nodeOpenCallLabel(call, nowMs)}
                  </text>
                )}
              </g>
            );
          })}
        </svg>
      </div>
      <p className="chart-summary" id={summaryId}>
        {summary}
      </p>
      {inside.length > 0 && (
        <div id={insideId} data-testid="tree-open-calls">
          <p className="muted">
            Inside a tool now: working agents with a recorded call that has no recorded answer.
          </p>
          <ul className="muted" aria-label="open tool calls">
            {inside.map(({ agent, call }) => (
              <li key={agent.id} className={call.waitingOnUser ? 'waits-on-user' : undefined}>
                {agentLabel(agent)} {shortId(agent.id)} - {openCallText(call, nowMs)}
              </li>
            ))}
          </ul>
        </div>
      )}
      {sourced.length > 0 && (
        <StatusSourceList
          agents={sourced}
          nowMs={nowMs}
          id={sourcesId}
          testId="tree-status-sources"
        />
      )}
      {named.length > 0 && (
        <details className="caveat-details" data-testid="tree-agent-names">
          <summary>
            Names and models of {named.length} agent{named.length === 1 ? '' : 's'}
          </summary>
          <div className="caveat-body" id={namesId}>
            <p className="muted">
              A name is the short description the spawner gave the agent, as recorded. A model is
              one the agent&apos;s own usage records name - what ran, not what a spawn asked for.
            </p>
            <ul className="muted" aria-label="agent names and models">
              {named.map(({ agent, description, models }) => (
                <li key={agent.id}>
                  {agentLabel(agent)} {shortId(agent.id)}
                  {description === null ? '' : ` - ${description}`}
                  {models === null ? '' : ` - ran on ${models}`}
                </li>
              ))}
            </ul>
          </div>
        </details>
      )}
      {timed.length > 0 && (
        <details className="caveat-details" data-testid="tree-agent-times">
          <summary>
            Start, end and duration of {timed.length} agent{timed.length === 1 ? '' : 's'}
          </summary>
          <div className="caveat-body" id={timesId}>
            <p className="muted">
              Local time of the first and the last record that names the agent. For an agent still
              working, the last one is not an end.
            </p>
            <ul className="muted" aria-label="agent start, end and duration">
              {timed.map(({ agent, when }) => (
                <li key={agent.id}>
                  {agentLabel(agent)} {shortId(agent.id)} - {when}
                </li>
              ))}
            </ul>
          </div>
        </details>
      )}
      {outcomes.length > 0 && (
        <div id={outcomesId} data-testid="tree-outcomes">
          <p className="muted">
            Observed outcomes, verbatim as recorded from the parent-side result that answered each
            spawn. A cause is not by itself a failure: concurrency_limit means the spawn was refused
            and the agent never ran, and user_interrupt means a person stopped it. An agent absent
            from this list had no outcome recorded - which is not a claim that it succeeded.
          </p>
          <ul className="muted" aria-label="observed agent outcomes">
            {outcomes.map(({ agent, cause }) => (
              <li key={agent.id}>
                {agentLabel(agent)} {shortId(agent.id)} - {cause}
              </li>
            ))}
          </ul>
        </div>
      )}
      <p className="legend-inline muted" aria-label="edge provenance legend">
        {EDGE_PROVENANCE_LEGEND}
      </p>
      {/* Owner decisions 1 and 2: the tree's totals (agents and unattributed
          alike) are a lower bound when the main transcript was never read, and
          exclude usage records that had no dedupe key. See
          views/session-honesty.tsx. */}
      {hasHonesty && (
        <p className="muted" id={honestyId} data-testid="tree-honesty">
          <PartialBadge partial={tree.partial} lead="" />
          <DroppedUsageNote
            count={tree.usageRecordsDropped}
            lead={tree.partial === null ? '' : ' · '}
          />
        </p>
      )}
      <p className="unattributed" data-testid="unattributed">
        Unattributed to any agent: {formatTokens(tree.unattributed.totalTokens)} tokens ·{' '}
        {formatUsd(tree.unattributed.costUsd)}
        {/* A3 (2026-09-23): see views/unpriced.tsx. This line is the page's
            only statement about usage no agent claimed, so a withdrawn clause
            here says the unattributed dollars are the whole of it. */}
        <UnpricedNote tokens={tree.unattributed.unpricedTokens} lead=" · " />
      </p>
    </div>
  );
}

export function SessionsView({ token, sse, onAuthRejected, replayEpoch }: ViewProps) {
  const [list, setList] = useState<ListState>({ kind: 'loading' });
  // UX-1: the route owns the selection. Local state mirrors it so a click
  // selects at once, and follows it so back/forward and a pasted link select.
  const route = useRoute();
  const routedId = route.view === 'sessions' ? route.sessionId : null;
  const [selectedId, setSelectedId] = useState<string | null>(routedId);
  useEffect(() => {
    setSelectedId(routedId);
  }, [routedId]);
  const selectSession = (sessionId: string) => {
    setSelectedId(sessionId);
    window.location.hash = sessionHash(sessionId);
  };
  const [treeState, setTreeState] = useState<TreeState>({ kind: 'idle' });
  // Mirror of the latest tree so a stream handler patches the current read
  // even before React re-renders between two quick frames (LiveView's pattern).
  const treeRef = useRef<TreeState>(treeState);
  const applyTree = useCallback((next: TreeState) => {
    treeRef.current = next;
    setTreeState(next);
  }, []);
  // Cost analysis reprices transcripts off disk (WP-C4/C5), so like the cost
  // view it is opt-in per session, never fetched for every listed row.
  // UX-11 (2026-11-19): it is opt-in for the SELECTED session only. A separate
  // "analysed" id let two sessions be current at once - one in the tree, a
  // different one in the analysis below it. The request is remembered by id,
  // so selecting another session closes the analysis instead of carrying it
  // across to a session nobody asked to reprice.
  const [analysisRequestedFor, setAnalysisRequestedFor] = useState<string | null>(null);
  const analysisOpen = selectedId !== null && analysisRequestedFor === selectedId;
  // F-3: the two panes are read at different moments (the list on mount, the
  // tree on selection) and therefore age independently, so each owns its own
  // reload counter rather than sharing one that would re-read both.
  const [listReload, setListReload] = useState(0);
  const [treeReload, setTreeReload] = useState(0);
  // The shared app clock (see clock.ts): the age labels below must keep moving
  // while nothing else re-renders, which is exactly the condition - a view that
  // never refetches - under which this view went stale in silence.
  const nowMs = useNowMs();
  const refreshList = () => setListReload((value) => value + 1);
  // UX-12: "Load older" presses and the applied filter. A new filter starts
  // again from the first page - the old page count described other rows.
  const [listPages, setListPages] = useState(1);
  const [listFilter, setListFilter] = useState<SessionFilter>(NO_FILTER);
  const applyFilter = (next: SessionFilter) => {
    setListPages(1);
    setListFilter(next);
  };
  // SES-1: the order applies at once, apart from the filter form's draft. The
  // pages start again for the same reason they do under a new filter.
  const [listSort, setListSort] = useState<SessionSort>('recent');
  const applySort = (next: SessionSort) => {
    setListPages(1);
    setListSort(next);
  };
  const listLimit = sessionListLimit(listPages);
  const refreshTree = () => setTreeReload((value) => value + 1);

  useEffect(() => {
    const controller = new AbortController();
    const filter = listFilter;
    void fetchSessions(
      token,
      { limit: listLimit, ...filter, ...(listSort === 'recent' ? {} : { sort: listSort }) },
      controller.signal,
    ).then((result) => {
      if (controller.signal.aborted) return;
      if (result.kind === 'unauthorized') {
        onAuthRejected();
      } else if (result.kind === 'error') {
        setList({ kind: 'error', message: result.message });
      } else {
        setList({
          kind: 'ready',
          sessions: result.data.sessions,
          total: result.data.total,
          filter,
          sort: listSort,
          limit: listLimit,
          fetchedAtMs: readNowMs(),
        });
      }
    });
    return () => controller.abort();
    // `replayEpoch`: a list read during the startup replay is missing the
    // sessions not replayed yet, so it is re-read when the replay ends (see
    // ViewProps). The tree effect below deliberately does not follow it: a
    // session is ingested whole, so an open tree is not a partial read, and
    // re-reading it would blank the pane under the reader.
  }, [token, listReload, onAuthRejected, replayEpoch, listLimit, listFilter, listSort]);

  useEffect(() => {
    if (selectedId === null) {
      applyTree({ kind: 'idle' });
      return;
    }
    const controller = new AbortController();
    // UX-3: a re-read of the tree already on screen keeps it there until the
    // new one lands, so a live refresh never blanks the pane under the reader.
    const current = treeRef.current;
    if (current.kind !== 'ready' || current.tree.sessionId !== selectedId) {
      applyTree({ kind: 'loading' });
    }
    void fetchSessionTree(token, selectedId, controller.signal).then((result) => {
      if (controller.signal.aborted) return;
      if (result.kind === 'unauthorized') {
        onAuthRejected();
      } else if (result.kind === 'error') {
        applyTree({
          kind: 'error',
          message: result.message,
          rejection: sessionRejectionText(result),
        });
      } else {
        applyTree({
          kind: 'ready',
          tree: result.data,
          fetchedAtMs: readNowMs(),
          livePatches: 0,
        });
      }
    });
    return () => controller.abort();
  }, [token, selectedId, treeReload, onAuthRejected, applyTree]);

  // UX-3: the open tree follows the stream. Frames for other sessions are
  // ignored; a status frame this tree cannot place, and every ingest of the
  // selected session, re-read the tree rather than guess at it.
  useEffect(() => {
    if (selectedId === null) return undefined;
    // UX-15: ingests of the open session are coalesced like the live board's.
    const ingestRefetch = createCoalescer(() => setTreeReload((value) => value + 1));
    const unsubscribeIngest = sse.subscribe('session-ingested', (event) => {
      if (frameSessionId(event.data) === selectedId) ingestRefetch.request();
    });
    const unsubscribeStatus = sse.subscribe('agent-status-changed', (event) => {
      const data = event.data;
      if (!isAgentStatusChangedEvent(data)) {
        if (frameSessionId(data) === selectedId) setTreeReload((value) => value + 1);
        return;
      }
      if (data.sessionId !== selectedId) return;
      const current = treeRef.current;
      // A frame that lands while the tree is still loading is answered by that
      // read only if the read was taken after it - which nothing proves - so it
      // is re-read once more rather than dropped. An errored pane keeps its
      // own Retry: a frame is not evidence the error has cleared.
      if (current.kind === 'loading') {
        setTreeReload((value) => value + 1);
        return;
      }
      if (current.kind !== 'ready' || current.tree.sessionId !== selectedId) return;
      const patched = patchTreeStatus(current.tree, data.agentId, data.status);
      if (patched === null) {
        setTreeReload((value) => value + 1);
        return;
      }
      applyTree({ ...current, tree: patched, livePatches: current.livePatches + 1 });
    });
    return () => {
      ingestRefetch.cancel();
      unsubscribeIngest();
      unsubscribeStatus();
    };
  }, [sse, selectedId, applyTree]);

  if (list.kind === 'loading') {
    return (
      <section aria-label="session tree">
        <p className="muted">Loading sessions…</p>
      </section>
    );
  }
  if (list.kind === 'error') {
    return (
      <section aria-label="session tree">
        <p className="empty-state">
          <span className="status-error">✕</span> Could not load sessions: {list.message}
        </p>
        <button type="button" onClick={refreshList}>
          Retry
        </button>
      </section>
    );
  }

  const listAge = snapshotAge(list.fetchedAtMs, nowMs);
  // One line for the whole list: every row came out of the same response, so a
  // per-row copy of it would be uniform noise. The wording covers the EMPTY
  // list too - "no sessions yet" is itself a claim with an age, and it is
  // rendered in the branch below where there is nothing else to qualify.
  const listProvenance = (
    <div
      className={listAge.aged ? 'truncation-banner' : 'muted card-provenance'}
      data-testid="list-provenance"
    >
      Session list read {listAge.label}
      {listAge.aged ? ' - remembered, not observed.' : '.'}{' '}
      <button type="button" onClick={refreshList}>
        Refresh sessions
      </button>
      {listAge.aged && (
        <CaveatDetails summary="what is remembered">
          Everything from it is remembered, not observed: each row status, agent count and dollar
          figure, and whether a session exists at all.
        </CaveatDetails>
      )}
    </div>
  );

  const filterForm = (
    <SessionFilterForm
      applied={list.filter}
      projects={[...new Set(list.sessions.flatMap(({ projectSlug }) => projectSlug ?? []))].sort()}
      onApply={applyFilter}
    />
  );

  if (list.sessions.length === 0) {
    // UX-12: an empty FILTERED read says nothing about whether the corpus is
    // empty, so it must not borrow the "nothing ingested" wording.
    return (
      <section aria-label="session tree">
        {isFiltered(list.filter) ? (
          <>
            {filterForm}
            <p className="empty-state" data-testid="list-no-match">
              No sessions {filterText(list.filter)} as of this read.
            </p>
          </>
        ) : (
          <p className="empty-state">No sessions ingested yet - nothing to drill into.</p>
        )}
        {listProvenance}
      </section>
    );
  }

  const filteredNoun = isFiltered(list.filter) ? `sessions ${filterText(list.filter)}` : 'sessions';
  // UX-12: more rows exist past this read. "Load older" asks the next read for
  // a longer page until the server's cap; past it, only a narrower filter can
  // bring older sessions into a single read.
  const recentFirst = list.sort === 'recent';
  // SES-1: a day heading names one contiguous run only while the rows are in
  // activity order; under any other order the same day would head many runs.
  const groups = recentFirst
    ? groupSessionsByLocalDay(list.sessions, nowMs)
    : [{ label: null, sessions: list.sessions }];
  const moreExist = Number.isFinite(list.total) && list.total > list.sessions.length;

  return (
    <section aria-label="session tree">
      <div className="split">
        <div>
          <h2>Sessions</h2>
          {filterForm}
          <label className="session-sort">
            Order by{' '}
            <select
              value={listSort}
              onChange={(event) => applySort(event.target.value as SessionSort)}
            >
              {Object.entries(SESSION_SORTS).map(([key, { label }]) => (
                <option key={key} value={key}>
                  {label}
                </option>
              ))}
            </select>
          </label>
          {listProvenance}
          {/* SV-1 (2026-09-07): the denominator is not a bare count. The
              endpoint pages by most recent activity (unless SES-1's order says otherwise), so
              the rows NOT shown are the least recently active rather than an
              arbitrary remainder, and both figures were taken in the one read
              the line above dates. Saying only "1 of 80" let a reader who
              could not find a session conclude it was not ingested, when it
              was simply older than the page. LiveView already discloses this
              ordering for the same endpoint. */}
          {/* AMENDED 2026-09-23 (A2). The `&&` above had two failure modes,
              and both end with this paragraph absent - which on this pane is
              the statement that the rows are the whole list. A `total` that
              arrives non-finite (shape is all `dto-guards.ts` promises of it)
              fails `>`; so does a `total` SMALLER than the rows served, which
              a consistent server cannot produce - the same self-contradicting
              payload CV-5 names at the foot of the cost table. Neither is a
              complete list, and neither may be silent. */}
          {!Number.isFinite(list.total) ? (
            <p className="muted" data-testid="list-truncation-unknown">
              The session count served with this list came back unreadable, so whether these rows
              are the whole corpus or {recentFirst ? 'its newest slice' : 'the top of that order'}{' '}
              is unknown.
            </p>
          ) : list.total > list.sessions.length ? (
            <p className="muted" data-testid="list-truncation">
              Showing {list.sessions.length} of {list.total} {filteredNoun} - the server pages by{' '}
              {SESSION_SORTS[list.sort].wording}, so this is{' '}
              {recentFirst
                ? 'the newest slice as of that read: the rest are older'
                : 'the top of that order as of that read: the rest rank below it'}
              , and a session started since is in neither figure.
            </p>
          ) : list.total < list.sessions.length ? (
            <p className="muted" data-testid="list-count-disagreement">
              These {list.sessions.length} rows outnumber the {list.total} sessions the same read
              counts, so the served rows and the served count disagree - neither figure describes
              this list on its own.
            </p>
          ) : null}
          <ul className="session-list" aria-label="session list">
            {groups.flatMap((group) => [
              group.label !== null && (
                <li key={`day-${group.label}`} className="session-day" data-testid="session-day">
                  {group.label}
                </li>
              ),
              ...group.sessions.map((session) => {
                const when = sessionWhenText(session.startedAt, session.lastActivityAt, nowMs);
                return (
                  <li key={session.id} className="session-item">
                    <button
                      type="button"
                      className={
                        session.id === selectedId ? 'session-row session-active' : 'session-row'
                      }
                      aria-pressed={session.id === selectedId}
                      onClick={() => selectSession(session.id)}
                    >
                      <SessionName id={session.id} title={session.title} />{' '}
                      <span className={session.projectSlug === null ? 'muted' : undefined}>
                        {projectLabel(session.projectSlug)}
                      </span>{' '}
                      <StatusChip served={session} nowMs={nowMs} />{' '}
                      <span className="muted">
                        {session.agentCount} agent{session.agentCount === 1 ? '' : 's'} ·{' '}
                        {formatUsd(session.totalCostUsd)}
                        {/* SES-1: the row carries the figure it is ranked by. */}
                        {list.sort === 'tokens' && ` · ${formatTokens(session.totalTokens)} tokens`}
                      </span>
                      {/* A3 (2026-09-23): see views/unpriced.tsx. */}
                      <UnpricedNote tokens={session.unpricedTokens} lead=" · " />
                      {/* Owner decisions 1 and 2: see views/session-honesty.tsx. */}
                      <PartialBadge partial={session.partial} lead=" · " />
                      <DroppedUsageNote count={session.usageRecordsDropped} lead=" · " />
                      {when !== null && (
                        <span
                          className="muted session-when"
                          data-testid={`session-when-${session.id}`}
                        >
                          {' · '}
                          {when}
                        </span>
                      )}
                    </button>
                  </li>
                );
              }),
            ])}
          </ul>
          {moreExist &&
            (list.limit < SESSION_LIST_MAX ? (
              <button
                type="button"
                className="load-older"
                onClick={() => setListPages((value) => value + 1)}
              >
                {recentFirst ? 'Load older sessions' : 'Load more sessions'}
              </button>
            ) : (
              <p className="muted" data-testid="list-cap">
                {SESSION_LIST_MAX} rows is the most one read serves. Search by id or project, or
                filter by status or day, to reach {recentFirst ? 'older' : 'the other'} sessions.
              </p>
            ))}
        </div>
        <div>
          <h2>Agent tree</h2>
          {treeState.kind === 'idle' && (
            <p className="empty-state">Select a session to see its persisted agent tree.</p>
          )}
          {treeState.kind === 'loading' && <p className="muted">Loading tree…</p>}
          {treeState.kind === 'error' && (
            <>
              <p className="empty-state">
                <span className="status-error">✕</span>{' '}
                {treeState.rejection === undefined
                  ? `Could not load tree: ${treeState.message}`
                  : treeState.rejection.text}
              </p>
              {treeState.rejection?.retryable !== false && (
                <button type="button" onClick={refreshTree}>
                  Retry
                </button>
              )}
            </>
          )}
          {treeState.kind === 'ready' && (
            <TreePanel
              tree={treeState.tree}
              fetchedAtMs={treeState.fetchedAtMs}
              livePatches={treeState.livePatches}
              nowMs={nowMs}
              onRefresh={refreshTree}
            />
          )}
          {selectedId !== null && (
            <SessionModelsPanel
              key={`models-${selectedId}`}
              token={token}
              sessionId={selectedId}
              nowMs={nowMs}
              onAuthRejected={onAuthRejected}
            />
          )}
          {selectedId !== null && (
            <SessionToolsPanel
              key={selectedId}
              token={token}
              sessionId={selectedId}
              nowMs={nowMs}
              onAuthRejected={onAuthRejected}
            />
          )}
          {selectedId !== null && (
            <SessionEventsPanel
              key={`events-${selectedId}`}
              token={token}
              sessionId={selectedId}
              nowMs={nowMs}
              onAuthRejected={onAuthRejected}
            />
          )}
          {selectedId !== null && (
            <>
              <h2>Throughput</h2>
              <ThroughputPanel
                key={selectedId}
                token={token}
                sessionId={selectedId}
                onAuthRejected={onAuthRejected}
              />
            </>
          )}
          {selectedId !== null && (
            <>
              <h2>Cost analysis</h2>
              {analysisOpen ? (
                <SessionCostAnalysis
                  token={token}
                  sessionId={selectedId}
                  onAuthRejected={onAuthRejected}
                />
              ) : (
                <>
                  <p className="empty-state" data-testid="analysis-prompt">
                    Reprice session {shortId(selectedId)} across its compaction boundaries and
                    estimate what it would have cost without delegation. This reads its transcripts
                    from disk, so it runs only when asked.
                  </p>
                  <button type="button" onClick={() => setAnalysisRequestedFor(selectedId)}>
                    Analyse cost of session {shortId(selectedId)}
                  </button>
                </>
              )}
            </>
          )}
        </div>
      </div>
    </section>
  );
}
