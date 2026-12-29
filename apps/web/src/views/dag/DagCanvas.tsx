/**
 * The global DAG's picture and the controls that move around in it
 * (2026-12-22): zoom, pan and fold.
 *
 * ZOOM draws the SVG larger or smaller inside a box that scrolls. PAN is that
 * box scrolling - the browser's own, so scrollbars, a trackpad, touch and the
 * arrow keys work with no code here - plus dragging with the mouse, for a
 * mouse that has one wheel. FOLD keeps an agent in the picture and leaves out
 * what is below it.
 *
 * Two things this file is careful about.
 *
 * The SVG is `role="img"`, which hides its subtree from assistive technology;
 * that is why the view publishes a prose description beside it. Clicking an
 * agent to fold it is therefore a pointer shortcut and cannot be the only way:
 * the same toggle is offered as a list of real buttons under "Fold or unfold
 * one agent", and the three bulk actions are buttons too.
 *
 * An agent's label is the title of its session, or the short session id when
 * none is recorded, and links to that session. For the same `role="img"` reason
 * those links are pointer shortcuts, kept out of the tab order; the real ones
 * are under "Open a session of this read", which folding does not shorten.
 *
 * A fold never hides without saying so. The folded agent carries the count of
 * what it hides and how many of those are running, the note above the picture
 * states the totals, and the prose description repeats them (see
 * `chart-summary.ts`). Nothing here changes what the server returned or what
 * the banners count.
 */
import { useLayoutEffect, useRef, type KeyboardEvent, type MouseEvent } from 'react';
import type { GlobalDagDto } from '../../dto';
import {
  agentDescriptionTitlePart,
  agentModelsTitlePart,
  agentTypeLabel,
  formatTokens,
  formatUsd,
  replacedTitle,
  sessionName,
  shortId,
  truncateLabel,
  type SessionTitles,
} from '../../format';
import { agentHash, sessionHash } from '../../router';
import { BASIS_LABEL, basisOfKind } from '../cost/money-basis';
import { AgentOpenList } from '../agent/AgentOpenList';
import { agentNodeId, openAgent } from '../agent/open-agent';
import { SessionName } from '../SessionName';
import { foldAllExcept, type FoldGraph } from '../layout/fold';
import {
  fitWidthScale,
  MAX_SCALE,
  MIN_SCALE,
  scrollAfterZoom,
  wheelZoom,
  zoomLabel,
  zoomStep,
} from '../layout/viewport';
import { edgeProvenance, statusWithSource } from '../provenance';
import { agentsWithSource, StatusSourceList } from '../StatusSource';
import { unpricedTitleSuffix } from '../unpriced';
import { runningIds, type DagPicture, type FoldBadge } from './picture';

/** A press that moves less than this many pixels is a click, not a drag. */
const DRAG_THRESHOLD_PX = 4;

/** The longest title that fits between two neighbours in a row of the layout. */
const LABEL_CHARS = 20;

interface ZoomAnchor {
  readonly offsetX: number;
  readonly offsetY: number;
  readonly left: number;
  readonly top: number;
  readonly from: number;
}

interface Drag {
  readonly x: number;
  readonly y: number;
  readonly left: number;
  readonly top: number;
  moved: boolean;
}

function countOf(count: number, noun: string): string {
  return `${String(count)} ${noun}${count === 1 ? '' : 's'}`;
}

/** `+12` or `+12 (2 running)` - what a folded agent keeps out of the picture. */
function badgeText(badge: FoldBadge): string {
  return badge.running > 0
    ? `+${String(badge.hidden)} (${String(badge.running)} running)`
    : `+${String(badge.hidden)}`;
}

/** The fold clause of a node's hover text. Empty for an agent with nothing below it. */
function foldTitlePart(canFold: boolean, isFolded: boolean, badge: FoldBadge | undefined): string {
  if (!canFold) return '';
  if (!isFolded) return ' - click to fold what is below';
  if (badge === undefined) {
    return ' - folded, hiding nothing: what is below it is also below an open agent - click to unfold';
  }
  return ` - folded: ${countOf(badge.hidden, 'agent')} below not drawn${
    badge.running > 0 ? `, ${String(badge.running)} running` : ''
  } - click to unfold`;
}

type ServedSession = GlobalDagDto['sessions'][number];

/** A session the read says nothing about: no title, and no record of payment. */
const UNTITLED: Omit<ServedSession, 'id'> = {
  title: null,
  customTitle: null,
  credentialKind: 'not_recorded',
};

/** A session's name in a node tooltip, with the generated title it replaced. */
function sessionTitlePart(titles: SessionTitles): string {
  const name = sessionName(titles);
  if (name === null) return '';
  const replaced = replacedTitle(titles);
  return ` "${name}"${replaced === null ? '' : ` (generated title "${replaced}")`}`;
}

/**
 * The titles of every session of the read, null where none is recorded.
 * Built from the nodes, so a server older than `sessions` still gives a list.
 */
function sessionTitles(dag: GlobalDagDto): ReadonlyMap<string, ServedSession | null> {
  const titles = new Map<string, ServedSession | null>(
    dag.nodes.map((node) => [node.sessionId, null]),
  );
  const served: GlobalDagDto['sessions'] | undefined = dag.sessions;
  for (const session of served ?? []) titles.set(session.id, session);
  return titles;
}

export interface DagCanvasProps {
  readonly dag: GlobalDagDto;
  readonly graph: FoldGraph;
  readonly picture: DagPicture;
  readonly folded: ReadonlySet<string>;
  readonly onFoldedChange: (next: ReadonlySet<string>) => void;
  readonly scale: number;
  readonly onScaleChange: (next: number) => void;
  /** The `aria-describedby` of the picture - decided by the view, which owns the notices. */
  readonly describedBy: string;
  /** Appended to every node's hover text once the read is aged; empty before. */
  readonly asOf: string;
  /** The clock the day of a status source is worded against. */
  readonly nowMs: number;
}

export function DagCanvas({
  dag,
  graph,
  picture,
  folded,
  onFoldedChange,
  scale,
  onScaleChange,
  describedBy,
  asOf,
  nowMs,
}: DagCanvasProps) {
  const { layout } = picture;
  const boxRef = useRef<HTMLDivElement>(null);
  const anchor = useRef<ZoomAnchor | null>(null);
  const drag = useRef<Drag | null>(null);
  // Set by a drag that ends on the picture, and read by the click the browser
  // sends straight after it - which must not also fold the agent under the
  // pointer. Every press clears it first, so it can never outlive its drag.
  const swallowClick = useRef(false);

  /** Changes the scale, keeping the point `offset` pixels into the box where it is. */
  const zoomTo = (next: number, offsetX?: number, offsetY?: number): void => {
    if (next === scale) return;
    const box = boxRef.current!;
    anchor.current = {
      offsetX: offsetX ?? box.clientWidth / 2,
      offsetY: offsetY ?? box.clientHeight / 2,
      left: box.scrollLeft,
      top: box.scrollTop,
      from: scale,
    };
    onScaleChange(next);
  };

  // After the SVG has its new size and before the browser paints it: the box
  // can only be scrolled to a position that exists.
  useLayoutEffect(() => {
    const pending = anchor.current;
    if (pending === null) return;
    anchor.current = null;
    const box = boxRef.current!;
    box.scrollLeft = scrollAfterZoom(pending.left, pending.offsetX, pending.from, scale);
    box.scrollTop = scrollAfterZoom(pending.top, pending.offsetY, pending.from, scale);
  }, [scale]);

  // Ctrl or Cmd + wheel zooms (a trackpad pinch arrives as exactly that). A
  // bare wheel is left alone so it keeps scrolling the box and then the page.
  // Attached by hand because React registers `wheel` as a passive listener,
  // and a passive listener cannot stop the browser zooming the whole page.
  // A layout effect, so the listener is there as soon as the picture is, and a
  // fast second wheel event never works from the scale before the first.
  useLayoutEffect(() => {
    const box = boxRef.current!;
    const onWheel = (event: WheelEvent): void => {
      if (!event.ctrlKey && !event.metaKey) return;
      event.preventDefault();
      const rect = box.getBoundingClientRect();
      zoomTo(
        wheelZoom(scale, event.deltaY, event.deltaMode),
        event.clientX - rect.left,
        event.clientY - rect.top,
      );
    };
    box.addEventListener('wheel', onWheel, { passive: false });
    return () => box.removeEventListener('wheel', onWheel);
  });

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>): void => {
    // With a modifier these are the browser's own zoom keys.
    if (event.ctrlKey || event.metaKey || event.altKey) return;
    if (event.key === '+' || event.key === '=') zoomTo(zoomStep(scale, 1));
    else if (event.key === '-' || event.key === '_') zoomTo(zoomStep(scale, -1));
    else if (event.key === '0') zoomTo(1);
  };

  const onMouseDown = (event: MouseEvent<HTMLDivElement>): void => {
    swallowClick.current = false;
    if (event.button !== 0) return;
    const box = event.currentTarget;
    drag.current = {
      x: event.clientX,
      y: event.clientY,
      left: box.scrollLeft,
      top: box.scrollTop,
      moved: false,
    };
  };
  const onMouseMove = (event: MouseEvent<HTMLDivElement>): void => {
    const held = drag.current;
    if (held === null) return;
    const dx = event.clientX - held.x;
    const dy = event.clientY - held.y;
    if (!held.moved && Math.hypot(dx, dy) < DRAG_THRESHOLD_PX) return;
    held.moved = true;
    event.currentTarget.scrollLeft = held.left - dx;
    event.currentTarget.scrollTop = held.top - dy;
  };
  const onMouseUp = (): void => {
    swallowClick.current = drag.current?.moved === true;
    drag.current = null;
  };
  // Released outside the box: no click will arrive here to be swallowed.
  const onMouseLeave = (): void => {
    drag.current = null;
  };
  const onClickCapture = (event: MouseEvent<HTMLDivElement>): void => {
    if (!swallowClick.current) return;
    swallowClick.current = false;
    event.stopPropagation();
    // The drag may have ended on a session link.
    event.preventDefault();
  };

  const toggle = (id: string): void => {
    const next = new Set(folded);
    if (!next.delete(id)) next.add(id);
    onFoldedChange(next);
  };

  const canFold = new Set(picture.foldTargets.map((agent) => agent.id));
  const titles = sessionTitles(dag);
  const sourced = agentsWithSource(dag.nodes);
  const nothingToFold = graph.foldable.length === 0;

  return (
    <>
      <div className="chart-toolbar" role="group" aria-label="dag picture controls">
        <button
          type="button"
          aria-label="Zoom out"
          disabled={scale <= MIN_SCALE}
          onClick={() => zoomTo(zoomStep(scale, -1))}
        >
          −
        </button>
        <output className="muted" data-testid="dag-zoom-level" aria-label="zoom level">
          {zoomLabel(scale)}
        </output>
        <button
          type="button"
          aria-label="Zoom in"
          disabled={scale >= MAX_SCALE}
          onClick={() => zoomTo(zoomStep(scale, 1))}
        >
          +
        </button>
        <button type="button" disabled={scale === 1} onClick={() => zoomTo(1)}>
          Actual size
        </button>
        <button
          type="button"
          onClick={() => zoomTo(fitWidthScale(layout.width, boxRef.current!.clientWidth), 0, 0)}
        >
          Fit width
        </button>
        <span className="toolbar-gap" aria-hidden="true" />
        <button
          type="button"
          disabled={nothingToFold}
          onClick={() => onFoldedChange(foldAllExcept(graph, () => false))}
        >
          Fold all
        </button>
        <button
          type="button"
          disabled={nothingToFold}
          onClick={() => {
            const running = runningIds(dag);
            onFoldedChange(foldAllExcept(graph, (id) => running.has(id)));
          }}
        >
          Fold all but running
        </button>
        <button
          type="button"
          disabled={picture.foldedAgents === 0}
          onClick={() => onFoldedChange(new Set())}
        >
          Unfold all
        </button>
      </div>
      <p className="muted chart-help">
        Scroll or drag to pan; Ctrl + wheel or the buttons zoom. Click an agent to fold what is
        below it, the label under it to open its session, or the i beside it for its details. With
        the picture focused: + and - zoom, 0 is actual size, the arrow keys pan.
      </p>
      {picture.hiddenAgents > 0 && (
        <p
          className={picture.hiddenRunning > 0 ? 'truncation-banner' : 'muted chart-note'}
          data-testid="dag-fold-note"
        >
          {picture.hiddenAgents} of the {countOf(dag.nodes.length, 'agent')} in this read{' '}
          {picture.hiddenAgents === 1 ? 'is' : 'are'} folded away and not drawn, with{' '}
          {countOf(picture.hiddenEdges, 'edge')}.
          {picture.hiddenRunning > 0 &&
            ` ${String(picture.hiddenRunning)} folded ${picture.hiddenRunning === 1 ? 'agent is' : 'agents are'} recorded as running.`}
        </p>
      )}
      {picture.foldTargets.length > 0 && (
        <details className="caveat-details" data-testid="dag-fold-list">
          <summary>
            Fold or unfold one agent ({countOf(picture.foldTargets.length, 'drawn agent')} with
            something below)
          </summary>
          <ul className="fold-list">
            {picture.foldTargets.map((agent) => {
              const isFolded = folded.has(agent.id);
              const badge = picture.badges.get(agent.id);
              return (
                <li key={agent.id}>
                  <button
                    type="button"
                    className="link-button"
                    aria-expanded={!isFolded}
                    onClick={() => toggle(agent.id)}
                  >
                    {agentTypeLabel(agent.subagentType, agent.type)} {shortId(agent.id)} - session{' '}
                    {shortId(agent.sessionId)}
                  </button>
                  {isFolded && (
                    <span className="muted">
                      {' '}
                      folded{badge === undefined ? ', hiding nothing' : ` ${badgeText(badge)}`}
                    </span>
                  )}
                </li>
              );
            })}
          </ul>
        </details>
      )}
      {titles.size > 0 && (
        <details className="caveat-details" data-testid="dag-session-list">
          <summary>Open a session of this read ({countOf(titles.size, 'session')})</summary>
          <ul className="fold-list">
            {[...titles].map(([id, titled]) => (
              <li key={id}>
                <a href={sessionHash(id)} title="Open this session's agent tree">
                  <SessionName id={id} {...(titled ?? UNTITLED)} />
                </a>
              </li>
            ))}
          </ul>
        </details>
      )}
      <AgentOpenList view="dag" agents={dag.nodes} testId="dag-agent-open" />
      {sourced.length > 0 && (
        <StatusSourceList
          agents={sourced}
          nowMs={nowMs}
          id="dag-status-sources"
          testId="dag-status-source-list"
        />
      )}
      <div
        ref={boxRef}
        className="chart-scroll chart-zoom"
        role="group"
        aria-label="global dag viewport"
        tabIndex={0}
        onKeyDown={onKeyDown}
        onMouseDown={onMouseDown}
        onMouseMove={onMouseMove}
        onMouseUp={onMouseUp}
        onMouseLeave={onMouseLeave}
        onClickCapture={onClickCapture}
        // The browser would drag a link away instead of letting the box pan.
        onDragStart={(event) => event.preventDefault()}
      >
        <svg
          role="img"
          aria-label="global orchestration dag"
          aria-describedby={describedBy}
          width={Math.round(layout.width * scale)}
          height={Math.round(layout.height * scale)}
          viewBox={`0 0 ${String(layout.width)} ${String(layout.height)}`}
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
            const foldable = canFold.has(agent.id);
            const isFolded = foldable && folded.has(agent.id);
            const badge = picture.badges.get(agent.id);
            const titled = titles.get(agent.sessionId) ?? UNTITLED;
            const name = sessionName(titled);
            return (
              <g
                key={agent.id}
                // The class stays the status alone - it is what the ingest
                // recorded, and nothing about the picture is mixed into it.
                className={meta.className}
                data-testid={`dag-node-${agent.id}`}
                data-fold={isFolded ? 'folded' : foldable ? 'open' : undefined}
                onClick={foldable ? () => toggle(agent.id) : undefined}
              >
                <title>
                  {`${agentTypeLabel(agent.subagentType, agent.type)} ${shortId(agent.id)}${agentDescriptionTitlePart(agent.description)} - session ${shortId(agent.sessionId)}${sessionTitlePart(titled)} - ${statusText} - ${formatTokens(agent.totalTokens)} tokens, ${formatUsd(agent.costUsd)} (${BASIS_LABEL[basisOfKind(titled.credentialKind)]})${unpricedTitleSuffix(agent.unpricedTokens)}${agentModelsTitlePart(agent.models)}${asOf}${foldTitlePart(foldable, isFolded, badge)}`}
                </title>
                {foldable && <circle className="node-hit" cx={placed.x} cy={placed.y} r={14} />}
                {isFolded && (
                  <circle className="node-fold-ring" cx={placed.x} cy={placed.y} r={10.5} />
                )}
                <circle cx={placed.x} cy={placed.y} r={7} fill="currentColor" />
                <text className="node-symbol" x={placed.x} y={placed.y + 3.5} textAnchor="middle">
                  {meta.symbol}
                </text>
                <a
                  href={sessionHash(agent.sessionId)}
                  tabIndex={-1}
                  // Opening the session must not also fold the agent.
                  onClick={(event) => event.stopPropagation()}
                >
                  <text className="node-label" x={placed.x} y={placed.y + 22} textAnchor="middle">
                    {name === null ? shortId(agent.sessionId) : truncateLabel(name, LABEL_CHARS)}
                  </text>
                </a>
                {badge !== undefined && (
                  <text className="node-fold" x={placed.x + 14} y={placed.y + 4}>
                    {badgeText(badge)}
                  </text>
                )}
                {/* SES-4: a control of its own, because a click on the node
                    folds. The buttons in the list above are its keyboard way. */}
                <circle
                  id={agentNodeId(agent.id)}
                  className="node-details"
                  data-testid={`dag-details-${agent.id}`}
                  cx={placed.x - 19}
                  cy={placed.y - 8}
                  r={6}
                  tabIndex={-1}
                  onClick={(event) => {
                    event.stopPropagation();
                    openAgent(
                      event.currentTarget,
                      agentHash('dag', { sessionId: agent.sessionId, agentId: agent.id }),
                    );
                  }}
                />
                <text
                  className="node-details-mark"
                  x={placed.x - 19}
                  y={placed.y - 5}
                  textAnchor="middle"
                >
                  i
                </text>
              </g>
            );
          })}
        </svg>
      </div>
    </>
  );
}
