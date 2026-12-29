/** The Limits page's log of limits reached (LIM-3). fetch is mocked. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { CLOCK_INTERVAL_MS } from '../src/clock';
import { LimitHitsPanel } from '../src/views/limits/LimitHitsPanel';
import { jsonResponse, limitHit, limitHits } from './fixtures';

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

type Props = Parameters<typeof LimitHitsPanel>[0];

function panel(replayEpoch = 0) {
  return (
    <LimitHitsPanel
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

async function show(body = limitHits()) {
  fetchMock.mockImplementation(() => Promise.resolve(jsonResponse(200, body)));
  const rendered = render(panel());
  await screen.findByTestId('limits-hits');
  return rendered;
}

function rows(): (string | null)[][] {
  return [...screen.getByRole('table').querySelectorAll('tbody tr')].map((row) =>
    [...row.querySelectorAll('td')].map((cell) => cell.textContent),
  );
}

describe('LimitHitsPanel', () => {
  it('reads the log with the Bearer header', async () => {
    await show();
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe('/api/limits/hits?limit=50');
    expect(new Headers(init.headers).get('authorization')).toBe('Bearer secret-token');
  });

  it('shows one row per limit: when, which window, the reset and the extra usage', async () => {
    await show();
    expect(text('limits-hits-summary')).toBe('1 limit reached, 3 requests refused.');
    expect(rows()).toEqual([
      [
        '2026-04-02 00:10 UTC',
        '2026-04-02 00:12 UTC',
        '5 hours',
        '2026-04-02 03:00 UTC, passed',
        '3',
        '2',
        '1',
        'Explore synthetic search session-1',
        'rejected (org_level_disabled)',
      ],
    ]);
    expect(screen.getByRole('link').getAttribute('href')).toBe('#/sessions/session-1');
    for (const absent of ['slice', 'coverage', 'without-reset', 'empty']) {
      expect(screen.queryByTestId(`limits-hits-${absent}`)).toBeNull();
    }
  });

  it('says what a hit did not record', async () => {
    const hit = limitHit({
      window: null,
      first: {
        sessionId: 'session-1',
        agentId: 'agent-9',
        type: null,
        subagentType: null,
        description: null,
      },
      overage: { status: null, disabledReason: null, using: null },
    });
    await show(limitHits({ hits: [hit] }));
    const [row] = rows();
    expect(row?.[2]).toBe('not recorded');
    expect(row?.[7]).toBe('agent not stored session-1');
    expect(row?.[8]).toBe('not recorded');
  });

  it('says when no limit was reached', async () => {
    await show(limitHits({ hitCount: 0, refusalCount: 0, hits: [] }));
    expect(text('limits-hits-empty')).toBe('No request refused by a usage limit is recorded.');
    expect(screen.queryByRole('table')).toBeNull();
  });

  it('says how many limits it lists of how many', async () => {
    await show(limitHits({ hitCount: 60 }));
    expect(text('limits-hits-slice')).toBe('Showing 1 of 60 limits, the most recent first.');
  });

  it('counts refusals without a reset time apart', async () => {
    const lastAt = '2026-04-01T09:00:00.000Z';
    const { unmount } = await show(
      limitHits({
        hitCount: 0,
        refusalCount: 2,
        withoutReset: { refusals: 2, lastAt },
        hits: [],
      }),
    );
    expect(text('limits-hits-without-reset')).toBe(
      '2 refused requests recorded no reset time, the last at 2026-04-01 09:00 UTC. Which limit refused them is not known, so they are in no row.',
    );
    expect(text('limits-hits-summary')).toBe('0 limits reached, 2 requests refused.');
    unmount();
    await show(limitHits({ withoutReset: { refusals: 1, lastAt } }));
    expect(text('limits-hits-without-reset')).toContain('1 refused request recorded');
  });

  it.each([
    [1, '1 session could not be ingested on the latest attempt, so limits may be missing here.'],
    [2, '2 sessions could not be ingested on the latest attempt, so limits may be missing here.'],
  ])('says that %i sessions could not be ingested', async (count, message) => {
    await show(limitHits({ coverage: coverage(count) }));
    expect(text('limits-hits-coverage')).toBe(message);
  });

  it('prints an impossible count as impossible and stays silent on none', async () => {
    const { unmount } = await show(limitHits({ coverage: coverage(-1) }));
    expect(text('limits-hits-coverage')).toContain(
      'The count of sessions that could not be ingested is ',
    );
    unmount();
    await show(limitHits({ coverage: coverage(0) }));
    expect(screen.queryByTestId('limits-hits-coverage')).toBeNull();
  });

  it('offers a retry after an error', async () => {
    fetchMock.mockImplementation(() => Promise.resolve(jsonResponse(500, { error: 'boom' })));
    render(panel());
    expect((await screen.findByTestId('limits-hits-error')).textContent).toContain(
      'Could not load the limits reached: ',
    );
    fetchMock.mockImplementation(() => Promise.resolve(jsonResponse(200, limitHits())));
    fireEvent.click(screen.getByRole('button', { name: 'Retry limits reached' }));
    expect(await screen.findByTestId('limits-hits')).toBeDefined();
  });

  it('hands a refused token up', async () => {
    fetchMock.mockImplementation(() => Promise.resolve(jsonResponse(401, {})));
    render(panel());
    await waitFor(() => expect(onAuthRejected).toHaveBeenCalledTimes(1));
  });

  it('reads again on Refresh and when a replay ends', async () => {
    const { rerender } = await show();
    fireEvent.click(screen.getByRole('button', { name: 'Refresh limits reached' }));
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
    expect(screen.getByTestId('limits-hits-provenance').className).toBe('muted card-provenance');
    act(() => {
      vi.advanceTimersByTime(CLOCK_INTERVAL_MS + 60 * 60_000);
    });
    expect(screen.getByTestId('limits-hits-provenance').className).toBe('truncation-banner');
    expect(text('limits-hits-provenance')).toContain('limits reached since are not in it');
  });
});
