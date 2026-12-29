/**
 * The agent detail drawer (SES-4), through the two views that open it.
 *
 *   ID (main, working) -> kid (Explore, completed), and `field`, whose own
 *   parent field names the main agent while no edge is stored.
 */
import { StrictMode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import type { AgentNodeDto, AgentSpawnDto, SessionToolsDto, SessionTreeDto } from '../src/dto';
import { createSseClient, type SseClient } from '../src/sse';
import { DagView } from '../src/views/DagView';
import { SessionsView } from '../src/views/SessionsView';
import {
  agentNode,
  agentSpawn,
  agentTools,
  globalDag,
  jsonResponse,
  openToolCall,
  orchestrationEdge,
  sessionList,
  sessionSummary,
  sessionTools,
  sessionTree,
  toolCallCounts,
  withQuietSessionPanels,
  type SessionTreeOverrides,
} from './fixtures';
import { MockEventSource } from './mock-event-source';

const ID = 'aaaaaaaa-1111-2222-3333-444444444444';
const onAuthRejected = vi.fn();
let sse: SseClient;
let tree: () => Response | Promise<Response>;
let tools: () => Response | Promise<Response>;
let dagNodes: AgentNodeDto[];
let treeReads: number;

const main = agentNode({ id: ID, models: ['claude-opus-4-8'] });
const kid = agentNode({
  id: 'kid',
  type: 'subagent',
  subagentType: 'Explore',
  status: 'completed',
  parentAgentId: ID,
});
const field = agentNode({
  id: 'field',
  type: 'subagent',
  status: 'error',
  outcomeCause: 'terminated_early',
  parentAgentId: ID,
  firstSeenAt: null,
});

function family(overrides: SessionTreeOverrides = {}): SessionTreeDto {
  return sessionTree({
    sessionId: ID,
    agents: [main, kid, field],
    edges: [orchestrationEdge({ parentAgentId: ID, childAgentId: 'kid' })],
    ...overrides,
  });
}

function profile(overrides: Partial<SessionToolsDto> = {}): SessionToolsDto {
  return sessionTools({
    sessionId: ID,
    totals: toolCallCounts(),
    toolCount: 1,
    agents: [agentTools({ agentId: ID })],
    ...overrides,
  });
}

beforeEach(() => {
  MockEventSource.reset();
  onAuthRejected.mockReset();
  treeReads = 0;
  tree = () => jsonResponse(200, family());
  tools = () => jsonResponse(200, profile());
  dagNodes = [main, kid];
  const quiet = withQuietSessionPanels((input) => {
    const url = String(input);
    if (url.startsWith('/api/dag')) {
      return Promise.resolve(
        jsonResponse(
          200,
          globalDag({
            nodes: dagNodes,
            edges: [orchestrationEdge({ parentAgentId: ID, childAgentId: 'kid' })],
          }),
        ),
      );
    }
    if (url.endsWith('/tree')) {
      treeReads += 1;
      return Promise.resolve(tree());
    }
    return Promise.resolve(jsonResponse(200, sessionList([sessionSummary({ id: ID })])));
  });
  vi.stubGlobal('fetch', (input: unknown, init: unknown) =>
    String(input).endsWith('/tools') ? Promise.resolve(tools()) : quiet(input, init),
  );
  vi.stubGlobal('EventSource', MockEventSource);
  sse = createSseClient('secret-token');
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  window.location.hash = '';
});

function show(view: 'sessions' | 'dag', hash: string) {
  window.location.hash = hash;
  const View = view === 'dag' ? DagView : SessionsView;
  return render(
    <StrictMode>
      <View token="secret-token" sse={sse} onAuthRejected={onAuthRejected} />
    </StrictMode>,
  );
}

const drawer = () => screen.getByRole('dialog');
const inDrawer = () => within(drawer());
const closed = () => waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
const heading = (name: RegExp) => inDrawer().findByRole('heading', { level: 2, name });

describe('AgentDrawer over the session tree', () => {
  it('opens from a node, takes the focus, and gives it back on Escape', async () => {
    show('sessions', `#/sessions/${ID}`);
    const node = await screen.findByTestId('tree-node-kid');
    fireEvent.click(node);
    await screen.findByRole('dialog', { name: /^Agent Explore kid/ });
    expect(window.location.hash).toBe(`#/sessions/${ID}?agent=kid`);
    expect(document.activeElement).toBe(await heading(/Explore kid/));

    fireEvent.keyDown(drawer(), { key: 'a' });
    fireEvent.keyDown(drawer(), { key: 'Escape' });
    await closed();
    expect(window.location.hash).toBe(`#/sessions/${ID}`);
    expect(document.activeElement).toBe(node);
  });

  it('opens from the list of buttons and returns to the button', async () => {
    show('sessions', `#/sessions/${ID}`);
    const list = within(await screen.findByTestId('tree-agent-open'));
    fireEvent.click(list.getByText(/^Details of one agent \(3 agents\)$/));
    const opener = list.getByRole('button', { name: /^Explore kid$/ });
    fireEvent.click(opener);
    await screen.findByRole('dialog');
    // A relative inside the drawer switches it and keeps the first opener.
    fireEvent.click(await inDrawer().findByRole('link', { name: /^main/ }));
    window.location.hash = `#/sessions/${ID}?agent=${ID}`;
    await heading(/^Agent main/);
    fireEvent.click(inDrawer().getByRole('button', { name: 'Close' }));
    await closed();
    expect(document.activeElement).toBe(opener);
  });

  it('opens from a link, and then closes to the node of its agent', async () => {
    show('sessions', `#/sessions/${ID}?agent=kid`);
    await heading(/Explore kid/);
    await screen.findByTestId('tree-node-kid');
    fireEvent.click(inDrawer().getByRole('button', { name: 'Close' }));
    await closed();
    expect(document.activeElement).toBe(screen.getByTestId('tree-node-kid'));
  });

  it('leaves the focus alone when the reader moved it, and copes with no node to go to', async () => {
    show('sessions', `#/sessions/${ID}?agent=nobody`);
    expect(
      await screen.findByText('The tree of this session holds no agent with this id.'),
    ).toBeTruthy();
    fireEvent.click(inDrawer().getByRole('button', { name: 'Close' }));
    await closed();

    window.location.hash = `#/sessions/${ID}?agent=kid`;
    await screen.findByRole('dialog');
    const elsewhere = screen.getByTestId('tree-node-field');
    act(() => (elsewhere as unknown as SVGElement).focus());
    window.location.hash = `#/sessions/${ID}`;
    await closed();
    expect(document.activeElement).toBe(elsewhere);
  });

  it('shows the served facts of a working agent', async () => {
    tree = () =>
      jsonResponse(
        200,
        family({
          openCalls: [
            openToolCall({ sessionId: ID, agentId: ID, waitingOnUser: true, tool: 'Bash' }),
          ],
        }),
      );
    show('sessions', `#/sessions/${ID}?agent=${ID}`);
    await heading(/^Agent main/);
    const text = drawer().textContent ?? '';
    expect(inDrawer().getByTestId('agent-drawer-status').textContent).toContain('working');
    expect(inDrawer().getByText(/^Now waiting for your answer/).className).toBe('waits-on-user');
    expect(text).toContain('claude-opus-4-8');
    expect(text).toContain('800 tokens · $0.30');
    expect(text).toContain('The main agent of its session has no parent.');
    const children = within(inDrawer().getByRole('list', { name: 'children of this agent' }));
    const [first, second] = children.getAllByRole('listitem');
    expect(first!.textContent).toContain('edge observed (tool_use)');
    expect(second!.textContent).toContain('named by the parent field, no edge stored');
    expect(children.getAllByRole('link')[0]!.getAttribute('href')).toBe(
      `#/sessions/${ID}?agent=kid`,
    );
    expect(await inDrawer().findByRole('table', { name: /^tool calls of/ })).toBeTruthy();
    expect(inDrawer().queryByTestId('agent-drawer-honesty')).toBeNull();
  });

  it('names the tool a working agent is inside', async () => {
    tree = () =>
      jsonResponse(
        200,
        family({ openCalls: [openToolCall({ sessionId: ID, agentId: ID, tool: 'Bash' })] }),
      );
    show('sessions', `#/sessions/${ID}?agent=${ID}`);
    await heading(/^Agent main/);
    expect(inDrawer().getByText(/^Now in Bash since/).className).toBe('');
  });

  it('says what is not recorded', async () => {
    tree = () => jsonResponse(200, family({ usageRecordsDropped: 2 }));
    show('sessions', `#/sessions/${ID}?agent=field`);
    await heading(/field/);
    const text = drawer().textContent ?? '';
    expect(text).toContain('Recorded outcome: terminated_early');
    expect(text).toContain('No start is recorded.');
    expect(text).toContain('Its usage names no model.');
    expect(text).toContain('No child is recorded.');
    expect(inDrawer().getByTestId('agent-drawer-honesty').textContent).toMatch(
      /^For the whole session: \S/,
    );
    expect(await inDrawer().findByText('No tool call of this agent is recorded.')).toBeTruthy();
  });

  it('names a parent the tree has no row for, and an agent with none', async () => {
    tree = () =>
      jsonResponse(
        200,
        family({
          agents: [
            { ...kid, parentAgentId: 'ghost' },
            { ...field, parentAgentId: null },
          ],
          edges: [],
          partial: { reason: 'main-transcript-oversize', skippedBytes: 10 },
          usageRecordsDropped: 1,
        }),
      );
    show('sessions', `#/sessions/${ID}?agent=kid`);
    const parents = await screen.findByRole('list', { name: 'parent of this agent' });
    expect(parents.textContent).toContain('ghost');
    expect(parents.textContent).toContain('no row in the tree of this session');
    expect(within(parents).queryByRole('link')).toBeNull();
    expect(inDrawer().getByTestId('agent-drawer-honesty').textContent).toContain(' · ');
    window.location.hash = `#/sessions/${ID}?agent=field`;
    expect(await screen.findByText('No parent is recorded.')).toBeTruthy();
  });

  it('follows the stream without closing or scrolling', async () => {
    show('sessions', `#/sessions/${ID}?agent=${ID}`);
    await heading(/^Agent main/);
    drawer().scrollTop = 120;
    act(() => {
      MockEventSource.latest().emit('agent-status-changed', {
        type: 'agent-status-changed',
        sessionId: ID,
        agentId: ID,
        status: 'completed',
        previousStatus: 'working',
        occurredAt: '2026-07-29T10:10:00.000Z',
      });
    });
    expect(inDrawer().getByTestId('agent-drawer-status').textContent).toContain('done');
    expect(inDrawer().getByTestId('agent-drawer-provenance').textContent).toContain(
      'Statuses follow the stream; tokens and dollars are as read.',
    );
    const before = treeReads;
    fireEvent.click(inDrawer().getByRole('button', { name: 'Refresh agent' }));
    await waitFor(() => expect(treeReads).toBe(before + 1));
    await waitFor(() =>
      expect(inDrawer().getByTestId('agent-drawer-status').textContent).toContain('working'),
    );
    expect(drawer().scrollTop).toBe(120);
  });

  it('keeps the last read under a failed one, through the retry', async () => {
    show('sessions', `#/sessions/${ID}?agent=kid`);
    await heading(/Explore kid/);
    tree = () => jsonResponse(500, { error: 'boom' });
    fireEvent.click(inDrawer().getByRole('button', { name: 'Refresh agent' }));
    const notice = await screen.findByTestId('agent-drawer-error');
    expect(notice.textContent).toContain('Could not load the agent');
    expect(inDrawer().getByTestId('agent-drawer-status').textContent).toContain('done');

    let answer: (response: Response) => void = () => undefined;
    tree = () => new Promise<Response>((resolve) => (answer = resolve));
    fireEvent.click(within(notice).getByRole('button', { name: 'Retry agent' }));
    await waitFor(() => expect(screen.queryByTestId('agent-drawer-error')).toBeNull());
    expect(inDrawer().getByTestId('agent-drawer-status').textContent).toContain('done');
    act(() => answer(jsonResponse(200, family())));
    await waitFor(() => expect(screen.getByTestId('tree-node-kid')).toBeTruthy());
  });

  it('offers no retry for a session whose ingest was rejected for good', async () => {
    const refused = () =>
      jsonResponse(409, {
        error: 'rejected',
        code: 'quarantined',
        reason: 'broken lineage',
      });
    tree = refused;
    tools = refused;
    show('sessions', `#/sessions/${ID}?agent=kid`);
    const notice = await screen.findByTestId('agent-drawer-error');
    await waitFor(() => expect(drawer().textContent).not.toContain('Loading'));
    expect(notice.textContent).not.toContain('Could not load the agent');
    expect(inDrawer().queryByRole('button', { name: /^Retry/ })).toBeNull();
  });

  it('retries, refreshes and ages the tool read, and names its gaps', async () => {
    tools = () => jsonResponse(500, { error: 'boom' });
    show('sessions', `#/sessions/${ID}?agent=${ID}`);
    const retry = await screen
      .findByRole('dialog')
      .then(() => inDrawer().findByRole('button', { name: 'Retry tools' }));
    expect(drawer().textContent).toContain('Could not load tool calls');
    tools = () =>
      jsonResponse(
        200,
        profile({
          coverage: {
            partial: { reason: 'main-transcript-oversize', skippedBytes: 10 },
            unnamedCalls: 0,
            latestIngestFailed: true,
          },
        }),
      );
    fireEvent.click(retry);
    expect(await inDrawer().findByText(/calls of the main agent are\s+missing/)).toBeTruthy();
    expect(drawer().textContent).toContain('The latest ingest of this session failed');
    tools = () => jsonResponse(200, profile());
    const now = Date.now();
    vi.spyOn(Date, 'now').mockReturnValue(now - 3_600_000);
    fireEvent.click(inDrawer().getByRole('button', { name: 'Refresh tools' }));
    fireEvent.click(inDrawer().getByRole('button', { name: 'Refresh agent' }));
    expect(await inDrawer().findByText(/Tool calls read .*remembered, not observed/)).toBeTruthy();
    expect(await inDrawer().findByText(/Agent read .*remembered, not observed/)).toBeTruthy();
    vi.mocked(Date.now).mockRestore();
  });

  it('hands a rejected token to the shell', async () => {
    tools = () => jsonResponse(401, {});
    show('sessions', `#/sessions/${ID}?agent=${ID}`);
    await waitFor(() => expect(onAuthRejected).toHaveBeenCalled());
  });
});

describe('AgentDrawer over the global DAG', () => {
  it('opens from the mark beside a node without folding it', async () => {
    show('dag', '#/dag');
    const mark = await screen.findByTestId(`dag-details-${ID}`);
    fireEvent.click(mark);
    await screen.findByRole('dialog', { name: /^Agent main/ });
    expect(window.location.hash).toBe(`#/dag?agent=${ID}&session=${ID}`);
    expect(screen.getByTestId(`dag-node-${ID}`).getAttribute('data-fold')).toBe('open');
    expect(
      inDrawer()
        .getByRole('link', { name: ID.slice(0, 8) + '…' })
        .getAttribute('href'),
    ).toBe(`#/sessions/${ID}`);
    // `field` is in the session and not in this read: named, with no edge.
    const row = inDrawer()
      .getAllByRole('listitem')
      .find((item) => (item.textContent ?? '').includes('field'))!;
    expect(row.textContent).toContain('no edge stored · not in the DAG read on this page');
    fireEvent.keyDown(drawer(), { key: 'Escape' });
    await closed();
    expect(window.location.hash).toBe('#/dag');
    expect(document.activeElement).toBe(mark);
  });

  it('opens from the list, which names the session of each agent', async () => {
    dagNodes = [main];
    show('dag', '#/dag');
    const list = within(await screen.findByTestId('dag-agent-open'));
    expect(list.getByText('Details of one agent (1 agent)')).toBeTruthy();
    fireEvent.click(list.getByRole('button', { name: /^main .* - session / }));
    expect(await screen.findByRole('dialog')).toBeTruthy();
  });

  it('opens from a link on an agent the DAG read left out, and says so', async () => {
    show('dag', `#/dag?agent=field&session=${ID}`);
    expect((await screen.findByTestId('agent-drawer-outside')).textContent).toContain(
      'not in the DAG read on this page',
    );
    expect(await heading(/field/)).toBeTruthy();
  });

  it('draws no list for a session with no agent', async () => {
    tree = () => jsonResponse(200, family({ agents: [], edges: [] }));
    show('sessions', `#/sessions/${ID}?agent=kid`);
    expect(
      await screen.findByText('The tree of this session holds no agent with this id.'),
    ).toBeTruthy();
    expect(screen.queryByTestId('tree-agent-open')).toBeNull();
  });
});

describe('AgentDrawer - how the agent was started (DIM-3)', () => {
  const spawned = (spawn: Partial<AgentSpawnDto> | null, models: string[] = []) => {
    const agent = { ...kid, models, spawn: spawn === null ? null : agentSpawn(spawn) };
    tree = () => jsonResponse(200, family({ agents: [main, agent, field] }));
  };
  const facts = async () =>
    within(await inDrawer().findByRole('list', { name: 'how this agent was started' }))
      .getAllByRole('listitem')
      .map((item) => item.textContent);

  it.each(['sessions', 'dag'] as const)(
    'says every recorded fact, opened from %s',
    async (view) => {
      spawned(
        {
          askedBackground: true,
          ranBackground: false,
          askedModel: 'opus',
          askedEffort: 'high',
          askedIsolation: 'worktree',
          isFork: true,
          spawnDepth: 2,
          worktreePath: '/synthetic/worktrees/agent-kid',
          worktreeBranch: 'worktree-agent-kid',
          worktreeRemoved: true,
        },
        ['claude-opus-4-8', 'claude-haiku-5-5'],
      );
      show(view, view === 'dag' ? `#/dag?agent=kid&session=${ID}` : `#/sessions/${ID}?agent=kid`);
      await screen.findByRole('dialog');
      expect(await facts()).toEqual([
        'A fork: it started from the conversation of the agent that started it.',
        'The call asked for the background, but it ran in the foreground.',
        'The call asked for the model opus. Its usage names claude-opus-4-8, claude-haiku-5-5: that is what ran.',
        'The call asked for the effort high.',
        'The call asked for the isolation worktree.',
        'Worktree /synthetic/worktrees/agent-kid, on branch worktree-agent-kid. It was removed.',
        'Claude Code recorded spawn depth 2. The tree is drawn from the edges, not from this figure.',
      ]);
      // The path is in the drawer and nowhere else: no link, no attribute, no node.
      expect(document.body.innerHTML.split('/synthetic/worktrees/agent-kid')).toHaveLength(2);
      expect(window.location.hash).not.toContain('synthetic');
    },
  );

  it.each([
    [true, true, 'The call asked for the background, and it ran in the background.'],
    [true, null, 'The call asked for the background. Where it ran is not recorded.'],
    [false, true, 'The call asked for the foreground, but it ran in the background.'],
    [false, false, 'The call asked for the foreground, and it ran in the foreground.'],
    [null, true, 'Ran in the background.'],
    [null, false, 'Ran in the foreground.'],
  ])('keeps asked (%s) and ran (%s) apart', async (askedBackground, ranBackground, text) => {
    spawned({ askedBackground, ranBackground });
    show('sessions', `#/sessions/${ID}?agent=kid`);
    await screen.findByRole('dialog');
    expect(await facts()).toEqual([text]);
  });

  it.each([
    [['claude-opus-4-8'], 'The call asked for the model claude-opus-4-8.'],
    [[], 'The call asked for the model claude-opus-4-8.'],
    [
      ['claude-haiku-5-5'],
      'The call asked for the model claude-opus-4-8. Its usage names claude-haiku-5-5: that is what ran.',
    ],
  ])('names what ran (%j) only where it adds to what was asked', async (models, text) => {
    spawned({ askedModel: 'claude-opus-4-8' }, models);
    show('sessions', `#/sessions/${ID}?agent=kid`);
    await screen.findByRole('dialog');
    expect(await facts()).toEqual([text]);
  });

  it.each([
    [{ worktreeRemoved: true }, 'Worktree, its path is not recorded. It was removed.'],
    [{ worktreeBranch: 'wt' }, 'Worktree, its path is not recorded, on branch wt.'],
    [{ worktreePath: '/synthetic/wt' }, 'Worktree /synthetic/wt.'],
  ])('says a worktree recorded in part (%j)', async (spawn, text) => {
    spawned(spawn);
    show('sessions', `#/sessions/${ID}?agent=kid`);
    await screen.findByRole('dialog');
    expect(await facts()).toEqual([text]);
  });

  it.each([null, {}])(
    'says so when nothing is recorded (%j), and never a default',
    async (spawn) => {
      spawned(spawn);
      show('sessions', `#/sessions/${ID}?agent=kid`);
      expect(await screen.findByText('Nothing is recorded about how it was started.')).toBeTruthy();
      expect(inDrawer().queryByRole('list', { name: 'how this agent was started' })).toBeNull();
    },
  );

  it('has no such section for the main agent, which no call started', async () => {
    show('sessions', `#/sessions/${ID}?agent=${ID}`);
    expect(await screen.findByRole('heading', { name: 'Usage' })).toBeTruthy();
    expect(inDrawer().queryByRole('heading', { name: 'How it was started' })).toBeNull();
  });
});
