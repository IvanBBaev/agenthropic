/**
 * The cost page's scope (2026-12-19): a window of UTC days and a project,
 * chosen in the scope form and answered by `/api/cost/summary`.
 *
 * What this suite pins, beyond "the query string is right":
 *  - every caption is written from the scope the SERVED summary reports, so a
 *    figure is never labelled with a scope it was not computed in;
 *  - every section asks for the scope and names the one it was answered in;
 *  - the form stays usable while a read is in flight and after one failed.
 * fetch is mocked - no real server.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { CostView } from '../src/views/CostView';
import { createSseClient, type SseClient } from '../src/sse';
import type { AggregateDelegationSavingsDto, CostSummaryDto, TopAgentsDto } from '../src/dto';
import {
  agentNode,
  aggregateSavings,
  changes,
  costScope,
  costSummary,
  deferred,
  jsonResponse,
  projectCost,
  sessionCost,
  topAgents,
} from './fixtures';
import { MockEventSource } from './mock-event-source';

const fetchMock = vi.fn();
let sse: SseClient;
const onAuthRejected = vi.fn();

/** 2026-12-19 12:00 UTC - the instant every relative period is resolved at. */
const NOON = Date.UTC(2026, 11, 19, 12, 0, 0);

beforeEach(() => {
  MockEventSource.reset();
  fetchMock.mockReset();
  onAuthRejected.mockReset();
  vi.stubGlobal('fetch', fetchMock);
  vi.stubGlobal('EventSource', MockEventSource);
  vi.spyOn(Date, 'now').mockReturnValue(NOON);
  sse = createSseClient('secret-token');
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const PROJECTS = [
  projectCost({ projectSlug: 'agenthropic', sessions: 4, tokens: 40_000, costUsd: 1 }),
  projectCost({ projectSlug: 'kiko', sessions: 2, tokens: 9_000, costUsd: 0.25 }),
  projectCost({ projectSlug: null, sessions: 1, tokens: 1_000, costUsd: 0 }),
];

/** A whole-corpus summary with money in it and three project groups. */
function wholeSummary(overrides: Partial<CostSummaryDto> = {}): CostSummaryDto {
  return costSummary({
    sessionCount: 7,
    totals: { tokens: 50_000, costUsd: 1.25, unpricedTokens: 0 },
    perModel: [{ model: 'claude-opus-4', tokens: 50_000, costUsd: 1.25, unpricedTokens: 0 }],
    perDay: [{ day: '2026-12-19', tokens: 50_000, costUsd: 1.25, unpricedTokens: 0 }],
    perProject: PROJECTS,
    topSessions: [sessionCost({ tokens: 40_000, costUsd: 1 })],
    ...overrides,
  });
}

/**
 * Routes the three reads of the page. The summary arm answers from the QUERY
 * it was asked, the way the server does: the scope it echoes is the scope in
 * the URL, so a test cannot pass by a caption reading the form instead.
 */
function routeFetch(
  summaryFor: (query: URLSearchParams) => Response | Promise<Response> = (query) =>
    jsonResponse(200, echoScope(query)),
  savingsFor: (query: URLSearchParams) => Response | Promise<Response> = (query) =>
    jsonResponse(200, echoSavingsScope(query)),
  burnersFor: (query: URLSearchParams) => Response | Promise<Response> = (query) =>
    jsonResponse(200, echoBurnersScope(query)),
) {
  fetchMock.mockImplementation((url: string) => {
    if (url.startsWith('/api/changes')) return Promise.resolve(jsonResponse(200, changes()));
    const query = new URL(url, 'http://localhost').searchParams;
    if (url.includes('/api/cost/delegation-savings')) return Promise.resolve(savingsFor(query));
    if (url.includes('/api/cost/top-agents')) return Promise.resolve(burnersFor(query));
    return Promise.resolve(summaryFor(query));
  });
}

/** The agent ranking as the server answers it: the scope in the URL, echoed. */
function echoBurnersScope(
  query: URLSearchParams,
  overrides: Partial<TopAgentsDto> = {},
): TopAgentsDto {
  return topAgents({
    entries: [agentNode({ id: 'agent-top', totalTokens: 700 })],
    scope: costScope({
      from: query.get('from'),
      to: query.get('to'),
      project: query.get('project'),
    }),
    ...overrides,
  });
}

/** The savings estimate as the server answers it: the scope in the URL, echoed. */
function echoSavingsScope(
  query: URLSearchParams,
  overrides: Partial<AggregateDelegationSavingsDto> = {},
): AggregateDelegationSavingsDto {
  return aggregateSavings({
    savingsUsd: 2,
    sessionsTotal: 9,
    sessionsWithSubagents: 3,
    sessionsPriced: 3,
    scope: costScope({
      from: query.get('from'),
      to: query.get('to'),
      project: query.get('project'),
    }),
    ...overrides,
  });
}

/** The query strings of every savings read so far, in order. */
function savingsQueries(): string[] {
  return fetchMock.mock.calls
    .map(([url]) => url as string)
    .filter((url) => url.startsWith('/api/cost/delegation-savings'))
    .map((url) => url.slice('/api/cost/delegation-savings'.length));
}

function echoScope(
  query: URLSearchParams,
  overrides: Partial<CostSummaryDto> = {},
): CostSummaryDto {
  return wholeSummary({
    scope: costScope({
      from: query.get('from'),
      to: query.get('to'),
      project: query.get('project'),
    }),
    ...overrides,
  });
}

/** The query strings of every summary read so far, in order. */
function summaryQueries(): string[] {
  return fetchMock.mock.calls
    .map(([url]) => url as string)
    .filter((url) => url.startsWith('/api/cost/summary'))
    .map((url) => url.slice('/api/cost/summary'.length));
}

function renderView() {
  return render(<CostView token="secret-token" sse={sse} onAuthRejected={onAuthRejected} />);
}

function scopeForm() {
  return within(screen.getByRole('form', { name: 'cost scope' }));
}

function choosePeriod(value: string) {
  fireEvent.change(scopeForm().getByLabelText('Period'), { target: { value } });
}

function chooseProject(value: string) {
  fireEvent.change(scopeForm().getByLabelText('Project'), { target: { value } });
}

function apply() {
  fireEvent.click(scopeForm().getByRole('button', { name: 'Apply' }));
}

async function ready() {
  await screen.findByRole('group', { name: 'totals' });
}

describe('cost scope: the whole corpus', () => {
  it('reads the summary with no scope and captions the totals "all time"', async () => {
    routeFetch();
    renderView();
    await ready();
    expect(summaryQueries()).toEqual(['?topN=5']);
    const totals = within(screen.getByRole('group', { name: 'totals' }));
    expect(totals.getAllByText('all time')).toHaveLength(2);
    expect(screen.queryByTestId('cost-scope')).toBeNull();
    expect(screen.queryByTestId('burners-window')).toBeNull();
    expect(screen.getByRole('group', { name: 'recent windows' })).toBeTruthy();
    expect(scopeForm().queryByRole('button', { name: 'Clear scope' })).toBeNull();
  });

  it('offers every period, and the named projects with what each cost', async () => {
    routeFetch();
    renderView();
    await ready();
    const period = scopeForm().getByLabelText('Period') as HTMLSelectElement;
    expect([...period.options].map((option) => option.textContent)).toEqual([
      'All time',
      'Today (UTC)',
      'Last 7 days (UTC)',
      'Last 30 days (UTC)',
      'Custom days (UTC)',
    ]);
    expect(period.value).toBe('all');
    const project = scopeForm().getByLabelText('Project') as HTMLSelectElement;
    // The no-project group has no slug to ask for, so it is not an option.
    expect([...project.options].map((option) => option.textContent)).toEqual([
      'All projects',
      'agenthropic - $1.00',
      'kiko - $0.25',
    ]);
    expect(project.value).toBe('');
  });

  it('lists usage per project, costliest first, with the residue not selectable', async () => {
    routeFetch();
    renderView();
    await ready();
    const table = within(screen.getByRole('table', { name: 'cost per project' }));
    const rows = table.getAllByRole('row').slice(1);
    expect(rows.map((row) => within(row).getAllByRole('cell')[0]?.textContent)).toEqual([
      'agenthropic',
      'kiko',
      'project unknown',
    ]);
    expect(within(rows[0]!).getAllByRole('cell')[1]?.textContent).toBe('4');
    expect(within(rows[0]!).getByRole('button', { name: 'Show only this' })).toBeTruthy();
    expect(within(rows[2]!).queryByRole('button')).toBeNull();
    expect(within(rows[2]!).getByText('not selectable')).toBeTruthy();
    const scope = screen.getByTestId('perproject-scope').textContent;
    expect(scope).toContain('3 projects with usage, all time, costliest first.');
    expect(scope).toContain('"project unknown" gathers usage whose session carries no project');
  });

  it('does not explain the no-project group when there is none', async () => {
    routeFetch(() => jsonResponse(200, wholeSummary({ perProject: PROJECTS.slice(0, 1) })));
    renderView();
    await ready();
    const scope = screen.getByTestId('perproject-scope').textContent;
    expect(scope).toContain('1 project with usage, all time');
    expect(scope).not.toContain('project unknown');
  });

  it('says an empty corpus has no project to list', async () => {
    routeFetch(() => jsonResponse(200, costSummary()));
    renderView();
    await ready();
    expect(screen.getByTestId('perproject-empty').textContent).toBe(
      'No usage recorded yet, so there is no project to list.',
    );
    expect(screen.getByTestId('no-usage-note').textContent).toContain('an empty database');
    expect(screen.getByText(/Nothing priced yet - no dollar flow to draw\./)).toBeTruthy();
    expect(screen.getByText('No per-model usage recorded yet.')).toBeTruthy();
    expect(screen.getByText('No daily usage recorded yet.')).toBeTruthy();
    expect(screen.getByTestId('top-sessions-empty').textContent).toBe('No sessions recorded yet.');
  });
});

describe('cost scope: a day window', () => {
  it('turns "last 7 days" into concrete UTC days, today included', async () => {
    routeFetch();
    renderView();
    await ready();
    choosePeriod('last7');
    // Choosing is not applying: a half-made choice issues no read.
    expect(summaryQueries()).toEqual(['?topN=5']);
    apply();
    await screen.findByTestId('cost-scope');
    expect(summaryQueries()).toEqual(['?topN=5', '?topN=5&from=2026-12-13&to=2026-12-19']);
  });

  it('turns "today" into a one-day window and "last 30 days" into thirty', async () => {
    routeFetch();
    renderView();
    await ready();
    choosePeriod('today');
    apply();
    await waitFor(() =>
      expect(screen.getByTestId('cost-scope').textContent).toContain('Scope: on 2026-12-19 UTC.'),
    );
    choosePeriod('last30');
    apply();
    await waitFor(() =>
      expect(screen.getByTestId('cost-scope').textContent).toContain(
        'Scope: 2026-11-20 to 2026-12-19 UTC.',
      ),
    );
    expect(summaryQueries().slice(1)).toEqual([
      '?topN=5&from=2026-12-19&to=2026-12-19',
      '?topN=5&from=2026-11-20&to=2026-12-19',
    ]);
  });

  it('captions the totals with the window and says what the window does not reach', async () => {
    routeFetch();
    renderView();
    await ready();
    choosePeriod('last7');
    apply();
    const note = (await screen.findByTestId('cost-scope')).textContent;
    expect(note).toContain('Scope: 2026-12-13 to 2026-12-19 UTC.');
    expect(note).toContain('Days are UTC calendar days, and both ends of the window are included.');
    expect(note).toContain('the today and last-7-days tiles are left out');
    expect(note).toContain(
      'The delegation savings and the agent burners are too, by the rule stated under their headings. The local-time strip is not: it covers every project and all time.',
    );
    const totals = within(screen.getByRole('group', { name: 'totals' }));
    expect(totals.getAllByText('2026-12-13 to 2026-12-19 UTC')).toHaveLength(2);
    expect(totals.queryByText('all time')).toBeNull();
    // The tiles cut from `perDay` would relabel the window's rows: left out.
    expect(screen.queryByRole('group', { name: 'recent windows' })).toBeNull();
    expect(screen.queryByTestId('savings-unscoped')).toBeNull();
    expect(screen.getByTestId('perproject-scope').textContent).toContain(
      '3 projects with usage, 2026-12-13 to 2026-12-19 UTC, costliest first.',
    );
    expect(screen.getByTestId('top-sessions-scope').textContent).toContain(
      'of the $1.25 total in this scope',
    );
  });

  it('reports undated usage as outside the window, in all three figures', async () => {
    routeFetch((query) =>
      jsonResponse(
        200,
        echoScope(query, {
          scope: costScope({
            from: query.get('from'),
            to: query.get('to'),
            undatedExcluded: { tokens: 5000, costUsd: 0, unpricedTokens: 5000 },
          }),
        }),
      ),
    );
    renderView();
    await ready();
    // With no window the block is all zeros and nothing is said.
    expect(screen.queryByTestId('cost-scope')).toBeNull();
    choosePeriod('today');
    apply();
    expect((await screen.findByTestId('cost-scope')).textContent).toContain(
      '5,000 tokens carry no timestamp, belong to no day and are outside this window (priced at $0.00; 5,000 of them unpriced).',
    );
  });

  it('says nothing about undated usage when there is none', async () => {
    routeFetch();
    renderView();
    await ready();
    choosePeriod('today');
    apply();
    expect((await screen.findByTestId('cost-scope')).textContent).not.toContain(
      'carry no timestamp',
    );
  });

  it('explains that the lower-bound caveats do not shrink with the window', async () => {
    routeFetch((query) => jsonResponse(200, echoScope(query, { partialSessions: 2 })));
    renderView();
    await ready();
    choosePeriod('today');
    apply();
    const note = (await screen.findByTestId('cost-scope')).textContent;
    expect(note).toContain(
      'The lower-bound caveats below are counted for the project, not for the window',
    );
    // ...and the caveat it points at is on the page.
    expect(document.getElementById('cost-honesty')).not.toBeNull();
  });

  it('does not mention caveats that are not on the page', async () => {
    routeFetch();
    renderView();
    await ready();
    choosePeriod('today');
    apply();
    expect((await screen.findByTestId('cost-scope')).textContent).not.toContain(
      'lower-bound caveats',
    );
  });

  it('calls an empty window empty, not an empty database', async () => {
    routeFetch((query) =>
      jsonResponse(
        200,
        query.has('from')
          ? costSummary({ scope: costScope({ from: query.get('from'), to: query.get('to') }) })
          : wholeSummary(),
      ),
    );
    renderView();
    await ready();
    choosePeriod('today');
    apply();
    await screen.findByTestId('cost-scope');
    expect(screen.getByTestId('no-usage-note').textContent).toBe(
      'No usage in this scope - these zeros describe the scope chosen above, not the whole corpus.',
    );
    expect(screen.getByTestId('perproject-empty').textContent).toBe(
      'No usage is dated on 2026-12-19 UTC.',
    );
    expect(
      screen.getByText(/Nothing priced in this scope - no dollar flow to draw\./),
    ).toBeTruthy();
    expect(screen.getByText('No per-model usage in this scope.')).toBeTruthy();
    expect(screen.getByText('No daily usage in this scope.')).toBeTruthy();
    expect(screen.getByTestId('top-sessions-empty').textContent).toBe(
      'No session has usage in this scope.',
    );
  });

  it('names the scoped total when it cannot be reconciled with the diagram', async () => {
    routeFetch((query) =>
      jsonResponse(
        200,
        echoScope(query, { totals: { tokens: 50_000, costUsd: Number.NaN, unpricedTokens: 0 } }),
      ),
    );
    renderView();
    await ready();
    expect(screen.getByTestId('flow-balance').textContent).toContain(
      'The served all-time total is not a readable amount',
    );
    choosePeriod('today');
    apply();
    await screen.findByTestId('cost-scope');
    expect(screen.getByTestId('flow-balance').textContent).toContain(
      'The served total in this scope is not a readable amount',
    );
  });

  it('resolves a relative period again at each read, not once at apply', async () => {
    routeFetch();
    renderView();
    await ready();
    choosePeriod('today');
    apply();
    await screen.findByTestId('cost-scope');
    // The tab stays open past UTC midnight; nothing re-reads on its own...
    vi.spyOn(Date, 'now').mockReturnValue(NOON + 86_400_000);
    expect(summaryQueries()).toHaveLength(2);
    // ...and the captions keep naming the day the figures are for.
    expect(screen.getByTestId('cost-scope').textContent).toContain('on 2026-12-19 UTC');
    // An explicit re-read asks for the new today.
    fireEvent.click(screen.getByRole('button', { name: 'Refresh costs' }));
    await waitFor(() =>
      expect(screen.getByTestId('cost-scope').textContent).toContain('on 2026-12-20 UTC'),
    );
    expect(summaryQueries()[2]).toBe('?topN=5&from=2026-12-20&to=2026-12-20');
  });
});

describe('cost scope: custom days', () => {
  it('shows the two day inputs only for a custom period', async () => {
    routeFetch();
    renderView();
    await ready();
    expect(scopeForm().queryByLabelText('First day (UTC)')).toBeNull();
    choosePeriod('custom');
    expect(scopeForm().getByLabelText('First day (UTC)')).toBeTruthy();
    expect(scopeForm().getByLabelText('Last day (UTC)')).toBeTruthy();
    choosePeriod('last7');
    expect(scopeForm().queryByLabelText('Last day (UTC)')).toBeNull();
  });

  it('asks for the days typed, leaving an empty bound open', async () => {
    routeFetch();
    renderView();
    await ready();
    choosePeriod('custom');
    fireEvent.change(scopeForm().getByLabelText('First day (UTC)'), {
      target: { value: '2026-12-01' },
    });
    apply();
    await waitFor(() =>
      expect(screen.getByTestId('cost-scope').textContent).toContain('Scope: from 2026-12-01 UTC.'),
    );
    fireEvent.change(scopeForm().getByLabelText('Last day (UTC)'), {
      target: { value: '2026-12-10' },
    });
    apply();
    await waitFor(() =>
      expect(screen.getByTestId('cost-scope').textContent).toContain(
        'Scope: 2026-12-01 to 2026-12-10 UTC.',
      ),
    );
    fireEvent.change(scopeForm().getByLabelText('First day (UTC)'), { target: { value: '' } });
    apply();
    await waitFor(() =>
      expect(screen.getByTestId('cost-scope').textContent).toContain(
        'Scope: up to 2026-12-10 UTC.',
      ),
    );
    expect(summaryQueries().slice(1)).toEqual([
      '?topN=5&from=2026-12-01',
      '?topN=5&from=2026-12-01&to=2026-12-10',
      '?topN=5&to=2026-12-10',
    ]);
  });

  it('refuses an inside-out period in the form and issues no read', async () => {
    routeFetch();
    renderView();
    await ready();
    choosePeriod('custom');
    fireEvent.change(scopeForm().getByLabelText('First day (UTC)'), {
      target: { value: '2026-12-10' },
    });
    fireEvent.change(scopeForm().getByLabelText('Last day (UTC)'), {
      target: { value: '2026-12-01' },
    });
    apply();
    expect(screen.getByRole('alert').textContent).toBe('The first day is after the last day.');
    expect(summaryQueries()).toEqual(['?topN=5']);
    // Corrected, the message goes and the read is issued.
    fireEvent.change(scopeForm().getByLabelText('Last day (UTC)'), {
      target: { value: '2026-12-12' },
    });
    apply();
    await screen.findByTestId('cost-scope');
    expect(screen.queryByRole('alert')).toBeNull();
    expect(summaryQueries()[1]).toBe('?topN=5&from=2026-12-10&to=2026-12-12');
  });

  it('files a custom period with no bound as "all time"', async () => {
    routeFetch();
    renderView();
    await ready();
    choosePeriod('custom');
    apply();
    await waitFor(() => expect(summaryQueries()).toHaveLength(2));
    // No bound is no window: the same read as the whole corpus, and the form
    // says what is applied rather than "custom" with two empty inputs.
    expect(summaryQueries()[1]).toBe('?topN=5');
    await waitFor(() =>
      expect((scopeForm().getByLabelText('Period') as HTMLSelectElement).value).toBe('all'),
    );
    expect(scopeForm().queryByRole('button', { name: 'Clear scope' })).toBeNull();
    expect(screen.queryByTestId('cost-scope')).toBeNull();
  });
});

describe('cost scope: one project', () => {
  it('narrows the page from the form, keeping the UTC day tiles', async () => {
    routeFetch();
    renderView();
    await ready();
    chooseProject('kiko');
    apply();
    const note = (await screen.findByTestId('cost-scope')).textContent;
    expect(summaryQueries()[1]).toBe('?topN=5&project=kiko');
    expect(note).toContain('Scope: all time · kiko.');
    expect(note).toContain(
      'The totals, the UTC day tiles, the cost flow and the per-model, per-day and top-session tables are computed in this scope.',
    );
    expect(note).not.toContain('Days are UTC calendar days');
    // A project keeps every day, so the today / last-7-days tiles still hold.
    expect(screen.getByRole('group', { name: 'recent windows' })).toBeTruthy();
    const totals = within(screen.getByRole('group', { name: 'totals' }));
    expect(totals.getAllByText('all time · kiko')).toHaveLength(2);
    // The delegation savings follow the scope, and say which one they are in.
    await waitFor(() =>
      expect(screen.getByTestId('aggregate-savings-in-scope').textContent).toBe(
        'Scope: all time · kiko.',
      ),
    );
  });

  it('goes back to every project from the form as well', async () => {
    routeFetch();
    renderView();
    await ready();
    chooseProject('kiko');
    choosePeriod('last7');
    apply();
    await screen.findByTestId('cost-scope');
    chooseProject('');
    apply();
    await waitFor(() =>
      expect(screen.getByTestId('cost-scope').textContent).toContain(
        'Scope: 2026-12-13 to 2026-12-19 UTC.',
      ),
    );
    // "All projects" sends no project at all - not an empty one, which the
    // server would refuse.
    expect(summaryQueries()[2]).toBe('?topN=5&from=2026-12-13&to=2026-12-19');
  });

  it('narrows the page from the per-project table, and back again', async () => {
    routeFetch();
    renderView();
    await ready();
    const row = (name: string) =>
      within(
        within(screen.getByRole('table', { name: 'cost per project' }))
          .getByText(name)
          .closest('tr')!,
      );
    fireEvent.click(row('kiko').getByRole('button', { name: 'Show only this' }));
    await screen.findByTestId('cost-scope');
    expect(summaryQueries()[1]).toBe('?topN=5&project=kiko');
    // The form shows what the table applied.
    expect((scopeForm().getByLabelText('Project') as HTMLSelectElement).value).toBe('kiko');
    // The list still names the other projects; only the chosen row can undo.
    expect(row('agenthropic').getByRole('button', { name: 'Show only this' })).toBeTruthy();
    fireEvent.click(row('kiko').getByRole('button', { name: 'Show all projects' }));
    await waitFor(() => expect(screen.queryByTestId('cost-scope')).toBeNull());
    expect(summaryQueries()[2]).toBe('?topN=5');
    expect((scopeForm().getByLabelText('Project') as HTMLSelectElement).value).toBe('');
  });

  it('keeps the window when a project is picked from the table', async () => {
    routeFetch();
    renderView();
    await ready();
    choosePeriod('last7');
    apply();
    await screen.findByTestId('cost-scope');
    fireEvent.click(
      within(
        within(screen.getByRole('table', { name: 'cost per project' }))
          .getByText('agenthropic')
          .closest('tr')!,
      ).getByRole('button', { name: 'Show only this' }),
    );
    await waitFor(() =>
      expect(screen.getByTestId('cost-scope').textContent).toContain(
        'Scope: 2026-12-13 to 2026-12-19 UTC · agenthropic.',
      ),
    );
    expect(summaryQueries()[2]).toBe('?topN=5&from=2026-12-13&to=2026-12-19&project=agenthropic');
    expect((scopeForm().getByLabelText('Period') as HTMLSelectElement).value).toBe('last7');
  });

  it('keeps offering the chosen project when the read found no usage for it', async () => {
    // A window with nothing for kiko: the per-project list no longer names it.
    routeFetch((query) =>
      jsonResponse(
        200,
        echoScope(query, { perProject: query.has('from') ? PROJECTS.slice(0, 1) : PROJECTS }),
      ),
    );
    renderView();
    await ready();
    chooseProject('kiko');
    choosePeriod('today');
    apply();
    await screen.findByTestId('cost-scope');
    const project = scopeForm().getByLabelText('Project') as HTMLSelectElement;
    expect(project.value).toBe('kiko');
    expect([...project.options].map((option) => option.textContent)).toEqual([
      'All projects',
      'agenthropic - $1.00',
      'kiko - no usage in the last read',
    ]);
  });
});

describe('cost scope: clearing, loading and failing', () => {
  it('clears the scope with one button and resets the form', async () => {
    routeFetch();
    renderView();
    await ready();
    choosePeriod('custom');
    fireEvent.change(scopeForm().getByLabelText('First day (UTC)'), {
      target: { value: '2026-12-01' },
    });
    chooseProject('kiko');
    apply();
    await screen.findByTestId('cost-scope');
    fireEvent.click(scopeForm().getByRole('button', { name: 'Clear scope' }));
    await waitFor(() => expect(screen.queryByTestId('cost-scope')).toBeNull());
    expect(summaryQueries()[2]).toBe('?topN=5');
    expect((scopeForm().getByLabelText('Period') as HTMLSelectElement).value).toBe('all');
    expect((scopeForm().getByLabelText('Project') as HTMLSelectElement).value).toBe('');
    expect(scopeForm().queryByLabelText('First day (UTC)')).toBeNull();
    expect(scopeForm().queryByRole('button', { name: 'Clear scope' })).toBeNull();
  });

  it('drops a validation message when the scope is cleared', async () => {
    routeFetch();
    renderView();
    await ready();
    chooseProject('kiko');
    apply();
    await screen.findByTestId('cost-scope');
    choosePeriod('custom');
    fireEvent.change(scopeForm().getByLabelText('First day (UTC)'), {
      target: { value: '2026-12-10' },
    });
    fireEvent.change(scopeForm().getByLabelText('Last day (UTC)'), {
      target: { value: '2026-12-01' },
    });
    apply();
    expect(screen.getByRole('alert')).toBeTruthy();
    fireEvent.click(scopeForm().getByRole('button', { name: 'Clear scope' }));
    await waitFor(() => expect(screen.queryByTestId('cost-scope')).toBeNull());
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('shows the form while the first read is in flight', async () => {
    const gate = deferred<Response>();
    routeFetch(() => gate.promise);
    renderView();
    expect(screen.getByText('Loading cost summary…')).toBeTruthy();
    // Usable before any project is known: the period needs no list.
    expect((scopeForm().getByLabelText('Project') as HTMLSelectElement).options).toHaveLength(1);
    gate.resolve(jsonResponse(200, wholeSummary()));
    await ready();
    expect((scopeForm().getByLabelText('Project') as HTMLSelectElement).options).toHaveLength(3);
  });

  it('captions the figures on screen with their own scope while a new one loads', async () => {
    const gate = deferred<Response>();
    routeFetch((query) => (query.has('from') ? gate.promise : jsonResponse(200, echoScope(query))));
    renderView();
    await ready();
    choosePeriod('today');
    apply();
    await waitFor(() => expect(summaryQueries()).toHaveLength(2));
    // The form says "today"; the figures are still the whole corpus's, and
    // nothing on the page may call them today's.
    expect((scopeForm().getByLabelText('Period') as HTMLSelectElement).value).toBe('today');
    expect(screen.queryByTestId('cost-scope')).toBeNull();
    expect(
      within(screen.getByRole('group', { name: 'totals' })).getAllByText('all time'),
    ).toHaveLength(2);
    gate.resolve(
      jsonResponse(
        200,
        wholeSummary({ scope: costScope({ from: '2026-12-19', to: '2026-12-19' }) }),
      ),
    );
    await screen.findByTestId('cost-scope');
    expect(
      within(screen.getByRole('group', { name: 'totals' })).getAllByText('on 2026-12-19 UTC'),
    ).toHaveLength(2);
  });

  it('keeps the form, the project list and a way out when a scoped read fails', async () => {
    routeFetch((query) =>
      query.has('project')
        ? jsonResponse(500, { error: 'boom' })
        : jsonResponse(200, echoScope(query)),
    );
    renderView();
    await ready();
    chooseProject('kiko');
    apply();
    await screen.findByText(/Could not load cost summary/);
    // The projects of the last good read are still on offer, and the scope
    // that failed can be cleared without retrying it.
    expect((scopeForm().getByLabelText('Project') as HTMLSelectElement).options).toHaveLength(3);
    fireEvent.click(scopeForm().getByRole('button', { name: 'Clear scope' }));
    await ready();
    expect(summaryQueries()).toEqual(['?topN=5', '?topN=5&project=kiko', '?topN=5']);
    expect(screen.queryByTestId('cost-scope')).toBeNull();
  });
});

describe('cost scope: the delegation savings', () => {
  function savingsSection() {
    return screen.getByRole('heading', { name: /Delegation savings/ }).parentElement!;
  }

  it('reads the savings once, with no scope, for the whole corpus', async () => {
    routeFetch();
    renderView();
    await ready();
    await screen.findByTestId('aggregate-savings-in-scope');
    expect(savingsQueries()).toEqual(['']);
    expect(screen.getByTestId('aggregate-savings-in-scope').textContent).toBe(
      'Every project, all time.',
    );
    expect(screen.getByTestId('aggregate-savings-scope').textContent).toContain(
      '3 sessions priced of 3 sessions that recorded a subagent, out of 9 sessions in the database.',
    );
  });

  it('sends the applied scope and captions the estimate from the scope it echoes', async () => {
    routeFetch();
    renderView();
    await ready();
    choosePeriod('last7');
    chooseProject('kiko');
    apply();
    await waitFor(() =>
      expect(screen.getByTestId('aggregate-savings-in-scope').textContent).toContain(
        'Scope: 2026-12-13 to 2026-12-19 UTC · kiko.',
      ),
    );
    // The all-time read stays (the local-time strip needs it); one scoped read joins it.
    expect(savingsQueries()).toEqual(['', '?from=2026-12-13&to=2026-12-19&project=kiko']);
    const note = screen.getByTestId('aggregate-savings-in-scope').textContent;
    expect(note).toContain('Days are UTC calendar days, both ends included.');
    expect(note).toContain(
      'a session counts as delegating only when some of its subagents worked inside the window.',
    );
    expect(note).not.toContain('no timestamp');
    expect(screen.getByTestId('aggregate-savings-scope').textContent).toContain(
      '3 sessions priced of 3 sessions with subagent usage in this window, out of 9 sessions with usage in this scope.',
    );
  });

  it('names the project, and no window rule, for a project-only scope', async () => {
    routeFetch(undefined, (query) =>
      jsonResponse(200, echoSavingsScope(query, { untypedAgents: 2 })),
    );
    renderView();
    await ready();
    chooseProject('kiko');
    apply();
    await waitFor(() =>
      expect(screen.getByTestId('aggregate-savings-in-scope').textContent).toBe(
        'Scope: all time · kiko.',
      ),
    );
    const scope = screen.getByTestId('aggregate-savings-scope').textContent;
    expect(scope).toContain('out of 9 sessions in this project.');
    expect(scope).toContain('2 agent rows in these sessions carry no recorded type');
  });

  it('says how much undated subagent usage a window leaves out, never as a dollar figure', async () => {
    routeFetch(undefined, (query) =>
      jsonResponse(
        200,
        echoSavingsScope(query, {
          scope: costScope({
            from: query.get('from'),
            to: query.get('to'),
            undatedExcluded: { tokens: 1_500, costUsd: 0, unpricedTokens: 1_500 },
          }),
        }),
      ),
    );
    renderView();
    await ready();
    choosePeriod('today');
    apply();
    await waitFor(() =>
      expect(screen.getByTestId('aggregate-savings-in-scope').textContent).toContain(
        'subagent tokens carry no timestamp, belong to no day and are left out of this window - unpriced, not counted as $0.',
      ),
    );
  });

  it('shows loading for a new scope, never the previous estimate, and re-reads on each change', async () => {
    const gate = deferred<Response>();
    routeFetch(undefined, (query) =>
      query.get('project') === 'kiko' ? gate.promise : jsonResponse(200, echoSavingsScope(query)),
    );
    renderView();
    await ready();
    choosePeriod('today');
    apply();
    await waitFor(() =>
      expect(screen.getByTestId('aggregate-savings-in-scope').textContent).toContain(
        'Scope: on 2026-12-19 UTC.',
      ),
    );
    chooseProject('kiko');
    apply();
    await waitFor(() => expect(savingsQueries()).toHaveLength(3));
    expect(savingsQueries()[2]).toBe('?from=2026-12-19&to=2026-12-19&project=kiko');
    expect(within(savingsSection()).getByText('Loading delegation savings…')).toBeTruthy();
    expect(screen.queryByTestId('aggregate-savings-in-scope')).toBeNull();
    gate.resolve(
      jsonResponse(
        200,
        echoSavingsScope(new URLSearchParams('project=kiko&from=2026-12-19&to=2026-12-19')),
      ),
    );
    await waitFor(() =>
      expect(screen.getByTestId('aggregate-savings-in-scope').textContent).toContain(
        'Scope: on 2026-12-19 UTC · kiko.',
      ),
    );
  });

  it('ignores a scoped reply that lands after the scope moved on', async () => {
    const late = deferred<Response>();
    routeFetch(undefined, (query) =>
      query.get('project') === 'kiko' ? late.promise : jsonResponse(200, echoSavingsScope(query)),
    );
    renderView();
    await ready();
    chooseProject('kiko');
    apply();
    await waitFor(() => expect(savingsQueries()).toHaveLength(2));
    chooseProject('agenthropic');
    apply();
    await waitFor(() =>
      expect(screen.getByTestId('aggregate-savings-in-scope').textContent).toBe(
        'Scope: all time · agenthropic.',
      ),
    );
    late.resolve(jsonResponse(200, echoSavingsScope(new URLSearchParams('project=kiko'))));
    await late.promise;
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(screen.getByTestId('aggregate-savings-in-scope').textContent).toBe(
      'Scope: all time · agenthropic.',
    );
  });

  it('reports a failed scoped read in the section and keeps the all-time tile', async () => {
    routeFetch(undefined, (query) =>
      query.has('project')
        ? jsonResponse(500, { error: 'boom' })
        : jsonResponse(200, echoSavingsScope(query, { savingsUsd: 7 })),
    );
    renderView();
    await ready();
    chooseProject('kiko');
    apply();
    await within(savingsSection()).findByText(/Could not load delegation savings/);
    // The local-time strip is not scoped: its tile is still the all-time estimate.
    expect(screen.getByTestId('kpi-local-saved').textContent).toContain('$7.00');
    expect(screen.getByTestId('kpi-local-saved').textContent).toContain(
      'all time, estimated - savings are counted by UTC day, not by local day',
    );
  });

  it('goes back to the all-time read when the scope is cleared, with no new request', async () => {
    routeFetch();
    renderView();
    await ready();
    chooseProject('kiko');
    apply();
    await waitFor(() =>
      expect(screen.getByTestId('aggregate-savings-in-scope').textContent).toBe(
        'Scope: all time · kiko.',
      ),
    );
    fireEvent.click(scopeForm().getByRole('button', { name: 'Clear scope' }));
    await waitFor(() =>
      expect(screen.getByTestId('aggregate-savings-in-scope').textContent).toBe(
        'Every project, all time.',
      ),
    );
    expect(savingsQueries()).toEqual(['', '?project=kiko']);
  });

  it('hands an unauthorized scoped read to the auth handler', async () => {
    routeFetch(undefined, (query) =>
      query.has('project')
        ? jsonResponse(401, { error: 'Unauthorized.' })
        : jsonResponse(200, echoSavingsScope(query)),
    );
    renderView();
    await ready();
    chooseProject('kiko');
    apply();
    await waitFor(() => expect(onAuthRejected).toHaveBeenCalled());
  });
});

describe('cost scope: the agent burners', () => {
  const windowNote = () => screen.getByTestId('burners-window').textContent;
  const burnersQueries = () =>
    fetchMock.mock.calls
      .map(([url]) => String(url))
      .filter((url) => url.startsWith('/api/cost/top-agents'))
      .map((url) => new URL(url, 'http://localhost').search);

  it('sends the applied scope and captions the ranking from the scope it echoes', async () => {
    routeFetch(undefined, undefined, (query) =>
      jsonResponse(200, echoBurnersScope(query, { rankedCount: 3, zeroUsageCount: 2 })),
    );
    renderView();
    await ready();
    await screen.findByTestId('burners-scope');
    expect(screen.queryByTestId('burners-window')).toBeNull();
    choosePeriod('last7');
    chooseProject('kiko');
    apply();
    await waitFor(() =>
      expect(windowNote()).toBe(
        'Scope: 2026-12-13 to 2026-12-19 UTC · kiko. Tokens, cost and models count only the usage dated on those UTC days.',
      ),
    );
    expect(burnersQueries()).toEqual([
      '?topN=10',
      '?topN=10&from=2026-12-13&to=2026-12-19&project=kiko',
    ]);
    const scope = screen.getByTestId('burners-scope').textContent;
    expect(scope).toContain('Top 1 of 3 agents with recorded usage in this scope.');
    expect(scope).toContain('Not ranked: 2 agents with zero recorded tokens in this scope.');
  });

  it('states no day rule for a project-only scope', async () => {
    routeFetch();
    renderView();
    await ready();
    chooseProject('kiko');
    apply();
    await waitFor(() => expect(windowNote()).toBe('Scope: all time · kiko.'));
  });

  it('says how many undated tokens a window leaves out, also when nothing ranks', async () => {
    routeFetch(undefined, undefined, (query) =>
      jsonResponse(
        200,
        echoBurnersScope(query, {
          entries: [],
          rankedCount: 0,
          scope: costScope({
            from: query.get('from'),
            to: query.get('to'),
            undatedExcluded: { tokens: 1_500, costUsd: 0, unpricedTokens: 1_500 },
          }),
        }),
      ),
    );
    renderView();
    await ready();
    choosePeriod('today');
    apply();
    await waitFor(() =>
      expect(windowNote()).toContain(
        '1,500 agent tokens carry no timestamp, belong to no day and are not counted here.',
      ),
    );
    expect(screen.getByTestId('burners-empty').textContent).toContain(
      'No agent has a recorded token count in this scope.',
    );
  });

  it('shows loading for a new scope, never the previous ranking', async () => {
    const scoped = deferred<Response>();
    routeFetch(undefined, undefined, (query) =>
      query.has('project') ? scoped.promise : jsonResponse(200, echoBurnersScope(query)),
    );
    renderView();
    await ready();
    await screen.findByRole('table', { name: 'top agents by token burn' });
    chooseProject('kiko');
    apply();
    await screen.findByText('Loading agent burners…');
    expect(screen.queryByRole('table', { name: 'top agents by token burn' })).toBeNull();
    scoped.resolve(jsonResponse(200, echoBurnersScope(new URLSearchParams({ project: 'kiko' }))));
    await screen.findByRole('table', { name: 'top agents by token burn' });
    expect(windowNote()).toBe('Scope: all time · kiko.');
  });
});
