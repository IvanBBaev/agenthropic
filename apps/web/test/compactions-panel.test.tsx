/** The Limits page's compaction panel (LIM-5). fetch is mocked. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { CLOCK_INTERVAL_MS } from '../src/clock';
import { CompactionsPanel } from '../src/views/limits/CompactionsPanel';
import { compactionAgent, compactions, jsonResponse } from './fixtures';

const fetchMock = vi.fn();
const onAuthRejected = vi.fn();

beforeEach(() => {
  fetchMock.mockReset();
  onAuthRejected.mockReset();
  vi.stubGlobal('fetch', fetchMock);
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

type Props = Parameters<typeof CompactionsPanel>[0];

function panel(replayEpoch = 0) {
  return (
    <CompactionsPanel
      token="secret-token"
      sse={{} as Props['sse']}
      onAuthRejected={onAuthRejected}
      replayEpoch={replayEpoch}
    />
  );
}

const text = (testId: string) => screen.getByTestId(testId).textContent;
const coverage = (sessionsExcluded: number) => ({
  sessionsExcluded,
  sessionsQuarantined: 0,
  sessionsStale: 0,
});

async function show(body = compactions()) {
  fetchMock.mockImplementation(() => Promise.resolve(jsonResponse(200, body)));
  const rendered = render(panel());
  await screen.findByTestId('limits-compactions');
  return rendered;
}

function rows(name: string): (string | null)[][] {
  return [...screen.getByRole('table', { name }).querySelectorAll('tbody tr')].map((row) =>
    [...row.querySelectorAll('td')].map((cell) => cell.textContent),
  );
}

describe('CompactionsPanel', () => {
  it('reads the last 24 hours with the Bearer header', async () => {
    await show();
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe('/api/compactions?hours=24&limit=50');
    expect(new Headers(init.headers).get('authorization')).toBe('Bearer secret-token');
    expect(text('limits-compactions-provenance')).toContain(
      '2026-04-01 00:30 UTC to 2026-04-02 00:30 UTC, read just now.',
    );
  });

  it('shows one row per session and one per agent', async () => {
    await show();
    expect(text('limits-compactions-summary')).toBe(
      '2 compactions of 1 agent in 1 session. Tokens dropped: 151.0k (1 of 2). Time spent compacting: 2m 05s (1 of 2).',
    );
    expect(rows('compactions per session')).toEqual([
      ['session-1', '2', '1', 'none', '151.0k (1 of 2)', '2m 05s (1 of 2)', '2026-04-02 00:10 UTC'],
    ]);
    expect(rows('compactions per agent')).toEqual([
      [
        'Explore synthetic search',
        'session-1',
        '2',
        '151.0k (1 of 2)',
        '2m 05s (1 of 2)',
        '2026-04-02 00:10 UTC',
        '160.0k to 9,000',
        'auto',
      ],
    ]);
    expect(screen.getAllByRole('link').map((link) => link.getAttribute('href'))).toEqual([
      '#/sessions/session-1',
      '#/sessions/session-1',
    ]);
    for (const absent of ['sessions-slice', 'agents-slice', 'coverage', 'empty']) {
      expect(screen.queryByTestId(`limits-compactions-${absent}`)).toBeNull();
    }
  });

  it('says that nothing is thrashing, and what the word means', async () => {
    await show();
    const line = screen.getByTestId('limits-compactions-thrashing');
    expect(line.className).toBe('muted');
    expect(line.textContent).toContain('No agents are thrashing in this period.');
    expect(line.textContent).toContain('within 3 requests of a compaction, 3 times in a row');
  });

  it('marks a thrashing agent and its session', async () => {
    const [session] = compactions().sessions;
    const read = compactions({
      thrashingAgentCount: 1,
      sessions: [{ ...(session as NonNullable<typeof session>), thrashingAgents: 1 }],
      agents: [compactionAgent({ thrashing: true })],
    });
    const { unmount } = await show(read);
    const line = screen.getByTestId('limits-compactions-thrashing');
    expect(line.className).toBe('truncation-banner');
    expect(line.textContent).toContain('1 agent is thrashing in this period.');
    expect(rows('compactions per session')[0]?.[3]).toBe('1');
    expect(rows('compactions per agent')[0]?.[0]).toBe('Explore synthetic search thrashing');
    unmount();
    await show({ ...read, thrashingAgentCount: 2 });
    expect(text('limits-compactions-thrashing')).toContain('2 agents are thrashing');
  });

  it('says what was not recorded', async () => {
    const agent = compactionAgent({
      type: null,
      subagentType: null,
      description: null,
      dropped: { tokens: 0, compactions: 0 },
      duration: { ms: 0, compactions: 0 },
      latest: {
        at: '2026-04-02T00:10:00.000Z',
        trigger: null,
        tokensBefore: null,
        tokensAfter: null,
        durationMs: null,
      },
    });
    await show(compactions({ agents: [agent] }));
    const [row] = rows('compactions per agent');
    expect(row?.[0]).toBe('agent not stored');
    expect([row?.[3], row?.[4], row?.[6], row?.[7]]).toEqual(Array(4).fill('not recorded'));
  });

  it('says when nothing was compacted', async () => {
    await show(compactions({ compactionCount: 0, sessions: [], agents: [] }));
    expect(text('limits-compactions-empty')).toBe('No compaction was recorded in this period.');
    expect(screen.queryByRole('table')).toBeNull();
  });

  it('says how many rows it lists of how many', async () => {
    await show(compactions({ sessionCount: 60, agentCount: 70 }));
    expect(text('limits-compactions-sessions-slice')).toContain('Showing 1 of 60 sessions');
    expect(text('limits-compactions-agents-slice')).toContain('Showing 1 of 70 agents');
  });

  it('reads another period', async () => {
    await show();
    fireEvent.change(screen.getByLabelText('Compacted in'), { target: { value: '168' } });
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(2));
    expect(fetchMock.mock.calls[1]?.[0]).toBe('/api/compactions?hours=168&limit=50');
  });

  it.each([
    [
      1,
      '1 session could not be ingested on the latest attempt, so compactions may be missing here.',
    ],
    [
      2,
      '2 sessions could not be ingested on the latest attempt, so compactions may be missing here.',
    ],
  ])('says that %i sessions could not be ingested', async (count, message) => {
    await show(compactions({ coverage: coverage(count) }));
    expect(text('limits-compactions-coverage')).toBe(message);
  });

  it('prints an impossible count as impossible and stays silent on none', async () => {
    const { unmount } = await show(compactions({ coverage: coverage(-1) }));
    expect(text('limits-compactions-coverage')).toContain(
      'The count of sessions that could not be ingested is ',
    );
    unmount();
    await show(compactions({ coverage: coverage(0) }));
    expect(screen.queryByTestId('limits-compactions-coverage')).toBeNull();
  });

  it('offers a retry after an error', async () => {
    fetchMock.mockImplementation(() => Promise.resolve(jsonResponse(500, { error: 'boom' })));
    render(panel());
    expect((await screen.findByTestId('limits-compactions-error')).textContent).toContain(
      'Could not load compactions: ',
    );
    fetchMock.mockImplementation(() => Promise.resolve(jsonResponse(200, compactions())));
    fireEvent.click(screen.getByRole('button', { name: 'Retry compactions' }));
    expect(await screen.findByTestId('limits-compactions')).toBeDefined();
  });

  it('hands a refused token up', async () => {
    fetchMock.mockImplementation(() => Promise.resolve(jsonResponse(401, {})));
    render(panel());
    await waitFor(() => expect(onAuthRejected).toHaveBeenCalledTimes(1));
  });

  it('reads again on Refresh and when a replay ends', async () => {
    const { rerender } = await show();
    fireEvent.click(screen.getByRole('button', { name: 'Refresh compactions' }));
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(2));
    rerender(panel(1));
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(3));
  });

  it('drops an answer that arrives after it is gone', async () => {
    let answer: (response: Response) => void = () => undefined;
    fetchMock.mockImplementation(() => new Promise<Response>((resolve) => (answer = resolve)));
    const { unmount } = render(panel());
    unmount();
    await act(async () => {
      answer(jsonResponse(401, {}));
      await Promise.resolve();
    });
    expect(onAuthRejected).not.toHaveBeenCalled();
  });

  it('says that an old read is remembered', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    await show();
    expect(screen.getByTestId('limits-compactions-provenance').className).toBe(
      'muted card-provenance',
    );
    act(() => {
      vi.advanceTimersByTime(CLOCK_INTERVAL_MS + 60 * 60_000);
    });
    expect(screen.getByTestId('limits-compactions-provenance').className).toBe('truncation-banner');
    expect(text('limits-compactions-provenance')).toContain('compactions since are not in it');
  });
});
