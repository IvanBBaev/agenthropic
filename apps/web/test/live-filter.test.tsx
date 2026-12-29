/**
 * LIV-1: the Live board's search, status filter and "Show more", and that all
 * three hold while the stream keeps the board moving. fetch is mocked by a
 * small corpus that filters and pages as the server does, so a test can change
 * the corpus and see what the next read makes of it.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { INGEST_REFETCH_INTERVAL_MS } from '../src/coalesce';
import type { SessionSummaryDto } from '../src/dto';
import { createSseClient, type SseClient } from '../src/sse';
import {
  BOARD_ROWS_MAX,
  boardFilterText,
  boardScopeText,
  FIRST_BOARD_QUERY,
  moreRows,
  NO_BOARD_FILTER,
} from '../src/views/live/board-filter';
import { LiveView } from '../src/views/LiveView';
import {
  deferred,
  jsonResponse,
  sessionList,
  sessionSummary,
  statusCounts,
  withQuietApiErrors,
} from './fixtures';
import { MockEventSource } from './mock-event-source';

const fetchMock = vi.fn();
let sse: SseClient;
let corpus: SessionSummaryDto[] = [];
/** How many rows the mocked server sends for a limit; the limit itself unless a test says less. */
let rowsFor = (limit: number): number => limit;

function serve(url: string): Response {
  const params = new URL(url, 'http://localhost').searchParams;
  const limit = Number(params.get('limit'));
  const status = params.get('status');
  const search = params.get('q');
  const project = params.get('project');
  const matching = corpus.filter(
    (session) =>
      (status === null || session.status === status) &&
      (project === null || session.projectSlug === project) &&
      (search === null || session.id.includes(search)),
  );
  return jsonResponse(
    200,
    sessionList(matching.slice(0, rowsFor(limit)), { total: matching.length, limit }),
  );
}

beforeEach(() => {
  MockEventSource.reset();
  fetchMock.mockReset();
  fetchMock.mockImplementation((url: string) => Promise.resolve(serve(url)));
  corpus = [];
  rowsFor = (limit) => limit;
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
  return render(<LiveView token="secret-token" sse={sse} onAuthRejected={vi.fn()} />);
}

function reads(): readonly string[] {
  return fetchMock.mock.calls.map((call) => call[0] as string);
}

function sessions(count: number, status: SessionSummaryDto['status'] = 'working') {
  return Array.from({ length: count }, (_, index) =>
    sessionSummary({ id: `${status}-${String(index).padStart(4, '0')}`, status }),
  );
}

/** Selector queries, not roles: role queries take seconds on 200 cards in jsdom. */
function cards(container: HTMLElement): readonly (string | null)[] {
  return [...container.querySelectorAll('a.card-link')].map((link) => link.getAttribute('href'));
}

/**
 * The scope line and the "Show more" button, each read by selector. A text
 * query walks every element of the board, and a `findByText` that misses also
 * prints the board into its error; with 50 to 200 cards on the page that was a
 * third of the paging test's time (FIX-3).
 */
async function scopeSays(container: HTMLElement, text: string): Promise<void> {
  await waitFor(() =>
    expect(container.querySelector('[data-testid="board-scope"]')?.textContent).toBe(text),
  );
}

function showMoreButton(container: HTMLElement): HTMLButtonElement | null {
  return container.querySelector<HTMLButtonElement>('button.load-older');
}

function setFilter({ search, status }: { search?: string; status?: string }): void {
  if (search !== undefined) {
    fireEvent.change(screen.getByLabelText(/^search the board/), { target: { value: search } });
  }
  if (status !== undefined) {
    fireEvent.change(screen.getByLabelText(/^filter the board by session status/), {
      target: { value: status },
    });
  }
  fireEvent.click(screen.getByText('Filter'));
}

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

describe('board filter wording', () => {
  it('names the filter, or nothing at all', () => {
    expect(boardFilterText(NO_BOARD_FILTER)).toBe('');
    expect(boardFilterText({ ...NO_BOARD_FILTER, search: 'abc' })).toBe(' matching “abc”');
    expect(boardFilterText({ search: 'abc', status: 'completed', project: 'x' })).toBe(
      ' matching “abc” with status done in project x',
    );
  });

  it('names the filter in every scope sentence', () => {
    const filter = { ...NO_BOARD_FILTER, status: 'error' } as const;
    expect(boardScopeText(1, 1, filter, false)).toBe(
      '1 session with status error, most recent first.',
    );
    expect(boardScopeText(50, 60, filter, false)).toBe(
      'Showing 50 of 60 sessions with status error (most recent first).',
    );
    expect(boardScopeText(2, 1, filter, false)).toContain('the 1 sessions with status error');
    expect(boardScopeText(2, Number.NaN, filter, false)).toContain(
      'whether this page is every session with status error or a slice of it',
    );
  });

  it('claims the waiting-first order only when a listed session waits (ST-3)', () => {
    expect(boardScopeText(2, 2, NO_BOARD_FILTER, true)).toBe(
      '2 sessions, waiting for your answer first, then most recent.',
    );
    expect(boardScopeText(50, 60, NO_BOARD_FILTER, true)).toBe(
      'Showing 50 of 60 sessions (waiting for your answer first, then most recent).',
    );
    expect(boardScopeText(2, 1, NO_BOARD_FILTER, true)).toMatch(
      /^Waiting for your answer first, then most recent\. These rows outnumber/,
    );
  });

  it('grows the read by one step and stops at the server cap', () => {
    let query = FIRST_BOARD_QUERY;
    const limits = Array.from({ length: 5 }, () => (query = moreRows(query)).limit);
    expect(limits).toEqual([100, 150, 200, 200, 200]);
    expect(BOARD_ROWS_MAX).toBe(200);
  });
});

describe('LiveView filters', () => {
  it('reads only when Filter is pressed, and lists what matched', async () => {
    corpus = [...sessions(2), ...sessions(1, 'error')];
    const { container } = renderView();
    await screen.findByText('3 sessions, most recent first.');

    fireEvent.change(screen.getByLabelText(/^search the board/), { target: { value: ' 0000 ' } });
    expect(reads()).toHaveLength(1);
    setFilter({ status: 'error' });

    await screen.findByText('1 session matching “0000” with status error, most recent first.');
    expect(reads()[1]).toBe('/api/sessions?limit=50&status=error&q=0000&sort=waiting');
    expect(cards(container)).toEqual(['#/sessions/error-0000']);
  });

  it('filters by exact project and suggests the projects on the board', async () => {
    corpus = [
      sessionSummary({ id: 'b', projectSlug: '-code-beta' }),
      sessionSummary({ id: 'a1', projectSlug: '-code-alpha' }),
      sessionSummary({ id: 'a2', projectSlug: '-code-alpha' }),
      sessionSummary({ id: 'none', projectSlug: null }),
    ];
    const { container } = renderView();
    await screen.findByText('4 sessions, most recent first.');
    const options = container.querySelectorAll('#board-filter-projects option');
    expect([...options].map((option) => option.getAttribute('value'))).toEqual([
      '-code-alpha',
      '-code-beta',
    ]);

    fireEvent.change(screen.getByLabelText('filter the board by project'), {
      target: { value: ' -code-alpha ' },
    });
    setFilter({});
    await screen.findByText('2 sessions in project -code-alpha, most recent first.');
    expect(reads().at(-1)).toBe('/api/sessions?limit=50&project=-code-alpha&sort=waiting');
    expect(cards(container)).toEqual(['#/sessions/a1', '#/sessions/a2']);
  });

  it('says that nothing matched, not that nothing was ingested, and clears', async () => {
    corpus = sessions(1);
    renderView();
    await screen.findByText('1 session, most recent first.');
    expect(screen.queryByText('Clear filter')).toBeNull();

    setFilter({ search: 'nowhere' });
    const empty = await screen.findByText(/^No sessions matching “nowhere”\. Read /);
    expect(empty.textContent).not.toContain('ingested');

    fireEvent.click(screen.getByText('Clear filter'));
    await screen.findByText('1 session, most recent first.');
    expect(reads().at(-1)).toBe('/api/sessions?limit=50&sort=waiting');
    expect(screen.getByLabelText<HTMLInputElement>(/^search the board/).value).toBe('');
  });

  it('keeps the form and the draft when a filtered read fails, and Retry repeats the filter', async () => {
    corpus = sessions(1);
    renderView();
    await screen.findByText('1 session, most recent first.');

    fetchMock.mockImplementationOnce(() =>
      Promise.resolve(jsonResponse(500, { error: 'Internal server error.' })),
    );
    setFilter({ status: 'working' });
    await screen.findByText(/Could not load sessions/);
    expect(screen.getByLabelText<HTMLSelectElement>(/by session status$/).value).toBe('working');

    fireEvent.click(screen.getByText('Retry'));
    await screen.findByText('1 session with status working, most recent first.');
    expect(reads().slice(1)).toEqual([
      '/api/sessions?limit=50&status=working&sort=waiting',
      '/api/sessions?limit=50&status=working&sort=waiting',
    ]);
  });

  it('says the cards are from the previous read until the new one lands', async () => {
    corpus = sessions(1);
    renderView();
    await screen.findByText('1 session, most recent first.');
    const slow = deferred<Response>();
    fetchMock.mockReturnValueOnce(slow.promise);

    setFilter({ status: 'working' });
    expect(screen.getByRole('status').textContent).toContain('from the previous read');
    // The scope line still describes the cards on screen.
    expect(screen.getByTestId('board-scope').textContent).toBe('1 session, most recent first.');

    slow.resolve(serve('/api/sessions?limit=50&status=working&sort=waiting'));
    await screen.findByText('1 session with status working, most recent first.');
    expect(screen.queryByRole('status')).toBeNull();
  });
});

describe('LiveView paging', () => {
  it('shows more rows per press up to the cap, then points at the filters', async () => {
    // Rendering cards is most of this test's time, and every press renders the
    // board twice. Pages below the cap are a tenth of their size; the page at
    // the cap is whole. The next test takes a full-size step (FIX-3).
    corpus = sessions(260);
    rowsFor = (limit) => (limit < BOARD_ROWS_MAX ? limit / 10 : limit);
    const { container } = renderView();
    for (const rows of [5, 10, 15]) {
      await scopeSays(container, `Showing ${String(rows)} of 260 sessions (most recent first).`);
      expect(cards(container)).toHaveLength(rows);
      expect(screen.queryByTestId('board-cap')).toBeNull();
      const more = showMoreButton(container);
      expect(more?.textContent).toBe('Show more sessions');
      fireEvent.click(more!);
    }
    await scopeSays(container, 'Showing 200 of 260 sessions (most recent first).');
    expect(cards(container)).toHaveLength(200);
    expect(reads()).toEqual(
      [50, 100, 150, 200].map((limit) => `/api/sessions?limit=${String(limit)}&sort=waiting`),
    );
    expect(showMoreButton(container)).toBeNull();
    expect(screen.getByTestId('board-cap').textContent).toContain('at most 200 sessions');
  }, 20_000);

  it('offers nothing more when every session is listed, and a new filter starts from the first page', async () => {
    corpus = [...sessions(60), ...sessions(1, 'error')];
    const { container } = renderView();
    await screen.findByText('Showing 50 of 61 sessions (most recent first).');
    expect(cards(container)).toHaveLength(50);
    fireEvent.click(screen.getByText('Show more sessions'));
    await screen.findByText('61 sessions, most recent first.');
    expect(cards(container)).toHaveLength(61);
    expect(screen.queryByText('Show more sessions')).toBeNull();

    setFilter({ status: 'working' });
    await screen.findByText('Showing 50 of 60 sessions with status working (most recent first).');
  });
});

describe('LiveView filters and paging under the stream', () => {
  it('repeats the filter and the row count on a live refetch', async () => {
    corpus = sessions(60);
    renderView();
    await screen.findByText(/^Showing 50 of 60 sessions/);
    setFilter({ status: 'working' });
    await screen.findByText(/^Showing 50 of 60 sessions with status working/);
    fireEvent.click(screen.getByText('Show more sessions'));
    await screen.findByText('60 sessions with status working, most recent first.');

    corpus = [sessionSummary({ id: 'fresh', status: 'working' }), ...corpus];
    act(() => {
      MockEventSource.latest().emit('session-ingested', {
        type: 'session-ingested',
        sessionId: 'fresh',
        occurredAt: '2026-07-29T10:10:00.000Z',
      });
    });
    await screen.findByText('61 sessions with status working, most recent first.');
    expect(reads().at(-1)).toBe('/api/sessions?limit=100&status=working&sort=waiting');
  });

  it('drops a session that left the status filter, on the status frame alone', async () => {
    corpus = sessions(2);
    const { container } = renderView();
    await screen.findByText('2 sessions, most recent first.');
    setFilter({ status: 'working' });
    await screen.findByText('2 sessions with status working, most recent first.');

    corpus = corpus.map((session) =>
      session.id === 'working-0000' ? { ...session, status: 'completed' } : session,
    );
    act(() => {
      MockEventSource.latest().emit('agent-status-changed', statusFrame('working-0000'));
    });
    await waitFor(() => expect(cards(container)).toEqual(['#/sessions/working-0001']));
  });

  it('does not re-read on a frame it applied when only a search is on', async () => {
    corpus = [sessionSummary({ id: 'working-0000', statusCounts: statusCounts({ working: 3 }) })];
    renderView();
    await screen.findByText('1 session, most recent first.');
    setFilter({ search: 'working' });
    await screen.findByText('1 session matching “working”, most recent first.');

    act(() => {
      MockEventSource.latest().emit('agent-status-changed', statusFrame('working-0000'));
    });
    expect(screen.getByLabelText('status counts for working-0000').textContent).toContain(
      '2 working',
    );
    expect(reads()).toHaveLength(2);
  });

  it('folds a burst of frames about sessions off the board into two reads', async () => {
    corpus = sessions(1);
    renderView();
    await screen.findByText('1 session, most recent first.');
    setFilter({ status: 'working' });
    await screen.findByText('1 session with status working, most recent first.');
    vi.useFakeTimers();

    await act(async () => {
      for (let n = 0; n < 6; n += 1) {
        MockEventSource.latest().emit(
          'agent-status-changed',
          statusFrame(`elsewhere-${String(n)}`),
        );
        await vi.advanceTimersByTimeAsync(10);
      }
    });
    expect(reads()).toHaveLength(3);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(INGEST_REFETCH_INTERVAL_MS);
    });
    expect(reads()).toHaveLength(4);
  });
});
