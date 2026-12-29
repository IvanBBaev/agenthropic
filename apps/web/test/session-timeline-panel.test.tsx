/**
 * The session detail's "Timeline" panel (SES-5).
 *
 * What this suite pins:
 *  - each agent is a row whose text says what its drawing shows;
 *  - an event has a letter on its line, a name in the legend and a list entry;
 *  - what the page leaves out is said: a partial read, a failed ingest, calls
 *    with no time, events over the cap, quiet time cut from the axis;
 *  - every page is reachable, back and forth;
 *  - a rejected session is named like the tree names it, an error is
 *    retryable, a 401 goes to the auth handler; the read is aged on screen.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { SessionTimelinePanel } from '../src/views/session/SessionTimelinePanel';
import type { SessionTimelineDto } from '../src/dto';
import { jsonResponse, sessionTimeline, timelineCall, timelineLane } from './fixtures';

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

const panel = (nowMs = NOW) => (
  <SessionTimelinePanel
    token="secret-token"
    sessionId={SESSION}
    nowMs={nowMs}
    onAuthRejected={onAuthRejected}
  />
);

const main = (calls = [timelineCall({ calledAt: at(26, 9, 0), resultAt: at(26, 9, 10) })]) =>
  timelineLane({ agentId: SESSION, calls });
const page = (overrides: Partial<SessionTimelineDto> = {}) =>
  sessionTimeline({ sessionId: SESSION, lanes: [main()], ...overrides });

async function renderTimeline(body: SessionTimelineDto) {
  fetchMock.mockResolvedValue(jsonResponse(200, body));
  const view = render(panel());
  await screen.findByTestId('session-timeline-summary');
  return view;
}

const text = (id: string): string => screen.getByTestId(id).textContent;
const urls = (): string[] => fetchMock.mock.calls.map(([url]) => String(url));
const button = (name: string): HTMLButtonElement => screen.getByRole('button', { name });

describe('the drawing and its words', () => {
  it('gives each agent a row, and each outcome its own shape', async () => {
    const calls = [
      timelineCall({ calledAt: at(26, 9, 0), resultAt: at(26, 9, 10) }),
      timelineCall({ calledAt: at(26, 9, 1), resultAt: at(26, 9, 2), isError: true }),
      timelineCall({
        calledAt: at(26, 9, 3),
        resultAt: null,
        resultRecorded: false,
        isError: null,
      }),
    ];
    const { container } = await renderTimeline(page({ lanes: [main(calls)] }));
    const cells = within(screen.getByRole('table', { name: 'session timeline' }))
      .getAllByRole('cell')
      .map((cell) => cell.textContent);
    expect(cells.slice(0, 3)).toEqual([
      'Main agent',
      '3 calls (1 error, 1 with no result)',
      '09:00 - 09:10',
    ]);
    const lane = screen.getByRole('img', {
      name: 'Main agent: 3 calls (1 error, 1 with no result)',
    });
    const heights = [...lane.querySelectorAll('.timeline-call')].map((bar) => [
      bar.getAttribute('class'),
      bar.getAttribute('height'),
    ]);
    expect(heights).toEqual([
      ['timeline-call timeline-answered', '12'],
      ['timeline-call timeline-open', '12'],
      ['timeline-call timeline-error', '20'],
    ]);
    expect(lane.querySelector('.timeline-open title')?.textContent).toBe(
      'Bash, 09:03: no result recorded',
    );
    expect(container.querySelector('.timeline-axis')?.textContent).toContain('09:00');
    expect(text('session-timeline-summary')).toContain('3 tool calls by 1 agent.');
    // One page, no event, no quiet stretch: none of their parts is there.
    expect(screen.queryByRole('group', { name: 'timeline pages' })).toBeNull();
    expect(screen.queryByTestId('timeline-marks')).toBeNull();
    expect(screen.queryByTestId('timeline-cuts')).toBeNull();
    expect(
      within(screen.getByRole('list', { name: 'timeline legend' })).getAllByRole('listitem'),
    ).toHaveLength(3);
  });

  it('names the day over the clock when the page is not from today', async () => {
    const calls = [timelineCall({ calledAt: at(20, 9, 0), resultAt: at(20, 9, 10) })];
    const { container } = await renderTimeline(page({ lanes: [main(calls)] }));
    const texts = [...container.querySelectorAll('.timeline-axis text')].map(
      (label) => label.textContent,
    );
    expect(texts).toHaveLength(5);
    expect(texts[0]).toContain('20 Dec');
    expect(texts[1]).toBe('09:00');
  });

  it('names an event by letter, in the legend and in the list', async () => {
    const marks = [
      { kind: 'compaction', agentId: SESSION, at: at(26, 9, 5) },
      { kind: 'question', agentId: SESSION, at: at(26, 9, 10) },
    ] as const;
    const body = page({ marks: [...marks] });
    await renderTimeline({ ...body, coverage: { ...body.coverage, marks: 7 } });
    const letters = [...document.querySelectorAll('.timeline-mark text')];
    expect(letters.map((node) => node.textContent)).toEqual(['C', 'Q']);
    // A letter at the right edge is drawn on the inside of its line.
    expect(letters.map((node) => node.getAttribute('dx'))).toEqual(['3', '-9']);
    const legend = screen.getByRole('list', { name: 'timeline legend' }).textContent;
    expect(legend).toContain('C context compaction');
    expect(legend).toContain('Q question to you');
    expect(legend).not.toContain('usage limit');
    const list = text('timeline-marks');
    expect(list).toContain('7 events');
    expect(list).toContain('Only the newest 2 are listed and drawn.');
    expect(list).toContain('09:05: context compaction, Main agent');
  });

  it('lists a quiet stretch it cut from the axis', async () => {
    const calls = [
      timelineCall({ calledAt: at(26, 7, 0), resultAt: at(26, 7, 1) }),
      timelineCall({ calledAt: at(26, 9, 0), resultAt: at(26, 9, 1) }),
    ];
    const marks = [{ kind: 'limit', agentId: SESSION, at: at(26, 9, 0) }] as const;
    await renderTimeline(page({ lanes: [main(calls)], marks: [...marks] }));
    expect(text('timeline-cuts')).toContain('1 quiet stretch');
    expect(text('timeline-cuts')).toContain('07:01 - 09:00');
    expect(document.querySelector('.timeline-cut title')?.textContent).toContain('07:01 - 09:00');
    expect(text('timeline-marks')).not.toContain('Only the newest');
  });
});

describe('what the page leaves out', () => {
  it('says so for a session with no call, and draws no empty table', async () => {
    await renderTimeline(page({ lanes: [] }));
    expect(text('session-timeline-summary')).toContain(
      'No tool call is recorded for this session.',
    );
    expect(screen.queryByRole('table')).toBeNull();
    for (const id of ['partial', 'stale', 'undated']) {
      expect(screen.queryByTestId(`session-timeline-${id}`)).toBeNull();
    }
  });

  it.each([
    [1, '1 call has no readable time, so no page shows it.'],
    [2, '2 calls have no readable time, so no page shows them.'],
  ])('names a partial read, a failed ingest and %i call(s) with no time', async (count, words) => {
    const body = page();
    await renderTimeline({
      ...body,
      coverage: {
        ...body.coverage,
        partial: { reason: 'main-transcript-oversize', skippedBytes: null },
        latestIngestFailed: true,
        undatedCalls: count,
      },
    });
    expect(text('session-timeline-partial')).toContain('too large to read');
    expect(text('session-timeline-stale')).toContain('latest ingest of this session failed');
    expect(text('session-timeline-undated')).toBe(words);
  });
});

describe('paging', () => {
  const FIRST = at(26, 9, 0);
  const SECOND = at(26, 8, 0);

  /** Three pages: newest (from FIRST), middle (from SECOND), oldest. */
  function servePages(): void {
    fetchMock.mockImplementation((url: string) => {
      const before = new URL(url, 'http://localhost').searchParams.get('before');
      const from = before === null ? FIRST : before === FIRST ? SECOND : null;
      return Promise.resolve(jsonResponse(200, page({ window: { from, before } })));
    });
  }

  it('walks to the oldest page, one back, and to the latest', async () => {
    servePages();
    render(panel());
    await screen.findByRole('group', { name: 'timeline pages' });
    expect(button('Newer calls').disabled).toBe(true);
    expect(button('Latest calls').disabled).toBe(true);

    fireEvent.click(button('Older calls'));
    // The old page stays on screen; its buttons wait for the one asked for.
    expect(button('Older calls').disabled).toBe(true);
    await vi.waitFor(() => expect(button('Older calls').disabled).toBe(false));
    fireEvent.click(button('Older calls'));
    await vi.waitFor(() => expect(button('Newer calls').disabled).toBe(false));
    expect(button('Older calls').disabled).toBe(true);

    fireEvent.click(button('Newer calls'));
    await vi.waitFor(() => expect(button('Older calls').disabled).toBe(false));
    fireEvent.click(button('Latest calls'));
    await vi.waitFor(() => expect(button('Older calls').disabled).toBe(false));
    expect(
      urls().map((url) => new URL(url, 'http://localhost').searchParams.get('before')),
    ).toEqual([null, FIRST, SECOND, FIRST, null]);
  });
});

describe('failures and age', () => {
  it('sends a 401 to the auth handler', async () => {
    fetchMock.mockResolvedValue(jsonResponse(401, {}));
    render(panel());
    expect(screen.getByText('Loading timeline…')).toBeDefined();
    await vi.waitFor(() => expect(onAuthRejected).toHaveBeenCalledTimes(1));
  });

  it('names a failure and reads again on Retry', async () => {
    fetchMock.mockResolvedValueOnce(jsonResponse(500, {}));
    render(panel());
    await screen.findByTestId('session-timeline-error');
    expect(text('session-timeline-error')).toContain('Could not load the timeline:');
    fetchMock.mockResolvedValueOnce(jsonResponse(200, page()));
    fireEvent.click(button('Retry'));
    await screen.findByTestId('session-timeline-summary');
  });

  it('names a quarantined session, with nothing to retry', async () => {
    fetchMock.mockResolvedValue(
      jsonResponse(409, { error: 'rejected', code: 'quarantined', reason: 'line 3 is not JSON' }),
    );
    render(panel());
    await screen.findByTestId('session-timeline-error');
    expect(text('session-timeline-error')).toContain('line 3 is not JSON');
    expect(screen.queryByRole('button', { name: 'Retry' })).toBeNull();
  });

  it('ages the read on screen and repeats it on Refresh', async () => {
    const view = await renderTimeline(page());
    expect(screen.getByTestId('session-timeline-provenance').className).toContain('muted');
    view.rerender(panel(NOW + 60 * 60_000));
    expect(text('session-timeline-provenance')).toContain('remembered, not observed');
    fireEvent.click(button('Refresh timeline'));
    await vi.waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(2));
  });

  it('ignores an answer that lands after the panel is gone', async () => {
    let answer: (value: unknown) => void = () => undefined;
    fetchMock.mockReturnValue(new Promise((resolve) => (answer = resolve)));
    render(panel()).unmount();
    await act(async () => {
      answer(jsonResponse(401, {}));
      await Promise.resolve();
    });
    expect(onAuthRejected).not.toHaveBeenCalled();
  });
});
