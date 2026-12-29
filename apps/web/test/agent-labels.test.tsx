/**
 * Agent names and models (migration 32): the spawn's description and the
 * models an agent's own usage rows name, on the three surfaces that show an
 * agent - the session tree, the global DAG and the burners table.
 *
 * The rules pinned here are the session title's, applied to a node: a label is
 * printed only when it holds something a reader can see, the type and id every
 * agent has are never displaced out of reach, and a fact drawn inside an
 * `role="img"` chart is also said in prose beside it.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import {
  agentDescription,
  agentDescriptionTitlePart,
  agentModels,
  agentModelsText,
  agentModelsTitlePart,
  truncateLabel,
} from '../src/format';
import { DagView } from '../src/views/DagView';
import { NODE_LABEL_MAX_CHARS, nodeLabel, SessionsView } from '../src/views/SessionsView';
import { BurnersSection } from '../src/views/cost/BurnersPanel';
import { createSseClient, type SseClient } from '../src/sse';
import type { AgentNodeDto } from '../src/dto';
import {
  agentNode,
  agentSpawn,
  costAnalysis,
  globalDag,
  jsonResponse,
  sessionList,
  sessionSummary,
  sessionTree,
  topAgents,
  rowBudget,
  type SessionTreeOverrides,
} from './fixtures';
import { MockEventSource } from './mock-event-source';

const LONG = 'Map the ingest pipeline end to end';

/** A node as a server older than the two fields would send it. */
function legacyNode(overrides: Partial<AgentNodeDto> = {}): AgentNodeDto {
  const node: Record<string, unknown> = { ...agentNode(overrides) };
  delete node['description'];
  delete node['models'];
  return node as AgentNodeDto;
}

describe('agent label helpers', () => {
  it('agentDescription is the visible text or null', () => {
    expect(agentDescription('Plan the rollout')).toBe('Plan the rollout');
    expect(agentDescription(null)).toBeNull();
    expect(agentDescription(undefined)).toBeNull();
    expect(agentDescription('')).toBeNull();
    expect(agentDescription(' \n\t')).toBeNull();
    expect(agentDescription(7 as unknown as string)).toBeNull();
  });

  it('agentModels keeps the visible strings of an array, in the served order', () => {
    expect(agentModels(['claude-opus-5-5', 'claude-haiku-5-5'])).toEqual([
      'claude-opus-5-5',
      'claude-haiku-5-5',
    ]);
    expect(agentModels(['a', '', '  ', null, 3, 'b'])).toEqual(['a', 'b']);
    expect(agentModels([])).toEqual([]);
  });

  it('agentModels reads anything but an array as "no model named"', () => {
    for (const notAList of [undefined, null, 'claude-opus-5-5', 5, { 0: 'a' }]) {
      expect(agentModels(notAList), String(notAList)).toEqual([]);
    }
  });

  it('agentModelsText joins the names, and is null when there are none', () => {
    expect(agentModelsText(['a', 'b'])).toBe('a, b');
    expect(agentModelsText(['a'])).toBe('a');
    expect(agentModelsText([])).toBeNull();
    expect(agentModelsText(undefined)).toBeNull();
  });

  it('the title parts are led by the separator and absent when empty', () => {
    expect(agentDescriptionTitlePart('Plan the rollout')).toBe(' - Plan the rollout');
    expect(agentDescriptionTitlePart(null)).toBe('');
    expect(agentDescriptionTitlePart(' ')).toBe('');
    expect(agentModelsTitlePart(['a', 'b'])).toBe(' - ran on a, b');
    expect(agentModelsTitlePart([])).toBe('');
    expect(agentModelsTitlePart(undefined)).toBe('');
  });

  it('truncateLabel leaves a fitting label alone and marks a cut one', () => {
    expect(truncateLabel('short', 10)).toBe('short');
    expect(truncateLabel('exactly-10', 10)).toBe('exactly-10');
    const cut = truncateLabel('one two three four', 8);
    expect(cut).toBe('one two…');
    expect([...cut]).toHaveLength(8);
  });

  it('truncateLabel leaves no space before the ellipsis and counts code points', () => {
    // The seventh character is a space: it is dropped, not kept before the mark.
    expect(truncateLabel('abcdef ghij', 8)).toBe('abcdef…');
    const astral = '𝒜'.repeat(12);
    const cut = truncateLabel(astral, 5);
    expect(cut).toBe(`${'𝒜'.repeat(4)}…`);
    expect(truncateLabel('anything', 0)).toBe('…');
  });
});

describe('nodeLabel', () => {
  it('is the type when no description was recorded', () => {
    expect(nodeLabel(agentNode({ type: 'subagent', subagentType: 'Explore' }))).toBe('Explore');
    expect(nodeLabel(agentNode({ subagentType: 'Explore', description: '  ' }))).toBe('Explore');
    expect(nodeLabel(legacyNode({ subagentType: 'Explore' }))).toBe('Explore');
  });

  it('is the description, cut to the slot, when one was recorded', () => {
    expect(nodeLabel(agentNode({ subagentType: 'Explore', description: 'Plan the rollout' }))).toBe(
      'Plan the rollout',
    );
    const label = nodeLabel(agentNode({ subagentType: 'Explore', description: LONG }));
    expect([...label]).toHaveLength(NODE_LABEL_MAX_CHARS);
    expect(label.endsWith('…')).toBe(true);
    expect(LONG.startsWith(label.slice(0, -1))).toBe(true);
  });
});

const fetchMock = vi.fn();
let sse: SseClient;
const onAuthRejected = vi.fn();

beforeEach(() => {
  MockEventSource.reset();
  fetchMock.mockReset();
  onAuthRejected.mockReset();
  vi.stubGlobal('fetch', fetchMock);
  vi.stubGlobal('EventSource', MockEventSource);
  sse = createSseClient('secret-token');
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  window.location.hash = '';
});

describe('session tree - names and models', () => {
  async function renderTree(agents: NonNullable<SessionTreeOverrides['agents']>): Promise<Element> {
    fetchMock.mockImplementation((url: string) => {
      if (url.includes('/tree')) {
        return Promise.resolve(jsonResponse(200, sessionTree({ agents: [...agents], edges: [] })));
      }
      if (url.includes('cost-analysis')) {
        return Promise.resolve(jsonResponse(200, costAnalysis()));
      }
      return Promise.resolve(jsonResponse(200, sessionList([sessionSummary()])));
    });
    render(<SessionsView token="secret-token" sse={sse} onAuthRejected={onAuthRejected} />);
    await screen.findByRole('list', { name: 'session list' });
    fireEvent.click(screen.getByRole('button', { name: /agenthropic/ }));
    return screen.findByRole('img', { name: /agent tree for session/ });
  }

  const described = (svg: Element): { readonly ids: string[]; readonly text: string } => {
    const ids = (svg.getAttribute('aria-describedby') ?? '').split(' ').filter((id) => id !== '');
    return { ids, text: ids.map((id) => document.getElementById(id)?.textContent ?? '').join(' ') };
  };

  const AGENTS: readonly AgentNodeDto[] = [
    agentNode({ models: ['claude-opus-5-5'] }),
    agentNode({
      id: 'c0ffee01',
      type: 'subagent',
      subagentType: 'general-purpose',
      description: LONG,
      models: ['claude-haiku-5-5', 'claude-opus-5-5'],
    }),
    agentNode({ id: 'c0ffee02', type: 'subagent', subagentType: 'Explore' }),
    // Named, but with no usage of its own: a spawn that never produced a turn.
    agentNode({
      id: 'c0ffee05',
      type: 'subagent',
      subagentType: 'Plan',
      description: 'Plan the rollout',
    }),
  ];

  it('marks a fork, a worktree and a background run, and says each in words (DIM-3)', async () => {
    const sub = (id: string, spawn: Parameters<typeof agentSpawn>[0]) => ({
      ...agentNode({ id, type: 'subagent', subagentType: 'Plan' }),
      spawn: agentSpawn(spawn),
    });
    const svg = await renderTree([
      agentNode(),
      sub('c0ffee01', { isFork: true, worktreePath: '/synthetic/wt', ranBackground: true }),
      // Asked for the background and ran in the foreground: how it RAN decides.
      sub('c0ffee02', { askedBackground: true, ranBackground: false, worktreeBranch: 'wt' }),
      sub('c0ffee03', { worktreeRemoved: true }),
      // Asked for things and has none of them recorded: nothing to mark.
      sub('c0ffee04', { askedBackground: true, askedIsolation: 'worktree', askedModel: 'opus' }),
    ]);
    const mark = (id: string) => screen.queryByTestId(`node-spawn-${id}`)?.textContent ?? null;
    expect(['agent-main', 'c0ffee01', 'c0ffee02', 'c0ffee03', 'c0ffee04'].map(mark)).toEqual([
      null,
      'F W B',
      'W',
      'W',
      null,
    ]);
    const title = (id: string) =>
      screen.getByTestId(`tree-node-${id}`).querySelector('title')?.textContent;
    expect(title('c0ffee01')).toContain(' - fork, worktree, ran in the background - ');
    expect(title('c0ffee04')).not.toContain('worktree');
    const block = screen.getByTestId('tree-agent-spawns');
    expect(block.querySelector('summary')?.textContent).toBe(
      'F fork · W worktree · B ran in the background: 3 agents',
    );
    expect([...block.querySelectorAll('li')].map((row) => row.textContent)).toEqual([
      'Plan c0ffee01 - fork, worktree, ran in the background',
      'Plan c0ffee02 - worktree',
      'Plan c0ffee03 - worktree',
    ]);
    expect(described(svg).text).toContain('Plan c0ffee02 - worktree');
    // The path itself is for the drawer.
    expect(document.body.innerHTML).not.toContain('/synthetic/wt');
  });

  it('counts one marked agent in the singular, and adds no block when none is', async () => {
    await renderTree([{ ...agentNode(), spawn: agentSpawn({ isFork: true }) }]);
    expect(screen.getByTestId('tree-agent-spawns').textContent).toContain(': 1 agent');
    cleanup();
    const svg = await renderTree(AGENTS);
    expect(screen.queryByTestId('tree-agent-spawns')).toBeNull();
    expect(described(svg).ids.join(' ')).not.toContain('tree-agent-spawns');
  });

  it('draws the description under the node, cut to the slot, and the type when there is none', async () => {
    await renderTree(AGENTS);
    const label = (id: string): string =>
      screen.getByTestId(`tree-node-${id}`).querySelector('.node-label')?.textContent ?? '';
    expect(label('c0ffee01')).toBe(truncateLabel(LONG, NODE_LABEL_MAX_CHARS));
    expect(label('c0ffee02')).toBe('Explore');
    expect(label('agent-main')).toBe('main');
  });

  it('keeps the type, the whole description and the models in the node title', async () => {
    await renderTree(AGENTS);
    const title = (id: string): string =>
      screen.getByTestId(`tree-node-${id}`).querySelector('title')?.textContent ?? '';
    expect(title('c0ffee01')).toContain(`general-purpose c0ffee01 - ${LONG} - `);
    expect(title('c0ffee01')).toContain(' - ran on claude-haiku-5-5, claude-opus-5-5');
    expect(title('agent-main')).toContain(' - ran on claude-opus-5-5');
    expect(title('c0ffee02')).toContain('Explore c0ffee02 - ');
    expect(title('c0ffee02')).not.toContain('ran on');
  });

  it('says the names and models in prose, one row per agent that has either', async () => {
    const svg = await renderTree(AGENTS);
    const list = screen.getByRole('list', { name: 'agent names and models' });
    expect(Array.from(list.querySelectorAll('li')).map((row) => row.textContent)).toEqual([
      'main agent-main - ran on claude-opus-5-5',
      `general-purpose c0ffee01 - ${LONG} - ran on claude-haiku-5-5, claude-opus-5-5`,
      // A name with no model: the row says the one fact it has and no more.
      'Plan c0ffee05 - Plan the rollout',
    ]);
    expect(screen.getByTestId('tree-agent-names').querySelector('summary')?.textContent).toBe(
      'Names and models of 3 agents',
    );
    // role="img" hides the SVG subtree, so the chart points at the prose.
    const { ids, text } = described(svg);
    expect(ids.some((id) => id.startsWith('tree-agent-names-'))).toBe(true);
    expect(text).toContain(LONG);
    expect(text).toContain('what ran, not what a spawn asked for');
  });

  it('uses singular copy for one named agent', async () => {
    await renderTree([agentNode({ models: ['claude-opus-5-5'] })]);
    expect(screen.getByTestId('tree-agent-names').querySelector('summary')?.textContent).toBe(
      'Names and models of 1 agent',
    );
  });

  it('renders no names block, and no idref to one, when no agent has a name or a model', async () => {
    const svg = await renderTree([
      agentNode(),
      // A server older than the fields sends neither; that is "none", not a crash.
      legacyNode({ id: 'c0ffee03', type: 'subagent', subagentType: 'Plan' }),
    ]);
    expect(screen.queryByTestId('tree-agent-names')).toBeNull();
    expect(described(svg).ids.some((id) => id.startsWith('tree-agent-names-'))).toBe(false);
    expect(screen.getByTestId('tree-node-c0ffee03').querySelector('.node-label')?.textContent).toBe(
      'Plan',
    );
  });
});

describe('global DAG - names and models in the node title', () => {
  it('adds the description and the models, and nothing for a node with neither', async () => {
    fetchMock.mockResolvedValue(
      jsonResponse(
        200,
        globalDag({
          nodes: [
            agentNode({
              id: 'c0ffee01',
              type: 'subagent',
              subagentType: 'Explore',
              description: LONG,
              models: ['claude-haiku-5-5'],
            }),
            legacyNode({ id: 'c0ffee02', type: 'subagent', subagentType: 'Plan' }),
          ],
          edges: [],
        }),
      ),
    );
    render(<DagView token="secret-token" sse={sse} onAuthRejected={onAuthRejected} />);
    await screen.findByRole('img', { name: 'global orchestration dag' });

    const title = (id: string): string =>
      screen.getByTestId(`dag-node-${id}`).querySelector('title')?.textContent ?? '';
    expect(title('c0ffee01')).toContain(`Explore c0ffee01 - ${LONG} - session `);
    expect(title('c0ffee01')).toContain(' - ran on claude-haiku-5-5');
    expect(title('c0ffee02')).toContain('Plan c0ffee02 - session ');
    expect(title('c0ffee02')).not.toContain('ran on');
  });
});

describe('burners table - names and models', () => {
  function rows(nodes: readonly AgentNodeDto[]): string[][] {
    render(
      <BurnersSection
        burners={{ kind: 'ready', ranking: topAgents({ entries: [...nodes] }) }}
        budget={rowBudget()}
      />,
    );
    const table = screen.getByRole('table', { name: 'top agents by token burn' });
    return Array.from(table.querySelectorAll('tbody tr')).map((row) =>
      Array.from(row.querySelectorAll('td')).map((cell) => cell.textContent ?? ''),
    );
  }

  it('has a Models column between the agent and its session', () => {
    render(
      <BurnersSection
        burners={{
          kind: 'ready',
          ranking: topAgents({ entries: [agentNode({ totalTokens: 10 })] }),
        }}
        budget={rowBudget()}
      />,
    );
    const headers = Array.from(
      screen.getByRole('table', { name: 'top agents by token burn' }).querySelectorAll('th'),
    ).map((cell) => cell.textContent);
    expect(headers).toEqual([
      '#',
      'Agent',
      'Models',
      'Session',
      'Tokens',
      'Cost',
      'Basis',
      'Unpriced',
    ]);
  });

  it('prints the description before the type and id, and the models it ran on', () => {
    const [named, unnamed] = rows([
      agentNode({
        id: 'c0ffee01',
        type: 'subagent',
        subagentType: 'Explore',
        description: LONG,
        models: ['claude-haiku-5-5', 'claude-opus-5-5'],
        totalTokens: 9000,
      }),
      agentNode({ id: 'c0ffee02', models: ['claude-opus-5-5'], totalTokens: 5000 }),
    ]);
    // The whole description: a table cell has the room a node label does not.
    expect(named?.[1]).toBe(`${LONG} Explore c0ffee01`);
    expect(named?.[2]).toBe('claude-haiku-5-5, claude-opus-5-5');
    expect(unnamed?.[1]).toBe('main c0ffee02');
    expect(unnamed?.[2]).toBe('claude-opus-5-5');
  });

  it('says so when a ranked agent arrives with no model list', () => {
    const [legacy, empty] = rows([
      legacyNode({ id: 'c0ffee03', totalTokens: 9000 }),
      agentNode({ id: 'c0ffee04', totalTokens: 5000 }),
    ]);
    expect(legacy?.[1]).toBe('main c0ffee03');
    expect(legacy?.[2]).toBe('not recorded');
    expect(empty?.[2]).toBe('not recorded');
  });
});
