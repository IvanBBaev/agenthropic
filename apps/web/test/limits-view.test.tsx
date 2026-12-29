/**
 * The Limits view and its throughput panel (LIM-1). fetch is mocked. The other
 * panels' reads never answer here; each has its own `*-panel.test.tsx`.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { CLOCK_INTERVAL_MS } from '../src/clock';
import { LimitsView } from '../src/views/LimitsView';
import { idleThroughput, jsonResponse, throughput } from './fixtures';

const fetchMock = vi.fn();
const onAuthRejected = vi.fn();

beforeEach(() => {
  fetchMock.mockReset();
  onAuthRejected.mockReset();
  vi.stubGlobal('fetch', (url: string, init: RequestInit) =>
    ['/api/context', '/api/compactions', '/api/limits/'].some((path) => url.startsWith(path))
      ? new Promise<Response>(() => undefined)
      : (fetchMock(url, init) as Promise<Response>),
  );
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

type Props = Parameters<typeof LimitsView>[0];

function view(replayEpoch = 0) {
  return (
    <LimitsView
      token="secret-token"
      sse={{} as Props['sse']}
      onAuthRejected={onAuthRejected}
      replayEpoch={replayEpoch}
    />
  );
}

const urls = () => fetchMock.mock.calls.map(([url]) => String(url));

async function show(body = throughput()) {
  fetchMock.mockImplementation(() => Promise.resolve(jsonResponse(200, body)));
  const rendered = render(view());
  await screen.findByTestId('limits-throughput');
  return rendered;
}

describe('LimitsView', () => {
  it('says that it shows usage and does not know the limits of the plan', async () => {
    await show();
    expect(screen.getByTestId('limits-scope').textContent).toBe(
      'This page shows what was used. It does not know the limits of your plan, so it cannot say how much is left.',
    );
  });

  it('mounts the context panel under the throughput', async () => {
    await show();
    expect(screen.getByText('Loading context sizes…')).toBeDefined();
  });

  it('mounts the windows open now', async () => {
    await show();
    expect(screen.getByText('Loading usage windows…')).toBeDefined();
  });

  it('mounts the compactions', async () => {
    await show();
    expect(screen.getByText('Loading compactions…')).toBeDefined();
  });

  it('mounts the log of limits reached', async () => {
    await show();
    expect(screen.getByText('Loading limits reached…')).toBeDefined();
  });

  it('reads the last 24 hours with the Bearer header and draws three charts', async () => {
    await show();
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe('/api/throughput?hours=24');
    expect(new Headers(init.headers).get('authorization')).toBe('Bearer secret-token');

    const titles = (name: string) =>
      [...screen.getByRole('img', { name }).querySelectorAll('rect title')].map(
        (title) => title.textContent,
      );
    expect(titles('tokens per minute, all sessions')).toEqual([
      '2026-04-02 00:00 UTC: 210 tokens',
      '2026-04-02 00:01 UTC: 60 tokens',
    ]);
    expect(titles('requests per minute, all sessions')).toEqual([
      '2026-04-02 00:00 UTC: 1 request',
      '2026-04-02 00:01 UTC: 4 requests',
    ]);
    expect(titles('agents working at once, all sessions')).toEqual([
      '2026-04-02 00:00 UTC: 1 agent',
      '2026-04-02 00:01 UTC: 3 agents',
    ]);
    for (const chart of screen.getAllByRole('img')) {
      const summary = document.getElementById(chart.getAttribute('aria-describedby') as string);
      expect(summary?.textContent).toContain('The highest is');
    }
  });

  it('prints the five peaks with their minute', async () => {
    await show();
    const peak = (measure: string) => screen.getByTestId(`limits-peak-${measure}`).textContent;
    expect(peak('freshInput')).toBe('Peak fresh input / min210in 2026-04-02 00:00 UTC');
    expect(peak('output')).toContain('120in 2026-04-02 00:01');
    expect(peak('cacheRead')).toContain('1,500in 2026-04-02 00:01');
    expect(peak('requests')).toContain('4in 2026-04-02 00:01');
    expect(peak('agents')).toContain('3in 2026-04-02 00:01');
  });

  it('draws the chosen token kind', async () => {
    await show();
    fireEvent.change(screen.getByLabelText('Draw'), { target: { value: 'output' } });
    const chart = screen.getByRole('img', { name: 'tokens per minute, all sessions' });
    expect(chart.querySelector('rect title')?.textContent).toBe('2026-04-02 00:00 UTC: 20 tokens');
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('says that an idle window has nothing, and draws no bar', async () => {
    await show(idleThroughput());
    expect(document.querySelectorAll('rect')).toHaveLength(0);
    expect(screen.getByTestId('limits-peak-agents').textContent).toContain(
      'nonenothing recorded in this window',
    );
  });

  it('reads again for another window, on Refresh and when the replay ends', async () => {
    const { rerender } = await show();
    fireEvent.change(screen.getByLabelText('Window'), { target: { value: '168' } });
    await waitFor(() => expect(urls()).toHaveLength(2));
    expect(urls()[1]).toBe('/api/throughput?hours=168');
    fireEvent.click(screen.getByRole('button', { name: 'Refresh throughput' }));
    await waitFor(() => expect(urls()).toHaveLength(3));
    rerender(view(1));
    await waitFor(() => expect(urls()).toHaveLength(4));
    expect(urls()[3]).toBe('/api/throughput?hours=168');
  });

  it('names the served window and ages the read', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    await show();
    const line = screen.getByTestId('limits-throughput-provenance');
    expect(line.textContent).toContain(
      '2026-04-02 00:00 UTC to 2026-04-02 00:02 UTC, read just now.',
    );
    act(() => {
      vi.advanceTimersByTime(CLOCK_INTERVAL_MS * 20);
    });
    expect(line.className).toBe('truncation-banner');
    expect(line.textContent).toContain('remembered, not observed');
    expect(document.getElementById('limits-summary-agents')?.textContent).toContain('As read');
  });

  it('names what the figures leave out', async () => {
    const coverage = (sessionsExcluded: number) => ({
      sessionsExcluded,
      sessionsQuarantined: 0,
      sessionsStale: 0,
    });
    await show(throughput({ coverage: coverage(0) }));
    expect(screen.queryByTestId('limits-coverage')).toBeNull();
    expect(screen.queryByTestId('limits-untimed')).toBeNull();
    cleanup();
    await show(throughput({ coverage: coverage(1), untimedUsage: true }));
    expect(screen.getByTestId('limits-coverage').textContent).toBe(
      '1 session could not be ingested on the latest attempt, so every figure here is a lower bound.',
    );
    expect(screen.getByTestId('limits-untimed').textContent).toContain('has no timestamp');
    cleanup();
    await show(throughput({ coverage: coverage(2) }));
    expect(screen.getByTestId('limits-coverage').textContent).toContain('2 sessions could not');
    cleanup();
    await show(throughput({ coverage: coverage(-1) }));
    expect(screen.getByTestId('limits-coverage').textContent).toContain('may be incomplete');
  });

  it('shows a failed read and retries it', async () => {
    fetchMock.mockResolvedValue(jsonResponse(500, {}));
    render(view());
    expect(screen.getByText('Loading throughput…')).toBeDefined();
    const error = await screen.findByTestId('limits-throughput-error');
    expect(error.textContent).toContain('Could not load throughput:');
    fetchMock.mockResolvedValue(jsonResponse(200, throughput()));
    fireEvent.click(screen.getByRole('button', { name: 'Retry throughput' }));
    await screen.findByTestId('limits-throughput');
  });

  it('hands a rejected token to the shell', async () => {
    fetchMock.mockResolvedValue(jsonResponse(401, {}));
    render(view());
    await waitFor(() => expect(onAuthRejected).toHaveBeenCalledTimes(1));
  });

  it('drops an answer that lands after the view is gone', async () => {
    let resolve: (response: Response) => void = () => undefined;
    fetchMock.mockReturnValue(
      new Promise<Response>((done) => {
        resolve = done;
      }),
    );
    render(view()).unmount();
    await act(async () => {
      resolve(jsonResponse(401, {}));
      await Promise.resolve();
    });
    expect(onAuthRejected).not.toHaveBeenCalled();
  });
});
