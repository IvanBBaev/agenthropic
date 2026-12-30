/**
 * LiveView (WP-U6): initial snapshot from GET /api/sessions, SSE patching of
 * status buckets, honest refetch on anything the snapshot cannot absorb, and
 * the always-visible five-bucket rendering (including `unknown` and zeros).
 * fetch and EventSource are mocked - no real server, no real ~/.claude tree.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, render, screen, waitFor, fireEvent, within } from '@testing-library/react';
import { ingestedSessionId, LiveView, toIngestFailureNotice } from '../src/views/LiveView';
import { SESSION_LIMIT } from '../src/views/live/board-filter';
// M-10: the cadence now belongs to the app-wide clock, not to this view.
import { CLOCK_INTERVAL_MS } from '../src/clock';
import { INGEST_REFETCH_INTERVAL_MS } from '../src/coalesce';
import { createSseClient, type SseClient } from '../src/sse';
import {
  deferred,
  jsonResponse,
  openToolCall,
  outcomeCauseCounts,
  promptCache,
  sessionList,
  sessionSummary,
  statusCounts,
  withQuietApiErrors,
} from './fixtures';
import { MockEventSource } from './mock-event-source';

const fetchMock = vi.fn();
let sse: SseClient;
const onAuthRejected = vi.fn();

beforeEach(() => {
  MockEventSource.reset();
  fetchMock.mockReset();
  onAuthRejected.mockReset();
  // The board's tests are about /api/sessions: the API errors section
  // (2026-12-22) is answered on its own, see `withQuietApiErrors`.
  vi.stubGlobal('fetch', withQuietApiErrors(fetchMock));
  vi.stubGlobal('EventSource', MockEventSource);
  sse = createSseClient('secret-token');
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

function renderView() {
  return render(<LiveView token="secret-token" sse={sse} onAuthRejected={onAuthRejected} />);
}

/**
 * One macrotask turn, for the two assertions here that prove something did
 * NOT happen (no refetch; a superseded response not rendered) and so have no
 * positive event to await (QA-5). The mocked fetch settles on microtasks, and
 * a macrotask runs only after every queued microtask, so one turn is enough
 * for a resolved response to have been read and rendered - or dropped.
 */
async function flushMacrotask(): Promise<void> {
  await new Promise((resolve) => setTimeout(resolve, 0));
}

function sessionsCalls(): readonly string[] {
  return fetchMock.mock.calls
    .map((call) => call[0] as string)
    .filter((url) => url.startsWith('/api/sessions'));
}

describe('LiveView', () => {
  it('shows a loading state, then fetches the snapshot with the Bearer header and the limit', async () => {
    fetchMock.mockResolvedValue(jsonResponse(200, sessionList([sessionSummary()])));
    renderView();

    expect(screen.getByText('Loading sessions…')).toBeDefined();
    await screen.findByRole('list', { name: 'sessions' });

    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe(`/api/sessions?limit=${String(SESSION_LIMIT)}&sort=waiting`);
    expect(init.headers).toEqual({ Authorization: 'Bearer secret-token' });
    expect(url.includes('secret-token')).toBe(false);
  });

  it('renders a card with all five status buckets - zero counts stay visible, dimmed', async () => {
    const session = sessionSummary({
      unpricedTokens: 3000,
      statusCounts: statusCounts({ working: 1, completed: 2 }),
    });
    fetchMock.mockResolvedValue(jsonResponse(200, sessionList([session])));
    const { container } = renderView();
    await screen.findByRole('list', { name: 'sessions' });

    const buckets = screen.getByLabelText(`status counts for ${session.id}`);
    expect(buckets.textContent).toContain('1 working');
    expect(buckets.textContent).toContain('0 waiting');
    expect(buckets.textContent).toContain('2 done');
    expect(buckets.textContent).toContain('0 error');
    expect(buckets.textContent).toContain('0 unknown');
    // Symbols pair with the words - color is never the only channel.
    expect(buckets.textContent).toContain('●');
    expect(buckets.textContent).toContain('▲');
    expect(container.querySelectorAll('.bucket-zero')).toHaveLength(3);

    expect(screen.getByText('aaaaaaaa…')).toBeDefined();
    expect(screen.getByText('agenthropic')).toBeDefined();
    expect(screen.getByText('3 agents')).toBeDefined();
    expect(screen.getByText('1,200 tokens')).toBeDefined();
    expect(screen.getByText('$0.42')).toBeDefined();
    expect(screen.getByText('~ 3,000 unpriced')).toBeDefined();
    expect(screen.getByText('1 session, most recent first.')).toBeDefined();
  });

  it('names a card by its recorded title, in front of the id it still links by', async () => {
    const titled = sessionSummary({ title: 'Add session titles' });
    const untitled = sessionSummary({ id: 'bbbbbbbb-1111-2222-3333-444444444444' });
    fetchMock.mockResolvedValue(jsonResponse(200, sessionList([titled, untitled])));
    const { container } = renderView();
    await screen.findByRole('list', { name: 'sessions' });

    const links = [...container.querySelectorAll('a.card-link')];
    expect(links.map((link) => link.textContent)).toEqual([
      'Add session titles aaaaaaaa… agenthropic',
      'bbbbbbbb… agenthropic',
    ]);
    expect(links[0]?.getAttribute('href')).toBe(`#/sessions/${titled.id}`);
  });

  it('names a card by the title the person set, with the agent name after the id (DIM-1)', async () => {
    const named = sessionSummary({ title: 'Generated', customTitle: 'Mine', agentName: 'sorter' });
    fetchMock.mockResolvedValue(jsonResponse(200, sessionList([named])));
    const { container } = renderView();
    await screen.findByRole('list', { name: 'sessions' });

    expect(container.querySelector('a.card-link')?.textContent).toBe(
      'Mine aaaaaaaa… agent name sorter agenthropic',
    );
    expect(screen.getByText('Mine').getAttribute('title')).toBe('Generated title: Generated');
  });

  it('prints the observed outcome causes as plain text on the card (D9)', async () => {
    const withCauses = sessionSummary({
      outcomeCauseCounts: outcomeCauseCounts({ concurrency_limit: 2, terminated_early: 1 }),
    });
    const withoutCauses = sessionSummary({ id: 'bbbbbbbb-1111-2222-3333-444444444444' });
    fetchMock.mockResolvedValue(jsonResponse(200, sessionList([withCauses, withoutCauses])));
    renderView();
    await screen.findByRole('list', { name: 'sessions' });

    const line = screen.getByTestId(`outcome-causes-${withCauses.id}`);
    expect(line.textContent).toBe(
      'Observed agent outcomes: concurrency_limit 2 · terminated_early 1.',
    );
    // Text only, no colour: nothing on the line borrows a status class.
    expect(line.className).toBe('muted card-causes');
    expect(line.querySelector('[class*="status"]')).toBeNull();
    // No cause observed is not "nothing went wrong": the card says nothing.
    expect(screen.queryByTestId(`outcome-causes-${withoutCauses.id}`)).toBeNull();
  });

  it('says "Showing N of M" when the server holds more sessions than the page', async () => {
    fetchMock.mockResolvedValue(jsonResponse(200, sessionList([sessionSummary()], { total: 120 })));
    renderView();
    await screen.findByText('Showing 1 of 120 sessions (most recent first).');
  });

  it('renders the honest empty state when no sessions are persisted', async () => {
    fetchMock.mockResolvedValue(jsonResponse(200, sessionList()));
    renderView();
    const empty = await screen.findByText(/No sessions ingested yet/);
    // The page cannot know whether ingest is enabled (DASHBOARD_INGEST=0 turns
    // the watcher off), so the empty state must not promise the board fills.
    expect(empty.textContent).toBe(
      'No sessions ingested yet. The board fills when the ingest watcher persists a session, if ingest is enabled.',
    );
    expect(empty.textContent).not.toContain('as soon as');
  });

  it('shows the error with a Retry button that refetches', async () => {
    fetchMock.mockResolvedValueOnce(jsonResponse(500, { error: 'Internal server error.' }));
    fetchMock.mockResolvedValueOnce(jsonResponse(200, sessionList([sessionSummary()])));
    renderView();

    await screen.findByText(/Could not load sessions: Internal server error\./);
    fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
    await screen.findByRole('list', { name: 'sessions' });
    expect(sessionsCalls()).toHaveLength(2);
  });

  it('calls onAuthRejected on 401 instead of rendering an error', async () => {
    fetchMock.mockResolvedValue(jsonResponse(401, { error: 'Unauthorized.' }));
    renderView();

    await waitFor(() => expect(onAuthRejected).toHaveBeenCalledTimes(1));
    expect(screen.queryByText(/Could not load sessions/)).toBeNull();
  });

  it('patches the status buckets in place on agent-status-changed without a refetch', async () => {
    const session = sessionSummary();
    fetchMock.mockResolvedValue(jsonResponse(200, sessionList([session])));
    renderView();
    await screen.findByRole('list', { name: 'sessions' });

    act(() => {
      MockEventSource.latest().emit('agent-status-changed', {
        type: 'agent-status-changed',
        sessionId: session.id,
        agentId: 'agent-main',
        status: 'completed',
        previousStatus: 'working',
        occurredAt: '2026-07-29T10:10:00.000Z',
      });
    });

    const buckets = screen.getByLabelText(`status counts for ${session.id}`);
    expect(buckets.textContent).toContain('0 working');
    expect(buckets.textContent).toContain('3 done');
    expect(sessionsCalls()).toHaveLength(1);
  });

  it('absorbs a redelivered status frame instead of moving a second agent (LV-7)', async () => {
    const session = sessionSummary({ statusCounts: statusCounts({ working: 3 }) });
    fetchMock.mockResolvedValue(jsonResponse(200, sessionList([session])));
    renderView();
    await screen.findByRole('list', { name: 'sessions' });

    const frame = {
      type: 'agent-status-changed',
      sessionId: session.id,
      agentId: 'agent-main',
      status: 'completed',
      previousStatus: 'working',
      occurredAt: '2026-07-29T10:10:00.000Z',
    };
    act(() => {
      MockEventSource.latest().emit('agent-status-changed', frame);
      // The stream gives no uniqueness guarantee: the same frame, again.
      MockEventSource.latest().emit('agent-status-changed', frame);
    });

    // ONE agent finished. Reading `1 working / 2 done` here would tell the user
    // that two of the three agents are done when only one is.
    const buckets = screen.getByLabelText(`status counts for ${session.id}`);
    expect(buckets.textContent).toContain('2 working');
    expect(buckets.textContent).toContain('1 done');
    // And a repeat is not a disagreement: there is nothing to refetch, so a
    // redelivering stream must not turn into a refetch storm.
    expect(sessionsCalls()).toHaveLength(1);
  });

  it('refetches when a status event names a session the snapshot does not know', async () => {
    fetchMock.mockResolvedValue(jsonResponse(200, sessionList([sessionSummary()])));
    renderView();
    await screen.findByRole('list', { name: 'sessions' });

    act(() => {
      MockEventSource.latest().emit('agent-status-changed', {
        type: 'agent-status-changed',
        sessionId: 'bbbbbbbb-0000-0000-0000-000000000000',
        agentId: 'agent-x',
        status: 'working',
        previousStatus: null,
        occurredAt: '2026-07-29T10:10:00.000Z',
      });
    });

    await waitFor(() => expect(sessionsCalls()).toHaveLength(2));
  });

  it('refetches on session-ingested', async () => {
    fetchMock.mockResolvedValue(jsonResponse(200, sessionList([sessionSummary()])));
    renderView();
    await screen.findByRole('list', { name: 'sessions' });

    act(() => {
      MockEventSource.latest().emit('session-ingested', {
        type: 'session-ingested',
        sessionId: 'whatever',
        occurredAt: '2026-07-29T10:10:00.000Z',
      });
    });

    await waitFor(() => expect(sessionsCalls()).toHaveLength(2));
  });

  it('coalesces a burst of session-ingested frames into one immediate and one trailing refetch (UX-15)', async () => {
    fetchMock.mockResolvedValue(jsonResponse(200, sessionList([sessionSummary()])));
    renderView();
    await screen.findByRole('list', { name: 'sessions' });
    vi.useFakeTimers();

    const ingest = (n: number) => {
      MockEventSource.latest().emit('session-ingested', {
        type: 'session-ingested',
        sessionId: `session-${String(n)}`,
        occurredAt: '2026-07-29T10:10:00.000Z',
      });
    };
    act(() => {
      for (let n = 0; n < 5; n += 1) ingest(n);
    });
    // The first frame re-reads at once; the other four wait for the interval.
    expect(sessionsCalls()).toHaveLength(2);

    await act(async () => {
      await vi.advanceTimersByTimeAsync(INGEST_REFETCH_INTERVAL_MS - 1);
    });
    expect(sessionsCalls()).toHaveLength(2);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(1);
    });
    expect(sessionsCalls()).toHaveLength(3);

    await act(async () => {
      await vi.advanceTimersByTimeAsync(10 * INGEST_REFETCH_INTERVAL_MS);
    });
    expect(sessionsCalls()).toHaveLength(3);
  });

  it('drops a pending coalesced refetch on unmount (UX-15)', async () => {
    fetchMock.mockResolvedValue(jsonResponse(200, sessionList([sessionSummary()])));
    const view = renderView();
    await screen.findByRole('list', { name: 'sessions' });
    vi.useFakeTimers();

    act(() => {
      for (let n = 0; n < 2; n += 1) {
        MockEventSource.latest().emit('session-ingested', {
          type: 'session-ingested',
          sessionId: `session-${String(n)}`,
          occurredAt: '2026-07-29T10:10:00.000Z',
        });
      }
    });
    expect(sessionsCalls()).toHaveLength(2);
    view.unmount();
    await act(async () => {
      await vi.advanceTimersByTimeAsync(INGEST_REFETCH_INTERVAL_MS);
    });
    expect(sessionsCalls()).toHaveLength(2);
  });

  it('refetches on a malformed agent-status-changed payload instead of patching it', async () => {
    const session = sessionSummary();
    fetchMock.mockResolvedValue(jsonResponse(200, sessionList([session])));
    renderView();
    await screen.findByRole('list', { name: 'sessions' });

    act(() => {
      MockEventSource.latest().emit('agent-status-changed', { type: 'agent-status-changed' });
      // Not JSON at all: dropped by the SSE wrapper, so it never reaches the
      // board and cannot trigger anything.
      MockEventSource.latest().emit('agent-status-changed', 'not json at all {');
    });

    // The unreadable-but-parsed frame still means something changed, so the
    // board reloads persisted truth rather than showing a stale snapshot.
    await waitFor(() => expect(sessionsCalls()).toHaveLength(2));
    expect(screen.getByLabelText(`status counts for ${session.id}`).textContent).toContain(
      '1 working',
    );
  });

  it('counts the sessions on the board when the page holds them all', async () => {
    fetchMock.mockResolvedValue(
      jsonResponse(
        200,
        sessionList([
          sessionSummary(),
          sessionSummary({ id: 'bbbbbbbb-5555-6666-7777-888888888888', projectSlug: 'kiko' }),
        ]),
      ),
    );
    renderView();

    await screen.findByText('2 sessions, most recent first.');
    // R21 (UX-3): band items wrap the cards, so the cards are counted directly.
    expect(document.querySelectorAll('li.card')).toHaveLength(2);
  });

  it('writes a one-agent card in the singular', async () => {
    fetchMock.mockResolvedValue(
      jsonResponse(200, sessionList([sessionSummary({ agentCount: 1 })])),
    );
    renderView();

    await screen.findByText('1 agent');
    expect(screen.getByText('1 session, most recent first.')).toBeDefined();
  });

  it('ignores a status event that arrives before the first snapshot exists', async () => {
    const pending = deferred<Response>();
    fetchMock.mockImplementation(() => pending.promise);
    const session = sessionSummary();
    renderView();
    expect(screen.getByText('Loading sessions…')).toBeDefined();

    act(() => {
      MockEventSource.latest().emit('agent-status-changed', {
        type: 'agent-status-changed',
        sessionId: session.id,
        agentId: 'agent-main',
        status: 'completed',
        previousStatus: 'working',
        occurredAt: '2026-07-29T10:10:00.000Z',
      });
    });

    // There is no snapshot to patch yet, and no reason to refetch one that is
    // already in flight.
    expect(screen.getByText('Loading sessions…')).toBeDefined();
    expect(sessionsCalls()).toHaveLength(1);

    act(() => {
      pending.resolve(jsonResponse(200, sessionList([session])));
    });

    // The snapshot arrives as the server told it - the dropped event was not
    // replayed on top of it. (QA-5: awaited on the render itself, not on a
    // macrotask flush.)
    await waitFor(() =>
      expect(screen.getByLabelText(`status counts for ${session.id}`).textContent).toContain(
        '1 working',
      ),
    );
    // AMENDED 2026-09-09 (LV-9). This used to end here, at one call, on the
    // reasoning that there was nothing to patch and no point aborting a fetch
    // already in flight. Both halves still hold - the frame is still dropped, the
    // in-flight fetch still runs to completion - but the response it produced was
    // read at a moment the board cannot place relative to the dropped transition,
    // and was then rendered as current anyway. So the snapshot is re-read once,
    // and exactly once: the board is `ready` from here on, so no later frame takes
    // the dropping path. Awaited: the re-read starts in an effect after the
    // render above, which a loaded machine can run later.
    await waitFor(() => expect(sessionsCalls()).toHaveLength(2));
  });

  it('does not refetch for a status event that arrives while the board is in the error state', async () => {
    fetchMock.mockResolvedValue(jsonResponse(500, { error: 'Internal server error.' }));
    renderView();
    await screen.findByText(/Could not load sessions: Internal server error\./);
    expect(sessionsCalls()).toHaveLength(1);

    act(() => {
      MockEventSource.latest().emit('agent-status-changed', {
        type: 'agent-status-changed',
        sessionId: 'aaaaaaaa-1111-2222-3333-444444444444',
        agentId: 'agent-main',
        status: 'completed',
        previousStatus: 'working',
        occurredAt: '2026-07-29T10:10:00.000Z',
      });
    });

    // LV-9 buys nothing here and is deliberately not spent. There is no fetch in
    // flight whose read could predate this transition: the next fetch, whenever
    // it is issued, is issued after this frame and so already contains it. The
    // error stands as the last thing the board actually knows.
    await flushMacrotask();
    expect(sessionsCalls()).toHaveLength(1);
    expect(screen.getByText(/Could not load sessions: Internal server error\./)).toBeDefined();
  });

  /*
   * RR2 (2026-09-30). LV-9 armed its re-read only while the board was
   * `loading`, which is true of the FIRST fetch alone. Every later fetch runs
   * with the previous board still on screen - a Retry from the error state
   * leaves `error` showing, a refetch leaves `ready` showing - so a status
   * frame that landed while one of those was in flight took a path that never
   * re-read: dropped outright in the error state (on the premise, false here,
   * that "the next fetch is issued after this frame"), or patched onto a board
   * the in-flight response then replaced wholesale. Either way the response,
   * possibly read before the transition was persisted, was rendered as the
   * current state with nothing on the page saying otherwise.
   */
  it('re-reads once when a status frame lands while a Retry from the error state is in flight', async () => {
    const session = sessionSummary();
    const retry = deferred<Response>();
    let calls = 0;
    fetchMock.mockImplementation(() => {
      calls += 1;
      if (calls === 1)
        return Promise.resolve(jsonResponse(500, { error: 'Internal server error.' }));
      if (calls === 2) return retry.promise;
      return Promise.resolve(
        jsonResponse(
          200,
          sessionList([{ ...session, statusCounts: statusCounts({ completed: 3 }) }]),
        ),
      );
    });
    renderView();
    await screen.findByText(/Could not load sessions: Internal server error\./);

    fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
    expect(sessionsCalls()).toHaveLength(2);
    act(() => {
      MockEventSource.latest().emit('agent-status-changed', {
        type: 'agent-status-changed',
        sessionId: session.id,
        agentId: 'agent-main',
        status: 'completed',
        previousStatus: 'working',
        occurredAt: '2026-07-29T10:10:00.000Z',
      });
    });
    act(() => {
      retry.resolve(jsonResponse(200, sessionList([session])));
    });

    await waitFor(() => expect(sessionsCalls()).toHaveLength(3));
    await waitFor(() =>
      expect(screen.getByLabelText(`status counts for ${session.id}`).textContent).toContain(
        '3 done',
      ),
    );
  });

  it('re-reads once when a status frame is patched onto a board whose refetch is still in flight', async () => {
    const session = sessionSummary();
    const refetch = deferred<Response>();
    let calls = 0;
    fetchMock.mockImplementation(() => {
      calls += 1;
      if (calls === 1) return Promise.resolve(jsonResponse(200, sessionList([session])));
      if (calls === 2) return refetch.promise;
      return Promise.resolve(
        jsonResponse(
          200,
          sessionList([{ ...session, statusCounts: statusCounts({ completed: 3 }) }]),
        ),
      );
    });
    renderView();
    await screen.findByRole('list', { name: 'sessions' });

    act(() => {
      MockEventSource.latest().emit('session-ingested', {
        type: 'session-ingested',
        sessionId: 'dddddddd-0000-0000-0000-000000000000',
        occurredAt: '2026-07-29T10:09:00.000Z',
      });
    });
    expect(sessionsCalls()).toHaveLength(2);
    act(() => {
      MockEventSource.latest().emit('agent-status-changed', {
        type: 'agent-status-changed',
        sessionId: session.id,
        agentId: 'agent-main',
        status: 'completed',
        previousStatus: 'working',
        occurredAt: '2026-07-29T10:10:00.000Z',
      });
    });
    // The patch lands on the board on screen, as before.
    expect(screen.getByLabelText(`status counts for ${session.id}`).textContent).toContain(
      '3 done',
    );

    // The in-flight read predates the transition and replaces the patched board.
    act(() => {
      refetch.resolve(jsonResponse(200, sessionList([session])));
    });

    await waitFor(() => expect(sessionsCalls()).toHaveLength(3));
    await waitFor(() =>
      expect(screen.getByLabelText(`status counts for ${session.id}`).textContent).toContain(
        '3 done',
      ),
    );
  });

  it('drops a snapshot that lands after a newer refetch already replaced it', async () => {
    const stale = sessionSummary({ projectSlug: 'stale-project' });
    const fresh = sessionSummary({
      id: 'cccccccc-9999-9999-9999-999999999999',
      projectSlug: 'fresh-project',
    });
    const first = deferred<Response>();
    let calls = 0;
    fetchMock.mockImplementation(() => {
      calls += 1;
      return calls === 1 ? first.promise : Promise.resolve(jsonResponse(200, sessionList([fresh])));
    });
    renderView();
    expect(screen.getByText('Loading sessions…')).toBeDefined();

    // An ingest lands while the very first snapshot is still in flight.
    act(() => {
      MockEventSource.latest().emit('session-ingested', {
        type: 'session-ingested',
        sessionId: fresh.id,
        occurredAt: '2026-07-29T10:10:00.000Z',
      });
    });
    await screen.findByText('fresh-project');

    await act(async () => {
      first.resolve(jsonResponse(200, sessionList([stale])));
      await flushMacrotask();
    });

    // The superseded response never replaces the newer persisted truth.
    expect(screen.getByText('fresh-project')).toBeDefined();
    expect(screen.queryByText('stale-project')).toBeNull();
  });

  it('refetches persisted truth once when the stream recovers from an interruption', async () => {
    fetchMock.mockResolvedValue(jsonResponse(200, sessionList([sessionSummary()])));
    renderView();
    await screen.findByRole('list', { name: 'sessions' });

    // The stream opening for the first time is not a recovery: no refetch.
    act(() => {
      MockEventSource.latest().open();
    });
    expect(sessionsCalls()).toHaveLength(1);

    // Every transition that fired while disconnected beyond the server's bounded
    // replay buffer is gone, so the reopened stream must refetch the snapshot -
    // exactly once.
    act(() => {
      MockEventSource.latest().fail();
      MockEventSource.latest().open();
    });
    await waitFor(() => expect(sessionsCalls()).toHaveLength(2));
  });

  /*
   * R-2 (lane R). The refetch above proves this component KNOWS the feed had a
   * hole - it reacts to the interruption by re-reading the server - and then
   * tells the reader nothing about it. The stream-gap banner cannot cover this
   * case: it is derived from the `id:` sequence, so it needs a LATER frame to
   * exist at all, and a stream that drops while the corpus is quiet may never
   * deliver one. The board then repaints as unbroken continuity, the shell's
   * chip goes back to `live`, and the `ingest-failed` notice published during
   * the break - the one thing a refetch provably cannot bring back - is gone
   * with no seam.
   *
   * AMENDED 2026-09-23 (coverage-claim): the parenthetical reason used to read
   * "because a quarantined session never reaches the read API". It can reach
   * it, carrying the rows of its last good pass, which makes the lost notice
   * worse rather than better. The assertion below is unchanged: it is about
   * the seam, and the seam is owed either way.
   */
  it('shows a seam when the stream drops and recovers with no later frame to prove a gap', async () => {
    fetchMock.mockResolvedValue(jsonResponse(200, sessionList([sessionSummary()])));
    renderView();
    await screen.findByRole('list', { name: 'sessions' });

    act(() => {
      MockEventSource.latest().open();
    });
    act(() => {
      MockEventSource.latest().fail();
      MockEventSource.latest().open();
    });
    await waitFor(() => expect(sessionsCalls()).toHaveLength(2));

    // Nothing is published after the reconnect, so no id can ever be compared
    // against another: the sequence-derived banner is structurally unable to
    // speak here.
    expect(screen.queryByTestId('stream-gap')).toBeNull();

    const seam = screen.getByTestId('stream-seam');
    expect(seam.getAttribute('role')).toBe('alert');
    expect(seam.textContent).toContain('ingest failure');
  });

  it('keeps the seam headline visible and folds its explanation into a disclosure (R21, UX-9)', async () => {
    fetchMock.mockResolvedValue(jsonResponse(200, sessionList([sessionSummary()])));
    renderView();
    await screen.findByRole('list', { name: 'sessions' });
    act(() => {
      MockEventSource.latest().open();
    });
    act(() => {
      MockEventSource.latest().fail();
      MockEventSource.latest().open();
    });

    const seam = await screen.findByTestId('stream-seam');
    expect(seam.textContent).toMatch(/^The event stream dropped and reconnected 1 time/);
    const details = seam.querySelector('details');
    expect(details?.open).toBe(false);
    expect(details?.querySelector('summary')?.textContent).toBe('what may be missing');
    expect(details?.textContent).toContain('the ids begin again at 1 on every boot');
  });

  it('counts repeated interruptions and lets the seam be dismissed', async () => {
    fetchMock.mockResolvedValue(jsonResponse(200, sessionList([sessionSummary()])));
    renderView();
    await screen.findByRole('list', { name: 'sessions' });

    act(() => {
      MockEventSource.latest().open();
      MockEventSource.latest().fail();
      MockEventSource.latest().open();
    });
    expect(screen.getByTestId('stream-seam').textContent).toContain('1 time');

    // A flapping stream is a different story from a single blip, and the
    // number is the only thing that distinguishes them.
    act(() => {
      MockEventSource.latest().fail();
      MockEventSource.latest().open();
    });
    const seam = screen.getByTestId('stream-seam');
    expect(seam.textContent).toContain('2 times');

    fireEvent.click(within(seam).getByRole('button', { name: 'Dismiss' }));
    expect(screen.queryByTestId('stream-seam')).toBeNull();
  });

  it('says nothing about a seam on a stream that simply opened', async () => {
    fetchMock.mockResolvedValue(jsonResponse(200, sessionList([sessionSummary()])));
    renderView();
    await screen.findByRole('list', { name: 'sessions' });

    act(() => {
      MockEventSource.latest().open();
    });
    // A first connection is not a recovery, and a banner that appears on every
    // mount is a banner nobody reads by the time it means something.
    expect(screen.queryByTestId('stream-seam')).toBeNull();
  });

  it('a mount on an already-open stream triggers no recovery refetch', async () => {
    act(() => {
      MockEventSource.latest().open();
    });
    fetchMock.mockResolvedValue(jsonResponse(200, sessionList([sessionSummary()])));
    renderView();
    await screen.findByRole('list', { name: 'sessions' });

    // onStateChange runs immediately with the CURRENT state: an already-open
    // stream was never interrupted, so nothing refetches.
    expect(sessionsCalls()).toHaveLength(1);
  });

  it('a deliberately closed stream marks the hole but fires no refetch', async () => {
    fetchMock.mockResolvedValue(jsonResponse(200, sessionList([sessionSummary()])));
    renderView();
    await screen.findByRole('list', { name: 'sessions' });

    // `closed` is terminal for EventSource: the board keeps its last snapshot
    // and the shell's connection chip carries the bad news.
    act(() => {
      sse.close();
    });
    expect(sessionsCalls()).toHaveLength(1);
  });

  it('renders a null project slug and a missing timestamp honestly', async () => {
    fetchMock.mockResolvedValue(
      jsonResponse(200, sessionList([sessionSummary({ projectSlug: null, lastActivityAt: null })])),
    );
    renderView();
    await screen.findByText('project unknown');
    expect(screen.getByText('no timestamp')).toBeDefined();
  });

  it('unsubscribes from the stream and aborts the fetch on unmount', async () => {
    fetchMock.mockResolvedValue(jsonResponse(200, sessionList([sessionSummary()])));
    const view = renderView();
    await screen.findByRole('list', { name: 'sessions' });
    view.unmount();

    act(() => {
      MockEventSource.latest().emit('session-ingested', { type: 'session-ingested' });
    });
    expect(sessionsCalls()).toHaveLength(1);
  });

  describe('ingest-failed banners', () => {
    const FAILED_SESSION = 'ffffffff-0000-0000-0000-000000000001';

    function emitIngestFailure(overrides: Record<string, unknown> = {}): void {
      act(() => {
        MockEventSource.latest().emit('ingest-failed', {
          type: 'ingest-failed',
          payload: {
            sessionId: FAILED_SESSION,
            reason: 'refusing to price at $0: unknown model id',
            attempt: 1,
            willRetry: true,
            occurredAt: '2026-07-29T10:10:00.000Z',
            ...overrides,
          },
        });
      });
    }

    it('renders a dismissible banner naming the session and reason, without a refetch', async () => {
      fetchMock.mockResolvedValue(jsonResponse(200, sessionList([sessionSummary()])));
      renderView();
      await screen.findByRole('list', { name: 'sessions' });

      emitIngestFailure();

      const banner = screen.getByRole('alert');
      expect(banner.textContent).toContain('Ingest failed for session');
      expect(banner.textContent).toContain('ffffffff…');
      expect(banner.textContent).toContain('refusing to price at $0: unknown model id');
      expect(banner.textContent).toContain('attempt 1');
      expect(banner.textContent).toContain('will retry');
      // A failed session never reached the read API: nothing new to fetch.
      expect(sessionsCalls()).toHaveLength(1);

      fireEvent.click(within(banner).getByRole('button', { name: 'Dismiss' }));
      expect(screen.queryByRole('alert')).toBeNull();
    });

    it('marks a quarantined session as such when the watcher gives up', async () => {
      fetchMock.mockResolvedValue(jsonResponse(200, sessionList([sessionSummary()])));
      renderView();
      await screen.findByRole('list', { name: 'sessions' });

      emitIngestFailure({ attempt: 3, willRetry: false });

      const banner = screen.getByRole('alert');
      expect(banner.textContent).toContain('attempt 3');
      expect(banner.textContent).toContain('quarantined until its transcript changes');
    });

    it('replaces the banner on a repeat failure instead of stacking one per attempt', async () => {
      fetchMock.mockResolvedValue(jsonResponse(200, sessionList([sessionSummary()])));
      renderView();
      await screen.findByRole('list', { name: 'sessions' });

      emitIngestFailure({ attempt: 1 });
      emitIngestFailure({ attempt: 2 });

      const banners = screen.getAllByRole('alert');
      expect(banners).toHaveLength(1);
      expect(banners[0]?.textContent).toContain('attempt 2');
    });

    it('keeps one banner per failed session and dismisses them independently', async () => {
      fetchMock.mockResolvedValue(jsonResponse(200, sessionList([sessionSummary()])));
      renderView();
      await screen.findByRole('list', { name: 'sessions' });

      emitIngestFailure();
      emitIngestFailure({ sessionId: 'eeeeeeee-0000-0000-0000-000000000002', reason: 'other' });
      const banners = screen.getAllByRole('alert');
      expect(banners).toHaveLength(2);

      fireEvent.click(within(banners[0] as HTMLElement).getByRole('button', { name: 'Dismiss' }));

      const remaining = screen.getAllByRole('alert');
      expect(remaining).toHaveLength(1);
      expect(remaining[0]?.textContent).toContain('eeeeeeee…');
    });

    it("clears a session's banner when a later ingest for it succeeds", async () => {
      fetchMock.mockResolvedValue(jsonResponse(200, sessionList([sessionSummary()])));
      renderView();
      await screen.findByRole('list', { name: 'sessions' });

      emitIngestFailure();
      emitIngestFailure({ sessionId: 'eeeeeeee-0000-0000-0000-000000000002' });
      expect(screen.getAllByRole('alert')).toHaveLength(2);

      act(() => {
        MockEventSource.latest().emit('session-ingested', {
          type: 'session-ingested',
          sessionId: FAILED_SESSION,
          occurredAt: '2026-07-29T10:11:00.000Z',
        });
      });

      // The resolved failure is gone, the unresolved one stays, and the
      // ingest still refetches the snapshot.
      const remaining = screen.getAllByRole('alert');
      expect(remaining).toHaveLength(1);
      expect(remaining[0]?.textContent).toContain('eeeeeeee…');
      await waitFor(() => expect(sessionsCalls()).toHaveLength(2));
    });

    it('leaves banners alone when a session-ingested frame carries no readable id', async () => {
      fetchMock.mockResolvedValue(jsonResponse(200, sessionList([sessionSummary()])));
      renderView();
      await screen.findByRole('list', { name: 'sessions' });

      emitIngestFailure();
      act(() => {
        MockEventSource.latest().emit('session-ingested', { type: 'session-ingested' });
      });

      expect(screen.getAllByRole('alert')).toHaveLength(1);
      await waitFor(() => expect(sessionsCalls()).toHaveLength(2));
    });

    it('counts unreadable ingest-failed frames instead of dropping them', async () => {
      fetchMock.mockResolvedValue(jsonResponse(200, sessionList([sessionSummary()])));
      renderView();
      await screen.findByRole('list', { name: 'sessions' });

      act(() => {
        MockEventSource.latest().emit('ingest-failed', { type: 'ingest-failed' });
      });
      expect(screen.getByRole('alert').textContent).toContain(
        '1 ingest-failure frame arrived in a shape this build cannot read',
      );

      act(() => {
        MockEventSource.latest().emit('ingest-failed', {
          type: 'ingest-failed',
          payload: { sessionId: 42 },
        });
      });
      const banner = screen.getByRole('alert');
      expect(banner.textContent).toContain('2 ingest-failure frames arrived');

      fireEvent.click(within(banner).getByRole('button', { name: 'Dismiss' }));
      expect(screen.queryByRole('alert')).toBeNull();
    });

    it('shows a failure banner that arrives while the snapshot is still loading', async () => {
      const pending = deferred<Response>();
      fetchMock.mockImplementation(() => pending.promise);
      renderView();
      expect(screen.getByText('Loading sessions…')).toBeDefined();

      emitIngestFailure();

      expect(screen.getByRole('alert').textContent).toContain('Ingest failed for session');
      expect(screen.getByText('Loading sessions…')).toBeDefined();

      act(() => {
        pending.resolve(jsonResponse(200, sessionList([sessionSummary()])));
      });

      // The banner survives the snapshot's arrival - a quarantined session is
      // still absent from it. (QA-5: the arrival is awaited, not slept for.)
      expect(await screen.findByRole('list', { name: 'sessions' })).toBeDefined();
      expect(screen.getByRole('alert')).toBeDefined();
    });

    // The banner is a `role="alert"` whose entire purpose is to say WHY the
    // ingest failed. `toIngestFailureNotice` checks that `reason` is a string
    // and nothing more, so a blank one reaches the reader as a sentence that
    // stops dead at its own colon.
    it('names a blank reason instead of trailing off after the colon', async () => {
      fetchMock.mockResolvedValue(jsonResponse(200, sessionList([sessionSummary()])));
      renderView();
      await screen.findByRole('list', { name: 'sessions' });

      emitIngestFailure({ reason: '' });

      const banner = screen.getByRole('alert');
      expect(banner.textContent).toContain('blank reason ("")');
    });

    it('names a whitespace-only reason, which is invisible once rendered', async () => {
      fetchMock.mockResolvedValue(jsonResponse(200, sessionList([sessionSummary()])));
      renderView();
      await screen.findByRole('list', { name: 'sessions' });

      emitIngestFailure({ reason: '   ' });

      const banner = screen.getByRole('alert');
      expect(banner.textContent).toContain('blank reason ("   ")');
    });
  });

  describe('recency clock', () => {
    it('keeps relative-time labels moving on a quiet stream without refetching', async () => {
      vi.useFakeTimers();
      const lastActivityAt = new Date(Date.now() - 60_000).toISOString();
      fetchMock.mockResolvedValue(
        jsonResponse(200, sessionList([sessionSummary({ lastActivityAt })])),
      );
      renderView();
      await act(async () => {
        await vi.advanceTimersByTimeAsync(0);
      });
      expect(screen.getByText('just now')).toBeDefined();

      // Two ticks move the clock past the 90 s "just now" window; nothing
      // else happens - no SSE traffic, no refetch.
      await act(async () => {
        await vi.advanceTimersByTimeAsync(CLOCK_INTERVAL_MS * 2);
      });
      expect(screen.getByText('2m ago')).toBeDefined();
      expect(sessionsCalls()).toHaveLength(1);
    });

    // The board is the only subscriber here, so unmounting it drops the shared
    // clock's subscriber count to zero and the interval must go with it.
    it('stops the clock on unmount', async () => {
      vi.useFakeTimers();
      fetchMock.mockResolvedValue(jsonResponse(200, sessionList([sessionSummary()])));
      const view = renderView();
      await act(async () => {
        await vi.advanceTimersByTimeAsync(0);
      });
      const before = vi.getTimerCount();
      expect(before).toBeGreaterThan(0);

      view.unmount();
      expect(vi.getTimerCount()).toBe(before - 1);
    });
  });

  describe('patched-card provenance (F-11)', () => {
    // AMENDED 2026-09-03 (LV-7): the agent is now a parameter. Every frame this
    // helper built was byte-identical, which is exactly what the board stopped
    // applying twice; the default keeps the single-frame callers as they were.
    function statusFrame(sessionId: string, agentId = 'agent-main') {
      return {
        type: 'agent-status-changed',
        sessionId,
        agentId,
        status: 'completed',
        previousStatus: 'working',
        occurredAt: '2026-07-29T10:10:00.000Z',
      };
    }

    it('says nothing on a card the stream has not rewritten', async () => {
      fetchMock.mockResolvedValue(jsonResponse(200, sessionList([sessionSummary()])));
      renderView();
      await screen.findByRole('list', { name: 'sessions' });

      // An unpatched card is uniformly as old as the snapshot. A line on every
      // row would bury the rows where it is a warning.
      expect(screen.queryByTestId(`provenance-${sessionSummary().id}`)).toBeNull();
    });

    it('names which half of a patched card is live and how old the rest is', async () => {
      vi.useFakeTimers();
      const session = sessionSummary({ statusCounts: statusCounts({ working: 2 }) });
      fetchMock.mockResolvedValue(jsonResponse(200, sessionList([session])));
      renderView();
      await act(async () => {
        await vi.advanceTimersByTimeAsync(0);
      });

      // Four ticks: two minutes since the figures on this card were read.
      await act(async () => {
        await vi.advanceTimersByTimeAsync(CLOCK_INTERVAL_MS * 4);
      });
      act(() => {
        MockEventSource.latest().emit('agent-status-changed', statusFrame(session.id));
      });

      // Read synchronously: the patch is a plain setState inside `act`, and
      // `findBy*` polls on a clock this test has already frozen.
      const line = screen.getByTestId(`provenance-${session.id}`);
      // The defect this answers: the patch drags `lastActivityAt` to now while
      // dollars, tokens, agent count and the session chip stay at fetch time -
      // so the card must age the stale half out loud, in the same words the
      // recency label uses.
      expect(line.textContent).toContain('2m ago');
      expect(line.textContent).toContain('1 status frame applied');
      expect(sessionsCalls()).toHaveLength(1);
    });

    it('counts the frames rather than merely flagging that some arrived', async () => {
      const session = sessionSummary({ statusCounts: statusCounts({ working: 3 }) });
      fetchMock.mockResolvedValue(jsonResponse(200, sessionList([session])));
      renderView();
      await screen.findByRole('list', { name: 'sessions' });

      act(() => {
        MockEventSource.latest().emit('agent-status-changed', statusFrame(session.id, 'agent-a'));
        MockEventSource.latest().emit('agent-status-changed', statusFrame(session.id, 'agent-b'));
      });

      // AMENDED 2026-09-03 (LV-7): two agents, not one agent twice. The count
      // still has to be a count rather than a flag - that is what this test is
      // for - but the identical repeat it used to send is now absorbed by the
      // board as the redelivery it looks like, so it would count once.
      const line = await screen.findByTestId(`provenance-${session.id}`);
      expect(line.textContent).toContain('2 status frames applied');
    });

    it('drops the line again once a refetch makes the whole card one age', async () => {
      const session = sessionSummary({ statusCounts: statusCounts({ working: 2 }) });
      fetchMock.mockResolvedValue(jsonResponse(200, sessionList([session])));
      renderView();
      await screen.findByRole('list', { name: 'sessions' });

      act(() => {
        MockEventSource.latest().emit('agent-status-changed', statusFrame(session.id));
      });
      await screen.findByTestId(`provenance-${session.id}`);

      // A fresh snapshot re-reads every figure, so there is no longer a stale
      // half to disclose - the caveat must not outlive what it qualifies.
      act(() => {
        MockEventSource.latest().emit('session-ingested', {
          type: 'session-ingested',
          sessionId: session.id,
          occurredAt: '2026-07-29T10:11:00.000Z',
        });
      });
      await waitFor(() => {
        expect(screen.queryByTestId(`provenance-${session.id}`)).toBeNull();
      });
    });
  });
});

describe('toIngestFailureNotice', () => {
  const payload = {
    sessionId: 's',
    reason: 'r',
    attempt: 2,
    willRetry: false,
    occurredAt: '2026-07-29T10:10:00.000Z',
  };

  it('narrows a well-formed frame to the fields the board renders', () => {
    expect(toIngestFailureNotice({ type: 'ingest-failed', payload })).toEqual({
      sessionId: 's',
      reason: 'r',
      attempt: 2,
      willRetry: false,
    });
  });

  it.each([
    ['a non-object frame', 42],
    ['a null frame', null],
    ['a missing payload', { type: 'ingest-failed' }],
    ['a null payload', { type: 'ingest-failed', payload: null }],
    ['a non-object payload', { type: 'ingest-failed', payload: 'boom' }],
    ['a non-string sessionId', { payload: { ...payload, sessionId: 7 } }],
    ['a non-string reason', { payload: { ...payload, reason: null } }],
    ['a non-number attempt', { payload: { ...payload, attempt: '1' } }],
    ['a non-boolean willRetry', { payload: { ...payload, willRetry: 'yes' } }],
  ])('returns null for %s', (_label, frame) => {
    expect(toIngestFailureNotice(frame)).toBeNull();
  });
});

describe('ingestedSessionId', () => {
  it('returns the id when the frame carries a string sessionId', () => {
    expect(ingestedSessionId({ sessionId: 'abc' })).toBe('abc');
  });

  it.each([
    ['a non-object frame', 'plain string'],
    ['a null frame', null],
    ['a missing sessionId', {}],
    ['a non-string sessionId', { sessionId: 9 }],
  ])('returns null for %s', (_label, frame) => {
    expect(ingestedSessionId(frame)).toBeNull();
  });
});

/**
 * AMENDED 2026-09-03 (LV-2): the board used to have no way to say "frames are
 * missing from this feed".
 *
 * The stream numbers every frame and replays only a bounded recent window
 * (AMENDED 2026-10-10, WEB-1: 256 frames since 2026-09-26; nothing before that),
 * so a reconnect - or any server-side drop - can leave a hole that the board
 * renders as continuity. The
 * refetch-on-recovery effect repairs the SNAPSHOT, which is why sessions and
 * buckets come back, but it cannot repair `ingest-failed`: the refetch either
 * does not carry the session at all, or carries it at the extent of its last
 * good pass and says nothing about the difference, so a failure announced
 * inside the gap is unrecoverable and the reader has to be told it existed.
 *
 * AMENDED 2026-09-23 (coverage-claim): this said "a quarantined session never
 * reaches the read API", which is true only of one that never ingested.
 */
describe('LiveView stream-gap notice (LV-2)', () => {
  it('names how many frames the gap proves this board never received', async () => {
    fetchMock.mockResolvedValue(jsonResponse(200, sessionList([sessionSummary()])));
    renderView();
    await screen.findByRole('list', { name: 'sessions' });

    act(() => {
      // Two frames the board can ignore, four ids apart: whatever ids 2-4
      // carried, this tab never saw it.
      MockEventSource.latest().emit('message', { n: 1 }, { id: '1' });
      MockEventSource.latest().emit('message', { n: 5 }, { id: '5' });
    });

    const notice = await screen.findByTestId('stream-gap');
    expect(notice.getAttribute('role')).toBe('alert');
    expect(notice.textContent).toContain('3 frames');
    expect(notice.textContent).toContain('ids 2-4');
    // The refetch below cannot bring a quarantine notice back, and the banner
    // is the only place that can say so.
    //
    // AMENDED 2026-09-23 (R-2, lane R): "the only place" now means the only
    // place that can NAME the frames. The seam notice added above says that a
    // hole exists when the id sequence cannot, and this assertion is still the
    // one that pins the unrecoverable-failure wording to the banner that has
    // the ids.
    expect(notice.textContent).toContain('ingest failure');
  });

  it('names a single missed frame by the one id it was', async () => {
    fetchMock.mockResolvedValue(jsonResponse(200, sessionList([sessionSummary()])));
    renderView();
    await screen.findByRole('list', { name: 'sessions' });

    act(() => {
      MockEventSource.latest().emit('message', { n: 1 }, { id: '1' });
      MockEventSource.latest().emit('message', { n: 3 }, { id: '3' });
    });

    const notice = await screen.findByTestId('stream-gap');
    expect(notice.textContent).toContain('1 frame ');
    expect(notice.textContent).toContain('id 2');
  });

  it('accumulates several gaps and names the most recent range', async () => {
    fetchMock.mockResolvedValue(jsonResponse(200, sessionList([sessionSummary()])));
    renderView();
    await screen.findByRole('list', { name: 'sessions' });

    act(() => {
      MockEventSource.latest().emit('message', {}, { id: '1' });
      MockEventSource.latest().emit('message', {}, { id: '3' });
      MockEventSource.latest().emit('message', {}, { id: '9' });
    });

    const notice = await screen.findByTestId('stream-gap');
    // 1 + 5 missed. The ranges are not merged: ids 4-8 include frames that DID
    // arrive, so naming one wide range would overstate the loss.
    expect(notice.textContent).toContain('6 frames');
    expect(notice.textContent).toContain('ids 4-8');
  });

  it('refetches persisted truth when the sequence proves frames went missing', async () => {
    fetchMock.mockResolvedValue(jsonResponse(200, sessionList([sessionSummary()])));
    renderView();
    await screen.findByRole('list', { name: 'sessions' });

    act(() => {
      MockEventSource.latest().emit('message', {}, { id: '1' });
      MockEventSource.latest().emit('message', {}, { id: '4' });
    });

    // Status frames in the gap would have been patched into the buckets; the
    // snapshot is the only way back to truth for everything except the
    // failure notices.
    await waitFor(() => expect(sessionsCalls()).toHaveLength(2));
  });

  it('keeps the notice until it is dismissed', async () => {
    fetchMock.mockResolvedValue(jsonResponse(200, sessionList([sessionSummary()])));
    renderView();
    await screen.findByRole('list', { name: 'sessions' });

    act(() => {
      MockEventSource.latest().emit('message', {}, { id: '1' });
      MockEventSource.latest().emit('message', {}, { id: '4' });
    });

    const notice = await screen.findByTestId('stream-gap');
    fireEvent.click(within(notice).getByRole('button', { name: 'Dismiss' }));
    expect(screen.queryByTestId('stream-gap')).toBeNull();
  });

  it('says nothing while the frame sequence is intact', async () => {
    fetchMock.mockResolvedValue(jsonResponse(200, sessionList([sessionSummary()])));
    renderView();
    await screen.findByRole('list', { name: 'sessions' });

    act(() => {
      MockEventSource.latest().emit('message', {}, { id: '1' });
      MockEventSource.latest().emit('message', {}, { id: '2' });
      MockEventSource.latest().emit('message', {});
    });

    expect(screen.queryByTestId('stream-gap')).toBeNull();
    expect(sessionsCalls()).toHaveLength(1);
  });
});

/**
 * A2 / A3 (2026-09-23), from the Lane A behavioural audit. Two disclosures on
 * this board were gated on an arithmetic test that a non-finite served number
 * fails exactly as a benign value does - so the page fell back to its most
 * confident copy at the moment it knew least. Both tests below are about what
 * the reader is TOLD, not about the figures, which are served as they are.
 */
describe('LiveView scope and coverage the board used to overstate (A2, A3)', () => {
  it('admits an unreadable session count instead of claiming the page is the corpus', async () => {
    fetchMock.mockResolvedValue(
      jsonResponse(200, sessionList([sessionSummary()], { total: Number.NaN })),
    );
    renderView();
    await screen.findByRole('list', { name: 'sessions' });

    // "1 session, most recent first." would be this page asserting it holds
    // the whole corpus, on the strength of a number nobody could read.
    const scope = screen.getByTestId('board-scope').textContent;
    expect(scope).toContain('came back unreadable');
    expect(scope).toContain('whether this page is the whole corpus or a slice of it is unknown');
    expect(scope).not.toContain('1 session, most recent first.');
  });

  it('says the served rows and the served count disagree when rows outnumber the total', async () => {
    fetchMock.mockResolvedValue(
      jsonResponse(
        200,
        sessionList(
          [sessionSummary(), sessionSummary({ id: 'bbbbbbbb-1111-2222-3333-444444444444' })],
          { total: 1 },
        ),
      ),
    );
    renderView();
    await screen.findByRole('list', { name: 'sessions' });

    const scope = screen.getByTestId('board-scope').textContent;
    expect(scope).toContain('outnumber the 1 sessions the same read counts');
    expect(scope).toContain('the served rows and the served count disagree');
    expect(scope).not.toContain('2 sessions, most recent first.');
  });

  it('keeps the unpriced clause on a card whose unpriced count is unreadable (A3)', async () => {
    fetchMock.mockResolvedValue(
      jsonResponse(200, sessionList([sessionSummary({ unpricedTokens: Number.NaN })])),
    );
    renderView();
    await screen.findByRole('list', { name: 'sessions' });

    // The dollar figure beside it is unchanged; what it may no longer do is
    // stand alone, which on this card means "every token here is priced".
    expect(screen.getByText('$0.42')).toBeDefined();
    expect(screen.getByText('unpriced: tokens unreadable')).toBeDefined();
  });
});

/*
 * MM3. Both banners used to say "The cards below were refetched" from the
 * moment the refetch was REQUESTED: while it was still in flight (the cards
 * beneath were the old ones) and even after it failed (no cards at all, and
 * "Could not load sessions" right under a banner claiming refetched cards).
 * The clause now claims only what happened.
 *
 * MM2. The server's frame ids restart at 1 on every boot. Across a restart the
 * id sequence cannot see the frames published before this client resubscribed,
 * and a gap computed across the seam mixes two id epochs - so the seam banner
 * no longer promises that a later frame will explain the break, and a gap count
 * shown once a seam has been observed is a lower bound, not an exact figure.
 */
describe('LiveView banner refetch claims (MM3) and id-epoch honesty (MM2)', () => {
  function emitGap(): void {
    act(() => {
      MockEventSource.latest().emit('message', {}, { id: '1' });
      MockEventSource.latest().emit('message', {}, { id: '5' });
    });
  }

  function reconnect(): void {
    act(() => {
      MockEventSource.latest().open();
    });
    act(() => {
      MockEventSource.latest().fail();
      MockEventSource.latest().open();
    });
  }

  it('gap banner: says a refetch was requested while it is in flight, and refetched once it lands', async () => {
    const second = deferred<Response>();
    fetchMock.mockResolvedValueOnce(jsonResponse(200, sessionList([sessionSummary()])));
    fetchMock.mockReturnValueOnce(second.promise);
    renderView();
    await screen.findByRole('list', { name: 'sessions' });

    emitGap();
    await waitFor(() => expect(sessionsCalls()).toHaveLength(2));
    const inFlight = screen.getByTestId('stream-gap');
    expect(inFlight.textContent).toContain('A refetch was requested.');
    expect(inFlight.textContent).not.toContain('were refetched');

    await act(async () => {
      second.resolve(jsonResponse(200, sessionList([sessionSummary()])));
      await second.promise;
    });
    await waitFor(() =>
      expect(screen.getByTestId('stream-gap').textContent).toContain(
        'The cards below were refetched',
      ),
    );
    expect(screen.getByTestId('stream-gap').textContent).not.toContain('A refetch was requested');
  });

  it('gap banner: claims no cards when the refetch failed', async () => {
    fetchMock.mockResolvedValueOnce(jsonResponse(200, sessionList([sessionSummary()])));
    fetchMock.mockResolvedValueOnce(jsonResponse(500, { error: 'Internal server error.' }));
    renderView();
    await screen.findByRole('list', { name: 'sessions' });

    emitGap();
    await screen.findByText(/Could not load sessions/);
    const notice = screen.getByTestId('stream-gap');
    expect(notice.textContent).toContain('A refetch was requested and failed');
    expect(notice.textContent).not.toContain('cards below');
    expect(notice.textContent).toContain('ingest failure');
  });

  it('seam banner: in flight, then refetched once it lands', async () => {
    const second = deferred<Response>();
    fetchMock.mockResolvedValueOnce(jsonResponse(200, sessionList([sessionSummary()])));
    fetchMock.mockReturnValueOnce(second.promise);
    renderView();
    await screen.findByRole('list', { name: 'sessions' });

    reconnect();
    await waitFor(() => expect(sessionsCalls()).toHaveLength(2));
    const inFlight = screen.getByTestId('stream-seam');
    expect(inFlight.textContent).toContain('A refetch was requested.');
    expect(inFlight.textContent).not.toContain('were refetched');

    await act(async () => {
      second.resolve(jsonResponse(200, sessionList([sessionSummary()])));
      await second.promise;
    });
    await waitFor(() =>
      expect(screen.getByTestId('stream-seam').textContent).toContain(
        'The cards below were refetched',
      ),
    );
  });

  it('seam banner: claims no cards when the refetch failed', async () => {
    fetchMock.mockResolvedValueOnce(jsonResponse(200, sessionList([sessionSummary()])));
    fetchMock.mockResolvedValueOnce(jsonResponse(500, { error: 'Internal server error.' }));
    renderView();
    await screen.findByRole('list', { name: 'sessions' });

    reconnect();
    await screen.findByText(/Could not load sessions/);
    const seam = screen.getByTestId('stream-seam');
    expect(seam.textContent).toContain('A refetch was requested and failed');
    expect(seam.textContent).not.toContain('cards below');
  });

  it('seam banner: makes no promise that a later frame explains the break, and names the restart case', async () => {
    fetchMock.mockResolvedValue(jsonResponse(200, sessionList([sessionSummary()])));
    renderView();
    await screen.findByRole('list', { name: 'sessions' });

    reconnect();
    const seam = screen.getByTestId('stream-seam');
    expect(seam.textContent).not.toContain('until another frame arrives');
    expect(seam.textContent).toContain('If the server restarted');
    expect(seam.textContent).toContain('cannot be detected by the frame-id sequence');
  });

  it('seam banner: calls the replay bounded, not absent (WEB-1, 2026-10-10)', async () => {
    // Since 2026-09-26 the hub keeps its last 256 frames and replays those
    // after the id the browser sends back, so "the server replays nothing" is
    // a claim about a server that no longer exists. What is still true, and
    // what the seam has to say, is that the replay is BOUNDED: frames beyond
    // the buffer, or published across a restart, are the ones that never came.
    fetchMock.mockResolvedValue(jsonResponse(200, sessionList([sessionSummary()])));
    renderView();
    await screen.findByRole('list', { name: 'sessions' });

    reconnect();
    const seam = screen.getByTestId('stream-seam');
    expect(seam.textContent).not.toContain('replays nothing');
    expect(seam.textContent).toContain("beyond the server's replay buffer");
  });

  it('gap count is exact with no seam observed', async () => {
    fetchMock.mockResolvedValue(jsonResponse(200, sessionList([sessionSummary()])));
    renderView();
    await screen.findByRole('list', { name: 'sessions' });

    emitGap();
    const notice = await screen.findByTestId('stream-gap');
    expect(notice.textContent).toMatch(/^3 frames published/);
    expect(notice.textContent).not.toContain('at least');
  });

  it('gap count is a lower bound once a seam has been observed, even after the seam is dismissed', async () => {
    fetchMock.mockResolvedValue(jsonResponse(200, sessionList([sessionSummary()])));
    renderView();
    await screen.findByRole('list', { name: 'sessions' });

    reconnect();
    fireEvent.click(
      within(screen.getByTestId('stream-seam')).getByRole('button', { name: 'Dismiss' }),
    );

    emitGap();
    const notice = await screen.findByTestId('stream-gap');
    expect(notice.textContent).toMatch(/^At least 3 frames published/);
    expect(notice.textContent).toContain('id numbering');
  });

  describe('bands, links and local time (R21)', () => {
    const ERROR_ID = 'eeeeeeee-0000-0000-0000-000000000001';
    const DONE_ID = 'dddddddd-0000-0000-0000-000000000002';
    const RUN_ID = 'rrrrrrrr-0000-0000-0000-000000000003';

    function boardSessions() {
      return [
        sessionSummary({
          id: DONE_ID,
          status: 'completed',
          lastActivityAt: '2026-07-29T10:09:00.000Z',
          statusCounts: statusCounts({ completed: 2 }),
        }),
        sessionSummary({
          id: RUN_ID,
          lastActivityAt: '2026-07-29T10:08:00.000Z',
          statusCounts: statusCounts({ working: 1 }),
        }),
        sessionSummary({
          id: ERROR_ID,
          status: 'error',
          lastActivityAt: '2026-07-29T07:00:00.000Z',
          statusCounts: statusCounts({ error: 1, completed: 1 }),
        }),
      ];
    }

    function bandOfCard(id: string): string | null {
      const link = document.querySelector(`a[href="#/sessions/${id}"]`);
      return link?.closest('li.card')?.getAttribute('data-band') ?? null;
    }

    it('lifts an older error session above newer ones into the attention band', async () => {
      fetchMock.mockResolvedValue(jsonResponse(200, sessionList(boardSessions())));
      renderView();
      await screen.findByRole('list', { name: 'sessions' });

      const headings = screen.getAllByRole('heading', { level: 3 }).map((h) => h.textContent);
      expect(headings).toEqual(['Needs attention (1)', 'Running (1)', 'Recent (1)']);
      expect(bandOfCard(ERROR_ID)).toBe('attention');
      expect(bandOfCard(RUN_ID)).toBe('running');
      expect(bandOfCard(DONE_ID)).toBe('recent');
      const attention = screen.getByRole('list', { name: 'needs attention sessions' });
      expect(within(attention).getByText(/eeeeeeee/)).toBeDefined();
    });

    it('omits an empty band instead of printing a zero heading', async () => {
      fetchMock.mockResolvedValue(jsonResponse(200, sessionList([boardSessions()[0]!])));
      renderView();
      await screen.findByRole('list', { name: 'sessions' });

      expect(screen.queryByTestId('band-attention')).toBeNull();
      expect(screen.queryByTestId('band-running')).toBeNull();
      expect(screen.getByTestId('band-recent').textContent).toBe('Recent (1)');
    });

    it('moves a session into the attention band when its ingest fails, and back on a status patch', async () => {
      fetchMock.mockResolvedValue(jsonResponse(200, sessionList(boardSessions())));
      renderView();
      await screen.findByRole('list', { name: 'sessions' });
      expect(bandOfCard(DONE_ID)).toBe('recent');

      act(() => {
        MockEventSource.latest().emit('ingest-failed', {
          type: 'ingest-failed',
          payload: {
            sessionId: DONE_ID,
            reason: 'refusing to price at $0: unknown model id',
            attempt: 1,
            willRetry: true,
            occurredAt: '2026-07-29T10:10:00.000Z',
          },
        });
      });
      expect(bandOfCard(DONE_ID)).toBe('attention');

      act(() => {
        MockEventSource.latest().emit('agent-status-changed', {
          type: 'agent-status-changed',
          sessionId: RUN_ID,
          agentId: 'agent-main',
          status: 'error',
          previousStatus: 'working',
          occurredAt: '2026-07-29T10:11:00.000Z',
        });
      });
      expect(bandOfCard(RUN_ID)).toBe('attention');
    });

    it('links every card head to its session deep link', async () => {
      fetchMock.mockResolvedValue(jsonResponse(200, sessionList([sessionSummary()])));
      renderView();
      await screen.findByRole('list', { name: 'sessions' });

      const link = screen.getByRole('link', { name: /aaaaaaaa/ });
      expect(link.getAttribute('href')).toBe('#/sessions/aaaaaaaa-1111-2222-3333-444444444444');
    });

    it('prints the local start time and run length on the card', async () => {
      const startedAt = new Date(2020, 0, 6, 9, 5).toISOString();
      const lastActivityAt = new Date(2020, 0, 6, 9, 47).toISOString();
      fetchMock.mockResolvedValue(
        jsonResponse(200, sessionList([sessionSummary({ startedAt, lastActivityAt })])),
      );
      renderView();
      await screen.findByRole('list', { name: 'sessions' });

      const when = screen.getByTestId('card-when-aaaaaaaa-1111-2222-3333-444444444444');
      expect(when.textContent).toMatch(/^started .*09:05 · last seen 09:47 · ran 42m$/);
    });
  });
});

/**
 * UX-11 (2026-11-19): the Q5 reader ("what changed since X") moved here from
 * the Sessions view. It is opt-in - nothing reaches /api/changes on mount -
 * and it is present whatever state the board is in, because a board that
 * failed to load says nothing about the delta endpoint.
 */
describe('LiveView - the "Changed since" reader (UX-11)', () => {
  function changesCalls(): readonly string[] {
    return fetchMock.mock.calls
      .map((call) => call[0] as string)
      .filter((url) => url.startsWith('/api/changes'));
  }

  it('renders under the board while loading, without requesting changes', () => {
    fetchMock.mockImplementation(() => new Promise<Response>(() => undefined));
    renderView();
    expect(screen.getByText('Loading sessions…')).toBeDefined();
    expect(screen.getByRole('heading', { name: 'Changed since' })).toBeDefined();
    expect(changesCalls()).toHaveLength(0);
  });

  it('renders under a loaded board, without requesting changes', async () => {
    fetchMock.mockResolvedValue(jsonResponse(200, sessionList([sessionSummary()])));
    renderView();
    await screen.findByRole('list', { name: 'sessions' });
    expect(screen.getByRole('heading', { name: 'Changed since' })).toBeDefined();
    expect(changesCalls()).toHaveLength(0);
  });

  it('stays reachable when the board fails to load', async () => {
    fetchMock.mockResolvedValue(jsonResponse(500, { error: 'Internal server error.' }));
    renderView();
    await screen.findByText(/Could not load sessions/);
    expect(screen.getByRole('heading', { name: 'Changed since' })).toBeDefined();
  });
});

describe('LiveView - what a working agent is inside (ST-2)', () => {
  const session = sessionSummary({ statusCounts: statusCounts({ working: 2 }) });
  const testId = `open-calls-${session.id}`;
  const calledAt = (): string => new Date(Date.now() - 4 * 60_000).toISOString();

  function serve(openCalls: ReturnType<typeof openToolCall>[]): void {
    fetchMock.mockResolvedValue(jsonResponse(200, sessionList([session], { openCalls })));
  }

  function finish(agentId: string): void {
    act(() => {
      MockEventSource.latest().emit('agent-status-changed', {
        type: 'agent-status-changed',
        sessionId: session.id,
        agentId,
        status: 'completed',
        previousStatus: 'working',
        occurredAt: new Date().toISOString(),
      });
    });
  }

  it('prints one line per agent: its description or type, the tool and since when', async () => {
    serve([
      openToolCall({ calledAt: calledAt() }),
      openToolCall({
        agentId: 'agent-child',
        agentType: 'subagent',
        subagentType: 'Explore',
        agentDescription: 'Map the code',
        tool: 'Grep',
        calledAt: null,
        openCount: 2,
      }),
    ]);
    renderView();
    await screen.findByRole('list', { name: 'sessions' });

    const list = screen.getByRole('list', { name: `open tool calls for ${session.id}` });
    const lines = [...list.children].map((item) => item.textContent);
    expect(lines[0]).toMatch(/^main in Bash since .*\d\d:\d\d \(4m\)$/);
    expect(lines[1]).toBe('Map the code in Grep, call time not recorded, and 1 more open call');
  });

  it('prints nothing for a session with no open call', async () => {
    serve([openToolCall({ sessionId: 'bbbbbbbb-1111-2222-3333-444444444444' })]);
    renderView();
    await screen.findByRole('list', { name: 'sessions' });
    expect(screen.queryByTestId(testId)).toBeNull();
  });

  it('drops the line of an agent that left working and dates the ones that stay', async () => {
    serve([openToolCall(), openToolCall({ agentId: 'agent-child' })]);
    renderView();
    await screen.findByRole('list', { name: 'sessions' });
    expect(screen.getByTestId(testId).children).toHaveLength(2);

    finish('agent-child');
    expect(screen.getByTestId(testId).children).toHaveLength(1);
    expect(screen.getByTestId(`provenance-${session.id}`).textContent).toContain(
      'outcome causes, open tool calls, tokens and cost',
    );

    finish('agent-main');
    expect(screen.queryByTestId(testId)).toBeNull();
    expect(screen.getByTestId(`provenance-${session.id}`).textContent).toContain(
      'outcome causes, tokens and cost',
    );
  });
});

describe('LiveView - the prompt cache of a live session (LAT-10)', () => {
  const START = Date.parse('2026-07-29T10:00:00.000Z');
  const session = sessionSummary({ statusCounts: statusCounts({ working: 1 }) });
  const testId = `prompt-cache-${session.id}`;
  const line = (): string | null => screen.getByTestId(testId).textContent;
  const part = (lifetimeSeconds: 300 | 3600) => ({
    lifetimeSeconds,
    expiresAt: new Date(START + lifetimeSeconds * 1000).toISOString(),
  });

  async function open(...caches: ReturnType<typeof promptCache>[]): Promise<void> {
    vi.useFakeTimers();
    vi.setSystemTime(START);
    fetchMock.mockResolvedValue(
      jsonResponse(200, sessionList([session], { promptCaches: caches })),
    );
    renderView();
    await pass(0);
  }

  async function pass(ms: number): Promise<void> {
    await act(async () => {
      await vi.advanceTimersByTimeAsync(ms);
    });
  }

  it('counts both lifetimes down to expired on the page clock, without a request', async () => {
    await open(promptCache({ parts: [part(300), part(3600)] }));
    expect(line()).toBe(
      'prompt cache (estimate): 5-minute lifetime, about 5m left; 1-hour lifetime, about 1h 00m left',
    );
    const requests = fetchMock.mock.calls.length;

    await pass(2 * 60_000);
    expect(line()).toContain('5-minute lifetime, about 3m left; 1-hour lifetime, about 58m left');
    await pass(2.5 * 60_000);
    expect(line()).toContain('5-minute lifetime, under 1m left;');
    await pass(30_000);
    expect(line()).toContain('5-minute lifetime, expired; 1-hour lifetime, about 55m left');
    await pass(55 * 60_000);
    expect(line()).toBe(
      'prompt cache (estimate): 5-minute lifetime, expired; 1-hour lifetime, expired',
    );
    expect(fetchMock.mock.calls).toHaveLength(requests);
  });

  it('never prints more than the lifetime while the page clock is behind the request', async () => {
    const expiresAt = new Date(START + 330_000).toISOString();
    await open(promptCache({ parts: [{ lifetimeSeconds: 300, expiresAt }] }));
    expect(line()).toBe('prompt cache (estimate): 5-minute lifetime, about 5m left');
  });

  it('says when an earlier request recorded the lifetime, and when an instant is unreadable', async () => {
    await open(
      promptCache({
        parts: [{ lifetimeSeconds: 3600, expiresAt: 'soon' }],
        lifetimeFrom: 'earlier-write',
      }),
    );
    expect(line()).toBe(
      'prompt cache (estimate): 1-hour lifetime, expiry timestamp unreadable (lifetime recorded by an earlier request)',
    );
  });

  it('prints nothing for a session without a row', async () => {
    await open(promptCache({ sessionId: 'bbbbbbbb-1111-2222-3333-444444444444' }));
    expect(screen.getByRole('list', { name: 'sessions' })).toBeDefined();
    expect(screen.queryByTestId(testId)).toBeNull();
  });

  it('is named among the figures a status frame does not update', async () => {
    await open(promptCache());
    act(() => {
      MockEventSource.latest().emit('agent-status-changed', {
        type: 'agent-status-changed',
        sessionId: session.id,
        agentId: 'agent-main',
        status: 'waiting',
        previousStatus: 'working',
        occurredAt: '2026-07-29T10:00:00.000Z',
      });
    });
    expect(screen.getByTestId(`provenance-${session.id}`).textContent).toContain(
      'outcome causes, prompt cache, tokens and cost',
    );
  });
});

describe('LiveView - sessions that wait for an answer (ST-3)', () => {
  const asking = sessionSummary({
    id: 'aaaaaaaa-1111-2222-3333-444444444444',
    lastActivityAt: '2026-07-01T10:00:00.000Z',
    statusCounts: statusCounts({ working: 2 }),
  });
  const failed = sessionSummary({
    id: 'bbbbbbbb-1111-2222-3333-444444444444',
    status: 'error',
    lastActivityAt: '2026-07-29T10:00:00.000Z',
    statusCounts: statusCounts({ error: 1 }),
  });
  const cardIds = (): (string | null)[] =>
    [...document.querySelectorAll('li.card')].map((card) => card.getAttribute('data-band'));

  it('lists the session first, marks the line, and moves it back when the agent stops', async () => {
    fetchMock.mockResolvedValue(
      jsonResponse(
        200,
        sessionList([asking, failed], {
          openCalls: [
            openToolCall({ waitingOnUser: true, waitingSince: '2026-07-01T09:58:00.000Z' }),
            openToolCall({ agentId: 'agent-child' }),
          ],
        }),
      ),
    );
    renderView();
    await screen.findByRole('list', { name: 'waiting for your answer sessions' });
    expect(cardIds()).toEqual(['waiting', 'attention']);
    expect(screen.getByTestId('band-waiting').textContent).toBe('Waiting for your answer (1)');
    expect(screen.getByTestId('board-scope').textContent).toBe(
      '2 sessions, waiting for your answer first, then most recent.',
    );
    const marked = document.querySelectorAll('li.waits-on-user');
    expect(marked).toHaveLength(1);
    expect(marked[0]?.textContent).toMatch(/^main waiting for your answer since /);

    act(() => {
      MockEventSource.latest().emit('agent-status-changed', {
        type: 'agent-status-changed',
        sessionId: asking.id,
        agentId: 'agent-main',
        status: 'completed',
        previousStatus: 'working',
        occurredAt: new Date().toISOString(),
      });
    });
    expect(cardIds()).toEqual(['attention', 'running']);
    expect(screen.getByTestId('board-scope').textContent).toBe('2 sessions, most recent first.');
  });
});
