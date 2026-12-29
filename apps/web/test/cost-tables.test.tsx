/**
 * The cost tables as something to work with (CST-1, 2026-12-26): sorting,
 * "show more", drill-down into a day or a project, and links to the session.
 * fetch is mocked - no real server.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import {
  DEFAULT_COST_TOP_BRANCHES,
  MAX_COST_TOP_N,
  MAX_TOP_AGENTS,
} from '../../../packages/shared/src/index';
import { CostView } from '../src/views/CostView';
import { BURNERS_ROWS_CAP, COST_ROWS_CAP, TOP_BRANCHES_N } from '../src/views/cost/shared';
import { ShowMore, sortRows, type SortValue } from '../src/views/cost/table-controls';
import { createSseClient, type SseClient } from '../src/sse';
import type { CostSummaryDto } from '../src/dto';
import {
  agentNode,
  aggregateSavings,
  branchBreakdown,
  branchCost,
  changes,
  costScope,
  costSummary,
  deferred,
  jsonResponse,
  projectCost,
  rowBudget,
  sessionCost,
  tokenSplit,
  topAgents,
} from './fixtures';
import { MockEventSource } from './mock-event-source';

const fetchMock = vi.fn();
let sse: SseClient;

beforeEach(() => {
  MockEventSource.reset();
  fetchMock.mockReset();
  vi.stubGlobal('fetch', fetchMock);
  vi.stubGlobal('EventSource', MockEventSource);
  vi.spyOn(Date, 'now').mockReturnValue(Date.UTC(2026, 11, 19, 12));
  sse = createSseClient('secret-token');
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const SESSIONS = Array.from({ length: 60 }, (_, index) =>
  sessionCost({
    sessionId: `s${String(index).padStart(2, '0')}`,
    title: index === 0 ? 'Alpha work' : null,
    // The name the cell shows and the column sorts by.
    customTitle: index === 0 ? 'Zeta work' : null,
    projectSlug: index === 1 ? null : 'agenthropic',
    tokens: 100 + index,
    costUsd: 60 - index,
    unpricedTokens: index === 2 ? 9 : 0,
  }),
);
const BRANCHES = Array.from({ length: 12 }, (_, index) =>
  branchCost({
    projectSlug: index === 1 ? null : 'kiko',
    gitBranch: index === 2 ? null : `b${String(index).padStart(2, '0')}`,
    sessions: index,
    tokens: 100 + index,
    costUsd: 12 - index,
    unpricedTokens: index === 3 ? 7 : 0,
  }),
);
const AGENTS = Array.from({ length: 12 }, (_, index) =>
  agentNode({
    id: `agent-${String(index).padStart(2, '0')}`,
    sessionId: `s${String(20 - index)}`,
    description: index === 0 ? 'Zip files' : index === 1 ? 'Add tests' : null,
    totalTokens: 1000 - index,
    costUsd: index,
    unpricedTokens: index === 4 ? 5 : 0,
  }),
);

/** The summary as the server answers it: sliced and scoped by the query. */
function answer(query: URLSearchParams): CostSummaryDto {
  const top = SESSIONS.slice(0, Number(query.get('topN')));
  const branches = BRANCHES.slice(0, Number(query.get('branchN') ?? 10));
  return costSummary({
    sessionCount: SESSIONS.length,
    hasMore: top.length < SESSIONS.length,
    totals: { tokens: 9000, costUsd: 1830, unpricedTokens: 9 },
    topSessions: top,
    branches: branchBreakdown({ top: branches, count: BRANCHES.length }),
    perModel: [
      { model: 'claude-opus-4', tokens: 10, costUsd: 9, unpricedTokens: 0 },
      { model: '', tokens: 30, costUsd: Number.NaN, unpricedTokens: 2 },
      { model: 'claude-haiku-4', tokens: 20, costUsd: 11, unpricedTokens: 1 },
    ],
    perDay: [
      { day: '2026-12-17', tokens: 10, costUsd: 2, unpricedTokens: 0 },
      { day: '2026-12-18', tokens: 30, costUsd: 1, unpricedTokens: 3 },
      { day: 'unknown', tokens: 20, costUsd: 3, unpricedTokens: 0 },
    ],
    perProject: [
      projectCost({ projectSlug: 'kiko', sessions: 1, tokens: 5, costUsd: 3 }),
      projectCost({ projectSlug: 'agenthropic', sessions: 2, tokens: 4, costUsd: 2 }),
      projectCost({ projectSlug: null, sessions: 3, tokens: 3, costUsd: 1, unpricedTokens: 1 }),
    ],
    scope: costScope({
      from: query.get('from'),
      to: query.get('to'),
      project: query.get('project'),
    }),
  });
}

let summaryArm: (query: URLSearchParams) => Response | Promise<Response>;

function urls(prefix: string): string[] {
  return fetchMock.mock.calls
    .map(([url]) => url as string)
    .filter((url) => url.startsWith(prefix))
    .map((url) => url.slice(prefix.length));
}
const lastSummary = () => urls('/api/cost/summary').at(-1);
const lastBurners = () => urls('/api/cost/top-agents').at(-1);

async function ready(): Promise<void> {
  summaryArm = (query) => jsonResponse(200, answer(query));
  fetchMock.mockImplementation((url: string) => {
    if (url.startsWith('/api/changes')) return Promise.resolve(jsonResponse(200, changes()));
    const query = new URL(url, 'http://localhost').searchParams;
    if (url.includes('delegation-savings'))
      return Promise.resolve(jsonResponse(200, aggregateSavings()));
    if (url.includes('top-agents')) {
      const entries = AGENTS.slice(0, Number(query.get('topN')));
      return Promise.resolve(
        jsonResponse(200, topAgents({ entries, rankedCount: AGENTS.length, scope: costScope() })),
      );
    }
    return Promise.resolve(summaryArm(query));
  });
  render(<CostView token="secret-token" sse={sse} onAuthRejected={vi.fn()} replayEpoch={0} />);
  await screen.findByRole('table', { name: 'top agents by token burn' });
  await screen.findByRole('table', { name: 'top sessions by cost' });
}

const table = (name: string) => screen.getByRole('table', { name });

/** One column of a table, top to bottom. */
function column(name: string, header: string): (string | null)[] {
  const headers = within(table(name)).getAllByRole('columnheader');
  const index = headers.findIndex((cell) => cell.textContent === header);
  return Array.from(table(name).querySelectorAll('tbody tr')).map(
    (row) => row.querySelectorAll('td')[index]!.textContent,
  );
}

function sortBy(name: string, header: string): HTMLElement {
  fireEvent.click(within(table(name)).getByRole('button', { name: header }));
  return within(table(name)).getByRole('columnheader', { name: header });
}

const SPLIT_HEADERS = ['Input', 'Output', 'Cache write', 'Cache read', 'Cache hit'];

describe('sortRows', () => {
  const sorted = (values: SortValue[], direction: 'ascending' | 'descending') =>
    sortRows(values, (value) => value, direction);

  it('puts a row without a readable value last in both directions', () => {
    const numbers = [Number.NaN, 2, null, 3, 1];
    expect(sorted(numbers, 'ascending')).toEqual([1, 2, 3, Number.NaN, null]);
    expect(sorted(numbers, 'descending')).toEqual([3, 2, 1, Number.NaN, null]);
    expect(sorted([' ', 'b', 'a'], 'descending')).toEqual(['b', 'a', ' ']);
  });

  it('keeps the served order between equal rows, and does not touch its input', () => {
    const rows = [
      { id: 'x', n: 1 },
      { id: 'y', n: 2 },
      { id: 'z', n: 1 },
    ];
    expect(sortRows(rows, (row) => row.n, 'descending').map((row) => row.id)).toEqual([
      'y',
      'x',
      'z',
    ]);
    expect(rows.map((row) => row.id)).toEqual(['x', 'y', 'z']);
  });
});

describe('sorting a cost table', () => {
  it('steps a number column: largest first, smallest first, then the served order', async () => {
    await ready();
    const served = column('cost per day', 'Tokens');
    expect(sortBy('cost per day', 'Tokens').getAttribute('aria-sort')).toBe('descending');
    expect(column('cost per day', 'Tokens')).toEqual(['30', '20', '10']);
    expect(sortBy('cost per day', 'Tokens').getAttribute('aria-sort')).toBe('ascending');
    expect(column('cost per day', 'Tokens')).toEqual(['10', '20', '30']);
    expect(sortBy('cost per day', 'Tokens').getAttribute('aria-sort')).toBeNull();
    expect(column('cost per day', 'Tokens')).toEqual(served);
  });

  it('steps a text column from A, and moves the mark when another column is picked', async () => {
    await ready();
    const day = sortBy('cost per day', 'Day');
    expect(day.getAttribute('aria-sort')).toBe('ascending');
    sortBy('cost per day', 'Day');
    // 'unknown' is not a date, so it stays last when the days are reversed.
    expect(column('cost per day', 'Day')).toEqual(['2026-12-18', '2026-12-17', 'unknown']);
    sortBy('cost per day', 'Cost');
    expect(day.getAttribute('aria-sort')).toBeNull();
    expect(column('cost per day', 'Day')).toEqual(['unknown', '2026-12-17', '2026-12-18']);
  });

  it.each([
    ['cost per model', ['Model', 'Tokens', 'Cost', 'Unpriced', ...SPLIT_HEADERS]],
    ['cost per project', ['Project', 'Sessions', 'Tokens', 'Cost', 'Unpriced', ...SPLIT_HEADERS]],
    ['cost per branch', ['Project', 'Branch', 'Sessions', 'Tokens', 'Cost', 'Unpriced']],
    ['cost per day', ['Day', 'Tokens', 'Cost', 'Unpriced', ...SPLIT_HEADERS]],
    ['top agents by token burn', ['Agent', 'Models', 'Session', 'Tokens', 'Cost', 'Unpriced']],
    ['top sessions by cost', ['Session', 'Project', 'Tokens', 'Cost', 'Unpriced']],
  ])('sorts every data column of "%s", losing no row', async (name, headers) => {
    await ready();
    const rows = () =>
      Array.from(table(name).querySelectorAll('tbody tr')).map((row) => row.textContent);
    const served = rows();
    for (const header of headers) {
      const cell = sortBy(name, header);
      expect(cell.getAttribute('aria-sort')).toMatch(/^(a|de)scending$/);
      expect([...rows()].sort()).toEqual([...served].sort());
    }
  });

  it('puts an unreadable cost last and a nameless model last', async () => {
    await ready();
    sortBy('cost per model', 'Cost');
    expect(column('cost per model', 'Tokens')).toEqual(['20', '10', '30']);
    sortBy('cost per model', 'Model');
    expect(column('cost per model', 'Tokens')).toEqual(['20', '10', '30']);
  });

  it('keeps the rank the server gave an agent, whatever the order', async () => {
    await ready();
    sortBy('top agents by token burn', 'Cost');
    expect(column('top agents by token burn', '#').slice(0, 2)).toEqual(['10', '9']);
    sortBy('top agents by token burn', 'Agent');
    expect(column('top agents by token burn', '#')[0]).toBe('2');
  });

  it('stops calling a re-sorted list "costliest first"', async () => {
    await ready();
    const scope = screen.getByTestId('perproject-scope');
    expect(scope.textContent).toContain('all time, costliest first. The');
    sortBy('cost per project', 'Sessions');
    expect(scope.textContent).not.toContain('costliest first');
    // The branch slice says "the 10 costliest of 12", which stays true; once
    // the whole list is there it claims an order, and only then.
    fireEvent.click(screen.getByRole('button', { name: 'Show 12 of 12 branches' }));
    const branches = screen.getByTestId('perbranch-scope');
    await waitFor(() => expect(branches.textContent).toContain('costliest first'));
    sortBy('cost per branch', 'Tokens');
    expect(branches.textContent).not.toContain('costliest first');
  });
});

describe('the token split', () => {
  const SPLITS = [
    {
      tokens: 100,
      costUsd: 3,
      unpricedTokens: 0,
      tokenSplit: tokenSplit({
        input: 10,
        output: 20,
        cacheRead: 60,
        cacheWrite5m: 3,
        cacheWrite1h: 7,
      }),
      cacheHitRatio: 0.75,
    },
    {
      tokens: 5,
      costUsd: 2,
      unpricedTokens: 0,
      tokenSplit: tokenSplit({ output: 5 }),
      cacheHitRatio: null,
    },
    {
      tokens: 40,
      costUsd: 1,
      unpricedTokens: 0,
      tokenSplit: tokenSplit({ input: 40 }),
      cacheHitRatio: 0,
    },
  ];

  it.each(['cost per model', 'cost per project', 'cost per day'])(
    'shows and sorts the buckets and the ratio of "%s"',
    async (name) => {
      await ready();
      summaryArm = () =>
        jsonResponse(
          200,
          costSummary({
            topSessions: SESSIONS.slice(0, 10),
            perModel: SPLITS.map((row, index) => ({ model: `m${index}`, ...row })),
            perDay: SPLITS.map((row, index) => ({ day: `2026-12-1${index}`, ...row })),
            perProject: SPLITS.map((row, index) =>
              projectCost({ projectSlug: `p${index}`, ...row }),
            ),
          }),
        );
      fireEvent.click(screen.getByRole('button', { name: 'Show 10 of 60 sessions' }));
      await waitFor(() => expect(column(name, 'Tokens')).toEqual(['100', '5', '40']));

      expect(column(name, 'Input')).toEqual(['10', '0', '40']);
      expect(column(name, 'Output')).toEqual(['20', '5', '0']);
      // The two cache-write buckets share this column.
      expect(column(name, 'Cache write')).toEqual(['10', '0', '0']);
      expect(column(name, 'Cache read')).toEqual(['60', '0', '0']);
      // No prompt tokens is "not available"; a prompt with no cache read is 0%.
      expect(column(name, 'Cache hit')).toEqual(['75.0%', 'not available', '0%']);

      sortBy(name, 'Input');
      expect(column(name, 'Input')).toEqual(['40', '10', '0']);
      // A row with no ratio stays last in both directions.
      sortBy(name, 'Cache hit');
      expect(column(name, 'Cache hit')).toEqual(['75.0%', '0%', 'not available']);
      sortBy(name, 'Cache hit');
      expect(column(name, 'Cache hit')).toEqual(['0%', '75.0%', 'not available']);
    },
  );

  it('states the formula of the ratio once', async () => {
    await ready();
    expect(
      screen.getAllByText(/Cache hit = cache read \/ \(input \+ cache write \+ cache read\)/),
    ).toHaveLength(1);
  });
});

describe('show more', () => {
  it('asks for more sessions up to the server limit, then says that is the limit', async () => {
    await ready();
    expect(lastSummary()).toBe('?topN=5');
    for (const size of [10, 20, 40, 50]) {
      fireEvent.click(screen.getByRole('button', { name: `Show ${String(size)} of 60 sessions` }));
      await waitFor(() => expect(column('top sessions by cost', 'Cost')).toHaveLength(size));
      expect(lastSummary()).toBe(`?topN=${String(size)}`);
    }
    const more = screen.getByTestId('more-sessions');
    expect(more.textContent).toContain('The server lists at most 50 sessions here.');
    fireEvent.click(within(more).getByRole('button', { name: 'Show only the top 5 sessions' }));
    await waitFor(() => expect(column('top sessions by cost', 'Cost')).toHaveLength(5));
    expect(lastSummary()).toBe('?topN=5');
  });

  it('keeps the rows and says it is reading while the larger list is on its way', async () => {
    await ready();
    const slow = deferred<Response>();
    summaryArm = () => slow.promise;
    fireEvent.click(screen.getByRole('button', { name: 'Show 10 of 60 sessions' }));
    const more = screen.getByTestId('more-sessions');
    expect(within(more).getByRole('status').textContent).toBe('Reading the sessions…');
    expect(column('top sessions by cost', 'Cost')).toHaveLength(5);
    slow.resolve(jsonResponse(200, answer(new URLSearchParams('topN=10'))));
    await waitFor(() => expect(within(more).queryByRole('status')).toBeNull());
  });

  it('asks for more branches, and sends no branchN again once back at the default', async () => {
    await ready();
    fireEvent.click(screen.getByRole('button', { name: 'Show 12 of 12 branches' }));
    await waitFor(() => expect(column('cost per branch', 'Cost')).toHaveLength(12));
    expect(lastSummary()).toBe('?topN=5&branchN=20');
    fireEvent.click(screen.getByRole('button', { name: 'Show only the top 10 branches' }));
    await waitFor(() => expect(column('cost per branch', 'Cost')).toHaveLength(10));
    expect(lastSummary()).toBe('?topN=5');
  });

  it('asks for more agents without re-reading the summary', async () => {
    await ready();
    const before = urls('/api/cost/summary').length;
    fireEvent.click(screen.getByRole('button', { name: 'Show 12 of 12 agents' }));
    expect(screen.getByTestId('more-agents').textContent).toContain('Reading the agents…');
    await waitFor(() => expect(column('top agents by token burn', '#')).toHaveLength(12));
    expect(lastBurners()).toBe('?topN=20');
    expect(urls('/api/cost/summary')).toHaveLength(before);
  });

  it('says that a sorted slice is sorted within itself', async () => {
    await ready();
    const more = screen.getByTestId('more-sessions');
    expect(more.textContent).not.toContain('Sorted within');
    sortBy('top sessions by cost', 'Tokens');
    expect(more.textContent).toContain('Sorted within the 5 sessions listed, not all 60.');
  });

  it('draws the flow chart from the costliest five however many rows are listed', async () => {
    await ready();
    const chart = () => screen.getByRole('img', { name: 'cost flow from models to sessions' });
    const before = chart().innerHTML;
    fireEvent.click(screen.getByRole('button', { name: 'Show 10 of 60 sessions' }));
    await waitFor(() => expect(column('top sessions by cost', 'Cost')).toHaveLength(10));
    expect(chart().innerHTML).toBe(before);
  });

  it('is absent when the table is whole and no longer than it opened', () => {
    const { container } = render(
      <ShowMore
        noun="agents"
        listed={3}
        total={3}
        base={10}
        cap={100}
        budget={rowBudget()}
        sorted
      />,
    );
    expect(container.innerHTML).toBe('');
  });

  it('mirrors the limits and the default the server states', () => {
    expect(COST_ROWS_CAP).toBe(MAX_COST_TOP_N);
    expect(BURNERS_ROWS_CAP).toBe(MAX_TOP_AGENTS);
    expect(TOP_BRANCHES_N).toBe(DEFAULT_COST_TOP_BRANCHES);
  });
});

describe('drill-down', () => {
  it('narrows the page to one day from its row, and offers it no further', async () => {
    await ready();
    fireEvent.click(within(table('cost per day')).getByRole('button', { name: '2026-12-18' }));
    await waitFor(() =>
      expect(
        within(table('cost per day')).queryByRole('button', { name: '2026-12-18' }),
      ).toBeNull(),
    );
    expect(lastSummary()).toBe('?topN=5&from=2026-12-18&to=2026-12-18');
    expect(lastBurners()).toBe('?topN=10&from=2026-12-18&to=2026-12-18');
    expect(column('cost per day', 'Day')).toContain('2026-12-18');
  });

  it('does not offer the usage without a date as a day', async () => {
    await ready();
    expect(within(table('cost per day')).queryByRole('button', { name: 'unknown' })).toBeNull();
  });

  it('narrows the page to a branch’s project, keeping the day and the size asked for', async () => {
    await ready();
    fireEvent.click(screen.getByRole('button', { name: 'Show 10 of 60 sessions' }));
    fireEvent.click(within(table('cost per day')).getByRole('button', { name: '2026-12-18' }));
    fireEvent.click(within(table('cost per branch')).getAllByRole('button', { name: 'kiko' })[0]!);
    await waitFor(() =>
      expect(within(table('cost per branch')).queryByRole('button', { name: 'kiko' })).toBeNull(),
    );
    expect(lastSummary()).toBe('?topN=10&from=2026-12-18&to=2026-12-18&project=kiko');
  });

  it('opens a session from the session table and from the burners', async () => {
    await ready();
    const sessions = within(table('top sessions by cost'));
    expect(sessions.getByRole('link', { name: 'Open session s00' }).getAttribute('href')).toBe(
      '#/sessions/s00',
    );
    expect(sessions.getAllByRole('link')).toHaveLength(5);
    const burners = within(table('top agents by token burn')).getAllByRole('link');
    expect(burners).toHaveLength(10);
    expect(burners[0]!.getAttribute('href')).toBe('#/sessions/s20');
  });
});
