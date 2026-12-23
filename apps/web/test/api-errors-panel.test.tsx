/**
 * The Live page's "API errors" section (2026-12-22).
 *
 * What this suite pins:
 *  - a quiet window is a sentence, not an empty chart, and it names the window
 *    the SERVED scope names;
 *  - every timeline carries its facts as visible prose, tied to the picture;
 *  - whatever is missing from the picture (failed ingests, a cut series, hours
 *    that cannot be read or lie ahead of this clock) is said;
 *  - the read is made once, aged on screen, and repeated on Refresh and when a
 *    startup replay ends.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import {
  API_ERRORS_RECENT_N,
  ApiErrorsPanel,
  apiErrorsFromDay,
} from '../src/views/live/ApiErrorsPanel';
import type { ApiErrorReportDto } from '../src/dto';
import { UNREADABLE_TIMESTAMP } from '../src/format';
import {
  apiErrorEvent,
  apiErrorHour,
  apiErrorKind,
  apiErrorReport,
  apiErrorReportWith,
  jsonResponse,
} from './fixtures';

const NOW = Date.parse('2026-12-22T10:20:00.000Z');
const SESSION = 'sess-1111-2222-3333-444444444444';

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

function panel(props: { nowMs?: number; replayEpoch?: number } = {}) {
  return (
    <ApiErrorsPanel
      token="secret-token"
      nowMs={props.nowMs ?? NOW}
      onAuthRejected={onAuthRejected}
      replayEpoch={props.replayEpoch}
    />
  );
}

async function renderReport(report: ApiErrorReportDto) {
  fetchMock.mockResolvedValue(jsonResponse(200, report));
  const view = render(panel());
  await screen.findByTestId('api-errors');
  return view;
}

const text = (id: string): string => screen.getByTestId(id).textContent;

describe('reading the report', () => {
  it('asks for the days covering the last 7 days, with the token in the header', async () => {
    fetchMock.mockResolvedValue(jsonResponse(200, apiErrorReport()));
    render(panel());
    expect(screen.getByText('Loading API errors…')).toBeDefined();
    await screen.findByTestId('api-errors');

    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe(`/api/errors?from=2026-12-15&recentN=${String(API_ERRORS_RECENT_N)}`);
    expect(init.headers).toEqual({ Authorization: 'Bearer secret-token' });
  });

  it('starts a day earlier in the first UTC hour, so the first bin is inside the window', () => {
    expect(apiErrorsFromDay(Date.parse('2026-12-22T00:30:00.000Z'))).toBe('2026-12-14');
    expect(apiErrorsFromDay(Date.parse('2026-12-22T01:00:00.000Z'))).toBe('2026-12-15');
  });

  it('says why a read failed and reads again on Retry', async () => {
    fetchMock.mockResolvedValueOnce(jsonResponse(500, { error: 'boom' }));
    render(panel());
    expect((await screen.findByTestId('api-errors-error')).textContent).toContain(
      'Could not load API errors: ',
    );

    fetchMock.mockResolvedValueOnce(jsonResponse(200, apiErrorReport()));
    fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
    await screen.findByTestId('api-errors');
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('hands a rejected token to the shell', async () => {
    fetchMock.mockResolvedValue(jsonResponse(401, { error: 'unauthorized' }));
    render(panel());
    await vi.waitFor(() => expect(onAuthRejected).toHaveBeenCalledTimes(1));
  });

  it('ignores an answer that lands after the section is gone', async () => {
    let answer: (response: unknown) => void = () => undefined;
    fetchMock.mockReturnValue(new Promise((resolve) => (answer = resolve)));
    const { unmount } = render(panel());
    unmount();
    await act(async () => {
      answer(jsonResponse(401, { error: 'unauthorized' }));
      await Promise.resolve();
    });
    expect(onAuthRejected).not.toHaveBeenCalled();
  });

  it('ages the read on screen, and reads again on Refresh', async () => {
    const { rerender } = await renderReport(apiErrorReport());
    expect(text('api-errors-provenance')).toContain('Read just now.');

    rerender(panel({ nowMs: NOW + 5 * 60_000 }));
    const aged = screen.getByTestId('api-errors-provenance');
    expect(aged.className).toBe('truncation-banner');
    expect(aged.textContent).toContain('Read 5m ago - remembered, not observed.');
    expect(fetchMock).toHaveBeenCalledTimes(1);

    fetchMock.mockResolvedValue(jsonResponse(200, apiErrorReportWith()));
    fireEvent.click(screen.getByRole('button', { name: 'Refresh API errors' }));
    await screen.findByTestId('api-errors-day');
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('reads again when a startup replay ends', async () => {
    const { rerender } = await renderReport(apiErrorReport());
    fetchMock.mockResolvedValue(jsonResponse(200, apiErrorReportWith()));
    rerender(panel({ replayEpoch: 1 }));
    await screen.findByTestId('api-errors-day');
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });
});

describe('the scope sentence', () => {
  it('says that a quiet window is quiet, and draws nothing', async () => {
    await renderReport(apiErrorReport());
    expect(text('api-errors-scope')).toContain(
      'No failed API attempts recorded since 2026-12-15 (UTC), in every project, in the transcripts ingested so far.',
    );
    expect(screen.queryByRole('img')).toBeNull();
    expect(screen.queryByRole('table')).toBeNull();
  });

  it.each([
    [{ from: null, to: null, project: null }, 'recorded in every recorded day, in every project.'],
    [
      { from: null, to: '2026-12-22', project: null },
      'recorded up to 2026-12-22 (UTC), in every project.',
    ],
    [
      { from: '2026-12-15', to: '2026-12-22', project: 'agenthropic' },
      'recorded from 2026-12-15 to 2026-12-22 (UTC), in agenthropic.',
    ],
  ])('prints the served scope %j', async (scope, sentence) => {
    await renderReport({ ...apiErrorReportWith(), scope });
    expect(text('api-errors-scope')).toContain(`1 failed API attempt in 1 session ${sentence}`);
  });
});

describe('a populated report', () => {
  it('draws both timelines, each described by visible prose', async () => {
    const { container } = await renderReport(apiErrorReportWith());
    for (const [name, summary] of [
      [
        'Last 24 hours, by UTC hour',
        'Last 24 hours, by UTC hour: 1 failed API attempt in 1 of 24 bins (1 HTTP 529 overloaded). The most, 1, in the bin from 09:00.',
      ],
      [
        'Last 7 days, in 6-hour bins',
        'Last 7 days, in 6-hour bins: 1 failed API attempt in 1 of 28 bins (1 HTTP 529 overloaded). The most, 1, in the bin from 12-22 05:00 UTC.',
      ],
    ] as const) {
      const picture = screen.getByRole('img', { name });
      const describedBy = picture.getAttribute('aria-describedby')!;
      expect(container.querySelector(`#${describedBy}`)?.textContent).toBe(summary);
      expect(picture.querySelectorAll('rect')).toHaveLength(1);
      expect(picture.querySelector('rect')?.getAttribute('class')).toBe('err-bar err-bar-529');
    }
    expect(
      within(screen.getByTestId('api-errors-day')).getByText('09:00: 1 failed attempt'),
    ).toBeDefined();
    expect(screen.queryByTestId('api-errors-outside')).toBeNull();
    expect(screen.queryByTestId('api-errors-coverage')).toBeNull();
    expect(screen.queryByTestId('api-errors-split-disagrees')).toBeNull();
  });

  it('stacks the classes of one hour without overlap', async () => {
    await renderReport({
      ...apiErrorReportWith(),
      totals: { attempts: 4, sessions: 2, firstAt: null, lastAt: null },
      classes: { http429: 1, http529: 0, httpOther: 0, connection: 3, unclassified: 0 },
      perHour: [apiErrorHour({ attempts: 4, http429: 1, http529: 0, connection: 3 })],
    });
    expect(text('api-errors-scope')).toContain('4 failed API attempts in 2 sessions');
    const bars = [
      ...screen.getByRole('img', { name: 'Last 24 hours, by UTC hour' }).querySelectorAll('rect'),
    ].map((bar) => ({ y: Number(bar.getAttribute('y')), h: Number(bar.getAttribute('height')) }));
    expect(bars).toHaveLength(2);
    expect(bars[0]!.y + bars[0]!.h).toBe(72);
    expect(bars[1]!.y + bars[1]!.h).toBe(bars[0]!.y);
    expect(bars[1]!.h).toBe(3 * bars[0]!.h);
  });

  it('lists the kinds, and says when the table is a slice', async () => {
    await renderReport({
      ...apiErrorReportWith(),
      kinds: [
        apiErrorKind(),
        apiErrorKind({ status: null, connectionCode: 'ENOTFOUND', attempts: 4, networkDown: 3 }),
      ],
      kindCount: 2,
    });
    const table = screen.getByRole('table', { name: 'API errors by kind' });
    expect(
      within(table)
        .getAllByRole('row')
        .slice(1)
        .map((row) => [...row.children].map((cell) => cell.textContent)),
    ).toEqual([
      ['HTTP 529 overloaded', '1', '0', '50m ago'],
      ['ENOTFOUND (no HTTP answer)', '4', '3', '50m ago'],
    ]);
    expect(text('api-errors-kinds-scope')).toContain(
      '2 kinds, since 2026-12-15 (UTC), most frequent first.',
    );

    cleanup();
    await renderReport({ ...apiErrorReportWith(), kindCount: 60 });
    expect(text('api-errors-kinds-scope')).toContain('The 1 most frequent of 60 kinds,');
  });

  it('links each recent attempt to its session and names who made it', async () => {
    await renderReport({
      ...apiErrorReportWith(),
      totals: { attempts: 9, sessions: 1, firstAt: null, lastAt: null },
      recent: [
        apiErrorEvent({ id: 'main' }),
        apiErrorEvent({
          id: 'typed',
          agentId: 'agent-22222222',
          agentType: 'subagent',
          subagentType: 'Explore',
          agentDescription: 'Synthetic search',
          status: null,
          connectionCode: 'ENOTFOUND',
          networkDown: true,
          source: null,
        }),
        apiErrorEvent({
          id: 'gone',
          agentId: 'agent-33333333',
          agentType: null,
          occurredAt: 'not-a-time',
        }),
      ],
    });
    expect(text('api-errors-recent-scope')).toContain('The 3 newest attempts of 9.');

    const main = screen.getByTestId('api-error-main');
    expect(within(main).getByRole('link').getAttribute('href')).toBe(`#/sessions/${SESSION}`);
    expect(main.textContent).toContain('50m ago (');
    expect(main.textContent).toContain(
      'HTTP 529 overloaded - attempt 2 of 10, next try in 1.2 s (request_retry) - ',
    );
    expect(main.textContent).toContain('agenthropic, main agent');
    expect(main.textContent).not.toContain('network down');

    const typed = text('api-error-typed');
    expect(typed).toContain('ENOTFOUND (no HTTP answer), network down - attempt 2');
    expect(typed).not.toContain('(request_retry)');
    expect(typed).toContain('Explore "Synthetic search" agent-22');

    const gone = text('api-error-gone');
    expect(gone.startsWith(`${UNREADABLE_TIMESTAMP} HTTP 529`)).toBe(true);
    expect(gone).toContain('agent not stored agent-33');
  });

  it('says that the list is complete when it is', async () => {
    await renderReport(apiErrorReportWith());
    expect(text('api-errors-recent-scope')).toContain('All 1 attempt, newest first.');
  });
});

describe('what the picture does not show', () => {
  it('counts sessions whose latest ingest failed, on a quiet page too', async () => {
    await renderReport(
      apiErrorReport({
        coverage: { sessionsExcluded: 2, sessionsQuarantined: 0, sessionsStale: 1 },
      }),
    );
    expect(text('api-errors-coverage')).toContain(
      '2 sessions could not be ingested on the latest attempt (1 of them still shown at an older extent)',
    );
  });

  it('says nothing when every session was ingested', async () => {
    await renderReport(
      apiErrorReport({
        coverage: { sessionsExcluded: 0, sessionsQuarantined: 0, sessionsStale: 0 },
      }),
    );
    expect(screen.queryByTestId('api-errors-coverage')).toBeNull();
  });

  it('names a split that does not add up to the total', async () => {
    await renderReport({
      ...apiErrorReportWith(),
      totals: { attempts: 3, sessions: 1, firstAt: null, lastAt: null },
    });
    expect(text('api-errors-split-disagrees')).toContain(
      'The split by class adds up to 1, but the same read counts 3 attempts',
    );
  });

  it('counts attempts ahead of this clock and one unreadable hour', async () => {
    await renderReport({
      ...apiErrorReportWith(),
      perHour: [
        apiErrorHour({ hour: '2026-12-22T11:00:00.000Z', attempts: 2, http529: 2 }),
        apiErrorHour({ hour: 'broken' }),
      ],
    });
    expect(text('api-errors-outside').trim()).toBe(
      "2 attempts are dated after this browser's current hour and drawn in neither timeline. " +
        '1 hour of the served series could not be read and is drawn in neither timeline.',
    );
  });

  it('names several unreadable hours, and a series the server cut', async () => {
    await renderReport({
      ...apiErrorReportWith(),
      perHour: [apiErrorHour({ hour: 'broken' }), apiErrorHour({ hour: 'also broken' })],
      perHourTruncated: true,
    });
    expect(text('api-errors-outside')).toBe(
      '2 hours of the served series could not be read and are drawn in neither timeline. ' +
        'The served hourly series was cut to its newest hours, so the oldest attempts in the window are in the totals but not in the series.',
    );
  });
});
