/**
 * MonthKpis (2026-12-22): the calendar-month tiles of the cost view. The
 * arithmetic is pinned in cost-month.test.ts; this suite pins the WORDS -
 * every refusal says why, the projection says it is a straight line and not a
 * forecast, dollars are disclosed as notional on a subscription, a project
 * scope is named, and nothing unmeasured is printed as $0.00. The last block
 * renders the whole page to pin where the tiles sit and that a day window
 * reaches them.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import { MonthKpis } from '../src/views/cost/MonthKpis';
import { CostView } from '../src/views/CostView';
import { createSseClient } from '../src/sse';
import type { CostSummaryDto } from '../src/dto';
import type { DayTotals } from '../src/views/cost-windows';
import {
  aggregateSavings,
  changes,
  costScope,
  costSummary,
  jsonResponse,
  topAgents,
} from './fixtures';
import { MockEventSource } from './mock-event-source';

/** 2026-12-22 12:00 UTC: 21.5 of December's 31 days elapsed. */
const NOON = Date.UTC(2026, 11, 22, 12);

function day(dayUtc: string, costUsd: number, tokens = 1000, unpricedTokens = 0): DayTotals {
  return { day: dayUtc, tokens, costUsd, unpricedTokens };
}

const ROWS = [
  day('2026-12-01', 1),
  day('2026-12-22', 2.1),
  day('2026-11-10', 4),
  day('2026-10-31', 8),
];

function renderMonth(
  summary: CostSummaryDto,
  {
    nowMs = NOON,
    observedAtMs = NOON,
    describedBy,
  }: { nowMs?: number; observedAtMs?: number; describedBy?: string } = {},
) {
  return render(
    <MonthKpis
      summary={summary}
      observedAtMs={observedAtMs}
      nowMs={nowMs}
      costHonestyDescribedBy={describedBy}
    />,
  );
}

function text(testId: string): string {
  return screen.getByTestId(testId).textContent ?? '';
}

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('MonthKpis', () => {
  it('shows the month to date, its straight-line projection and last month', () => {
    renderMonth(costSummary({ perDay: ROWS }), { describedBy: 'cost-honesty' });
    const group = screen.getByRole('group', { name: 'calendar month' });
    expect(group.getAttribute('aria-describedby')).toBe('cost-honesty');
    expect(text('kpi-month')).toContain('This month (UTC)');
    expect(text('kpi-month')).toContain('$3.10');
    expect(text('kpi-month')).toContain('2026-12-01 → 2026-12-22 · 2,000 tokens');
    // 3.10 x 31 / 21.5 = 4.4697...
    expect(text('kpi-projection')).toContain('Straight-line projection (UTC)');
    expect(text('kpi-projection')).toContain('$4.47');
    expect(text('kpi-projection')).toContain(
      '2026-12 · month to date over 21.5 of 31 days - a straight line, not a forecast',
    );
    expect(text('kpi-last-month')).toContain('$4.00');
    expect(text('kpi-last-month')).toContain('2026-11-01 → 2026-11-30 · 1,000 tokens');
    const basis = text('month-basis');
    expect(basis).toContain('Months are UTC calendar months over the recorded usage timestamps.');
    expect(basis).toContain('counted in hours rather than whole days');
    expect(basis).toContain('not a forecast');
    expect(basis).toContain('on a subscription plan they are notional, not what you are billed');
    expect(basis).not.toContain('in no month');
    expect(screen.queryByTestId('kpi-month-partial')).toBeNull();
    expect(screen.queryByTestId('kpi-projection-lower')).toBeNull();
    expect(screen.queryByTestId('kpi-projection-priced-only')).toBeNull();
    expect(screen.queryByTestId('kpi-last-month-partial')).toBeNull();
  });

  it('names the project on the tiles and in the basis under a project scope', () => {
    renderMonth(costSummary({ perDay: ROWS, scope: costScope({ project: 'kiko' }) }));
    expect(text('kpi-month')).toContain('2,000 tokens · kiko');
    expect(text('kpi-last-month')).toContain('1,000 tokens · kiko');
    expect(text('kpi-projection')).toContain('2026-12 · kiko · month to date over 21.5 of 31 days');
    expect(text('month-basis')).toContain('over the recorded usage timestamps, for kiko only.');
  });

  it('discloses unpriced tokens, unreadable days and rows that sit in no month', () => {
    renderMonth(
      costSummary({
        perDay: [
          day('2026-12-02', 1, 1000, 500),
          day('2026-12-03', -2),
          day('2026-11-05', Number.NaN),
          day('2026-10-01', 1),
          day('unknown', 0.5, 10),
          day('unknown', Number.NaN, 10),
          day('2026-12-30', 0.25, 20),
          day('2026-8-5', 0.25, 30),
        ],
      }),
    );
    expect(text('kpi-month')).toContain('~ 500 unpriced');
    expect(text('kpi-month-coverage')).toContain(
      '1 day of 2 in this window could not be read - every figure on this tile is a lower bound',
    );
    expect(text('kpi-projection-lower')).toContain('a lower bound, so this is one too');
    expect(text('kpi-projection-priced-only')).toBe('priced tokens only');
    expect(text('kpi-last-month-coverage')).toContain(
      '1 day of 1 in this window could not be read',
    );
    expect(text('month-basis')).toContain(
      '$1.00 across 60 tokens is in no month (2 undated rows, 1 row dated after today, 1 row with a date this page cannot read). 1 row of those could not be read, so that figure is a lower bound.',
    );
  });

  it('words the outside-month sentence without a lower bound when every row read', () => {
    renderMonth(costSummary({ perDay: [...ROWS, day('2026-12-30', 0.25, 20)] }));
    expect(text('month-basis')).toContain(
      '$0.25 across 20 tokens is in no month (1 row dated after today).',
    );
    expect(text('month-basis')).not.toContain('lower bound');
  });

  it('refuses to project in the first 24 h of a month', () => {
    const early = Date.UTC(2027, 0, 1, 6);
    renderMonth(costSummary({ perDay: [day('2027-01-01', 1), day('2026-11-30', 1)] }), {
      nowMs: early,
      observedAtMs: early,
    });
    expect(text('kpi-projection-early')).toBe('too early to project');
    expect(text('kpi-projection')).toContain(
      'under 24 h of 2027-01 had elapsed when this page was read - that little usage stretched over 31 days would be noise, not a rate',
    );
    expect(text('kpi-projection')).not.toContain('$');
    expect(text('kpi-last-month')).toContain('2026-12-01 → 2026-12-31');
  });

  it('says a month to date read on an earlier day is a lower bound, and dates the projection', () => {
    const read = Date.UTC(2026, 11, 20, 12);
    renderMonth(costSummary({ perDay: ROWS }), { nowMs: NOON, observedAtMs: read });
    expect(text('kpi-month-partial')).toBe(
      'read on 2026-12-20 · a lower bound, anything since is unread',
    );
    expect(text('kpi-projection')).toContain('over 19.5 of 31 days, as read on 2026-12-20');
  });

  it('prints "not measured" rather than $0.00 for a month the read predates', () => {
    const read = Date.UTC(2026, 10, 30, 23);
    const now = Date.UTC(2026, 11, 1, 1);
    renderMonth(costSummary({ perDay: [day('2026-11-30', 6), day('2026-10-02', 1)] }), {
      nowMs: now,
      observedAtMs: read,
    });
    expect(text('kpi-month-unread')).toBe('not measured');
    expect(text('kpi-month')).toContain(
      '2026-12 · no usage was dated in this month when this page was read on 2026-11-30 - use Refresh costs to measure it',
    );
    expect(text('kpi-month')).not.toContain('$0.00');
    expect(text('kpi-projection-unread')).toBe('not projected');
    expect(text('kpi-projection')).toContain(
      'this page was read on 2026-11-30, before 2026-12 began - use Refresh costs to project it',
    );
    expect(text('kpi-last-month')).toContain('$6.00');
    expect(text('kpi-last-month-partial')).toBe(
      'read on 2026-11-30 · a lower bound, the rest of that month is unread',
    );
  });

  it('prints "not measured" for last month when the read predates it as well', () => {
    renderMonth(costSummary({ perDay: [day('2026-10-02', 1)] }), {
      nowMs: NOON,
      observedAtMs: Date.UTC(2026, 9, 20),
    });
    expect(text('kpi-last-month-unread')).toBe('not measured');
    expect(text('kpi-last-month')).toContain(
      'this page was read on 2026-10-20, before 2026-11 began - use Refresh costs to measure it',
    );
  });

  describe('last month that the rows cannot show was recorded', () => {
    it('says recording starts inside it', () => {
      renderMonth(costSummary({ perDay: [day('2026-11-12', 3), day('2026-12-02', 1)] }));
      expect(text('kpi-last-month-not-covered')).toBe('not covered');
      expect(text('kpi-last-month')).toContain(
        'the recorded usage here starts on 2026-11-12, inside 2026-11 - part of a month is not shown as the month',
      );
      expect(text('kpi-last-month')).not.toContain('$3.00');
    });

    it('says there is no earlier month when recording starts this month', () => {
      renderMonth(costSummary({ perDay: [day('2026-12-02', 1)] }));
      expect(text('kpi-last-month')).toContain(
        'the earliest usage here is dated 2026-12-02 - there is no earlier month to compare with',
      );
    });

    it('says so when no row carries a date', () => {
      renderMonth(costSummary({ perDay: [] }));
      expect(text('kpi-last-month')).toContain(
        'no usage here carries a date, so there is no month to compare with',
      );
      // An empty month to date over a read made this month IS measured.
      expect(text('kpi-month')).toContain('$0.00');
    });
  });

  describe('inside a day window', () => {
    it('computes the month so far and refuses last month from a start inside it', () => {
      renderMonth(
        costSummary({
          perDay: [day('2026-12-10', 1), day('2026-11-25', 2)],
          scope: costScope({ from: '2026-11-23', to: '2026-12-22' }),
        }),
      );
      expect(text('kpi-month')).toContain('$1.00');
      expect(text('kpi-last-month-outside')).toBe('not computed');
      expect(text('kpi-last-month')).toContain(
        'the day window (2026-11-23 to 2026-12-22 UTC) does not cover 2026-11-01 → 2026-11-30',
      );
    });

    it('refuses the month so far and its projection when the window ends before the read', () => {
      renderMonth(
        costSummary({ perDay: ROWS, scope: costScope({ from: '2026-10-01', to: '2026-12-10' }) }),
      );
      expect(text('kpi-month-outside')).toBe('not computed');
      expect(text('kpi-month')).toContain(
        'the day window (2026-10-01 to 2026-12-10 UTC) does not cover 2026-12-01 → 2026-12-22 - part of a month is not shown as the month',
      );
      expect(text('kpi-projection-outside')).toBe('not computed');
      expect(text('kpi-projection')).toContain(
        'a projection needs the whole month so far, which this window does not cover',
      );
      expect(text('kpi-last-month')).toContain('$4.00');
    });

    it('replaces the group with one sentence when it covers neither month', () => {
      renderMonth(
        costSummary({ perDay: ROWS, scope: costScope({ from: '2026-12-22', to: '2026-12-22' }) }),
      );
      expect(screen.queryByRole('group', { name: 'calendar month' })).toBeNull();
      expect(text('month-outside')).toBe(
        'The calendar-month tiles are left out: the day window (on 2026-12-22 UTC) covers neither 2026-12 so far nor all of 2026-11, and part of a month is not shown as the month.',
      );
    });
  });
});

describe('CostView with the month tiles', () => {
  beforeEach(() => {
    MockEventSource.reset();
    vi.stubGlobal('EventSource', MockEventSource);
    vi.spyOn(Date, 'now').mockReturnValue(NOON);
  });

  function routeFetch(summary: CostSummaryDto) {
    vi.stubGlobal(
      'fetch',
      vi.fn((url: string) => {
        if (url.startsWith('/api/changes')) return Promise.resolve(jsonResponse(200, changes()));
        if (url.includes('/api/cost/top-agents'))
          return Promise.resolve(jsonResponse(200, topAgents()));
        if (url.includes('/api/cost/delegation-savings')) {
          return Promise.resolve(jsonResponse(200, aggregateSavings()));
        }
        return Promise.resolve(jsonResponse(200, summary));
      }),
    );
  }

  function renderView() {
    const sse = createSseClient('secret-token');
    return render(<CostView token="secret-token" sse={sse} onAuthRejected={() => undefined} />);
  }

  it('renders the month tiles after the recent windows on the whole corpus', async () => {
    routeFetch(costSummary({ perDay: ROWS }));
    renderView();
    const month = await screen.findByRole('group', { name: 'calendar month' });
    const recent = screen.getByRole('group', { name: 'recent windows' });
    // DOCUMENT_POSITION_FOLLOWING: the month group comes after the windows.
    expect(recent.compareDocumentPosition(month) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(text('kpi-month')).toContain('$3.10');
  });

  it('keeps the month tiles inside a day window that covers the month', async () => {
    routeFetch(
      costSummary({ perDay: ROWS, scope: costScope({ from: '2026-10-01', to: '2026-12-22' }) }),
    );
    renderView();
    await waitFor(() => expect(screen.getByTestId('kpi-month')).toBeTruthy());
    expect(screen.queryByRole('group', { name: 'recent windows' })).toBeNull();
    expect(text('kpi-month')).toContain('$3.10');
  });
});
