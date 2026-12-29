/**
 * The cost page's "Per branch" table (2026-12-19): the scope's usage by git
 * branch, from the summary's `branches`.
 *
 * What this suite pins:
 *  - the three states are three different sentences: a breakdown the server
 *    WITHHELD is never rendered as an empty table, and an empty scope is never
 *    rendered as a warning;
 *  - a slice states the population it was cut from and the money it leaves out;
 *  - the "no branch recorded" row is explained wherever that usage exists,
 *    whether or not the slice shows the row.
 * The table is a pure function of the served summary, so most tests render it
 * directly; the last block checks it is mounted on the page.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen, within } from '@testing-library/react';
import { CostView } from '../src/views/CostView';
import { PerBranchTable } from '../src/views/cost/BranchesPanel';
import { createSseClient } from '../src/sse';
import type { CostSummaryDto } from '../src/dto';
import {
  aggregateSavings,
  branchBreakdown,
  branchCost,
  changes,
  costScope,
  costSummary,
  jsonResponse,
  topAgents,
  rowBudget,
} from './fixtures';
import { MockEventSource } from './mock-event-source';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

function renderTable(summary: CostSummaryDto, describedBy?: string) {
  return render(
    <PerBranchTable
      summary={summary}
      costHonestyDescribedBy={describedBy}
      onPickProject={vi.fn()}
      budget={rowBudget()}
    />,
  );
}

const table = () => screen.getByRole('table', { name: 'cost per branch' });
const cells = (): string[][] =>
  within(table())
    .getAllByRole('row')
    .slice(1)
    .map((row) =>
      within(row)
        .getAllByRole('cell')
        .map((cell) => cell.textContent),
    );
const scopeText = (): string => screen.getByTestId('perbranch-scope').textContent;

const ROWS = [
  branchCost({ gitBranch: 'feat/cost-by-branch', sessions: 3, tokens: 40_000, costUsd: 1 }),
  branchCost({ gitBranch: 'main', sessions: 2, tokens: 9_000, costUsd: 0.25 }),
];

function summaryWith(
  branches: CostSummaryDto['branches'],
  overrides: Partial<CostSummaryDto> = {},
): CostSummaryDto {
  return costSummary({
    totals: { tokens: 49_000, costUsd: 1.25, unpricedTokens: 0 },
    branches,
    ...overrides,
  });
}

describe('per branch: a whole table', () => {
  it('lists each branch with its project, sessions, tokens and cost', () => {
    renderTable(summaryWith(branchBreakdown({ top: ROWS })), 'cost-honesty');

    expect(screen.getByRole('heading', { name: 'Per branch' })).toBeTruthy();
    expect(cells()).toEqual([
      ['agenthropic', 'feat/cost-by-branch', '3', '40.0k', '$1.00', '0', 'payment not recorded'],
      ['agenthropic', 'main', '2', '9,000', '$0.25', '0', 'payment not recorded'],
    ]);
    expect(table().getAttribute('aria-describedby')).toBe('cost-honesty');
    expect(scopeText()).toContain('2 branches with usage, all time, costliest first.');
    expect(scopeText()).toContain('a session that changed branch is counted under each one');
    // Nothing unrecorded and no detached checkout: neither is explained.
    expect(scopeText()).not.toContain('no branch recorded');
    expect(scopeText()).not.toContain('HEAD');
  });

  it('counts one branch as one branch', () => {
    renderTable(summaryWith(branchBreakdown({ top: [ROWS[0]!] })));
    expect(scopeText()).toContain('1 branch with usage, all time, costliest first.');
  });

  it('captions the list with the scope the summary was computed in', () => {
    renderTable(
      summaryWith(branchBreakdown({ top: ROWS }), {
        scope: costScope({ from: '2026-12-13', to: '2026-12-19', project: 'agenthropic' }),
      }),
    );
    expect(scopeText()).toContain(
      '2 branches with usage, 2026-12-13 to 2026-12-19 UTC · agenthropic, costliest first.',
    );
  });

  it('names the row with no branch and the usage with no project, and marks unpriced tokens', () => {
    renderTable(
      summaryWith(
        branchBreakdown({
          top: [
            ROWS[0]!,
            branchCost({
              projectSlug: null,
              gitBranch: null,
              tokens: 800,
              costUsd: 0,
              unpricedTokens: 800,
            }),
          ],
          withoutBranch: { tokens: 800, costUsd: 0, unpricedTokens: 800 },
        }),
      ),
    );

    expect(cells()[1]).toEqual([
      'project unknown',
      'no branch recorded',
      '1',
      '800',
      '$0.00',
      '~ 800',
      'payment not recorded',
    ]);
    expect(scopeText()).toContain(
      '"no branch recorded" is usage whose line names none - 800 tokens ($0.00) in this scope',
    );
    expect(scopeText()).toContain('moves to its branch once its transcript is read again');
  });

  it('says what HEAD is when a row carries it', () => {
    renderTable(summaryWith(branchBreakdown({ top: [branchCost({ gitBranch: 'HEAD' })] })));
    expect(cells()[0]?.[1]).toBe('HEAD');
    expect(scopeText()).toContain('"HEAD" is what git reports for a detached checkout.');
  });

  it('keeps two rows apart when only the project differs, or only the branch is missing', () => {
    renderTable(
      summaryWith(
        branchBreakdown({
          top: [
            branchCost({ projectSlug: 'kiko', gitBranch: 'main' }),
            branchCost({ projectSlug: 'agenthropic', gitBranch: 'main' }),
            branchCost({ projectSlug: 'agenthropic', gitBranch: null }),
            branchCost({ projectSlug: null, gitBranch: null }),
          ],
        }),
      ),
    );
    expect(cells().map((row) => row.slice(0, 2))).toEqual([
      ['kiko', 'main'],
      ['agenthropic', 'main'],
      ['agenthropic', 'no branch recorded'],
      ['project unknown', 'no branch recorded'],
    ]);
  });
});

describe('per branch: a slice', () => {
  it('states the population, the money shown and the money it leaves out', () => {
    renderTable(
      summaryWith(branchBreakdown({ top: ROWS, count: 12 }), {
        totals: { tokens: 90_000, costUsd: 2, unpricedTokens: 0 },
      }),
    );
    expect(scopeText()).toContain(
      'The 2 costliest of 12 branches with usage, all time. The rows account for $1.25 of the $2.00 all-time total; the other $0.75 is on the 10 branches this table does not list.',
    );
  });

  it('counts a single unlisted branch as one, and calls a scoped total what it is', () => {
    renderTable(
      summaryWith(branchBreakdown({ top: ROWS, count: 3 }), {
        scope: costScope({ project: 'agenthropic' }),
        totals: { tokens: 90_000, costUsd: 2, unpricedTokens: 0 },
      }),
    );
    expect(scopeText()).toContain(
      'The rows account for $1.25 of the $2.00 total in this scope; the other $0.75 is on the 1 branch this table does not list.',
    );
  });

  it('claims no remainder when the unlisted branches cost nothing', () => {
    renderTable(summaryWith(branchBreakdown({ top: ROWS, count: 5 })));
    expect(scopeText()).toContain(
      'The 2 costliest of 5 branches with usage, all time. The rows account for $1.25 of the $1.25 all-time total.',
    );
    expect(scopeText()).not.toContain('the other');
  });

  it('leaves an unreadable cost out of the sum instead of poisoning it', () => {
    renderTable(
      summaryWith(
        branchBreakdown({
          top: [ROWS[0]!, branchCost({ gitBranch: 'odd', costUsd: Number.NaN })],
          count: 9,
        }),
      ),
    );
    expect(scopeText()).toContain('The rows account for $1.00 of the $1.25 all-time total');
  });

  it('explains the unrecorded usage even when the slice does not show its row', () => {
    renderTable(
      summaryWith(
        branchBreakdown({
          top: ROWS,
          count: 4,
          withoutBranch: { tokens: 12_000, costUsd: 0.5, unpricedTokens: 0 },
        }),
      ),
    );
    expect(cells().some((row) => row[1] === 'no branch recorded')).toBe(false);
    expect(scopeText()).toContain('12.0k tokens ($0.50) in this scope');
  });
});

describe('per branch: nothing to list', () => {
  it('says an empty corpus has no branch to list', () => {
    renderTable(costSummary());
    expect(screen.getByTestId('perbranch-empty').textContent).toBe(
      'No usage recorded yet, so there is no branch to list.',
    );
    expect(screen.queryByRole('table', { name: 'cost per branch' })).toBeNull();
    expect(screen.queryByTestId('perbranch-withheld')).toBeNull();
  });

  it('says an empty scope is empty, not that nothing was ever recorded', () => {
    renderTable(costSummary({ scope: costScope({ from: '2030-01-01' }) }));
    expect(screen.getByTestId('perbranch-empty').textContent).toBe(
      'No usage in this scope, so there is no branch to list.',
    );
  });
});

describe('per branch: withheld', () => {
  it('says the breakdown is withheld and why, instead of showing an empty table', () => {
    renderTable(summaryWith(null));

    const warning = screen.getByTestId('perbranch-withheld');
    expect(warning.getAttribute('role')).toBe('alert');
    expect(warning.textContent).toContain('The per-branch breakdown is withheld.');
    expect(warning.textContent).toContain('do not list the same usage');
    expect(warning.textContent).toContain('Every other figure on this page');
    expect(screen.getByRole('heading', { name: 'Per branch' })).toBeTruthy();
    expect(screen.queryByRole('table', { name: 'cost per branch' })).toBeNull();
    expect(screen.queryByTestId('perbranch-empty')).toBeNull();
    expect(screen.queryByTestId('perbranch-scope')).toBeNull();
  });
});

describe('per branch: on the cost page', () => {
  const fetchMock = vi.fn();

  beforeEach(() => {
    MockEventSource.reset();
    fetchMock.mockReset();
    vi.stubGlobal('fetch', fetchMock);
    vi.stubGlobal('EventSource', MockEventSource);
  });

  function routeFetch(summary: CostSummaryDto) {
    fetchMock.mockImplementation((url: string) => {
      if (url.startsWith('/api/changes')) return Promise.resolve(jsonResponse(200, changes()));
      if (url.includes('/api/cost/top-agents'))
        return Promise.resolve(jsonResponse(200, topAgents()));
      if (url.includes('/api/cost/delegation-savings')) {
        return Promise.resolve(jsonResponse(200, aggregateSavings()));
      }
      return Promise.resolve(jsonResponse(200, summary));
    });
  }

  function renderView() {
    return render(
      <CostView
        token="secret-token"
        sse={createSseClient('secret-token')}
        onAuthRejected={vi.fn()}
      />,
    );
  }

  it('shows the table between the per-project and the per-day one', async () => {
    routeFetch(summaryWith(branchBreakdown({ top: ROWS })));
    renderView();
    await screen.findByRole('group', { name: 'totals' });

    expect(cells()).toHaveLength(2);
    const headings = screen.getAllByRole('heading', { level: 2 }).map((h) => h.textContent);
    expect(headings.indexOf('Per branch')).toBe(headings.indexOf('Per project') + 1);
    expect(headings.indexOf('Per day')).toBe(headings.indexOf('Per branch') + 1);
    // The summary is asked as before: the page takes the server's default
    // slice length and sends no branchN of its own.
    const asked = fetchMock.mock.calls
      .map(([url]) => url as string)
      .filter((url) => url.startsWith('/api/cost/summary'));
    expect(asked).toEqual(['/api/cost/summary?topN=5']);
  });

  it('keeps the rest of the page when the breakdown is withheld', async () => {
    routeFetch(summaryWith(null));
    renderView();
    await screen.findByRole('group', { name: 'totals' });

    expect(screen.getByTestId('perbranch-withheld')).toBeTruthy();
    expect(screen.getByRole('group', { name: 'totals' })).toBeTruthy();
    expect(screen.getByRole('heading', { name: 'Per project' })).toBeTruthy();
  });
});
