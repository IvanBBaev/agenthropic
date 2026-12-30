/** The System page's panel on messages between sessions (LAT-6). fetch is mocked. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { CLOCK_INTERVAL_MS } from '../src/clock';
import { PeerSessionsPanel } from '../src/views/system/PeerSessionsPanel';
import { jsonResponse, peerSessionPair, peerSessions } from './fixtures';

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

type Props = Parameters<typeof PeerSessionsPanel>[0];

function panel(replayEpoch = 0) {
  return (
    <PeerSessionsPanel
      token="secret-token"
      sse={{} as Props['sse']}
      onAuthRejected={onAuthRejected}
      replayEpoch={replayEpoch}
    />
  );
}

const text = (id: string) => screen.getByTestId(`system-peers-${id}`).textContent;
const answer = (status: number, body: unknown) =>
  fetchMock.mockImplementation(() => Promise.resolve(jsonResponse(status, body)));

async function show(body = peerSessions()) {
  answer(200, body);
  const rendered = render(panel());
  await screen.findByTestId('system-peers');
  return rendered;
}

const rows = (): (string | null)[][] =>
  [...screen.getByRole('table').querySelectorAll('tbody tr')].map((row) =>
    [...row.querySelectorAll('td')].map((cell) => cell.textContent),
  );
const links = () =>
  [...screen.getByRole('table').querySelectorAll('a')].map((link) => link.getAttribute('href'));
const lastUrl = () => fetchMock.mock.lastCall?.[0] as string;

describe('PeerSessionsPanel', () => {
  it('reads the last 24 hours with the Bearer header', async () => {
    await show();
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe('/api/peers?hours=24&limit=50');
    expect(new Headers(init.headers).get('authorization')).toBe('Bearer secret-token');
    expect(text('provenance')).toContain(
      '2026-04-01 00:30 UTC to 2026-04-02 00:30 UTC, read just now.',
    );
  });

  it('shows a pair with its counts each way and links both sessions', async () => {
    await show();
    expect(text('summary')).toBe('4 messages between 1 pair of sessions.');
    expect(rows()).toHaveLength(1);
    expect(rows()[0]?.[0]).toContain('First session');
    expect(rows()[0]?.[1]).toContain('Second session');
    expect(rows()[0]?.slice(2)).toEqual(['3', '1', '1', '2026-04-02 00:10 UTC']);
    expect(links()).toEqual(['#/sessions/session-1', '#/sessions/session-2']);
    const titles = [...screen.getByRole('table').querySelectorAll('a')].map((link) => link.title);
    expect(titles[0]).toContain('(project alpha)');
    expect(titles[1]).not.toContain('project');
    for (const absent of ['coverage', 'empty', 'unplaced', 'not-recorded']) {
      expect(screen.queryByTestId(`system-peers-${absent}`)).toBeNull();
    }
  });

  it('counts and labels an unknown peer, and never links it', async () => {
    const pairs = [
      peerSessionPair({ peer: null }),
      peerSessionPair({ peer: null, peerName: 'other' }),
    ];
    await show(peerSessions({ pairCount: 60, pairs }));
    expect(rows().map((row) => row[1])).toEqual([
      'unknown session',
      'unknown session, recorded as other',
    ]);
    expect(links()).toEqual(['#/sessions/session-1', '#/sessions/session-1']);
    expect(screen.getByText('Showing 2 of 60 pairs, the most messages first.')).toBeDefined();
    expect(text('how-note')).toContain('not in this database');
  });

  it('separates none from what was not recorded and what has one end', async () => {
    await show(
      peerSessions({
        messages: 0,
        pairCount: 0,
        pairs: [],
        unplaced: { sent: 1, received: 1 },
        sessionsNotRecorded: 2,
      }),
    );
    expect(text('empty')).toBe('No message between two sessions was recorded here.');
    expect(screen.queryByRole('table')).toBeNull();
    expect(text('unplaced')).toContain('2 messages');
    expect(text('not-recorded')).toContain('2 sessions');
  });

  it.each([
    [1, '1 session could not be ingested'],
    [2, '2 sessions could not be ingested'],
    [-1, 'The count of sessions that could not be ingested is'],
  ])('says when %i sessions could not be ingested', async (sessionsExcluded, expected) => {
    await show(
      peerSessions({ coverage: { sessionsExcluded, sessionsQuarantined: 0, sessionsStale: 0 } }),
    );
    expect(text('coverage')).toContain(expected);
  });

  it('says nothing when every session was ingested', async () => {
    const coverage = { sessionsExcluded: 0, sessionsQuarantined: 0, sessionsStale: 0 };
    await show(peerSessions({ coverage }));
    expect(screen.queryByTestId('system-peers-coverage')).toBeNull();
  });

  it('reads again for another period, on Refresh, and when a replay ends', async () => {
    const { rerender } = await show();
    fireEvent.change(screen.getByRole('combobox'), { target: { value: '168' } });
    await waitFor(() => expect(lastUrl()).toBe('/api/peers?hours=168&limit=50'));
    fireEvent.click(screen.getByRole('button', { name: 'Refresh messages between sessions' }));
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(3));
    rerender(panel(1));
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(4));
  });

  it('says when the read is no longer fresh', async () => {
    vi.useFakeTimers();
    answer(200, peerSessions());
    render(panel());
    await act(() => vi.advanceTimersByTimeAsync(0));
    await act(() => vi.advanceTimersByTimeAsync(CLOCK_INTERVAL_MS * 20));
    expect(text('provenance')).toContain('remembered, not observed');
  });

  it('shows an error with a retry', async () => {
    answer(500, {});
    render(panel());
    await screen.findByTestId('system-peers-error');
    expect(text('error')).toContain('Could not load messages between sessions');
    answer(200, peerSessions());
    fireEvent.click(screen.getByRole('button', { name: 'Retry messages between sessions' }));
    expect(await screen.findByTestId('system-peers')).toBeDefined();
  });

  it('hands a rejected token back, and drops an answer that comes after it is closed', async () => {
    answer(401, {});
    const { unmount } = render(panel());
    await waitFor(() => expect(onAuthRejected).toHaveBeenCalledTimes(1));
    unmount();
    let release: (response: Response) => void = () => {};
    fetchMock.mockImplementation(() => new Promise<Response>((done) => (release = done)));
    render(panel()).unmount();
    release(jsonResponse(401, {}));
    await act(() => Promise.resolve());
    expect(onAuthRejected).toHaveBeenCalledTimes(1);
  });
});
