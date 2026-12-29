/**
 * The session detail's "Workflow runs" panel (DIM-4).
 *
 * What this suite pins:
 *  - the panel is absent, not empty, for a session that ran no workflow;
 *  - a run is its id, its phases and its agents, and the page says once that
 *    its name, status and duration are not recorded;
 *  - an agent of the tree opens its drawer, one that is not stored does not;
 *  - a rejected session is named like the tree names it, an error is
 *    retryable, a 401 goes to the auth handler; the read is aged on screen.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { SessionWorkflowsPanel } from '../src/views/session/SessionWorkflowsPanel';
import type { SessionWorkflowsDto } from '../src/dto';
import { agentHash } from '../src/router';
import {
  jsonResponse,
  sessionWorkflows,
  workflowAgent,
  workflowPhase,
  workflowRun,
} from './fixtures';

const NOW = Date.parse('2026-12-26T12:00:00.000Z');
const SESSION = 'aaaaaaaa-1111-2222-3333-444444444444';

const fetchMock = vi.fn();
const onAuthRejected = vi.fn();

beforeEach(() => {
  vi.spyOn(Date, 'now').mockReturnValue(NOW);
  vi.stubGlobal('fetch', fetchMock);
});

afterEach(() => {
  cleanup();
  window.location.hash = '';
  fetchMock.mockReset();
  onAuthRejected.mockReset();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const panel = (nowMs = NOW) => (
  <SessionWorkflowsPanel
    token="secret-token"
    sessionId={SESSION}
    nowMs={nowMs}
    onAuthRejected={onAuthRejected}
  />
);

const answer = (overrides: Partial<SessionWorkflowsDto> = {}) =>
  sessionWorkflows({ sessionId: SESSION, runs: [workflowRun()], ...overrides });

async function renderRuns(body: SessionWorkflowsDto) {
  fetchMock.mockResolvedValue(jsonResponse(200, body));
  const view = render(panel());
  await screen.findByTestId('session-workflows-summary');
  return view;
}

const text = (id: string): string => screen.getByTestId(id).textContent;
const button = (name: string): HTMLButtonElement => screen.getByRole('button', { name });

describe('the runs', () => {
  it('shows nothing while it loads, and nothing for a session with no run', async () => {
    let answerWith: (value: unknown) => void = () => undefined;
    fetchMock.mockReturnValue(new Promise((resolve) => (answerWith = resolve)));
    const { container } = render(panel());
    expect(container.innerHTML).toBe('');
    await act(async () => {
      answerWith(jsonResponse(200, answer({ runs: [] })));
      await Promise.resolve();
    });
    expect(container.innerHTML).toBe('');
  });

  it('groups the agents of a run by phase, with what each phase used', async () => {
    await renderRuns(
      answer({
        runs: [
          workflowRun({
            phases: [
              workflowPhase({ usage: { tokens: 1200, costUsd: 0.5, unpricedTokens: 200 } }),
              workflowPhase({
                phase: null,
                usage: { tokens: 0, costUsd: 0, unpricedTokens: 0 },
                agents: [
                  workflowAgent({
                    agentId: 'deadbe02',
                    label: null,
                    resultRecorded: false,
                    firstSeenAt: null,
                    lastSeenAt: null,
                  }),
                ],
              }),
            ],
          }),
        ],
      }),
    );
    expect(screen.getByRole('heading', { name: 'Run wf_9f8e7d6c5b4a' })).toBeDefined();
    const rows = within(screen.getByRole('table', { name: 'workflow run wf_9f8e7d6c5b4a' }))
      .getAllByRole('row')
      .map((row) => [...row.children].map((cell) => cell.textContent));
    expect(rows).toEqual([
      ['Agent', 'Label', 'Result'],
      [
        'Review 1,200 tokens, $0.50 payment not recorded, ~ 200 unpriced, 5m from first to last agent activity',
      ],
      ['Explore deadbe01', 'review:gadgets', 'recorded'],
      ['phase not recorded 0 tokens, $0.00 payment not recorded'],
      ['Explore deadbe02', '-', 'not recorded'],
    ]);
  });

  it('says once, whatever the number of runs, what is not recorded of a run', async () => {
    const { container } = await renderRuns(
      answer({ runs: [workflowRun(), workflowRun({ runId: 'wf_second', phases: [] })] }),
    );
    const said = container.textContent.split('name, status and duration are not recorded').length;
    expect(said - 1).toBe(1);
    // A run with no agent has a heading and a sentence, not an empty table.
    expect(screen.getByRole('heading', { name: 'Run wf_second' })).toBeDefined();
    expect(screen.getAllByRole('table')).toHaveLength(1);
  });

  it('opens the drawer of an agent, and links none that is not stored', async () => {
    const missing = workflowAgent({
      agentId: 'deadbe09',
      inTree: false,
      agentType: null,
      subagentType: null,
    });
    await renderRuns(
      answer({
        runs: [workflowRun({ phases: [workflowPhase({ agents: [workflowAgent(), missing] })] })],
      }),
    );
    expect(screen.getByText('agent not stored deadbe09').tagName).toBe('TD');
    fireEvent.click(button('Explore deadbe01'));
    expect(window.location.hash).toBe(
      agentHash('sessions', { sessionId: SESSION, agentId: 'deadbe01' }),
    );
  });

  it('says that the runs may be behind when the latest ingest failed', async () => {
    await renderRuns(answer({ coverage: { latestIngestFailed: true } }));
    expect(text('session-workflows-stale')).toContain('The latest ingest of this session failed');
  });
});

describe('failures and age', () => {
  it('sends a 401 to the auth handler', async () => {
    fetchMock.mockResolvedValue(jsonResponse(401, {}));
    render(panel());
    await vi.waitFor(() => expect(onAuthRejected).toHaveBeenCalledTimes(1));
  });

  it('names a failure and reads again on Retry', async () => {
    fetchMock.mockResolvedValueOnce(jsonResponse(500, {}));
    render(panel());
    await screen.findByTestId('session-workflows-error');
    expect(text('session-workflows-error')).toContain('Could not load the workflow runs:');
    fetchMock.mockResolvedValueOnce(jsonResponse(200, answer()));
    fireEvent.click(button('Retry'));
    await screen.findByTestId('session-workflows-summary');
  });

  it('names a quarantined session, with nothing to retry', async () => {
    fetchMock.mockResolvedValue(
      jsonResponse(409, { error: 'rejected', code: 'quarantined', reason: 'line 3 is not JSON' }),
    );
    render(panel());
    await screen.findByTestId('session-workflows-error');
    expect(text('session-workflows-error')).toContain('line 3 is not JSON');
    expect(screen.queryByRole('button', { name: 'Retry' })).toBeNull();
  });

  it('ages the read on screen and repeats it on Refresh', async () => {
    const view = await renderRuns(answer());
    expect(screen.getByTestId('session-workflows-provenance').className).toContain('muted');
    expect(screen.queryByTestId('session-workflows-stale')).toBeNull();
    view.rerender(panel(NOW + 60 * 60_000));
    expect(text('session-workflows-provenance')).toContain('remembered, not observed');
    fireEvent.click(button('Refresh workflow runs'));
    await vi.waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(2));
  });

  it('ignores an answer that lands after the panel is gone', async () => {
    let answerWith: (value: unknown) => void = () => undefined;
    fetchMock.mockReturnValue(new Promise((resolve) => (answerWith = resolve)));
    render(panel()).unmount();
    await act(async () => {
      answerWith(jsonResponse(401, {}));
      await Promise.resolve();
    });
    expect(onAuthRejected).not.toHaveBeenCalled();
  });
});
