/** The System page's refused tool calls panel (LAT-9). fetch is mocked. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { CLOCK_INTERVAL_MS } from '../src/clock';
import { ToolDenialsPanel } from '../src/views/system/ToolDenialsPanel';
import { jsonResponse, toolDenialRow, toolDenials } from './fixtures';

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

type Props = Parameters<typeof ToolDenialsPanel>[0];

function panel(replayEpoch = 0) {
  return (
    <ToolDenialsPanel
      token="secret-token"
      sse={{} as Props['sse']}
      onAuthRejected={onAuthRejected}
      replayEpoch={replayEpoch}
    />
  );
}

const text = (id: string) => screen.getByTestId(`system-denials-${id}`).textContent;
const answer = (status: number, body: unknown) =>
  fetchMock.mockImplementation(() => Promise.resolve(jsonResponse(status, body)));

async function show(body = toolDenials()) {
  answer(200, body);
  const rendered = render(panel());
  await screen.findByTestId('system-tool-denials');
  return rendered;
}

const table = (name: string) => screen.getByRole('table', { name });
const rows = (name: string): (string | null)[][] =>
  [...table(name).querySelectorAll('tbody tr')].map((row) =>
    [...row.querySelectorAll('td')].map((cell) => cell.textContent),
  );

const lastUrl = () => fetchMock.mock.lastCall?.[0] as string;

describe('ToolDenialsPanel', () => {
  it('reads the last 24 hours with the Bearer header', async () => {
    await show();
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe('/api/tools/denials?hours=24&limit=50');
    expect(new Headers(init.headers).get('authorization')).toBe('Bearer secret-token');
    expect(text('provenance')).toContain(
      '2026-04-01 00:30 UTC to 2026-04-02 00:30 UTC, read just now.',
    );
  });

  it('shows who refused calls of each tool, and what nobody refused apart', async () => {
    await show();
    expect(text('summary')).toBe('21 calls were refused in 2 sessions.');
    expect(text('not-refused')).toBe('Did not run, but not refused: 7 interrupted, 8 cancelled.');
    expect(text('limits-note')).toContain('The reason for a refusal is not stored.');
    const name = 'refused tool calls by tool';
    expect([...table(name).querySelectorAll('th')].map((cell) => cell.textContent)).toEqual([
      'Tool',
      'Refused',
      'Permission rule',
      'Hook',
      'User',
      'Auto mode',
      'Auto mode unavailable',
      'Other',
      'Interrupted',
      'Cancelled',
    ]);
    expect(rows(name)).toEqual([['Bash', '21', '1', '2', '3', '4', '5', '6', '7', '8']]);
    for (const absent of ['tools-slice', 'coverage', 'not-recorded']) {
      expect(screen.queryByTestId(`system-denials-${absent}`)).toBeNull();
    }
  });

  it('lists the latest refusals with links to the session and the agent', async () => {
    await show();
    const name = 'latest refused tool calls';
    expect(rows(name)).toEqual([
      ['2026-04-02 00:10 UTC', 'Bash', 'Hook', 'session-1', 'agent-1'],
      ['2026-04-02 00:10 UTC', 'unknown tool', 'User', 'session-1', 'main agent'],
    ]);
    const links = [...table(name).querySelectorAll('tbody tr:first-child a')];
    expect(links.map((link) => link.getAttribute('href'))).toEqual([
      '#/sessions/session-1',
      '#/sessions/session-1?agent=agent-1',
    ]);
    expect(text('latest-slice')).toBe('Showing 2 of 21 refused calls, the latest first.');
  });

  it('counts an unknown tool, and says how many tools it lists of how many', async () => {
    await show(toolDenials({ toolCount: 60, tools: [toolDenialRow({ toolName: null })] }));
    expect(rows('refused tool calls by tool')[0]?.[0]).toBe('unknown tool');
    expect(text('tools-slice')).toBe('Showing 1 of 60 tools, the most refused calls first.');
  });

  it('says that nothing was recorded, and which sessions it cannot speak for', async () => {
    const none = { refused: 0, interrupted: 0, cancelled: 0, sessionCount: 0, toolCount: 0 };
    await show(toolDenials({ ...none, tools: [], latest: [], sessionsNotRecorded: 2 }));
    expect(text('summary')).toBe('No refused tool call was recorded here.');
    expect(text('not-recorded')).toContain('Not recorded for 2 sessions of this period');
    expect(screen.queryByTestId('system-denials-not-refused')).toBeNull();
    expect(screen.queryByRole('table')).toBeNull();
  });

  it('reads another period', async () => {
    await show();
    fireEvent.change(screen.getByLabelText('Refused tool calls in'), { target: { value: '168' } });
    await waitFor(() => expect(lastUrl()).toBe('/api/tools/denials?hours=168&limit=50'));
  });

  it.each([
    [1, '1 session could not be ingested on the latest attempt, so refused calls may be'],
    [2, '2 sessions could not be ingested on the latest attempt, so refused calls may be'],
    [-1, 'The count of sessions that could not be ingested is '],
  ])('says that %i sessions could not be ingested', async (sessionsExcluded, message) => {
    const coverage = { sessionsExcluded, sessionsQuarantined: 0, sessionsStale: 0 };
    await show(toolDenials({ coverage }));
    expect(text('coverage')).toContain(message);
  });

  it('offers a retry after an error, and keeps the period', async () => {
    answer(500, { error: 'boom' });
    render(panel());
    await screen.findByTestId('system-denials-error');
    expect(text('error')).toContain('Could not load refused tool calls: ');
    expect(screen.getByLabelText('Refused tool calls in')).toBeDefined();
    answer(200, toolDenials());
    fireEvent.click(screen.getByRole('button', { name: 'Retry refused tool calls' }));
    expect(await screen.findByTestId('system-tool-denials')).toBeDefined();
  });

  it('hands a refused token up', async () => {
    answer(401, {});
    render(panel());
    await waitFor(() => expect(onAuthRejected).toHaveBeenCalledTimes(1));
  });

  it('reads again on Refresh and when a replay ends', async () => {
    const { rerender } = await show();
    fireEvent.click(screen.getByRole('button', { name: 'Refresh refused tool calls' }));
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
    expect(screen.getByTestId('system-denials-provenance').className).toBe('truncation-banner');
    expect(text('provenance')).toContain('refusals since are not in it');
  });
});
