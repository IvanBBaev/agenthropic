/** The session page's panel on messages with other sessions (LAT-6). fetch is mocked. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { SessionPeersPanel } from '../src/views/session/SessionPeersPanel';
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
  vi.unstubAllGlobals();
});

const panel = (nowMs = Date.now()) => (
  <SessionPeersPanel
    token="secret-token"
    sessionId="session/1"
    nowMs={nowMs}
    onAuthRejected={onAuthRejected}
  />
);
const ofSession = (overrides = {}) =>
  peerSessions({ sessionId: 'session/1', from: null, until: null, ...overrides });
const none = { messages: 0, pairCount: 0, pairs: [] };
const text = (id: string) => screen.getByTestId(`session-peers-${id}`).textContent;
const answer = (status: number, body: unknown) =>
  fetchMock.mockImplementation(() => Promise.resolve(jsonResponse(status, body)));
const settle = () => act(() => new Promise<void>((done) => setTimeout(done, 0)));

async function show(body = ofSession()) {
  answer(200, body);
  const rendered = render(panel());
  await screen.findByTestId('session-peers');
  return rendered;
}

describe('SessionPeersPanel', () => {
  it('asks for the one session and lists its peers, the known ones linked', async () => {
    const pairs = [peerSessionPair(), peerSessionPair({ peer: null })];
    await show(ofSession({ pairCount: 2, pairs }));
    expect(fetchMock.mock.calls[0]?.[0]).toBe('/api/peers?session=session%2F1&limit=50');
    expect(text('summary')).toContain('4 messages with 2 peers.');
    const table = screen.getByRole('table', { name: 'peers of the session' });
    expect([...table.querySelectorAll('th')].map((cell) => cell.textContent)).toEqual([
      'Peer session',
      'Sent to it',
      'Received from it',
      'Not delivered',
      'Last message',
    ]);
    expect([...table.querySelectorAll('a')].map((link) => link.getAttribute('href'))).toEqual([
      '#/sessions/session-2',
    ]);
    expect(table.textContent).toContain('unknown session');
    expect(screen.queryByTestId('session-peers-unplaced')).toBeNull();
  });

  it('is absent while loading and for a session known to have no peer', async () => {
    answer(200, ofSession(none));
    const { container } = render(panel());
    expect(container.innerHTML).toBe('');
    await settle();
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(container.innerHTML).toBe('');
  });

  it('says not recorded, never zero, for a session read by an older version', async () => {
    await show(ofSession({ ...none, sessionsNotRecorded: 1 }));
    expect(text('not-recorded')).toContain('Not recorded:');
    expect(screen.queryByTestId('session-peers-summary')).toBeNull();
    expect(screen.queryByRole('table')).toBeNull();
  });

  it('counts the messages with one stored end when no peer is known', async () => {
    await show(ofSession({ ...none, unplaced: { sent: 0, received: 1 } }));
    expect(text('summary')).toBe('No message with another session is known.');
    expect(text('unplaced')).toContain('1 message (0 sent, 1 received)');
  });

  it('prints the age of the read and refreshes it', async () => {
    const { rerender } = await show();
    expect(text('provenance')).toContain('Peers read just now.');
    rerender(panel(Date.now() + 3_600_000));
    expect(text('provenance')).toContain('remembered, not observed');
    fireEvent.click(screen.getByRole('button', { name: 'Refresh peers' }));
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(2));
  });

  it('shows an error with a retry', async () => {
    answer(500, {});
    render(panel());
    await screen.findByTestId('session-peers-error');
    expect(text('error')).toContain('Could not load the messages with other sessions');
    answer(200, ofSession());
    fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
    expect(await screen.findByTestId('session-peers-summary')).toBeDefined();
  });

  it('says why a session that could not be ingested has none, without a retry', async () => {
    answer(409, { error: 'Session rejected.', code: 'quarantined', reason: 'synthetic reason' });
    render(panel());
    await screen.findByTestId('session-peers-error');
    expect(text('error')).toContain('synthetic reason');
    expect(screen.queryByRole('button')).toBeNull();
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
    await settle();
    expect(onAuthRejected).toHaveBeenCalledTimes(1);
  });
});
