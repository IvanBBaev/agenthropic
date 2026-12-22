/**
 * Folding (2026-12-22): which nodes a set of folds leaves out of a picture,
 * and the count of every one of them. The graph most tests use:
 *
 *     r        s
 *    / \
 *   a   b
 *   |
 *   c
 */
import { describe, expect, it } from 'vitest';
import { applyFold, buildFoldGraph, foldAllExcept, type FoldEdge } from '../src/views/layout/fold';

function edge(parentId: string, childId: string): FoldEdge {
  return { parentId, childId };
}

const TREE_IDS = ['r', 'a', 'b', 'c', 's'];
const TREE_EDGES = [edge('r', 'a'), edge('r', 'b'), edge('a', 'c')];
const tree = () => buildFoldGraph(TREE_IDS, TREE_EDGES);

const sorted = (ids: Iterable<string>): string[] => [...ids].sort();

describe('buildFoldGraph', () => {
  it('starts every walk at the nodes nothing points at', () => {
    const graph = tree();

    expect(graph.ids).toEqual(TREE_IDS);
    expect(graph.anchors).toEqual(['r', 's']);
    expect(graph.foldable).toEqual(['r', 'a']);
    expect(graph.children.get('r')).toEqual(['a', 'b']);
    expect(graph.parents.get('c')).toEqual(['a']);
  });

  it('ignores an edge with an end that was not served', () => {
    const graph = buildFoldGraph(['a', 'b'], [edge('a', 'ghost'), edge('ghost', 'b')]);

    // Neither edge is in the picture, so `a` has nothing below it to fold and
    // `b` is still a node nothing (known) points at.
    expect(graph.foldable).toEqual([]);
    expect(graph.anchors).toEqual(['a', 'b']);
    expect(graph.children.size).toBe(0);
  });

  it('gives a ring of nodes its first node as an anchor', () => {
    // x -> y -> x: nothing is unpointed-at, so no walk would ever start here.
    const graph = buildFoldGraph(['x', 'y', 'z'], [edge('x', 'y'), edge('y', 'x'), edge('z', 'z')]);

    // `x` anchors its ring; `z` points only at itself and anchors itself.
    expect(graph.anchors).toEqual(['x', 'z']);
    // A node whose only child is itself has nothing below it.
    expect(graph.foldable).toEqual(['x', 'y']);
  });
});

describe('applyFold', () => {
  it('draws everything when nothing is folded', () => {
    const state = applyFold(tree(), new Set());

    expect(sorted(state.visible)).toEqual(['a', 'b', 'c', 'r', 's']);
    expect(state.hiddenCount).toBe(0);
    expect(state.hiddenBelow.size).toBe(0);
  });

  it('keeps a folded node and leaves out what is below it', () => {
    const state = applyFold(tree(), new Set(['a']));

    expect(sorted(state.visible)).toEqual(['a', 'b', 'r', 's']);
    expect(state.hiddenCount).toBe(1);
    expect([...state.hiddenBelow]).toEqual([['a', ['c']]]);
  });

  it('reports a fold only on the node that is drawn', () => {
    // `a` is folded too, but it is itself below the fold on `r`: it is not in
    // the picture, so there is nowhere to show what it hides.
    const state = applyFold(tree(), new Set(['r', 'a']));

    expect(sorted(state.visible)).toEqual(['r', 's']);
    expect(state.hiddenCount).toBe(3);
    expect([...state.hiddenBelow.keys()]).toEqual(['r']);
    expect(sorted(state.hiddenBelow.get('r')!)).toEqual(['a', 'b', 'c']);
  });

  it('ignores a folded id the graph does not hold, and a fold on a leaf', () => {
    const state = applyFold(tree(), new Set(['gone', 'c', 's']));

    expect(state.hiddenCount).toBe(0);
    expect(state.hiddenBelow.size).toBe(0);
  });

  it('keeps a node with two parents drawn while either parent is open', () => {
    const graph = buildFoldGraph(['p', 'q', 'c'], [edge('p', 'c'), edge('q', 'c')]);

    const one = applyFold(graph, new Set(['p']));
    expect(sorted(one.visible)).toEqual(['c', 'p', 'q']);
    expect(one.hiddenCount).toBe(0);
    // The fold on `p` is real and hides nothing: `c` is held open by `q`.
    expect(one.hiddenBelow.size).toBe(0);

    const both = applyFold(graph, new Set(['p', 'q']));
    expect(sorted(both.visible)).toEqual(['p', 'q']);
    // One node is hidden, and it is listed under both folds: the lists add up
    // to two, and `hiddenCount` is the figure that is exact.
    expect(both.hiddenCount).toBe(1);
    expect(both.hiddenBelow.get('p')).toEqual(['c']);
    expect(both.hiddenBelow.get('q')).toEqual(['c']);
  });

  it('lists nothing under a fold that hides nothing, beside one that does', () => {
    // `c` has two parents and `r` has a child of its own. Folding `p` hides
    // nothing (`q` holds `c` open); folding `r` hides `x`.
    const graph = buildFoldGraph(
      ['p', 'q', 'c', 'r', 'x'],
      [edge('p', 'c'), edge('q', 'c'), edge('r', 'x')],
    );

    const state = applyFold(graph, new Set(['p', 'r']));

    expect(state.hiddenCount).toBe(1);
    expect([...state.hiddenBelow]).toEqual([['r', ['x']]]);
  });

  it('never hides a folded node by its own fold, in a ring either', () => {
    const ring = buildFoldGraph(['x', 'y'], [edge('x', 'y'), edge('y', 'x')]);

    // Folding the anchor hides the rest of the ring.
    const anchorFolded = applyFold(ring, new Set(['x']));
    expect(sorted(anchorFolded.visible)).toEqual(['x']);
    expect(anchorFolded.hiddenBelow.get('x')).toEqual(['y']);

    // Folding the other node hides nothing: the only thing below it is the
    // anchor, and an anchor is always drawn.
    const otherFolded = applyFold(ring, new Set(['y']));
    expect(sorted(otherFolded.visible)).toEqual(['x', 'y']);
    expect(otherFolded.hiddenCount).toBe(0);
  });

  it('hides a ring that hangs below a fold', () => {
    const graph = buildFoldGraph(['r', 'x', 'y'], [edge('r', 'x'), edge('x', 'y'), edge('y', 'x')]);

    const state = applyFold(graph, new Set(['r']));

    expect(sorted(state.visible)).toEqual(['r']);
    expect(sorted(state.hiddenBelow.get('r')!)).toEqual(['x', 'y']);
  });

  it('does not count an id that occurs twice as a hidden node', () => {
    const graph = buildFoldGraph(['a', 'a', 'b'], [edge('a', 'b')]);

    expect(applyFold(graph, new Set()).hiddenCount).toBe(0);
    expect(applyFold(graph, new Set(['a'])).hiddenCount).toBe(1);
  });
});

describe('foldAllExcept', () => {
  it('folds everything that can be folded when nothing is kept', () => {
    const graph = tree();
    const folded = foldAllExcept(graph, () => false);

    expect(sorted(folded)).toEqual(['a', 'r']);
    // What is left drawn is the anchors, and one step of unfolding at a time.
    expect(sorted(applyFold(graph, folded).visible)).toEqual(['r', 's']);
  });

  it('leaves open everything that leads to a kept node', () => {
    const graph = tree();

    // `c` is kept: `a` and `r` are above it and stay open.
    expect(sorted(foldAllExcept(graph, (id) => id === 'c'))).toEqual([]);
    // `b` is kept: `r` stays open; `a` has nothing kept below it and folds.
    const forB = foldAllExcept(graph, (id) => id === 'b');
    expect(sorted(forB)).toEqual(['a']);
    expect(sorted(applyFold(graph, forB).visible)).toEqual(['a', 'b', 'r', 's']);
  });

  it('folds a kept node that has nothing kept below it, and still draws it', () => {
    const graph = tree();
    const folded = foldAllExcept(graph, (id) => id === 'a');

    expect(sorted(folded)).toEqual(['a']);
    expect(applyFold(graph, folded).visible.has('a')).toBe(true);
  });

  it('keeps nothing open for a kept node that has nothing above it', () => {
    const graph = tree();

    // `s` stands alone and `r` is a root: neither has a parent to hold open.
    expect(sorted(foldAllExcept(graph, (id) => id === 's'))).toEqual(['a', 'r']);
    expect(sorted(foldAllExcept(graph, (id) => id === 'r'))).toEqual(['a', 'r']);
  });

  it('follows a node with two parents up through both', () => {
    const graph = buildFoldGraph(
      ['p', 'q', 'm', 'c'],
      [edge('p', 'm'), edge('q', 'm'), edge('m', 'c')],
    );

    expect(sorted(foldAllExcept(graph, (id) => id === 'c'))).toEqual([]);
    expect(sorted(foldAllExcept(graph, (id) => id === 'm'))).toEqual(['m']);
  });
});
