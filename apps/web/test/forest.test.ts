/**
 * Forest layout (2026-12-22): the global DAG as one block per connected part,
 * packed in rows. The coordinates below are the layered module's defaults
 * written out - a lone node is a block 140 wide and 80 tall with the node at
 * (70, 40); a parent over one child is 140 by 170.
 */
import { describe, expect, it } from 'vitest';
import { computeForestLayout, FOREST_DEFAULTS } from '../src/views/layout/forest';
import {
  computeLayeredLayout,
  type LayeredLayout,
  type LayoutEdge,
} from '../src/views/layout/layered';

interface Node {
  readonly id: string;
}

function nodes(...ids: string[]): Node[] {
  return ids.map((id) => ({ id }));
}

function edge(parentId: string, childId: string): LayoutEdge<string> {
  return { parentId, childId, payload: `${parentId}->${childId}` };
}

function positionsOf(layout: LayeredLayout<Node, unknown>) {
  return layout.nodes.map((placed) => [placed.node.id, placed.x, placed.y]);
}

describe('computeForestLayout', () => {
  it('returns the empty layout for no nodes and counts every edge as dropped', () => {
    const layout = computeForestLayout<Node, string>([], [edge('a', 'b')]);

    expect(layout).toEqual({
      nodes: [],
      edges: [],
      droppedEdges: 1,
      cyclicNodes: 0,
      belowCycleNodes: 0,
      width: 0,
      height: 0,
    });
  });

  it('lays one connected part out exactly as the layered module does', () => {
    const graph = nodes('r', 'a', 'b', 'c');
    const edges = [edge('r', 'a'), edge('r', 'b'), edge('a', 'c'), edge('r', 'ghost')];

    expect(computeForestLayout(graph, edges)).toEqual(
      computeLayeredLayout(graph, edges, { maxPerRow: FOREST_DEFAULTS.maxPerRow }),
    );
  });

  it('sets unconnected parts side by side, each a block of its own', () => {
    const layout = computeForestLayout(nodes('a', 'b'), []);

    expect(positionsOf(layout)).toEqual([
      ['a', 70, 40],
      ['b', 210, 40],
    ]);
    expect(layout.width).toBe(280);
    expect(layout.height).toBe(80);
  });

  it('orders the parts by their first node and returns the nodes in the order served', () => {
    // `x` arrives between the two ends of a -> b. The part {a, b} is named by
    // `a`, so it comes first; `x` is the second part, set beside it.
    const layout = computeForestLayout(nodes('a', 'x', 'b'), [edge('a', 'b')]);

    expect(positionsOf(layout)).toEqual([
      ['a', 70, 40],
      ['x', 210, 40],
      ['b', 70, 130],
    ]);
    expect(layout.nodes.map((placed) => placed.depth)).toEqual([0, 0, 1]);
    expect(layout.width).toBe(280);
    expect(layout.height).toBe(170);
  });

  it('sets a part under the one before it while the row has the height for it', () => {
    // {a, b} is 170 tall. `x` opens a column beside it, `y` fits under `x`
    // (80 + 80 <= 170), `z` does not (240 > 170) and opens the next column.
    const layout = computeForestLayout(nodes('a', 'b', 'x', 'y', 'z'), [edge('a', 'b')]);

    expect(positionsOf(layout)).toEqual([
      ['a', 70, 40],
      ['b', 70, 130],
      ['x', 210, 40],
      ['y', 210, 120],
      ['z', 350, 40],
    ]);
    expect(layout.width).toBe(420);
    expect(layout.height).toBe(170);
  });

  it('widens a column for a wider part set under a narrower one', () => {
    // The chain {t, u, v} is 140 by 260 and gives the row its height. `x`
    // opens the second column, 140 wide. {p, q1, q2} - a parent over two
    // children - is 270 wide and 170 tall: 80 + 170 <= 260, so it goes under
    // `x` and the column becomes 270 wide. `w` needs 80 more (330 > 260) and
    // opens a third column, to the right of the widened one (140 + 270).
    const layout = computeForestLayout(nodes('t', 'u', 'v', 'x', 'p', 'q1', 'q2', 'w'), [
      edge('t', 'u'),
      edge('u', 'v'),
      edge('p', 'q1'),
      edge('p', 'q2'),
    ]);

    expect(positionsOf(layout)).toEqual([
      ['t', 70, 40],
      ['u', 70, 130],
      ['v', 70, 220],
      ['x', 210, 40],
      ['p', 210, 120],
      ['q1', 210, 210],
      ['q2', 340, 210],
      ['w', 480, 40],
    ]);
    expect(layout.width).toBe(550);
    expect(layout.height).toBe(260);
  });

  it('breaks the row at the width the target shape asks for', () => {
    // Four lone nodes: 4 x 140 x 80 = 44,800 px2. With no floor the row width is
    // the square root of area x aspect.
    const four = nodes('a', 'b', 'c', 'd');

    // aspect 4 -> 423 px: three blocks fit (420), the fourth starts a row.
    const wide = computeForestLayout(four, [], { minRowWidth: 0, aspect: 4 });
    expect(positionsOf(wide)).toEqual([
      ['a', 70, 40],
      ['b', 210, 40],
      ['c', 350, 40],
      ['d', 70, 120],
    ]);
    expect(wide.width).toBe(420);
    expect(wide.height).toBe(160);

    // aspect 1 -> 211 px: one block per row.
    const square = computeForestLayout(four, [], { minRowWidth: 0, aspect: 1 });
    expect(positionsOf(square)).toEqual([
      ['a', 70, 40],
      ['b', 70, 120],
      ['c', 70, 200],
      ['d', 70, 280],
    ]);
    expect(square.width).toBe(140);
    expect(square.height).toBe(320);
  });

  it('keeps a small forest on one row: the floor on the row width', () => {
    // The same four nodes under the defaults: 1200 px is wider than all of them.
    const layout = computeForestLayout(nodes('a', 'b', 'c', 'd'), []);

    expect(layout.nodes.map((placed) => placed.y)).toEqual([40, 40, 40, 40]);
    expect(layout.width).toBe(560);
    expect(layout.height).toBe(80);
  });

  it('never makes a row narrower than its widest part', () => {
    // A root over three children is 400 wide. With no floor and a shape that
    // asks for almost no width, the row is still 400 - and the lone node that
    // follows cannot share it.
    const layout = computeForestLayout(
      nodes('r', 'c1', 'c2', 'c3', 'x'),
      [edge('r', 'c1'), edge('r', 'c2'), edge('r', 'c3')],
      { minRowWidth: 0, aspect: 0.0001 },
    );

    expect(layout.width).toBe(400);
    expect(positionsOf(layout).at(-1)).toEqual(['x', 70, 210]);
    expect(layout.height).toBe(250);
  });

  it('returns the edges in the order served, moved with their part', () => {
    const layout = computeForestLayout(nodes('a', 'b', 'x', 'y'), [
      edge('x', 'y'),
      edge('a', 'ghost'),
      edge('a', 'b'),
    ]);

    expect(layout.edges).toEqual([
      { payload: 'x->y', x1: 210, y1: 40, x2: 210, y2: 130 },
      { payload: 'a->b', x1: 70, y1: 40, x2: 70, y2: 130 },
    ]);
    // An edge naming a node that was not served is counted once, for the whole
    // forest, exactly as the layered module counts it.
    expect(layout.droppedEdges).toBe(1);
  });

  it('joins a part through edges that arrive in any order', () => {
    // c -> d, then b -> c, then a -> b: each edge joins two groups formed so
    // far, and the last one (a -> d) joins a group to itself.
    const layout = computeForestLayout(nodes('a', 'b', 'c', 'd', 'e'), [
      edge('c', 'd'),
      edge('b', 'c'),
      edge('a', 'b'),
      edge('a', 'd'),
    ]);

    // One chain a -> b -> c -> d in one block, and `e` beside it.
    expect(positionsOf(layout)).toEqual([
      ['a', 70, 40],
      ['b', 70, 130],
      ['c', 70, 220],
      ['d', 70, 310],
      ['e', 210, 40],
    ]);
    expect(layout.edges).toHaveLength(4);
  });

  it('adds up the cycle counts of every part', () => {
    const layout = computeForestLayout(nodes('a', 'b', 'c', 'd'), [
      edge('a', 'b'),
      edge('b', 'a'),
      edge('c', 'c'),
      edge('c', 'd'),
    ]);

    // a <-> b is a cycle of two; c points at itself; d only hangs below c.
    expect(layout.cyclicNodes).toBe(3);
    expect(layout.belowCycleNodes).toBe(1);
  });

  it('wraps a wide layer at ten by default, and at whatever it is told', () => {
    const children = Array.from({ length: 12 }, (_, index) => `c${String(index)}`);
    const graph = nodes('r', ...children);
    const edges = children.map((child) => edge('r', child));

    const byDefault = computeForestLayout(graph, edges);
    // Ten columns: 140 + 9 x 130. Two rows of children: 40 + 90 + 48 + 40.
    expect(byDefault.width).toBe(1310);
    expect(byDefault.height).toBe(218);

    const narrower = computeForestLayout(graph, edges, { maxPerRow: 4 });
    expect(narrower.width).toBe(530);
    expect(narrower.height).toBe(266);
  });

  it('places both of two nodes that share an id, leaving no hole in the answer', () => {
    // Agent ids are primary keys, so this is a payload that should not exist.
    // What matters is that the picture is still drawable: one entry per node.
    const layout = computeForestLayout(nodes('a', 'a', 'b'), [edge('a', 'b')]);

    expect(layout.nodes).toHaveLength(3);
    expect([...layout.nodes].every((placed) => placed !== undefined)).toBe(true);
    expect(layout.nodes.map((placed) => placed.node.id)).toEqual(['a', 'a', 'b']);
  });

  it('is deterministic', () => {
    const graph = nodes('a', 'b', 'c', 'd', 'e');
    const edges = [edge('a', 'c'), edge('d', 'e')];

    expect(computeForestLayout(graph, edges)).toEqual(computeForestLayout(graph, edges));
  });
});
