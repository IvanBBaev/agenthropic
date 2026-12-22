/**
 * Folding a graph (2026-12-22) - pure, deterministic, no DOM.
 *
 * A folded node stays in the picture and stops leading anywhere: whatever can
 * only be reached through it is not drawn. This module decides which nodes
 * that is, and reports every one of them - a fold changes what is drawn, never
 * what is counted, and the views state the difference beside the picture.
 *
 * The rule, in one sentence: a node is drawn when some path reaches it from an
 * ANCHOR without passing through a folded node. An anchor is a node nothing
 * points at. A node with two parents is therefore held open by either of
 * them, and folding one parent hides it only if the other is hidden too.
 *
 * Cycles need one more sentence, because a ring of nodes has no node that
 * nothing points at. Every part of the graph no anchor reaches gets its first
 * node, in input order, as an anchor of its own. Anchors are chosen from the
 * graph alone, before any fold is looked at, so folding and unfolding can never
 * move them - and a folded node is never hidden by its own fold.
 */

export interface FoldEdge {
  readonly parentId: string;
  readonly childId: string;
}

export interface FoldGraph {
  /** Node ids in input order. */
  readonly ids: readonly string[];
  /** Children by parent, over the edges whose two ends are both in `ids`. */
  readonly children: ReadonlyMap<string, readonly string[]>;
  /** Parents by child, over the same edges. */
  readonly parents: ReadonlyMap<string, readonly string[]>;
  /** Where every walk starts. See the module header. */
  readonly anchors: readonly string[];
  /** Nodes with a child other than themselves, in input order. */
  readonly foldable: readonly string[];
}

export interface FoldState {
  /** The ids that are drawn. */
  readonly visible: ReadonlySet<string>;
  /** How many ids are not. */
  readonly hiddenCount: number;
  /**
   * For each drawn, folded node that hides something: the ids it hides, in no
   * particular order. A node below two folds is listed under both, so these
   * lists can add up to more than `hiddenCount`; `hiddenCount` is the exact
   * figure.
   */
  readonly hiddenBelow: ReadonlyMap<string, readonly string[]>;
}

function push(map: Map<string, string[]>, key: string, value: string): void {
  (map.get(key) ?? map.set(key, []).get(key)!).push(value);
}

/** Every id reachable from `start` (itself included), added to `reached`. */
function reach(
  start: string,
  next: ReadonlyMap<string, readonly string[]>,
  reached: Set<string>,
  stopAt: ReadonlySet<string> = new Set(),
): void {
  const stack = [start];
  while (stack.length > 0) {
    const id = stack.pop()!;
    if (reached.has(id)) continue;
    reached.add(id);
    if (stopAt.has(id)) continue;
    for (const nextId of next.get(id) ?? []) stack.push(nextId);
  }
}

export function buildFoldGraph(ids: readonly string[], edges: readonly FoldEdge[]): FoldGraph {
  const known = new Set(ids);
  const children = new Map<string, string[]>();
  const parents = new Map<string, string[]>();
  for (const edge of edges) {
    if (!known.has(edge.parentId) || !known.has(edge.childId)) continue;
    push(children, edge.parentId, edge.childId);
    push(parents, edge.childId, edge.parentId);
  }

  const anchors = ids.filter((id) => !parents.has(id));
  const reached = new Set<string>();
  for (const id of anchors) reach(id, children, reached);
  for (const id of ids) {
    if (reached.has(id)) continue;
    anchors.push(id);
    reach(id, children, reached);
  }

  const foldable = ids.filter((id) => (children.get(id) ?? []).some((child) => child !== id));
  return { ids, children, parents, anchors, foldable };
}

export function applyFold(graph: FoldGraph, folded: ReadonlySet<string>): FoldState {
  const visible = new Set<string>();
  for (const id of graph.anchors) reach(id, graph.children, visible, folded);

  // Counted entry by entry rather than as `ids.length - visible.size`: the two
  // differ when an id occurs twice, and a repeated id is not a hidden node.
  const hiddenCount = graph.ids.filter((id) => !visible.has(id)).length;
  const hiddenBelow = new Map<string, readonly string[]>();
  if (hiddenCount > 0) {
    // Each fold walks only what is below it, so on a forest of trees - where
    // no drawn fold sits below another - the whole loop visits a node once.
    for (const id of visible) {
      if (!folded.has(id)) continue;
      const below = new Set<string>();
      reach(id, graph.children, below);
      const hidden = [...below].filter((other) => !visible.has(other));
      if (hidden.length > 0) hiddenBelow.set(id, hidden);
    }
  }
  return { visible, hiddenCount, hiddenBelow };
}

/**
 * The fold that leaves open only what leads to a kept node: every foldable
 * node is folded unless something strictly below it satisfies `keep`. With a
 * `keep` that is never true this folds everything that can be folded, which
 * leaves the anchors drawn and one step of unfolding per click below them.
 *
 * A kept node is not itself protected from being folded - nothing below it
 * needs to stay open on its account - but it stays drawn, because everything
 * above it does.
 */
export function foldAllExcept(graph: FoldGraph, keep: (id: string) => boolean): Set<string> {
  const leadsToKept = new Set<string>();
  for (const id of graph.ids) {
    if (!keep(id)) continue;
    for (const parent of graph.parents.get(id) ?? []) reach(parent, graph.parents, leadsToKept);
  }
  return new Set(graph.foldable.filter((id) => !leadsToKept.has(id)));
}
