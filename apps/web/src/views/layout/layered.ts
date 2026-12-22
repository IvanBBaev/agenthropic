/**
 * Pure layered graph layout (WP-U7/U8) - deterministic, synchronous, no DOM.
 * Longest-path layering over the PERSISTED edges: the hierarchy is the data
 * fact served by the API, so this module only assigns coordinates - it never
 * invents or drops relationships. What it cannot place it reports honestly:
 * edges whose endpoints are missing from the payload are counted in
 * `droppedEdges` (and not drawn), and nodes trapped in a cycle are still
 * placed on a fallback layer and counted in `cyclicNodes` instead of hanging
 * the layout.
 *
 * AMENDED 2026-09-07 (CS-1). "What it cannot place it reports honestly" was
 * read as settling the disclosure. It settled only half of it: `droppedEdges`
 * is a number this module returns, and the views render it as sighted prose
 * beside the chart - but the prose text alternative that a screen reader is
 * pointed at (`chart-summary.ts`) counted the RAW edge list, so the reader who
 * met the graph as an image was told a census that included edges the geometry
 * never drew. The placeability test is now exported as `isPlaceableEdge` and
 * both halves of the picture ask it, so one rule decides what "drawn" means.
 */

export interface LayoutEdge<E> {
  readonly parentId: string;
  readonly childId: string;
  /** The domain edge, carried through untouched for the renderer. */
  readonly payload: E;
}

export interface PlacedNode<N> {
  readonly node: N;
  readonly x: number;
  readonly y: number;
  readonly depth: number;
}

export interface PlacedEdge<E> {
  readonly payload: E;
  readonly x1: number;
  readonly y1: number;
  readonly x2: number;
  readonly y2: number;
}

export interface LayeredLayout<N, E> {
  readonly nodes: readonly PlacedNode<N>[];
  readonly edges: readonly PlacedEdge<E>[];
  /** Edges referencing a node id absent from the payload - reported, not drawn. */
  readonly droppedEdges: number;
  /**
   * Nodes that truly sit in a cycle (a strongly connected component of two or
   * more nodes, or a node with an edge to itself). Placed on one fallback
   * layer below the rest.
   */
  readonly cyclicNodes: number;
  /**
   * Nodes that are NOT in any cycle but are reachable only through one, so the
   * longest-path pass cannot rank them either. They share the fallback layer
   * with the cycle members and are counted apart so no notice calls them cyclic.
   */
  readonly belowCycleNodes: number;
  readonly width: number;
  readonly height: number;
}

export interface LayeredOptions {
  readonly gapX?: number;
  readonly gapY?: number;
  readonly marginX?: number;
  readonly marginY?: number;
  /**
   * A layer holding more nodes than this continues on further rows of its own,
   * `rowGap` apart, and the layers below it move down to make room. Unset, a
   * layer is one row however wide - the layout every caller had before
   * 2026-12-22, unchanged. Depth still only ever grows downward: a wrapped
   * layer's last row is above the next layer's first.
   */
  readonly maxPerRow?: number;
  /** Distance between two rows of one wrapped layer. Read only with `maxPerRow`. */
  readonly rowGap?: number;
}

const DEFAULTS: Required<LayeredOptions> = {
  gapX: 130,
  gapY: 90,
  marginX: 70,
  marginY: 40,
  maxPerRow: Number.POSITIVE_INFINITY,
  rowGap: 48,
};

/**
 * The one placeability rule, exported so the chart's prose text alternative
 * counts undrawn edges by exactly the same test the geometry uses. An edge can
 * be drawn only when BOTH endpoints are in the node set being laid out;
 * anything else has no coordinates to connect and is not on screen.
 */
export function isPlaceableEdge(
  nodeIds: { readonly has: (id: string) => boolean },
  edge: { readonly parentId: string; readonly childId: string },
): boolean {
  return nodeIds.has(edge.parentId) && nodeIds.has(edge.childId);
}

/**
 * True cycle membership among the nodes Kahn's pass could not rank (KK1).
 * Tarjan's strongly connected components: a component of two or more nodes is
 * a cycle, and so is a single node with an edge to itself. Every other unranked
 * node is merely downstream of a cycle. Only unranked ids are passed in, and a
 * child of an unranked node is itself unranked, so the walk never leaves the set.
 */
function cycleMembers(
  ids: readonly string[],
  children: ReadonlyMap<string, readonly string[]>,
): Set<string> {
  const index = new Map<string, number>();
  const low = new Map<string, number>();
  const stack: string[] = [];
  const onStack = new Set<string>();
  const members = new Set<string>();
  let next = 0;

  const connect = (id: string): void => {
    index.set(id, next);
    low.set(id, next);
    next += 1;
    stack.push(id);
    onStack.add(id);
    const out = children.get(id) ?? [];
    for (const childId of out) {
      if (!index.has(childId)) {
        connect(childId);
        low.set(id, Math.min(low.get(id)!, low.get(childId)!));
      } else if (onStack.has(childId)) {
        low.set(id, Math.min(low.get(id)!, index.get(childId)!));
      }
    }
    if (low.get(id) !== index.get(id)) return;
    const component: string[] = [];
    let popped: string;
    do {
      popped = stack.pop()!;
      onStack.delete(popped);
      component.push(popped);
    } while (popped !== id);
    if (component.length > 1 || out.includes(id)) {
      for (const member of component) members.add(member);
    }
  };

  for (const id of ids) if (!index.has(id)) connect(id);
  return members;
}

/**
 * The fallback-layer notice both graph views render (KK1). The cycle count is
 * true cycle membership; nodes that only hang below a cycle share its layer
 * and are named as such rather than folded into the cycle count.
 */
export function fallbackLayerNotice(cyclicNodes: number, belowCycleNodes: number): string {
  const head = `${String(cyclicNodes)} agent${cyclicNodes === 1 ? '' : 's'} sit in a cycle and are placed on a fallback layer`;
  if (belowCycleNodes === 0) return `${head}.`;
  return `${head}; ${String(belowCycleNodes)} more agent${belowCycleNodes === 1 ? '' : 's'} below the cycle ${belowCycleNodes === 1 ? 'is' : 'are'} not in it but share${belowCycleNodes === 1 ? 's' : ''} that layer.`;
}

/**
 * Layer nodes by longest path from a root (Kahn order), then order each layer
 * by the mean x of already-placed parents (stable on ties by input order) so
 * children cluster under their parent. Coordinates are a fixed grid - the
 * result is identical for identical input.
 *
 * AMENDED 2026-12-22. A layer may now wrap (`maxPerRow`), because one row per
 * layer does not survive a real corpus: 230 subagents directly under one
 * parent are 230 nodes on one row, 29,900 px from the first to the last.
 * Wrapping is opt-in and the default output is byte for byte what it was.
 */
export function computeLayeredLayout<N extends { readonly id: string }, E>(
  nodes: readonly N[],
  edges: readonly LayoutEdge<E>[],
  options: LayeredOptions = {},
): LayeredLayout<N, E> {
  const { gapX, gapY, marginX, marginY, maxPerRow, rowGap } = { ...DEFAULTS, ...options };
  const perRow = Math.max(1, Math.floor(maxPerRow));
  if (nodes.length === 0) {
    return {
      nodes: [],
      edges: [],
      droppedEdges: edges.length,
      cyclicNodes: 0,
      belowCycleNodes: 0,
      width: 0,
      height: 0,
    };
  }

  const order = new Map<string, number>();
  nodes.forEach((node, index) => order.set(node.id, index));
  const validEdges = edges.filter((edge) => isPlaceableEdge(order, edge));
  const droppedEdges = edges.length - validEdges.length;

  const children = new Map<string, string[]>();
  const indegree = new Map<string, number>(nodes.map((node) => [node.id, 0]));
  for (const edge of validEdges) {
    (children.get(edge.parentId) ?? children.set(edge.parentId, []).get(edge.parentId)!).push(
      edge.childId,
    );
    indegree.set(edge.childId, indegree.get(edge.childId)! + 1);
  }

  // Kahn topological pass; depth = longest path from any root.
  const depth = new Map<string, number>();
  const queue: string[] = nodes.filter((node) => indegree.get(node.id) === 0).map((n) => n.id);
  for (const id of queue) depth.set(id, 0);
  const remaining = new Map(indegree);
  for (let head = 0; head < queue.length; head += 1) {
    const id = queue[head]!;
    for (const childId of children.get(id) ?? []) {
      depth.set(childId, Math.max(depth.get(childId) ?? 0, depth.get(id)! + 1));
      const left = remaining.get(childId)! - 1;
      remaining.set(childId, left);
      if (left === 0) queue.push(childId);
    }
  }

  // Nodes Kahn never reaches are cycle members AND everything reachable only
  // through a cycle; park all of them on one fallback layer, but count the
  // true cycle members apart (KK1) so the notice never calls a descendant of a
  // cycle "in a cycle".
  const processed = new Set(queue);
  const unranked = nodes.filter((node) => !processed.has(node.id));
  const cyclicIds = cycleMembers(
    unranked.map((node) => node.id),
    children,
  );
  const maxProcessedDepth = Math.max(0, ...[...processed].map((id) => depth.get(id)!));
  const fallbackDepth = processed.size > 0 && unranked.length > 0 ? maxProcessedDepth + 1 : 0;
  for (const node of unranked) depth.set(node.id, fallbackDepth);

  // Group into layers (input order within a layer as the initial order).
  const layers = new Map<number, N[]>();
  for (const node of nodes) {
    const d = depth.get(node.id)!;
    (layers.get(d) ?? layers.set(d, []).get(d)!).push(node);
  }

  // Parents-of map for the barycenter pass (only parents on shallower layers).
  const parents = new Map<string, string[]>();
  for (const edge of validEdges) {
    if (depth.get(edge.parentId)! < depth.get(edge.childId)!) {
      (parents.get(edge.childId) ?? parents.set(edge.childId, []).get(edge.childId)!).push(
        edge.parentId,
      );
    }
  }

  const position = new Map<string, { x: number; y: number }>();
  const sortedDepths = [...layers.keys()].sort((a, b) => a - b);
  let widestRow = 0;
  // Depths are consecutive from zero, so without wrapping `layerTop` is the
  // `marginY + d * gapY` this loop used to compute from the depth itself.
  let layerTop = marginY;
  let lastRowY = marginY;
  for (const d of sortedDepths) {
    const layer = layers.get(d)!;
    const keyed = layer.map((node) => {
      const parentXs = (parents.get(node.id) ?? [])
        .map((id) => position.get(id)?.x)
        .filter((x): x is number => x !== undefined);
      const barycenter =
        parentXs.length > 0
          ? parentXs.reduce((sum, x) => sum + x, 0) / parentXs.length
          : Number.POSITIVE_INFINITY;
      return { node, barycenter, tiebreak: order.get(node.id)! };
    });
    keyed.sort((a, b) => a.barycenter - b.barycenter || a.tiebreak - b.tiebreak);
    keyed.forEach((entry, index) => {
      position.set(entry.node.id, {
        x: marginX + (index % perRow) * gapX,
        y: layerTop + Math.floor(index / perRow) * rowGap,
      });
    });
    lastRowY = layerTop + Math.floor((layer.length - 1) / perRow) * rowGap;
    layerTop = lastRowY + gapY;
    widestRow = Math.max(widestRow, Math.min(layer.length, perRow));
  }

  const placedNodes: PlacedNode<N>[] = nodes.map((node) => {
    const { x, y } = position.get(node.id)!;
    return { node, x, y, depth: depth.get(node.id)! };
  });
  const placedEdges: PlacedEdge<E>[] = validEdges.map((edge) => {
    const from = position.get(edge.parentId)!;
    const to = position.get(edge.childId)!;
    return { payload: edge.payload, x1: from.x, y1: from.y, x2: to.x, y2: to.y };
  });

  return {
    nodes: placedNodes,
    edges: placedEdges,
    droppedEdges,
    cyclicNodes: cyclicIds.size,
    belowCycleNodes: unranked.length - cyclicIds.size,
    width: marginX * 2 + (widestRow - 1) * gapX,
    height: lastRowY + marginY,
  };
}
