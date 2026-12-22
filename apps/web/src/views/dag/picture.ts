/**
 * What the global DAG draws for one payload and one set of folds (2026-12-22).
 *
 * Pure. It puts the three layout modules together for this view and keeps the
 * bookkeeping a fold owes the reader: how many agents and edges are not drawn
 * because of it, and how many of the agents it hides are still running. That
 * last count is the reason folding is safe to offer at all - the question this
 * picture exists for is "which branch is still doing the work", and a fold
 * that could put a running agent out of sight without saying so would answer
 * it wrongly by omission.
 */
import type { AgentNodeDto, GlobalDagDto, OrchestrationEdgeDto } from '../../dto';
import { applyFold, buildFoldGraph, type FoldGraph } from '../layout/fold';
import { computeForestLayout } from '../layout/forest';
import type { LayeredLayout, LayoutEdge } from '../layout/layered';

/** The Live view's word, and its rule: still `working` or `waiting`. */
export function isRunning(agent: Pick<AgentNodeDto, 'status'>): boolean {
  return agent.status === 'working' || agent.status === 'waiting';
}

export interface FoldBadge {
  /** Agents this folded node keeps out of the picture. */
  readonly hidden: number;
  /** How many of those are recorded as running. */
  readonly running: number;
}

export interface DagPicture {
  readonly layout: LayeredLayout<AgentNodeDto, OrchestrationEdgeDto>;
  /** Agents in the payload that are not drawn because something above them is folded. */
  readonly hiddenAgents: number;
  /** How many of those are recorded as running. */
  readonly hiddenRunning: number;
  /**
   * Edges not drawn because an end of theirs is folded away. Edges that name
   * an agent outside the payload are NOT in this count: they were not drawn
   * before any fold either, and the layout reports them as `droppedEdges`.
   */
  readonly hiddenEdges: number;
  /** One entry per drawn, folded agent that hides something. */
  readonly badges: ReadonlyMap<string, FoldBadge>;
  /** The drawn agents that have something below them, in the order they were served. */
  readonly foldTargets: readonly AgentNodeDto[];
  /** How many agents of this payload are folded, drawn or not. */
  readonly foldedAgents: number;
}

/** The ids of the agents recorded as running, for "fold all but running". */
export function runningIds(dag: GlobalDagDto): ReadonlySet<string> {
  return new Set(dag.nodes.filter(isRunning).map((node) => node.id));
}

export function foldGraphOfDag(dag: GlobalDagDto): FoldGraph {
  return buildFoldGraph(
    dag.nodes.map((node) => node.id),
    dag.edges.map((edge) => ({ parentId: edge.parentAgentId, childId: edge.childAgentId })),
  );
}

export function buildDagPicture(
  dag: GlobalDagDto,
  graph: FoldGraph,
  folded: ReadonlySet<string>,
): DagPicture {
  const fold = applyFold(graph, folded);
  const inPayload = new Set(graph.ids);
  const drawn = (id: string): boolean => fold.visible.has(id);

  let hiddenEdges = 0;
  const edges: LayoutEdge<OrchestrationEdgeDto>[] = [];
  for (const edge of dag.edges) {
    const bothServed = inPayload.has(edge.parentAgentId) && inPayload.has(edge.childAgentId);
    if (bothServed && !(drawn(edge.parentAgentId) && drawn(edge.childAgentId))) {
      hiddenEdges += 1;
      continue;
    }
    edges.push({ parentId: edge.parentAgentId, childId: edge.childAgentId, payload: edge });
  }

  const running = runningIds(dag);
  const badges = new Map<string, FoldBadge>();
  for (const [id, hidden] of fold.hiddenBelow) {
    badges.set(id, {
      hidden: hidden.length,
      running: hidden.filter((other) => running.has(other)).length,
    });
  }
  const hiddenNodes = dag.nodes.filter((node) => !drawn(node.id));
  const foldable = new Set(graph.foldable);

  return {
    layout: computeForestLayout(
      dag.nodes.filter((node) => drawn(node.id)),
      edges,
    ),
    hiddenAgents: hiddenNodes.length,
    hiddenRunning: hiddenNodes.filter(isRunning).length,
    hiddenEdges,
    badges,
    foldTargets: dag.nodes.filter((node) => foldable.has(node.id) && drawn(node.id)),
    foldedAgents: graph.ids.filter((id) => folded.has(id)).length,
  };
}
