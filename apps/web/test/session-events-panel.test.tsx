/**
 * The session detail's "Hook events" panel (SES-3).
 *
 * What this suite pins:
 *  - rows keep the served order, and a missing or unreadable value is named;
 *  - a session with no stored event says so, and does not claim nothing ran;
 *  - one page is read at a time, and every page is reachable;
 *  - a rejected session is named like the tree names it, an error is
 *    retryable, a 401 goes to the auth handler;
 *  - the read is aged on screen and repeated on Refresh, on the same page.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { SessionEventsPanel } from '../src/views/session/SessionEventsPanel';
import { eventsPaging } from '../src/views/session/events-model';
import type { SessionEventsDto } from '../src/dto';
import { hookEvent, jsonResponse, sessionEvents } from './fixtures';

// Local wall-clock instants, so the printed clock holds in any timezone.
const NOW = new Date(2026, 11, 26, 12, 0).getTime();
const at = (day: number, hour: number, minute: number): string =>
  new Date(2026, 11, day, hour, minute).toISOString();
const SESSION = 'aaaaaaaa-1111-2222-3333-444444444444';

const fetchMock = vi.fn();
const onAuthRejected = vi.fn();

beforeEach(() => {
  vi.spyOn(Date, 'now').mockReturnValue(NOW);
  vi.stubGlobal('fetch', fetchMock);
});

afterEach(() => {
  cleanup();
  fetchMock.mockReset();
  onAuthRejected.mockReset();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

function panel(nowMs = NOW) {
  return (
    <SessionEventsPanel
      token="secret-token"
      sessionId={SESSION}
      nowMs={nowMs}
      onAuthRejected={onAuthRejected}
    />
  );
}

async function renderEvents(body: SessionEventsDto) {
  fetchMock.mockResolvedValue(jsonResponse(200, body));
  const view = render(panel());
  await screen.findByTestId('session-events-summary');
  return view;
}

/** Answers every read with the page it asked for, out of `total` events. */
function servePages(total: number): void {
  fetchMock.mockImplementation((url: string) => {
    const query = new URL(url, 'http://localhost').searchParams;
    const offset = Number(query.get('offset'));
    const count = Math.max(0, Math.min(Number(query.get('limit')), total - offset));
    const events = Array.from({ length: count }, (_, i) => hookEvent({ id: offset + i + 1 }));
    return Promise.resolve(jsonResponse(200, sessionEvents({ events, total, offset })));
  });
}

const text = (id: string): string => screen.getByTestId(id).textContent;
const urls = (): string[] => fetchMock.mock.calls.map(([url]) => String(url));
const pageButton = (name: string): HTMLButtonElement => screen.getByRole('button', { name });

function rows(): string[][] {
  return within(screen.getByRole('table', { name: 'session hook events' }))
    .getAllByRole('row')
    .map((row) => [...row.querySelectorAll('th, td')].map((c) => c.textContent));
}

describe('reading the timeline', () => {
  it('asks for the first page of the session it was given, with the token', async () => {
    await renderEvents(sessionEvents());
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe(`/api/sessions/${SESSION}/events?limit=50&offset=0`);
    expect(JSON.stringify(init.headers)).toContain('secret-token');
  });

  it('prints the served rows in the served order and names what is missing', async () => {
    const events = [
      hookEvent({ id: 1, eventType: 'UserPromptSubmit', occurredAt: at(25, 9, 5) }),
      hookEvent({
        id: 2,
        eventType: 'SubagentStop',
        agentId: 'abcdef0123456789',
        occurredAt: at(26, 9, 59),
      }),
      hookEvent({ id: 3, eventType: 'PreCompact', agentId: SESSION, occurredAt: at(26, 10, 0) }),
      hookEvent({ id: 4, eventType: 'Stop', occurredAt: null }),
      hookEvent({ id: 5, eventType: 'SomethingNew', occurredAt: 'soon' }),
      hookEvent({ id: 6, eventType: null, occurredAt: at(26, 11, 30) }),
      hookEvent({ id: 7, eventType: '', occurredAt: at(26, 11, 31) }),
    ];
    await renderEvents(sessionEvents({ events }));
    expect(rows()).toEqual([
      ['Received', 'Hook', 'Meaning', 'Agent'],
      ['Yesterday 09:05', 'UserPromptSubmit', 'a prompt was submitted', 'none named'],
      ['Today 09:59', 'SubagentStop', 'a subagent finished', 'abcdef01…'],
      ['Today 10:00', 'PreCompact', 'a context compaction was about to start', 'Main agent'],
      ['no time recorded', 'Stop', 'the main agent finished a turn', 'none named'],
      ['timestamp unreadable', 'SomethingNew', '-', 'none named'],
      ['Today 11:30', 'no hook name recorded', '-', 'none named'],
      ['Today 11:31', 'blank hook name ("")', '-', 'none named'],
    ]);
    expect(text('session-events-summary')).toContain('7 hook events, oldest first.');
    expect(screen.queryByRole('group', { name: 'hook event pages' })).toBeNull();
  });

  it('says plainly that a session has none, without claiming that nothing ran', async () => {
    await renderEvents(sessionEvents({ events: [] }));
    expect(text('session-events-summary')).toContain('No hook events stored for this session.');
    expect(text('session-events-summary')).toContain('says nothing about whether its agents ran');
    expect(text('session-events-summary')).toContain(
      "Stored events are deleted once they are older than the server's retention period, 90 days unless it is set otherwise, so an old session can look empty or start late.",
    );
    expect(screen.queryByRole('table')).toBeNull();
    expect(screen.queryByRole('group', { name: 'hook event pages' })).toBeNull();
  });
});

describe('paging', () => {
  it('reads one page at a time and reaches the last one and back', async () => {
    servePages(120);
    render(panel());
    await screen.findByText(/Events 1-50 of 120, oldest first\./);
    expect(rows()).toHaveLength(51);
    expect(pageButton('Earlier events').disabled).toBe(true);

    fireEvent.click(pageButton('Later events'));
    await screen.findByText(/Events 51-100 of 120/);
    expect(rows()).toHaveLength(51);

    fireEvent.click(pageButton('Latest events'));
    await screen.findByText(/Events 101-120 of 120/);
    expect(pageButton('Later events').disabled).toBe(true);
    expect(pageButton('Latest events').disabled).toBe(true);

    fireEvent.click(pageButton('Earlier events'));
    await screen.findByText(/Events 51-100 of 120/);
    expect(urls().map((url) => url.split('?')[1])).toEqual([
      'limit=50&offset=0',
      'limit=50&offset=50',
      'limit=50&offset=100',
      'limit=50&offset=50',
    ]);
  });

  it('leads back from a page that no longer holds any event', async () => {
    servePages(120);
    render(panel());
    await screen.findByText(/Events 1-50 of 120/);
    fireEvent.click(pageButton('Latest events'));
    await screen.findByText(/Events 101-120 of 120/);
    servePages(30);
    fireEvent.click(screen.getByRole('button', { name: 'Refresh hook events' }));
    await screen.findByText(/30 hook events, none of them on this page\./);
    expect(screen.queryByRole('table')).toBeNull();
    fireEvent.click(pageButton('Earlier events'));
    await screen.findByText(/30 hook events, oldest first\./);
  });

  it('offers no page past an exact multiple of the page size', () => {
    const page = (offset: number, total: number) => eventsPaging({ events: [], offset, total });
    expect(page(0, 50)).toEqual({ earlier: null, later: null, latest: null });
    expect(page(0, 100)).toEqual({ earlier: null, later: 50, latest: 50 });
    expect(page(50, 100)).toEqual({ earlier: 0, later: null, latest: null });
    expect(page(50, 0)).toEqual({ earlier: 0, later: null, latest: null });
  });
});

describe('failures', () => {
  it('names a quarantined session like the tree does, with no Retry', async () => {
    fetchMock.mockResolvedValue(
      jsonResponse(409, { error: 'rejected', code: 'quarantined', reason: 'line 3 is not JSON' }),
    );
    render(panel());
    await screen.findByText(/ingest quarantined this session: line 3 is not JSON/);
    expect(screen.queryByRole('button', { name: 'Retry' })).toBeNull();
  });

  it('offers a Retry that re-reads after an error', async () => {
    fetchMock
      .mockResolvedValueOnce(jsonResponse(500, { error: 'Internal server error.' }))
      .mockResolvedValueOnce(jsonResponse(200, sessionEvents()));
    render(panel());
    await screen.findByText(/Could not load hook events: Internal server error\./);
    fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
    await screen.findByRole('table', { name: 'session hook events' });
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('hands a 401 to the auth handler', async () => {
    fetchMock.mockResolvedValue(jsonResponse(401, { error: 'Unauthorized.' }));
    render(panel());
    await vi.waitFor(() => expect(onAuthRejected).toHaveBeenCalledTimes(1));
  });

  it('drops an answer that lands after the panel is gone', async () => {
    let resolve: (value: Response) => void = () => undefined;
    fetchMock.mockReturnValue(new Promise<Response>((r) => (resolve = r)));
    const view = render(panel());
    view.unmount();
    await act(async () => {
      resolve(jsonResponse(401, { error: 'Unauthorized.' }));
      await Promise.resolve();
    });
    expect(onAuthRejected).not.toHaveBeenCalled();
  });
});

describe('provenance', () => {
  it('ages the read on screen and reads the same page again on Refresh', async () => {
    const view = await renderEvents(sessionEvents());
    expect(text('session-events-provenance')).toContain('Hook events read just now.');
    view.rerender(panel(NOW + 5 * 60_000));
    expect(text('session-events-provenance')).toContain('remembered, not observed');
    expect(screen.getByTestId('session-events-provenance').getAttribute('class')).toBe(
      'truncation-banner',
    );
    fireEvent.click(screen.getByRole('button', { name: 'Refresh hook events' }));
    await vi.waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(2));
    expect(urls()[1]).toBe(urls()[0]);
  });
});
