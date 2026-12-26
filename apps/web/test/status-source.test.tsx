/**
 * Where a status comes from (ST-1). One function words it, and the Live board,
 * the session list, the session tree and the global DAG print what it returns.
 * The surfaces are rendered from one set of rows here, so a surface that starts
 * wording a status by itself fails.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { DagView } from '../src/views/DagView';
import { LiveView } from '../src/views/LiveView';
import { patchTreeStatus, SessionsView } from '../src/views/SessionsView';
import { describeAgentGraph } from '../src/views/chart-summary';
import {
  ABSENT_STATUS_SOURCE_REASON,
  statusWithSource,
  type ServedStatus,
} from '../src/views/provenance';
import { agentStatusMeta, KILLED_META, STATUS_META } from '../src/views/status';
import { createSseClient, type SseClient } from '../src/sse';
import { UNREADABLE_TIMESTAMP } from '../src/format';
import type { AgentNodeDto, SessionSummaryDto } from '../src/dto';
import {
  agentNode,
  globalDag,
  jsonResponse,
  sessionList,
  sessionSummary,
  sessionTree,
} from './fixtures';
import { MockEventSource } from './mock-event-source';

const NOW = new Date(2026, 10, 14, 18, 0).getTime();
const TODAY = new Date(2026, 10, 14, 14, 5).toISOString();

function text(served: Partial<ServedStatus>): string {
  return statusWithSource(
    { status: 'completed', statusSource: 'hook', statusAt: TODAY, endedAs: null, ...served },
    NOW,
  ).text;
}

describe('statusWithSource', () => {
  it('names each source and what its instant is the instant of', () => {
    expect(text({ statusSource: 'hook' })).toBe('done (from a hook, 14:05)');
    expect(text({ statusSource: 'sidecar' })).toBe(
      'done (from its sidecar file, last message 14:05)',
    );
    expect(text({ statusSource: 'parent_transcript' })).toBe(
      "done (from its parent's transcript, 14:05)",
    );
    expect(text({ statusSource: 'own_transcript' })).toBe('done (from its own transcript, 14:05)');
  });

  it('keeps `unknown` unknown, and says the watchdog called it', () => {
    expect(text({ status: 'unknown', statusSource: 'watchdog' })).toBe(
      'unknown (from the watchdog, silent since 14:05)',
    );
    expect(text({ status: 'unknown', statusSource: null, statusAt: null })).toBe('unknown');
  });

  it('says nothing about a row that holds no source', () => {
    const {
      meta,
      evidence,
      text: phrase,
    } = statusWithSource({ status: 'completed', statusSource: null, statusAt: null }, NOW);
    expect(meta).toBe(STATUS_META.completed);
    expect(evidence).toBeNull();
    expect(phrase).toBe('done');
  });

  it('names the day of an instant that is not today', () => {
    expect(text({ statusAt: new Date(2026, 10, 13, 9, 30).toISOString() })).toBe(
      'done (from a hook, Yesterday 09:30)',
    );
    expect(text({ statusAt: new Date(2026, 10, 6, 9, 30).toISOString() })).toBe(
      'done (from a hook, Fri 6 Nov 2026 09:30)',
    );
  });

  it('says so when the instant is missing or cannot be read', () => {
    expect(text({ status: 'unknown', statusSource: 'watchdog', statusAt: null })).toBe(
      'unknown (from the watchdog, time not recorded)',
    );
    expect(text({ statusAt: 'soon' })).toBe(`done (from a hook, ${UNREADABLE_TIMESTAMP})`);
  });

  it('quotes a source word this build has not learned instead of guessing', () => {
    expect(text({ statusSource: 'oracle' })).toBe('done (source unrecognised ("oracle"), 14:05)');
    // An inherited property name is not a source.
    expect(text({ statusSource: 'constructor' })).toContain('unrecognised ("constructor")');
    expect(text({ statusSource: undefined })).toBe(
      `done (source unrecognised (${ABSENT_STATUS_SOURCE_REASON}), 14:05)`,
    );
  });

  it('words a killed agent as killed, never as done', () => {
    expect(text({ endedAs: 'killed', statusSource: 'parent_transcript' })).toBe(
      "killed (from its parent's transcript, 14:05)",
    );
  });
});

describe('agentStatusMeta', () => {
  it('changes only the word of a completed agent that was killed', () => {
    expect(agentStatusMeta('completed', 'killed')).toBe(KILLED_META);
    expect(agentStatusMeta('completed', 'completed')).toBe(STATUS_META.completed);
    expect(agentStatusMeta('error', 'killed')).toBe(STATUS_META.error);
    expect(agentStatusMeta('working', 'killed')).toBe(STATUS_META.working);
  });

  it('shares no word, symbol or class with a status', () => {
    for (const meta of Object.values(STATUS_META)) {
      expect(meta.label).not.toBe(KILLED_META.label);
      expect(meta.symbol).not.toBe(KILLED_META.symbol);
      expect(meta.className).not.toBe(KILLED_META.className);
    }
  });

  it('reaches the text summary of a graph', () => {
    const agents = [
      agentNode({ id: 'a', status: 'completed', endedAs: 'killed' }),
      agentNode({ id: 'b', status: 'completed', endedAs: 'completed' }),
    ];
    expect(describeAgentGraph(agents, [])).toContain('1 killed');
    expect(describeAgentGraph(agents, [])).toContain('1 done');
  });
});

describe('patchTreeStatus', () => {
  it('drops the evidence of the old status, which the frame does not replace', () => {
    const tree = sessionTree({
      agents: [
        agentNode({
          id: 'a',
          status: 'completed',
          statusSource: 'sidecar',
          statusAt: TODAY,
          endedAs: 'killed',
        }),
      ],
    });
    expect(patchTreeStatus(tree, 'a', 'working')?.agents[0]).toMatchObject({
      status: 'working',
      statusSource: null,
      statusAt: null,
      endedAs: null,
    });
  });
});

describe('the surfaces', () => {
  const ID = 'aaaaaaaa-1111-2222-3333-444444444444';
  const fetchMock = vi.fn();
  let sse: SseClient;

  beforeEach(() => {
    MockEventSource.reset();
    fetchMock.mockReset();
    vi.stubGlobal('fetch', fetchMock);
    vi.stubGlobal('EventSource', MockEventSource);
    sse = createSseClient('secret-token');
  });

  afterEach(() => {
    cleanup();
    window.location.hash = '';
    vi.unstubAllGlobals();
  });

  const props = () => ({ token: 'secret-token', sse, onAuthRejected: vi.fn() });

  const evidence = {
    status: 'completed',
    statusSource: 'hook',
    statusAt: '2026-07-29T10:05:00.000Z',
  } as const;
  const KILLED: Partial<AgentNodeDto> = {
    ...evidence,
    statusSource: 'parent_transcript',
    endedAs: 'killed',
  };
  const AGENTS = [
    agentNode({ id: 'agent-main', ...evidence, endedAs: 'completed' }),
    agentNode({ id: 'agent-killed', type: 'subagent', subagentType: 'Explore', ...KILLED }),
    agentNode({ id: 'agent-old', type: 'subagent', subagentType: 'Explore', status: 'completed' }),
  ];
  const DONE = statusWithSource(AGENTS[0]!, Date.now()).text;
  const WAS_KILLED = statusWithSource(AGENTS[1]!, Date.now()).text;

  async function openSessions(session: SessionSummaryDto, agents: AgentNodeDto[]): Promise<void> {
    fetchMock.mockImplementation((url: string) =>
      Promise.resolve(
        url.includes('/tree')
          ? jsonResponse(200, sessionTree({ agents, edges: [] }))
          : url.startsWith('/api/sessions?')
            ? jsonResponse(200, sessionList([session]))
            : jsonResponse(404, { error: 'not part of this test' }),
      ),
    );
    render(<SessionsView {...props()} />);
    await screen.findByRole('list', { name: 'session list' });
  }

  it('print one text for one row: Live board, session list, tree and DAG', async () => {
    fetchMock.mockResolvedValue(jsonResponse(200, sessionList([sessionSummary(evidence)])));
    render(<LiveView {...props()} />);
    const chip = await screen.findByTestId(`session-status-${ID}`);
    expect(chip.textContent).toBe('✓ done');
    expect(chip.parentElement?.textContent).toContain(`✓ ${DONE}`);
    cleanup();

    await openSessions(sessionSummary(evidence), AGENTS);
    expect(screen.getByRole('list', { name: 'session list' }).textContent).toContain(`✓ ${DONE}`);
    fireEvent.click(screen.getByRole('button', { name: /agenthropic/ }));
    const picture = await screen.findByRole('img', { name: `agent tree for session ${ID}` });
    const title = (testId: string) =>
      screen.getByTestId(testId).querySelector('title')?.textContent ?? '';
    expect(title('tree-node-agent-main')).toContain(` - ${DONE} - `);
    expect(title('tree-node-agent-killed')).toContain(` - ${WAS_KILLED} - `);
    expect(title('tree-node-agent-old')).toContain(' - done - ');
    expect(screen.getByTestId('tree-node-agent-killed').getAttribute('class')).toBe(
      KILLED_META.className,
    );
    const treeList = screen.getByTestId('tree-status-sources');
    expect(treeList.textContent).toContain('Where the status of 2 agents comes from');
    const rows = [...treeList.querySelectorAll('li')].map((row) => row.textContent);
    expect(rows).toHaveLength(2);
    expect(rows[0]).toContain(DONE);
    expect(rows[1]).toContain(WAS_KILLED);
    const describedBy = picture.getAttribute('aria-describedby')?.split(' ') ?? [];
    expect(describedBy).toContain(treeList.querySelector('.caveat-body')?.id);
    cleanup();

    fetchMock.mockReset();
    fetchMock.mockResolvedValue(jsonResponse(200, globalDag({ nodes: AGENTS, edges: [] })));
    render(<DagView {...props()} />);
    const dagList = await screen.findByTestId('dag-status-source-list');
    expect([...dagList.querySelectorAll('li')].map((row) => row.textContent)).toEqual(rows);
    expect(title('dag-node-agent-main')).toContain(` - ${DONE} - `);
    expect(title('dag-node-agent-killed')).toContain(` - ${WAS_KILLED} - `);
    expect(title('dag-node-agent-old')).toContain(' - done - ');
  });

  it('say nothing about a source where no row holds one', async () => {
    await openSessions(sessionSummary({ status: 'completed' }), [AGENTS[2]!]);
    expect(document.querySelector('.status-evidence')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: /agenthropic/ }));
    await screen.findByRole('img', { name: `agent tree for session ${ID}` });
    expect(screen.queryByTestId('tree-status-sources')).toBeNull();
    cleanup();

    fetchMock.mockReset();
    fetchMock.mockResolvedValue(jsonResponse(200, globalDag({ nodes: [AGENTS[2]!], edges: [] })));
    render(<DagView {...props()} />);
    await screen.findByTestId('dag-node-agent-old');
    expect(screen.queryByTestId('dag-status-source-list')).toBeNull();
  });

  it('drop the source of a tree node when a live frame moves its status', async () => {
    await openSessions(sessionSummary(evidence), [AGENTS[1]!]);
    fireEvent.click(screen.getByRole('button', { name: /agenthropic/ }));
    await screen.findByTestId('tree-status-sources');
    expect(screen.getByTestId('tree-status-sources').textContent).toContain('1 agent comes from');

    act(() => {
      MockEventSource.latest().emit('agent-status-changed', {
        type: 'agent-status-changed',
        sessionId: ID,
        agentId: 'agent-killed',
        status: 'working',
        previousStatus: 'completed',
        occurredAt: '2026-07-29T10:10:00.000Z',
      });
    });
    const title = screen.getByTestId('tree-node-agent-killed').querySelector('title')?.textContent;
    expect(title).toContain(' - working - ');
    expect(screen.queryByTestId('tree-status-sources')).toBeNull();
  });
});
