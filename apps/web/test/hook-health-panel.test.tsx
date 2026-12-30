/** The System page's hook panel (HK-1). fetch is mocked. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { CLOCK_INTERVAL_MS } from '../src/clock';
import { HookHealthPanel } from '../src/views/system/HookHealthPanel';
import { hookGroup, hookHealth, hookSession, hookToolCall, jsonResponse } from './fixtures';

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

type Props = Parameters<typeof HookHealthPanel>[0];

function panel(replayEpoch = 0) {
  return (
    <HookHealthPanel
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

async function show(body = hookHealth()) {
  fetchMock.mockImplementation(() => Promise.resolve(jsonResponse(200, body)));
  const rendered = render(panel());
  await screen.findByTestId('system-hook-runs');
  return rendered;
}

function rows(name: string): (string | null)[][] {
  return [...screen.getByRole('table', { name }).querySelectorAll('tbody tr')].map((row) =>
    [...row.querySelectorAll('td')].map((cell) => cell.textContent),
  );
}

const lastUrl = () => fetchMock.mock.lastCall?.[0] as string;

describe('HookHealthPanel', () => {
  it('reads the last 24 hours with the Bearer header', async () => {
    await show();
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe('/api/hooks/health?hours=24&limit=50');
    expect(new Headers(init.headers).get('authorization')).toBe('Bearer secret-token');
    expect(text('system-hooks-provenance')).toContain(
      '2026-04-01 00:30 UTC to 2026-04-02 00:30 UTC, read just now.',
    );
  });

  it('shows the runs per hook, per session and per tool call', async () => {
    await show();
    expect(text('system-hooks-summary')).toContain('2 runs in 1 session');
    expect(text('system-hooks-failure')).toContain('notify.sh on PostToolUse, exit code 127');
    expect(text('system-hooks-time-note')).toContain('only the runs that recorded a duration');
    expect(rows('hook runs by hook, event and exit code')).toEqual([
      [
        'notify.sh',
        'PostToolUse',
        '127, command not found',
        '2',
        '2',
        'none',
        '1',
        '30ms (1 of 2 runs)',
        '2026-04-02 00:10 UTC',
      ],
    ]);
    expect(rows('hook time per session')).toEqual([
      [
        'session-1',
        'project-1',
        '2',
        '2',
        'none',
        '30ms (1 of 2 runs)',
        '2026-04-02 00:10 UTC',
        'session project',
      ],
    ]);
    expect(rows('hook time per tool call')).toEqual([
      ['Bash', 'session-1', '2', '2', '30ms (1 of 2 runs)', '2026-04-02 00:10 UTC'],
    ]);
    expect(text('system-hooks-calls')).toBe(
      'Tool calls that a hook with a recorded duration ran for: 1. Their hooks took 30ms.',
    );
    for (const absent of [
      'groups-slice',
      'sessions-slice',
      'calls-slice',
      'coverage',
      'empty',
      'unknown',
    ]) {
      expect(screen.queryByTestId(`system-hooks-${absent}`)).toBeNull();
    }
  });

  it('shows asynchronous runs as a group without a duration', async () => {
    const group = hookGroup({
      label: null,
      event: null,
      isAsync: true,
      exitCode: null,
      errors: 0,
      time: { ms: 0, runs: 0 },
    });
    await show(
      hookHealth({
        errors: 0,
        asyncRuns: 2,
        groups: [group],
        sessions: [hookSession({ project: null, errors: 0 })],
        toolCalls: [hookToolCall({ toolName: null, errors: 0 })],
      }),
    );
    expect(screen.queryByTestId('system-hooks-failure')).toBeNull();
    expect(text('system-hooks-unknown')).toContain('2 asynchronous runs');
    const [row] = rows('hook runs by hook, event and exit code');
    expect([row?.[0], row?.[1], row?.[2], row?.[4], row?.[7]]).toEqual([
      'asynchronous, script not recorded',
      'not recorded',
      'not recorded',
      'none',
      'not recorded',
    ]);
    expect(rows('hook time per tool call')[0]?.[0]).toBe('tool not stored');
    // A session that is not stored cannot be read alone.
    const [session] = rows('hook time per session');
    expect([session?.[1], session?.[7]]).toEqual(['session not stored', '']);
  });

  it('says when no hook ran, and when no tool call has a duration', async () => {
    const { unmount } = await show(hookHealth({ runs: 0, groups: [], sessions: [] }));
    expect(text('system-hooks-empty')).toBe('No hook run was recorded here.');
    expect(screen.queryByRole('table')).toBeNull();
    unmount();
    await show(hookHealth({ toolCallCount: 0, toolCalls: [] }));
    expect(text('system-hooks-calls')).toBe(
      'No tool call has a hook run with a recorded duration.',
    );
    expect(screen.queryByRole('table', { name: 'hook time per tool call' })).toBeNull();
  });

  it('says how many rows it lists of how many', async () => {
    await show(hookHealth({ groupCount: 60, sessionCount: 70, toolCallCount: 80 }));
    expect(text('system-hooks-groups-slice')).toContain('Showing 1 of 60 groups');
    expect(text('system-hooks-sessions-slice')).toContain('Showing 1 of 70 sessions');
    expect(text('system-hooks-calls-slice')).toContain('Showing 1 of 80 tool calls');
  });

  it('narrows to a project, keeps it over another period, and widens again', async () => {
    await show();
    fetchMock.mockImplementation(() =>
      Promise.resolve(jsonResponse(200, hookHealth({ project: 'project-1' }))),
    );
    fireEvent.click(screen.getByRole('button', { name: 'Hooks of project project-1 only' }));
    await waitFor(() =>
      expect(text('system-hooks-provenance')).toContain('Project project-1, 2026-04-01'),
    );
    expect(lastUrl()).toBe('/api/hooks/health?hours=24&project=project-1&limit=50');
    fireEvent.change(screen.getByLabelText('Hooks run in'), { target: { value: '168' } });
    await waitFor(() =>
      expect(lastUrl()).toBe('/api/hooks/health?hours=168&project=project-1&limit=50'),
    );
    fireEvent.click(screen.getByRole('button', { name: 'Show all hook runs' }));
    await waitFor(() => expect(lastUrl()).toBe('/api/hooks/health?hours=168&limit=50'));
    expect(screen.queryByRole('button', { name: 'Show all hook runs' })).toBeNull();
  });

  it('reads one session whole, and leads back when that fails', async () => {
    await show();
    fetchMock.mockImplementation(() =>
      Promise.resolve(
        jsonResponse(200, hookHealth({ sessionId: 'session-1', from: null, until: null })),
      ),
    );
    fireEvent.click(screen.getByRole('button', { name: 'Hooks of session session-1 only' }));
    await waitFor(() =>
      expect(text('system-hooks-provenance')).toContain('Session session-1, all of it, read'),
    );
    expect(lastUrl()).toBe('/api/hooks/health?session=session-1&limit=50');
    expect(screen.queryByLabelText('Hooks run in')).toBeNull();

    fetchMock.mockImplementation(() => Promise.resolve(jsonResponse(404, { error: 'gone' })));
    fireEvent.click(screen.getByRole('button', { name: 'Refresh hook runs' }));
    await screen.findByTestId('system-hooks-error');
    fetchMock.mockImplementation(() => Promise.resolve(jsonResponse(200, hookHealth())));
    fireEvent.click(screen.getByRole('button', { name: 'Show all hook runs' }));
    await screen.findByTestId('system-hook-runs');
    expect(lastUrl()).toBe('/api/hooks/health?hours=24&limit=50');
  });

  it.each([
    [1, '1 session could not be ingested on the latest attempt, so hook runs may be missing here.'],
    [
      2,
      '2 sessions could not be ingested on the latest attempt, so hook runs may be missing here.',
    ],
  ])('says that %i sessions could not be ingested', async (count, message) => {
    await show(hookHealth({ coverage: coverage(count) }));
    expect(text('system-hooks-coverage')).toBe(message);
  });

  it('prints an impossible count as impossible and stays silent on none', async () => {
    const { unmount } = await show(hookHealth({ coverage: coverage(-1) }));
    expect(text('system-hooks-coverage')).toContain(
      'The count of sessions that could not be ingested is ',
    );
    unmount();
    await show(hookHealth({ coverage: coverage(0) }));
    expect(screen.queryByTestId('system-hooks-coverage')).toBeNull();
  });

  it('offers a retry after an error', async () => {
    fetchMock.mockImplementation(() => Promise.resolve(jsonResponse(500, { error: 'boom' })));
    render(panel());
    expect((await screen.findByTestId('system-hooks-error')).textContent).toContain(
      'Could not load hook runs: ',
    );
    fetchMock.mockImplementation(() => Promise.resolve(jsonResponse(200, hookHealth())));
    fireEvent.click(screen.getByRole('button', { name: 'Retry hook runs' }));
    expect(await screen.findByTestId('system-hook-runs')).toBeDefined();
  });

  it('hands a refused token up', async () => {
    fetchMock.mockImplementation(() => Promise.resolve(jsonResponse(401, {})));
    render(panel());
    await waitFor(() => expect(onAuthRejected).toHaveBeenCalledTimes(1));
  });

  it('reads again on Refresh and when a replay ends', async () => {
    const { rerender } = await show();
    fireEvent.click(screen.getByRole('button', { name: 'Refresh hook runs' }));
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
    expect(screen.getByTestId('system-hooks-provenance').className).toBe('muted card-provenance');
    act(() => {
      vi.advanceTimersByTime(CLOCK_INTERVAL_MS + 60 * 60_000);
    });
    expect(screen.getByTestId('system-hooks-provenance').className).toBe('truncation-banner');
    expect(text('system-hooks-provenance')).toContain('hook runs since are not in it');
  });
});
