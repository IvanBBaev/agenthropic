/** The System page's tool latency panel (LAT-2). fetch is mocked. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { CLOCK_INTERVAL_MS } from '../src/clock';
import { ToolLatencyPanel } from '../src/views/system/ToolLatencyPanel';
import { jsonResponse, slowToolCall, toolLatency, toolLatencyRow } from './fixtures';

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

type Props = Parameters<typeof ToolLatencyPanel>[0];

function panel(replayEpoch = 0) {
  return (
    <ToolLatencyPanel
      token="secret-token"
      sse={{} as Props['sse']}
      onAuthRejected={onAuthRejected}
      replayEpoch={replayEpoch}
    />
  );
}

const text = (id: string) => screen.getByTestId(`system-latency-${id}`).textContent;
const answer = (status: number, body: unknown) =>
  fetchMock.mockImplementation(() => Promise.resolve(jsonResponse(status, body)));

async function show(body = toolLatency()) {
  answer(200, body);
  const rendered = render(panel());
  await screen.findByTestId('system-tool-latency');
  return rendered;
}

function rows(name: string): (string | null)[][] {
  return [...screen.getByRole('table', { name }).querySelectorAll('tbody tr')].map((row) =>
    [...row.querySelectorAll('td')].map((cell) => cell.textContent),
  );
}

const lastUrl = () => fetchMock.mock.lastCall?.[0] as string;

describe('ToolLatencyPanel', () => {
  it('reads the last 24 hours with the Bearer header', async () => {
    await show();
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe('/api/tools/latency?hours=24&limit=50');
    expect(new Headers(init.headers).get('authorization')).toBe('Bearer secret-token');
    expect(text('provenance')).toContain(
      '2026-04-01 00:30 UTC to 2026-04-02 00:30 UTC, read just now.',
    );
  });

  it('shows the times per tool and the slowest calls, and says what they hold', async () => {
    await show();
    expect(text('summary')).toContain('5 calls of 1 tool: 3 timed');
    expect(text('time-note')).toContain('includes the wait for a permission');
    expect(text('time-note')).toContain('background answers at once');
    expect(text('time-note')).toContain('without a result are counted, not timed');
    expect(text('rule')).toContain('nearest-rank percentiles');
    expect(rows('tool latency by tool')).toEqual([
      ['Bash', '5', '3', '1', '40ms', '1m 05s', '1m 05s'],
    ]);
    const slow = ['2026-04-02 00:10 UTC', 'project-1', 'session-1'];
    expect(rows('slowest tool calls')).toEqual([
      ['Bash', '1m 05s', ...slow, 'agent-1'],
      ['Bash', '40ms', ...slow, 'main agent'],
      ['Bash', '5ms', ...slow, 'agent-1'],
    ]);
    const links = [
      ...screen.getByRole('table', { name: 'slowest tool calls' }).querySelectorAll('a'),
    ];
    expect(links.slice(0, 2).map((link) => link.getAttribute('href'))).toEqual([
      '#/sessions/session-1',
      '#/sessions/session-1?agent=agent-1',
    ]);
    for (const absent of ['tools-slice', 'slowest-slice', 'coverage', 'empty', 'undated']) {
      expect(screen.queryByTestId(`system-latency-${absent}`)).toBeNull();
    }
  });

  it('says what was not recorded, and how many rows it lists of how many', async () => {
    const none = { toolName: null, timed: 0, p50Ms: null, p95Ms: null, longestMs: null };
    await show(
      toolLatency({
        undated: 4,
        toolCount: 60,
        timed: 70,
        tools: [toolLatencyRow(none)],
        slowest: [slowToolCall({ toolName: null, project: null })],
      }),
    );
    expect(text('undated')).toContain('4 calls without a recorded start time');
    expect(rows('tool latency by tool')).toEqual([
      ['tool not named', '5', '0', '1', 'not timed', 'not timed', 'not timed'],
    ]);
    expect(rows('slowest tool calls')[0]?.[3]).toBe('session not stored');
    expect(text('tools-slice')).toContain('Showing 1 of 60 tools');
    expect(text('slowest-slice')).toContain('Showing 1 of 70 timed calls');
  });

  it('says when no tool was called, and lists no slowest call when none was timed', async () => {
    const { unmount } = await show(toolLatency({ calls: 0, tools: [], slowest: [] }));
    expect(text('empty')).toBe('No tool call was recorded here.');
    expect(screen.queryByRole('table')).toBeNull();
    unmount();
    await show(toolLatency({ timed: 0, slowest: [] }));
    expect(screen.queryByRole('table', { name: 'slowest tool calls' })).toBeNull();
  });

  it('narrows to a project, keeps it over another period, and widens again', async () => {
    await show();
    const field = () => screen.getByLabelText('Tool calls of project');
    const apply = () => fireEvent.click(screen.getByRole('button', { name: 'Apply project' }));
    answer(200, toolLatency({ project: 'project-1' }));
    fireEvent.change(field(), { target: { value: 'project-1' } });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    apply();
    await waitFor(() => expect(text('provenance')).toContain('Project project-1, 2026-04-01'));
    expect(lastUrl()).toBe('/api/tools/latency?hours=24&project=project-1&limit=50');
    fireEvent.change(screen.getByLabelText('Tools called in'), { target: { value: '168' } });
    await waitFor(() =>
      expect(lastUrl()).toBe('/api/tools/latency?hours=168&project=project-1&limit=50'),
    );
    fireEvent.change(field(), { target: { value: '' } });
    apply();
    await waitFor(() => expect(lastUrl()).toBe('/api/tools/latency?hours=168&limit=50'));
  });

  it.each([
    [
      1,
      '1 session could not be ingested on the latest attempt, so tool calls may be missing here.',
    ],
    [
      2,
      '2 sessions could not be ingested on the latest attempt, so tool calls may be missing here.',
    ],
    [-1, 'The count of sessions that could not be ingested is '],
  ])('says that %i sessions could not be ingested', async (sessionsExcluded, message) => {
    const coverage = { sessionsExcluded, sessionsQuarantined: 0, sessionsStale: 0 };
    await show(toolLatency({ coverage }));
    expect(text('coverage')).toContain(message);
  });

  it('offers a retry after an error, and keeps the filters', async () => {
    answer(500, { error: 'boom' });
    render(panel());
    await screen.findByTestId('system-latency-error');
    expect(text('error')).toContain('Could not load tool latency: ');
    expect(screen.getByLabelText('Tool calls of project')).toBeDefined();
    answer(200, toolLatency());
    fireEvent.click(screen.getByRole('button', { name: 'Retry tool latency' }));
    expect(await screen.findByTestId('system-tool-latency')).toBeDefined();
  });

  it('hands a refused token up', async () => {
    answer(401, {});
    render(panel());
    await waitFor(() => expect(onAuthRejected).toHaveBeenCalledTimes(1));
  });

  it('reads again on Refresh and when a replay ends', async () => {
    const { rerender } = await show();
    fireEvent.click(screen.getByRole('button', { name: 'Refresh tool latency' }));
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
    expect(screen.getByTestId('system-latency-provenance').className).toBe('truncation-banner');
    expect(text('provenance')).toContain('tool calls since are not in it');
  });
});
