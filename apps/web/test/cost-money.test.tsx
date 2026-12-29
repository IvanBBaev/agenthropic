/** CST-4: what the dollars are called, and the tokens-first switch. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import type { CostScopeDto, CostSummaryDto, CredentialTokensDto } from '../src/dto';
import { createSseClient } from '../src/sse';
import { CostView } from '../src/views/CostView';
import { MoneyContext, MoneyNote, PanelBasis } from '../src/views/cost/money';
import {
  BASIS_LABEL,
  basisOfDays,
  basisOfKind,
  basisOfTokens,
  MIXED_RULE,
} from '../src/views/cost/money-basis';
import { TOKENS_FIRST_KEY } from '../src/views/cost/tokens-first';
import {
  aggregateSavings,
  changes,
  costAnalysis,
  costScope,
  costSummary,
  credentialTokens,
  jsonResponse,
  tokenSplit,
  topAgents,
} from './fixtures';
import { MockEventSource } from './mock-event-source';

const NOON = Date.UTC(2026, 11, 22, 12);

const SUBSCRIPTION = split(1000, 0, 0);
const API_KEY = split(0, 1000, 0);
const NOT_RECORDED = split(0, 0, 1000);
const MIXED = split(400, 100, 500);

function split(subscriptionLogin: number, apiKey: number, notRecorded: number) {
  return { subscriptionLogin, apiKey, notRecorded } satisfies CredentialTokensDto;
}

/** The totals of a summary whose tokens split this way, at $1 per 1,000 tokens. */
function perCredential(tokens: CredentialTokensDto): CostSummaryDto['perCredential'] {
  const totals = (count: number) => ({ tokens: count, costUsd: count / 1000, unpricedTokens: 0 });
  return {
    subscriptionLogin: totals(tokens.subscriptionLogin),
    apiKey: totals(tokens.apiKey),
    notRecorded: totals(tokens.notRecorded),
  };
}

function summaryOf(tokens: CredentialTokensDto, scope: CostScopeDto = costScope()) {
  return costSummary({ perCredential: perCredential(tokens), scope });
}

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  window.localStorage.clear();
});

describe('the basis of a figure', () => {
  it('names one kind throughout, and calls only an all-API-key sum a bill', () => {
    expect(basisOfTokens(API_KEY)).toBe('bill');
    expect(basisOfTokens(SUBSCRIPTION)).toBe('api-equivalent');
    expect(basisOfTokens(NOT_RECORDED)).toBe('not-recorded');
    expect(basisOfTokens(split(0, 0, 0))).toBe('none');
  });

  it.each([split(1, 999, 0), split(0, 999, 1), split(1, 0, 999), MIXED, split(0, 999, Number.NaN)])(
    'is mixed for %o',
    (tokens) => {
      expect(basisOfTokens(tokens)).toBe('mixed');
    },
  );

  it('takes one session by its kind', () => {
    expect(basisOfKind('api_key')).toBe('bill');
    expect(basisOfKind('subscription_login')).toBe('api-equivalent');
    expect(basisOfKind('not_recorded')).toBe('not-recorded');
  });

  it('cuts a window from the day rows, both ends included', () => {
    const days = [
      { day: '2026-12-19', credentialTokens: API_KEY },
      { day: '2026-12-20', credentialTokens: SUBSCRIPTION },
      { day: '2026-12-21', credentialTokens: SUBSCRIPTION },
      { day: '2026-12-22', credentialTokens: NOT_RECORDED },
      { day: 'unknown', credentialTokens: API_KEY },
    ];
    expect(basisOfDays(days, '2026-12-20', '2026-12-21')).toBe('api-equivalent');
    expect(basisOfDays(days, '2026-12-20', '2026-12-22')).toBe('mixed');
    expect(basisOfDays(days, '2026-12-01', '2026-12-02')).toBe('none');
  });
});

describe('the note at the top of the page', () => {
  function sentence(summary: CostSummaryDto): string | null {
    render(<MoneyNote summary={summary} tokensFirst={false} onTokensFirst={() => undefined} />);
    return screen.queryByTestId('money-basis-scope')?.textContent ?? null;
  }

  it('says a subscription amount was not what was paid', () => {
    expect(sentence(summaryOf(SUBSCRIPTION))).toBe(
      'Dollars on this page: API-equivalent - the sessions used a subscription login, so the dollars are what the tokens would cost at API prices, not what was paid.',
    );
  });

  it('calls an API-key amount a bill, in the scope it describes', () => {
    expect(sentence(summaryOf(API_KEY, costScope({ project: '-p' })))).toBe(
      'Dollars in this scope: API bill - the sessions used an API key, so the dollars are what the API bills at the dated price table.',
    );
  });

  it('neither calls an unrecorded amount paid nor a subscription', () => {
    expect(sentence(summaryOf(NOT_RECORDED))).toBe(
      'Dollars on this page: payment not recorded - the sessions did not record how they were paid for, so the dollars are API prices and may or may not have been paid.',
    );
  });

  it('splits a mixed total by kind and leaves out a kind that is absent', () => {
    expect(sentence(summaryOf(MIXED))).toBe(
      'Dollars on this page: mixed, not a bill - API bill $0.10 (100 tokens), API-equivalent $0.40 (400 tokens), payment not recorded $0.50 (500 tokens).',
    );
    cleanup();
    expect(sentence(summaryOf(split(400, 0, 600)))).not.toContain('API bill $');
  });

  it('labels nothing when there is no usage, and still states the rule', () => {
    expect(sentence(summaryOf(split(0, 0, 0)))).toBeNull();
    const rule = screen.getByTestId('money-basis-rule').textContent ?? '';
    expect(rule).toContain(MIXED_RULE);
    for (const label of [BASIS_LABEL.bill, BASIS_LABEL['api-equivalent'], BASIS_LABEL.mixed]) {
      expect(rule).toContain(label);
    }
  });
});

describe('a panel whose answer carries no kind', () => {
  function panel(summary: CostSummaryDto | null, scope: CostScopeDto | null): string | null {
    render(
      <MoneyContext value={{ tokensFirst: false, summary }}>
        <PanelBasis scope={scope} />
      </MoneyContext>,
    );
    return screen.queryByTestId('panel-basis')?.textContent ?? null;
  }
  const UNKNOWN = /API prices.*not a bill/;

  it('takes the label of a scope it shares when that scope is one kind', () => {
    expect(panel(summaryOf(SUBSCRIPTION), costScope())).toContain('Dollars here: API-equivalent');
    cleanup();
    expect(panel(summaryOf(API_KEY), null)).toContain('Dollars here: API bill');
  });

  it('claims nothing in a mixed scope, another scope, or without a summary', () => {
    const narrowed = costScope({ project: '-p' });
    for (const [summary, scope] of [
      [summaryOf(MIXED), costScope()],
      [summaryOf(API_KEY), narrowed],
      [summaryOf(API_KEY), costScope({ from: '2026-12-01' })],
      [summaryOf(API_KEY), costScope({ to: '2026-12-01' })],
      [summaryOf(API_KEY, narrowed), null],
      [null, null],
    ] as const) {
      expect(panel(summary, scope)).toMatch(UNKNOWN);
      cleanup();
    }
  });

  it('is silent when there is nothing to label', () => {
    expect(panel(summaryOf(split(0, 0, 0)), costScope())).toBeNull();
  });
});

describe('the page', () => {
  const day = (dayUtc: string, tokens: number, costUsd: number, kinds: CredentialTokensDto) => ({
    tokenSplit: tokenSplit({ input: tokens }),
    cacheHitRatio: 0,
    day: dayUtc,
    tokens,
    costUsd,
    unpricedTokens: 0,
    credentialTokens: kinds,
  });
  const SUMMARY = costSummary({
    perCredential: perCredential(MIXED),
    perDay: [
      day('2026-12-22', 9000, 1, split(9000, 0, 0)),
      day('2026-12-21', 1000, 5, split(0, 1000, 0)),
      day('2026-11-10', 500, 2, credentialTokens({ notRecorded: 500 })),
      day('2026-10-30', 100, 3, credentialTokens({ notRecorded: 100 })),
    ],
    perModel: [
      { model: 'small', tokens: 100, costUsd: 9, unpricedTokens: 0 },
      { model: 'large', tokens: 10_400, costUsd: 2, unpricedTokens: 0 },
    ],
    topSessions: [
      {
        sessionId: '55555555-0000-4000-8000-000000000000',
        projectSlug: '-p',
        title: null,
        customTitle: null,
        tokens: 10,
        costUsd: 1,
        unpricedTokens: 0,
        partial: null,
        usageRecordsDropped: 0,
      },
    ],
  });

  beforeEach(() => {
    vi.stubGlobal('EventSource', MockEventSource);
    vi.spyOn(Date, 'now').mockReturnValue(NOON);
  });

  function stub(summary: CostSummaryDto) {
    const fetchMock = vi.fn((url: string) => {
      if (url.includes('/cost-analysis'))
        return Promise.resolve(jsonResponse(200, costAnalysis({ credentialKind: 'api_key' })));
      if (url.startsWith('/api/changes')) return Promise.resolve(jsonResponse(200, changes()));
      if (url.includes('/api/cost/top-agents'))
        return Promise.resolve(jsonResponse(200, topAgents()));
      if (url.includes('/api/cost/delegation-savings'))
        return Promise.resolve(jsonResponse(200, aggregateSavings()));
      if (url.startsWith('/api/cost/summary')) return Promise.resolve(jsonResponse(200, summary));
      return Promise.resolve(jsonResponse(500, { error: 'not stubbed' }));
    });
    vi.stubGlobal('fetch', fetchMock);
    return fetchMock;
  }

  async function open(summary = SUMMARY) {
    const fetchMock = stub(summary);
    render(
      <CostView
        token="secret-token"
        sse={createSseClient('secret-token')}
        onAuthRejected={() => undefined}
      />,
    );
    await screen.findByRole('group', { name: 'totals' });
    await waitFor(() => expect(screen.queryAllByText(/^Loading /)).toEqual([]));
    return fetchMock;
  }

  const tile = (testId: string) => screen.getByTestId(testId).textContent ?? '';
  const flip = () => fireEvent.click(screen.getByRole('checkbox', { name: 'Tokens first' }));
  const firstTotal = () =>
    screen.getByRole('group', { name: 'totals' }).querySelector('.kpi-label')?.textContent;
  const bars = () =>
    [
      ...screen
        .getByRole('table', { name: 'cost per day' })
        .querySelectorAll<HTMLElement>('.bar-fill'),
    ].map((bar) => bar.style.width);

  it('labels each tile from its own days and each row from its own split', async () => {
    await open();
    expect(tile('kpi-today')).toContain('API-equivalent');
    expect(tile('kpi-week')).toContain('mixed, not a bill');
    expect(tile('kpi-month')).toContain('mixed, not a bill');
    expect(tile('kpi-projection')).toContain('mixed, not a bill');
    expect(tile('kpi-last-month')).toContain('payment not recorded');
    const table = screen.getByRole('table', { name: 'cost per day' });
    expect(within(table).getByRole('columnheader', { name: 'Basis' })).toBeTruthy();
    expect(within(table).getByRole('cell', { name: 'API bill' })).toBeTruthy();
    expect(within(table).getByRole('cell', { name: 'API-equivalent' })).toBeTruthy();
    expect(within(table).getAllByRole('cell', { name: 'payment not recorded' })).toHaveLength(2);
  });

  it('labels the analysed session by the kind its own analysis serves', async () => {
    await open();
    expect(screen.queryByTestId('session-basis')).toBeNull();
    const table = screen.getByRole('table', { name: 'top sessions by cost' });
    fireEvent.click(within(table).getAllByRole('button', { name: /55555555/ })[0]!);
    expect((await screen.findByTestId('session-basis')).textContent).toContain('API bill');
  });

  it('leads with dollars until asked, then with tokens, and asks the server nothing', async () => {
    const fetchMock = await open();
    const reads = fetchMock.mock.calls.length;
    expect(firstTotal()).toBe('Total cost');
    expect(screen.getByTestId('kpi-today').querySelector('.kpi-value')?.textContent).toBe('$1.00');
    expect(bars()).toEqual(['20%', '100%', '40%', '60%']);

    flip();
    expect(firstTotal()).toBe('Total tokens');
    expect(screen.getByTestId('kpi-today').querySelector('.kpi-value')?.textContent).toBe(
      '9,000 tokens',
    );
    expect(tile('kpi-today')).toContain('$1.00');
    expect(bars()[0]).toBe('100%');
    expect(
      within(screen.getByRole('table', { name: 'cost per model' }))
        .getByRole('columnheader', { name: /Tokens/ })
        .getAttribute('aria-sort'),
    ).toBe('descending');
    expect(fetchMock.mock.calls.length).toBe(reads);
    expect(window.localStorage.getItem(TOKENS_FIRST_KEY)).toBe('true');
  });

  const models = () =>
    within(screen.getByRole('table', { name: 'cost per model' }))
      .getAllByRole('row')
      .slice(1)
      .map((row) => row.querySelector('td, th')?.textContent);

  it('reorders the rows it shows, and leaves them as served when dollars lead', async () => {
    await open();
    expect(models()).toEqual(['small', 'large']);
    flip();
    expect(models()).toEqual(['large', 'small']);
    flip();
    expect(models()).toEqual(['small', 'large']);
  });

  it('turns the order of the led column round, and back', async () => {
    await open();
    flip();
    const header = () =>
      within(screen.getByRole('table', { name: 'cost per model' })).getByRole('columnheader', {
        name: /Tokens/,
      });
    const press = () => fireEvent.click(within(header()).getByRole('button'));
    press();
    expect(header().getAttribute('aria-sort')).toBe('ascending');
    press();
    expect(header().getAttribute('aria-sort')).toBe('descending');
  });

  it('names a day whose token count no bar can express when tokens lead', async () => {
    await open({ ...SUMMARY, perDay: [day('2026-12-22', -5, 1, SUBSCRIPTION)] });
    expect(screen.queryByTestId('perday-undrawable')).toBeNull();
    flip();
    expect(tile('perday-undrawable')).toContain('2026-12-22');
    expect(tile('perday-undrawable')).toContain('the token count could not be expressed');
  });

  it('remembers the choice in this browser', async () => {
    window.localStorage.setItem(TOKENS_FIRST_KEY, 'true');
    await open();
    expect(firstTotal()).toBe('Total tokens');
  });

  it('renders and switches when storage refuses every access', async () => {
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new Error('blocked');
    });
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('blocked');
    });
    await open();
    expect(firstTotal()).toBe('Total cost');
    flip();
    expect(firstTotal()).toBe('Total tokens');
  });
});
