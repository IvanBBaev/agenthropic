/**
 * Forest layout for the global DAG (2026-12-22) - pure, deterministic, no DOM.
 *
 * WHY it exists. The global DAG was drawn by `computeLayeredLayout` alone, as
 * one layered picture: every session's root on the first row, every direct
 * subagent of every session on the second. Counted on the author's corpus
 * (file names only, 2026-12-22), the 1000 most recently modified transcript
 * files belong to 88 sessions; 912 of them are subagent files and one session
 * holds 231. A synthetic graph with those session sizes - one subagent in
 * eight put a level deeper, which is an assumption: depth was not counted -
 * came out 105,830 px wide and 260 px tall. No zoom level makes that readable:
 * fitted to a 1400 px screen, a node is a fifth of a pixel across. The same
 * graph laid out by this module is 4,600 by 4,740 px.
 *
 * WHAT it does instead. The graph is split into its connected parts - in
 * practice one per session, since an edge joins a parent and the child it
 * spawned - and each part is laid out on its own by the same layered module,
 * with wide layers wrapped (`maxPerRow`). The parts are then set side by side
 * in rows, in the order their first node arrived. The server returns agents
 * most recent first, so the picture reads like text: the session that was
 * active last is top left.
 *
 * WHAT it does not do. It decides no relationship and hides none. Layering,
 * the fallback layer for cycles and the placeability rule are the layered
 * module's, asked once per part; this module only moves whole parts. A graph
 * that is one connected part comes out exactly as `computeLayeredLayout`
 * (given the same options) lays it out.
 *
 * The parts are packed in arrival order, not by size: the reading order is a
 * fact about the data (recency), not about the packing. To keep that from
 * costing a screen of empty space beside every tall part, a part that fits
 * under the one before it - within the height its row already has - is set
 * there instead of beside it. A row is then read like newspaper columns: down
 * a column, then the next column to the right, then the next row.
 */
import {
  computeLayeredLayout,
  isPlaceableEdge,
  type LayeredLayout,
  type LayeredOptions,
  type LayoutEdge,
  type PlacedEdge,
  type PlacedNode,
} from './layered';

export interface ForestOptions extends LayeredOptions {
  /**
   * A row of parts is never asked to be narrower than this. It keeps a small
   * forest on one row, as it was drawn before, where the target shape below
   * would stack a handful of parts into a column.
   */
  readonly minRowWidth?: number;
  /** Width over height the packed picture aims for once it outgrows `minRowWidth`. */
  readonly aspect?: number;
}

/**
 * Presentation constants, not measurements of anything. `maxPerRow` 10 keeps
 * the widest part (10 nodes, 1,310 px) near one screen; 1.6 is a common screen
 * shape, so "fit width" shows most of a large forest at once.
 */
export const FOREST_DEFAULTS = { minRowWidth: 1200, aspect: 1.6, maxPerRow: 10 } as const;

export function computeForestLayout<N extends { readonly id: string }, E>(
  nodes: readonly N[],
  edges: readonly LayoutEdge<E>[],
  options: ForestOptions = {},
): LayeredLayout<N, E> {
  const { minRowWidth, aspect, ...layered } = { ...FOREST_DEFAULTS, ...options };
  if (nodes.length === 0) {
    return computeLayeredLayout(nodes, edges, layered);
  }

  const indexOf = new Map<string, number>();
  nodes.forEach((node, index) => indexOf.set(node.id, index));
  const placeable = edges.filter((edge) => isPlaceableEdge(indexOf, edge));

  // Connected parts by union-find over node indexes. Which member ends up
  // naming a part does not matter: the parts are collected below by walking
  // the nodes in input order, so they come out in the order their first node
  // arrived whatever the union did.
  const leader = nodes.map((_, index) => index);
  const find = (index: number): number => {
    let at = index;
    while (leader[at] !== at) {
      leader[at] = leader[leader[at]!]!;
      at = leader[at]!;
    }
    return at;
  };
  for (const edge of placeable) {
    const a = find(indexOf.get(edge.parentId)!);
    const b = find(indexOf.get(edge.childId)!);
    leader[Math.max(a, b)] = Math.min(a, b);
  }

  // A Map keeps insertion order, and this loop inserts a part when it meets
  // its first node: that is the reading order of the picture. Members are kept
  // as INDEXES, and placed back by index below: the layered module returns its
  // nodes in the order it was given them, so no lookup by id is needed and two
  // nodes that shared an id would still both be placed.
  const members = new Map<number, number[]>();
  nodes.forEach((_, index) => {
    const part = find(index);
    (members.get(part) ?? members.set(part, []).get(part)!).push(index);
  });
  // An edge travels as its position in `placeable`, so the drawn edges can be
  // returned in the order they were served.
  const edgesOf = new Map<number, LayoutEdge<number>[]>();
  placeable.forEach((edge, position) => {
    const part = find(indexOf.get(edge.parentId)!);
    (edgesOf.get(part) ?? edgesOf.set(part, []).get(part)!).push({
      parentId: edge.parentId,
      childId: edge.childId,
      payload: position,
    });
  });

  const parts = [...members].map(([part, indexes]) => ({
    indexes,
    block: computeLayeredLayout(
      indexes.map((index) => nodes[index]!),
      edgesOf.get(part) ?? [],
      layered,
    ),
  }));

  const area = parts.reduce((sum, { block }) => sum + block.width * block.height, 0);
  const rowWidth = parts.reduce(
    (widest, { block }) => Math.max(widest, block.width),
    Math.max(minRowWidth, Math.sqrt(area * aspect)),
  );

  const placedNodes = new Array<PlacedNode<N>>(nodes.length);
  const placedEdges = new Array<PlacedEdge<E>>(placeable.length);
  // The row being filled: its top, its height so far, and how far right it
  // reaches. The column being filled inside it: its left edge and its bottom.
  let rowTop = 0;
  let rowHeight = 0;
  let rowRight = 0;
  let columnLeft = 0;
  let columnBottom = 0;
  let width = 0;
  let cyclicNodes = 0;
  let belowCycleNodes = 0;
  for (const { indexes, block } of parts) {
    const fitsBelow =
      columnBottom + block.height <= rowTop + rowHeight && columnLeft + block.width <= rowWidth;
    if (!fitsBelow) {
      // `rowWidth` is at least the widest part, so a part that opens a row
      // always fits it and this never fires on an empty row.
      if (rowRight + block.width > rowWidth) {
        rowTop += rowHeight;
        rowHeight = 0;
        rowRight = 0;
      }
      columnLeft = rowRight;
      columnBottom = rowTop;
    }
    const x = columnLeft;
    const y = columnBottom;
    block.nodes.forEach((placed, position) => {
      placedNodes[indexes[position]!] = {
        node: placed.node,
        x: placed.x + x,
        y: placed.y + y,
        depth: placed.depth,
      };
    });
    for (const edge of block.edges) {
      placedEdges[edge.payload] = {
        payload: placeable[edge.payload]!.payload,
        x1: edge.x1 + x,
        y1: edge.y1 + y,
        x2: edge.x2 + x,
        y2: edge.y2 + y,
      };
    }
    cyclicNodes += block.cyclicNodes;
    belowCycleNodes += block.belowCycleNodes;
    columnBottom = y + block.height;
    rowRight = Math.max(rowRight, x + block.width);
    rowHeight = Math.max(rowHeight, columnBottom - rowTop);
    width = Math.max(width, rowRight);
  }

  return {
    nodes: placedNodes,
    edges: placedEdges,
    droppedEdges: edges.length - placeable.length,
    cyclicNodes,
    belowCycleNodes,
    width,
    height: rowTop + rowHeight,
  };
}
