/** The Limits page's open usage windows (LIM-4). fetch is mocked. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { CLOCK_INTERVAL_MS } from '../src/clock';
import { LimitWindowsPanel } from '../src/views/limits/LimitWindowsPanel';
import { jsonResponse, limitWindow, limitWindows } from './fixtures';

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

type Props = Parameters<typeof LimitWindowsPanel>[0];

function panel(replayEpoch = 0) {
  return (
    <LimitWindowsPanel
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

async function show(body = limitWindows()) {
  fetchMock.mockImplementation(() => Promise.resolve(jsonResponse(200, body)));
  const rendered = render(panel());
  await screen.findByTestId('limits-windows');
  return rendered;
}

function rows(name: string): (string | null)[][] {
  return [...screen.getByRole('table', { name }).querySelectorAll('tbody tr')].map((row) =>
    [...row.querySelectorAll('td')].map((cell) => cell.textContent),
  );
}

describe('LimitWindowsPanel', () => {
  it('reads the windows with the Bearer header', async () => {
    await show();
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe('/api/limits/windows');
    expect(new Headers(init.headers).get('Authorization')).toBe('Bearer secret-token');
    expect(text('limits-windows-provenance')).toContain('Worked out for 2026-04-02 01:00 UTC');
  });

  it('prints each open window with its times, its usage and what it rests on', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true, now: Date.parse('2026-04-02T01:00:00Z') });
    await show();
    const [fiveHour, sevenDay] = rows('usage windows now');
    expect(fiveHour?.slice(0, 3)).toEqual(['5 hours', 'estimate', '2026-04-02 00:00 UTC']);
    expect(fiveHour?.[3]).toMatch(/^2026-04-02 05:00 UTC, in /);
    expect(fiveHour?.slice(4)).toEqual([
      '42',
      '1,200',
      '34.0k',
      '5,600',
      '780.0k',
      'reset seen in a refusal, 2026-04-01 17:30 UTC',
    ]);
    expect(sevenDay?.slice(0, 2)).toEqual(['7 days', 'observed']);
  });

  it('prints dashes, not zeros, for a window that is not open', async () => {
    await show(
      limitWindows({
        windows: [
          limitWindow({
            state: 'idle',
            startsAt: null,
            resetsAt: null,
            anchor: null,
            usage: null,
          }),
        ],
      }),
    );
    expect(rows('usage windows now')).toEqual([
      ['5 hours', 'none open', '-', '-', '-', '-', '-', '-', '-', 'no reset recorded'],
    ]);
  });

  it('prints the last /usage answer with its time', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true, now: Date.parse('2026-04-07T00:00:00Z') });
    await show();
    expect(text('limits-windows-snapshot')).toContain('Last /usage answer, 2026-04-01 12:00 UTC.');
    expect(rows('last /usage answer')).toEqual([
      ['7 days, all models', '41.5%', '2026-04-06 04:00 UTC, passed: that window is over'],
    ]);
  });

  it('says when no /usage answer is recorded', async () => {
    await show(limitWindows({ snapshot: null }));
    expect(text('limits-windows-no-snapshot')).toContain('no percentage is shown');
    expect(screen.queryByTestId('limits-windows-snapshot')).toBeNull();
  });

  it('mentions usage without a time only when there is some', async () => {
    const { unmount } = await show();
    expect(screen.queryByTestId('limits-windows-untimed')).toBeNull();
    unmount();
    await show(limitWindows({ untimedUsage: true }));
    expect(text('limits-windows-untimed')).toBe(
      'Some recorded usage has no time, so it is in no window.',
    );
  });

  it.each([
    [1, '1 session could not be ingested on the latest attempt, so usage may be missing here.'],
    [2, '2 sessions could not be ingested on the latest attempt, so usage may be missing here.'],
  ])('says that %i sessions could not be ingested', async (count, message) => {
    await show(limitWindows({ coverage: coverage(count) }));
    expect(text('limits-windows-coverage')).toBe(message);
  });

  it('prints an impossible count as impossible and stays silent on none', async () => {
    const { unmount } = await show(limitWindows({ coverage: coverage(-1) }));
    expect(text('limits-windows-coverage')).toContain(
      'The count of sessions that could not be ingested is ',
    );
    unmount();
    await show(limitWindows({ coverage: coverage(0) }));
    expect(screen.queryByTestId('limits-windows-coverage')).toBeNull();
  });

  it('offers a retry after an error', async () => {
    fetchMock.mockImplementation(() => Promise.resolve(jsonResponse(500, { error: 'boom' })));
    render(panel());
    expect((await screen.findByTestId('limits-windows-error')).textContent).toContain(
      'Could not load the usage windows: ',
    );
    fetchMock.mockImplementation(() => Promise.resolve(jsonResponse(200, limitWindows())));
    fireEvent.click(screen.getByRole('button', { name: 'Retry usage windows' }));
    expect(await screen.findByTestId('limits-windows')).toBeDefined();
  });

  it('hands a refused token up', async () => {
    fetchMock.mockImplementation(() => Promise.resolve(jsonResponse(401, {})));
    render(panel());
    await waitFor(() => expect(onAuthRejected).toHaveBeenCalledTimes(1));
  });

  it('reads again on Refresh and when a replay ends', async () => {
    const { rerender } = await show();
    fireEvent.click(screen.getByRole('button', { name: 'Refresh usage windows' }));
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
    expect(screen.getByTestId('limits-windows-provenance').className).toBe('muted card-provenance');
    act(() => {
      vi.advanceTimersByTime(CLOCK_INTERVAL_MS + 60 * 60_000);
    });
    expect(screen.getByTestId('limits-windows-provenance').className).toBe('truncation-banner');
    expect(text('limits-windows-provenance')).toContain('usage since is not in it');
  });
});
