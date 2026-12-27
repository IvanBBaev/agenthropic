/** The Limits page's context panel (LIM-2). fetch is mocked. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { CLOCK_INTERVAL_MS } from '../src/clock';
import { ContextPanel } from '../src/views/limits/ContextPanel';
import { context, contextRequest, jsonResponse } from './fixtures';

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

type Props = Parameters<typeof ContextPanel>[0];

function panel(replayEpoch = 0) {
  return (
    <ContextPanel
      token="secret-token"
      sse={{} as Props['sse']}
      onAuthRejected={onAuthRejected}
      replayEpoch={replayEpoch}
    />
  );
}

const urls = () => fetchMock.mock.calls.map(([url]) => String(url));
const text = (testId: string) => screen.getByTestId(testId).textContent;

async function show(body = context()) {
  fetchMock.mockImplementation(() => Promise.resolve(jsonResponse(200, body)));
  const rendered = render(panel());
  await screen.findByTestId('limits-context');
  return rendered;
}

/** The cell texts of a table's body rows. */
function rows(name: string): (string | null)[][] {
  const table = screen.getByRole('table', { name, hidden: true });
  return [...table.querySelectorAll('tbody tr')].map((row) =>
    [...row.querySelectorAll('td')].map((cell) => cell.textContent),
  );
}

describe('ContextPanel', () => {
  it('reads the last 24 hours with the Bearer header', async () => {
    await show();
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe('/api/context?hours=24&limit=50');
    expect(new Headers(init.headers).get('authorization')).toBe('Bearer secret-token');
  });

  it('shows each agent with its latest and largest context beside the window', async () => {
    await show();
    expect(text('limits-context-summary')).toBe(
      '2 requests by 1 agent. The largest carried 100.0k, 25% of 400.0k (default), at 2026-04-02 00:01 UTC.',
    );
    expect(rows('context per agent')).toEqual([
      [
        'Explore synthetic search',
        'session-1',
        '2',
        '2,000 under 1%',
        '100.0k 25%',
        '400.0k (default) synthetic-model-a',
      ],
    ]);
    const table = screen.getByRole('table', { name: 'context per agent' });
    expect(within(table).getByRole('link').getAttribute('href')).toContain('session-1');
    expect(screen.queryByTestId('limits-context-agents-slice')).toBeNull();
    expect(screen.queryByTestId('limits-context-requests-slice')).toBeNull();
  });

  it('lists the newest requests with their split', async () => {
    await show();
    expect(rows('context per request')).toEqual([
      [
        '2026-04-02 00:02 UTC',
        'session-1',
        'agent-1',
        '500',
        '0',
        '1,500',
        '2,000 under 1%',
        '400.0k (default)',
      ],
      [
        '2026-04-02 00:01 UTC',
        'session-1',
        'agent-1',
        '1,000',
        '95.0k',
        '4,000',
        '100.0k 25%',
        '400.0k (default)',
      ],
    ]);
  });

  it('names an unrecorded agent, a missing time and a missing window, and what is cut', async () => {
    const bare = contextRequest({
      agentId: null,
      at: null,
      window: { tokens: null, source: 'default' },
    });
    await show(
      context({
        requestCount: 1,
        agentCount: 2,
        largest: bare,
        agents: [
          {
            sessionId: 'session-1',
            agentId: null,
            type: null,
            subagentType: null,
            description: null,
            requests: 1,
            latest: bare,
            largest: bare,
          },
        ],
        requests: [],
      }),
    );
    expect(text('limits-context-summary')).toContain(
      '1 request by 2 agents. The largest carried 100.0k, no default known, at no timestamp.',
    );
    expect(rows('context per agent')[0]).toEqual([
      'agent not recorded',
      'session-1',
      '1',
      '100.0k',
      '100.0k',
      'no default known synthetic-model-a',
    ]);
    expect(text('limits-context-agents-slice')).toContain('Showing 1 of 2 agents');
    expect(text('limits-context-requests-slice')).toContain('Showing 0 of 1 requests');
    cleanup();
    await show(context({ requests: [bare] }));
    expect(rows('context per request')[0]?.slice(0, 3)).toEqual([
      'no timestamp',
      'session-1',
      'agent not recorded',
    ]);
    cleanup();
    const [agent] = context().agents;
    await show(context({ agents: [{ ...agent!, description: null }] }));
    expect(rows('context per agent')[0]?.[0]).toBe('Explore');
  });

  it('says what the windows rest on and what the server cannot see', async () => {
    await show(context({ settings: { file: 'missing', autoCompact: true } }));
    expect(text('limits-context-settings')).toContain('were not found');
    expect(text('limits-context-settings')).toContain('a request can be above the window shown');
  });

  it('says that an empty period has no request, and draws no table', async () => {
    await show(
      context({ requestCount: 0, agentCount: 0, largest: null, agents: [], requests: [] }),
    );
    expect(text('limits-context-empty')).toBe('No request was recorded in this period.');
    expect(screen.queryByRole('table')).toBeNull();
  });

  it('reads again for another period, on Refresh and when the replay ends', async () => {
    const { rerender } = await show();
    fireEvent.change(screen.getByLabelText('Period'), { target: { value: '168' } });
    await waitFor(() => expect(urls()).toHaveLength(2));
    expect(urls()[1]).toBe('/api/context?hours=168&limit=50');
    fireEvent.click(screen.getByRole('button', { name: 'Refresh context' }));
    await waitFor(() => expect(urls()).toHaveLength(3));
    rerender(panel(1));
    await waitFor(() => expect(urls()).toHaveLength(4));
  });

  it('names the served period and ages the read', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    await show();
    const line = screen.getByTestId('limits-context-provenance');
    expect(line.textContent).toContain(
      '2026-04-01 00:03 UTC to 2026-04-02 00:03 UTC, read just now.',
    );
    act(() => {
      vi.advanceTimersByTime(CLOCK_INTERVAL_MS * 20);
    });
    expect(line.className).toBe('truncation-banner');
    expect(line.textContent).toContain('remembered, not observed');
  });

  it('names what the figures leave out', async () => {
    const coverage = (sessionsExcluded: number) => ({
      sessionsExcluded,
      sessionsQuarantined: 0,
      sessionsStale: 0,
    });
    await show(context({ coverage: coverage(0) }));
    expect(screen.queryByTestId('limits-context-coverage')).toBeNull();
    expect(screen.queryByTestId('limits-context-untimed')).toBeNull();
    cleanup();
    await show(context({ coverage: coverage(1), untimedUsage: true }));
    expect(text('limits-context-coverage')).toContain('1 session could not be ingested');
    expect(text('limits-context-untimed')).toContain('has no timestamp');
    cleanup();
    await show(context({ coverage: coverage(2) }));
    expect(text('limits-context-coverage')).toContain('2 sessions could not');
    cleanup();
    await show(context({ coverage: coverage(-1) }));
    expect(text('limits-context-coverage')).toContain('a count that cannot be right');
  });

  it('shows a failed read and retries it', async () => {
    fetchMock.mockResolvedValue(jsonResponse(500, {}));
    render(panel());
    expect(screen.getByText('Loading context sizes…')).toBeDefined();
    const error = await screen.findByTestId('limits-context-error');
    expect(error.textContent).toContain('Could not load context sizes:');
    fetchMock.mockResolvedValue(jsonResponse(200, context()));
    fireEvent.click(screen.getByRole('button', { name: 'Retry context' }));
    await screen.findByTestId('limits-context');
  });

  it('hands a rejected token to the shell', async () => {
    fetchMock.mockResolvedValue(jsonResponse(401, {}));
    render(panel());
    await waitFor(() => expect(onAuthRejected).toHaveBeenCalledTimes(1));
  });

  it('drops an answer that lands after the panel is gone', async () => {
    let resolve: (response: Response) => void = () => undefined;
    fetchMock.mockReturnValue(
      new Promise<Response>((done) => {
        resolve = done;
      }),
    );
    render(panel()).unmount();
    await act(async () => {
      resolve(jsonResponse(401, {}));
      await Promise.resolve();
    });
    expect(onAuthRejected).not.toHaveBeenCalled();
  });
});
