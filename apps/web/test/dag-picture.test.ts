/**
 * The global DAG's picture model (2026-12-22): what is drawn for one payload
 * and one set of folds, and the count of everything a fold leaves out.
 *
 *   main (done) -> kid (working) -> grandkid (waiting)
 *   other (done) -> leaf (done)
 *   loner (done)
 */
import { describe, expect, it } from 'vitest';
import { buildDagPicture, foldGraphOfDag, isRunning, runningIds } from '../src/views/dag/picture';
import { agentNode, globalDag, orchestrationEdge } from './fixtures';

function family() {
  return globalDag({
    nodes: [
      agentNode({ id: 'main', status: 'completed' }),
      agentNode({ id: 'kid', type: 'subagent', status: 'working' }),
      agentNode({ id: 'grandkid', type: 'subagent', status: 'waiting' }),
      agentNode({ id: 'other', status: 'completed' }),
      agentNode({ id: 'leaf', type: 'subagent', status: 'completed' }),
      agentNode({ id: 'loner', status: 'completed' }),
    ],
    edges: [
      orchestrationEdge({ id: 1, parentAgentId: 'main', childAgentId: 'kid' }),
      orchestrationEdge({ id: 2, parentAgentId: 'kid', childAgentId: 'grandkid' }),
      orchestrationEdge({ id: 3, parentAgentId: 'other', childAgentId: 'leaf' }),
    ],
  });
}

function pictureOf(dag: ReturnType<typeof family>, ...folded: string[]) {
  return buildDagPicture(dag, foldGraphOfDag(dag), new Set(folded));
}

const drawnIds = (picture: ReturnType<typeof pictureOf>): string[] =>
  picture.layout.nodes.map((placed) => placed.node.id);

describe('isRunning', () => {
  it('is the Live view rule: working or waiting, and nothing else', () => {
    expect(isRunning({ status: 'working' })).toBe(true);
    expect(isRunning({ status: 'waiting' })).toBe(true);
    expect(isRunning({ status: 'completed' })).toBe(false);
    expect(isRunning({ status: 'error' })).toBe(false);
    expect(isRunning({ status: 'unknown' })).toBe(false);
    expect(isRunning({ status: null })).toBe(false);
  });

  it('collects the running agents of a payload', () => {
    expect([...runningIds(family())].sort()).toEqual(['grandkid', 'kid']);
  });
});

describe('buildDagPicture', () => {
  it('draws the whole payload when nothing is folded', () => {
    const picture = pictureOf(family());

    expect(drawnIds(picture)).toEqual(['main', 'kid', 'grandkid', 'other', 'leaf', 'loner']);
    expect(picture.layout.edges).toHaveLength(3);
    expect(picture.hiddenAgents).toBe(0);
    expect(picture.hiddenRunning).toBe(0);
    expect(picture.hiddenEdges).toBe(0);
    expect(picture.badges.size).toBe(0);
    expect(picture.foldTargets.map((agent) => agent.id)).toEqual(['main', 'kid', 'other']);
    expect(picture.foldedAgents).toBe(0);
  });

  it('leaves out what is below a fold and counts all of it', () => {
    const picture = pictureOf(family(), 'main');

    expect(drawnIds(picture)).toEqual(['main', 'other', 'leaf', 'loner']);
    // kid and grandkid, both running; and the two edges that led to them.
    expect(picture.hiddenAgents).toBe(2);
    expect(picture.hiddenRunning).toBe(2);
    expect(picture.hiddenEdges).toBe(2);
    expect(picture.layout.edges.map((edge) => edge.payload.id)).toEqual([3]);
    expect([...picture.badges]).toEqual([['main', { hidden: 2, running: 2 }]]);
    // `kid` can be folded but is not drawn, so it is not offered.
    expect(picture.foldTargets.map((agent) => agent.id)).toEqual(['main', 'other']);
    expect(picture.foldedAgents).toBe(1);
  });

  it('counts the running agents under each fold apart', () => {
    const picture = pictureOf(family(), 'kid', 'other');

    expect(picture.hiddenAgents).toBe(2);
    expect(picture.hiddenRunning).toBe(1);
    expect(picture.badges.get('kid')).toEqual({ hidden: 1, running: 1 });
    expect(picture.badges.get('other')).toEqual({ hidden: 1, running: 0 });
    expect(picture.foldedAgents).toBe(2);
  });

  it('counts a fold that is itself folded away, and ignores an id the payload lacks', () => {
    const picture = pictureOf(family(), 'main', 'kid', 'gone');

    // `kid` is folded and hidden: it is a folded agent of this payload even
    // though there is no badge to show for it. `gone` is not in the payload.
    expect(picture.foldedAgents).toBe(2);
    expect([...picture.badges.keys()]).toEqual(['main']);
  });

  it('keeps an edge to an agent outside the payload a DROPPED edge, folded or not', () => {
    const dag = globalDag({
      nodes: [agentNode({ id: 'main' }), agentNode({ id: 'kid', type: 'subagent' })],
      edges: [
        orchestrationEdge({ id: 1, parentAgentId: 'main', childAgentId: 'kid' }),
        orchestrationEdge({ id: 2, parentAgentId: 'main', childAgentId: 'not-served' }),
        orchestrationEdge({ id: 3, parentAgentId: 'not-served', childAgentId: 'kid' }),
      ],
    });

    const open = buildDagPicture(dag, foldGraphOfDag(dag), new Set());
    expect(open.layout.droppedEdges).toBe(2);
    expect(open.hiddenEdges).toBe(0);

    // Folding hides one served edge. The two that name an agent the server
    // did not return were never in the picture; the fold must not relabel them.
    const folded = buildDagPicture(dag, foldGraphOfDag(dag), new Set(['main']));
    expect(folded.layout.droppedEdges).toBe(2);
    expect(folded.hiddenEdges).toBe(1);
    expect(folded.layout.edges).toHaveLength(0);
  });
});
