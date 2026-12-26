// @vitest-environment jsdom
/** CST-5: the delegation leakage panel of the cost page. */
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { DelegationLeakageDto } from '../src/dto';
import { LeakagePanel, shareText } from '../src/views/cost/LeakagePanel';
import { WHOLE_CORPUS, type CostScopeChoice } from '../src/views/cost/scope';
import { delegationLeakage, filledLeakage, jsonResponse } from './fixtures';

const fetchMock = vi.fn();
const onAuthRejected = vi.fn();

beforeEach(() => {
  fetchMock.mockReset();
  onAuthRejected.mockReset();
  vi.stubGlobal('fetch', fetchMock);
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

function panel(choice: CostScopeChoice = WHOLE_CORPUS, reload = 0) {
  return (
    <LeakagePanel
      token="secret-token"
      onAuthRejected={onAuthRejected}
      replayEpoch={0}
      reload={reload}
      choice={choice}
    />
  );
}

async function renderReport(report: DelegationLeakageDto): Promise<void> {
  fetchMock.mockResolvedValue(jsonResponse(200, report));
  render(panel());
  await screen.findByTestId('leakage-scope');
}

function rowsOf(table: string): (string | null)[][] {
  const [, ...rows] = within(screen.getByRole('table', { name: table })).getAllByRole('row');
  return rows.map((row) =>
    within(row)
      .getAllByRole('cell')
      .map((cell) => cell.textContent),
  );
}

const tiles = () => screen.getByRole('group', { name: 'delegation leakage totals' }).textContent;
const text = (testId: string) => screen.getByTestId(testId).textContent;
const urls = () => fetchMock.mock.calls.map(([url]) => String(url));

describe('LeakagePanel', () => {
  it('says what it counts, and that it is an estimate, before it answers', async () => {
    fetchMock.mockResolvedValue(jsonResponse(200, delegationLeakage()));
    render(panel());
    expect(screen.getByText('Loading delegation leakage…')).toBeTruthy();
    expect(text('leakage-counts')).toBe(
      "Counts subagent usage that ran on the same model as its parent; it is an estimate, because the parent's model is inferred.",
    );
    expect(await screen.findByText('No subagent usage in this scope.')).toBeTruthy();
    expect(text('leakage-scope')).toBe('Every project, all time.');
    expect(screen.queryByRole('table')).toBeNull();
    expect(urls()).toEqual(['/api/cost/delegation-leakage']);
  });

  it('prints tokens, their cost and their share, per model and per agent type', async () => {
    const cheap = { agents: 1, tokens: 1000, costUsd: 0.01, unpricedTokens: 0 };
    const base = filledLeakage();
    await renderReport(
      filledLeakage({
        agents: 3,
        tokens: 4000,
        costUsd: 1.51,
        byModel: [...base.byModel, { model: 'claude-haiku-4-5', ...cheap }],
        byAgentType: [...base.byAgentType, { agentType: null, ...cheap }],
        agentTypeCount: 2,
      }),
    );
    expect(tiles()).toContain('4,000by 3 subagents');
    expect(tiles()).toContain('$1.51at the price of their date');
    expect(tiles()).toContain('33.3%of 12.0k subagent tokens');
    expect(rowsOf('delegation leakage by model')).toEqual([
      ['claude-fable-5', '2', '3,000', '25.0%', '$1.50', '0'],
      ['claude-haiku-4-5', '1', '1,000', '8.3%', '$0.01', '0'],
    ]);
    expect(rowsOf('delegation leakage by agent type').map(([name]) => name)).toEqual([
      'Explore',
      'type unrecorded',
    ]);
    expect(screen.queryByTestId('leakage-unresolved')).toBeNull();
    expect(screen.queryByTestId('leakage-types-capped')).toBeNull();
    expect(screen.getByTestId('delegation-leakage').textContent).not.toMatch(
      /top-tier|would have cost|cheaper/i,
    );
  });

  it('never prints tokens without a price as $0', async () => {
    const unpriced = { agents: 1, tokens: 3000, costUsd: 0, unpricedTokens: 3000 };
    await renderReport(
      filledLeakage({ ...unpriced, byModel: [{ model: 'claude-new', ...unpriced }] }),
    );
    expect(tiles()).toContain('unpriced3,000 tokens have no price and are not in it');
    expect(rowsOf('delegation leakage by model')).toEqual([
      ['claude-new', '1', '3,000', '25.0%', 'unpriced', '~ 3,000'],
    ]);
  });

  it('discloses the parents without a model and the agent types not listed', async () => {
    await renderReport(
      filledLeakage({ unresolvedAgents: 1, unresolvedTokens: 2000, agentTypeCount: 3 }),
    );
    expect(text('leakage-unresolved')).toContain('unknown for 1 subagent (2,000 tokens)');
    expect(text('leakage-types-capped')).toBe('2 more agent types with fewer tokens not listed.');
  });

  it('says so when subagents ran and none is known to have used its parent model', async () => {
    await renderReport(delegationLeakage({ subagentTokens: 5000 }));
    expect(screen.getByText(/No subagent usage in this scope is known to have run/)).toBeTruthy();
    expect(tiles()).toContain('0%of 5,000 subagent tokens');
    expect(screen.queryByRole('table')).toBeNull();
  });

  it('asks for the chosen scope and captions the one the answer echoes', async () => {
    const undatedExcluded = { tokens: 700, costUsd: 0, unpricedTokens: 700 };
    const scope = { from: '2026-12-01', to: '2026-12-02', project: 'kiko', undatedExcluded };
    fetchMock.mockResolvedValueOnce(jsonResponse(200, filledLeakage()));
    const view = render(panel());
    await screen.findByText('Every project, all time.');

    fetchMock.mockResolvedValueOnce(jsonResponse(200, filledLeakage({ scope })));
    const choice: CostScopeChoice = {
      period: 'custom',
      customFrom: '2026-12-01',
      customTo: '2026-12-02',
      project: 'kiko',
    };
    view.rerender(panel(choice));
    // The all-time answer is not left standing under the new choice.
    expect(screen.queryByTestId('leakage-scope')).toBeNull();
    await screen.findByText(/^Scope: 2026-12-01 to 2026-12-02 UTC · kiko\./);
    expect(text('leakage-scope')).toContain('700 subagent tokens carry no timestamp');
    expect(urls()[1]).toBe(
      '/api/cost/delegation-leakage?from=2026-12-01&to=2026-12-02&project=kiko',
    );

    // Refresh keeps the figures on screen until the new ones arrive.
    fetchMock.mockResolvedValueOnce(
      jsonResponse(200, filledLeakage({ scope: { ...scope, project: null } })),
    );
    view.rerender(panel(choice, 1));
    expect(screen.getByTestId('leakage-scope')).toBeTruthy();
    await screen.findByText(/^Scope: 2026-12-01 to 2026-12-02 UTC\./);
  });

  it('keeps a failure to itself and offers a retry', async () => {
    fetchMock.mockResolvedValueOnce(jsonResponse(500, { error: 'Internal server error.' }));
    render(panel());
    await screen.findByText(/Could not load delegation leakage: Internal server error\./);
    fetchMock.mockResolvedValueOnce(jsonResponse(200, filledLeakage()));
    fireEvent.click(screen.getByRole('button', { name: 'Retry delegation leakage' }));
    await screen.findByRole('table', { name: 'delegation leakage by model' });
    expect(onAuthRejected).not.toHaveBeenCalled();
  });

  it('hands a rejected token to the shell', async () => {
    fetchMock.mockResolvedValue(jsonResponse(401, { error: 'Unauthorized.' }));
    render(panel());
    await vi.waitFor(() => expect(onAuthRejected).toHaveBeenCalledTimes(1));
  });

  it('drops the answer to a read it gave up on', async () => {
    let answer!: (response: Response) => void;
    fetchMock.mockReturnValue(new Promise<Response>((resolve) => (answer = resolve)));
    render(panel()).unmount();
    answer(jsonResponse(401, { error: 'Unauthorized.' }));
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(onAuthRejected).not.toHaveBeenCalled();
  });
});

describe('shareText', () => {
  it.each([
    [0, 0, '0%'],
    [0, 10, '0%'],
    [10, 10, '100%'],
    [1, 3, '33.3%'],
    [1, 1_000_000, 'under 0.1%'],
    [999_999, 1_000_000, 'over 99.9%'],
  ])('%i of %i is %s', (tokens, all, expected) => {
    expect(shareText(tokens, all)).toBe(expected);
  });
});
