import { describe, expect, it } from 'vitest';
import { agentName, childrenOf, parentsOf } from '../src/views/agent/agent-model';
import { agentNode, orchestrationEdge, sessionTree } from './fixtures';

const root = { ...agentNode({ id: 'root' }), spawn: null };
const kid = {
  ...agentNode({ id: 'kid', type: 'subagent', parentAgentId: 'root' }),
  spawn: null,
};
const field = {
  ...agentNode({ id: 'field', type: 'subagent', parentAgentId: 'root' }),
  spawn: null,
};

describe('the relations of one agent', () => {
  it('joins the edges and the parent field, one row per relative', () => {
    const tree = sessionTree({
      agents: [root, kid, field],
      edges: [
        orchestrationEdge({ id: 1, parentAgentId: 'root', childAgentId: 'kid' }),
        orchestrationEdge({ id: 2, parentAgentId: 'root', childAgentId: 'kid' }),
        orchestrationEdge({ id: 3, parentAgentId: 'root', childAgentId: 'gone' }),
      ],
    });
    expect(childrenOf(tree, root)).toEqual([
      { id: 'kid', agent: kid, edges: ['observed (tool_use)'] },
      { id: 'gone', agent: null, edges: ['observed (tool_use)'] },
      { id: 'field', agent: field, edges: [] },
    ]);
    expect(parentsOf(tree, kid)).toEqual([
      { id: 'root', agent: root, edges: ['observed (tool_use)'] },
    ]);
    expect(parentsOf(tree, field)).toEqual([{ id: 'root', agent: root, edges: [] }]);
    expect(parentsOf(tree, root)).toEqual([]);
    expect(childrenOf(tree, kid)).toEqual([]);
  });

  it('names an agent by type, short id and description', () => {
    const named = agentNode({ id: 'abc', type: 'subagent', subagentType: 'Explore' });
    expect(agentName(named)).toBe('Explore abc');
    expect(agentName({ ...named, description: 'map the repo' })).toContain('map the repo');
  });
});
