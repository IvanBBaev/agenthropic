/** The System page's MCP server panel (LAT-8). fetch is mocked. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { CLOCK_INTERVAL_MS } from '../src/clock';
import { McpProblemsPanel } from '../src/views/system/McpProblemsPanel';
import { jsonResponse, mcpProblems, mcpServerProblems } from './fixtures';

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

type Props = Parameters<typeof McpProblemsPanel>[0];

function panel(replayEpoch = 0) {
  return (
    <McpProblemsPanel
      token="secret-token"
      sse={{} as Props['sse']}
      onAuthRejected={onAuthRejected}
      replayEpoch={replayEpoch}
    />
  );
}

const text = (id: string) => screen.getByTestId(`system-mcp-${id}`).textContent;
const answer = (status: number, body: unknown) =>
  fetchMock.mockImplementation(() => Promise.resolve(jsonResponse(status, body)));

async function show(body = mcpProblems()) {
  answer(200, body);
  const rendered = render(panel());
  await screen.findByTestId('system-mcp-problems');
  return rendered;
}

const rows = (): (string | null)[][] =>
  [...screen.getByRole('table').querySelectorAll('tbody tr')].map((row) =>
    [...row.querySelectorAll('td')].map((cell) => cell.textContent),
  );

const lastUrl = () => fetchMock.mock.lastCall?.[0] as string;

describe('McpProblemsPanel', () => {
  it('reads the last 24 hours with the Bearer header', async () => {
    await show();
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe('/api/mcp/problems?hours=24&limit=50');
    expect(new Headers(init.headers).get('authorization')).toBe('Bearer secret-token');
    expect(text('provenance')).toContain(
      '2026-04-01 00:30 UTC to 2026-04-02 00:30 UTC, read just now.',
    );
  });

  it('shows each server, and says what the times count and what is not recorded', async () => {
    await show();
    expect(text('summary')).toBe(
      '1 server was pending or failed in 2 sessions, recorded 43 times.',
    );
    expect(text('times-note')).toContain('count those records and not connection attempts');
    expect(text('limits-note')).toContain('does not mean it is healthy');
    expect(rows()).toEqual([
      ['server-1', '2', '1', '2', '3', '40', 'ECONNREFUSED', '2026-04-02 00:10 UTC', 'session-1'],
    ]);
    expect(screen.getByRole('table').querySelector('a')?.getAttribute('href')).toBe(
      '#/sessions/session-1',
    );
    for (const absent of ['slice', 'coverage', 'empty']) {
      expect(screen.queryByTestId(`system-mcp-${absent}`)).toBeNull();
    }
  });

  it('counts a server without a name, and says how many rows it lists of how many', async () => {
    await show(mcpProblems({ serverCount: 60, servers: [mcpServerProblems({ server: null })] }));
    expect(rows()[0]?.[0]).toBe('server not named');
    expect(text('slice')).toBe('Showing 1 of 60 servers, the most sessions first.');
  });

  it('does not call the servers healthy when nothing was recorded', async () => {
    await show(mcpProblems({ sessionCount: 0, times: 0, serverCount: 0, servers: [] }));
    expect(text('empty')).toBe('No MCP server was recorded as pending or failed here.');
    expect(text('limits-note')).toContain('does not mean it is healthy');
    expect(screen.queryByRole('table')).toBeNull();
  });

  it('reads another period', async () => {
    await show();
    fireEvent.change(screen.getByLabelText('MCP server problems in'), { target: { value: '168' } });
    await waitFor(() => expect(lastUrl()).toBe('/api/mcp/problems?hours=168&limit=50'));
  });

  it.each([
    [1, '1 session could not be ingested on the latest attempt, so MCP server problems may be'],
    [2, '2 sessions could not be ingested on the latest attempt, so MCP server problems may be'],
    [-1, 'The count of sessions that could not be ingested is '],
  ])('says that %i sessions could not be ingested', async (sessionsExcluded, message) => {
    const coverage = { sessionsExcluded, sessionsQuarantined: 0, sessionsStale: 0 };
    await show(mcpProblems({ coverage }));
    expect(text('coverage')).toContain(message);
  });

  it('offers a retry after an error, and keeps the period', async () => {
    answer(500, { error: 'boom' });
    render(panel());
    await screen.findByTestId('system-mcp-error');
    expect(text('error')).toContain('Could not load MCP server problems: ');
    expect(screen.getByLabelText('MCP server problems in')).toBeDefined();
    answer(200, mcpProblems());
    fireEvent.click(screen.getByRole('button', { name: 'Retry MCP server problems' }));
    expect(await screen.findByTestId('system-mcp-problems')).toBeDefined();
  });

  it('hands a refused token up', async () => {
    answer(401, {});
    render(panel());
    await waitFor(() => expect(onAuthRejected).toHaveBeenCalledTimes(1));
  });

  it('reads again on Refresh and when a replay ends', async () => {
    const { rerender } = await show();
    fireEvent.click(screen.getByRole('button', { name: 'Refresh MCP server problems' }));
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(2));
    rerender(panel(1));
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(3));
  });

  it('drops an answer that arrives after it is gone', async () => {
    let respond: (response: Response) => void = () => undefined;
    fetchMock.mockImplementation(() => new Promise<Response>((resolve) => (respond = resolve)));
    const { unmount } = render(panel());
    unmount();
    await act(async () => {
      respond(jsonResponse(401, {}));
      await Promise.resolve();
    });
    expect(onAuthRejected).not.toHaveBeenCalled();
  });

  it('says that an old read is remembered', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    await show();
    act(() => {
      vi.advanceTimersByTime(CLOCK_INTERVAL_MS + 60 * 60_000);
    });
    expect(screen.getByTestId('system-mcp-provenance').className).toBe('truncation-banner');
    expect(text('provenance')).toContain('problems since are not in it');
  });
});
