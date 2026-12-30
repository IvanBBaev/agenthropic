// @vitest-environment jsdom
/** DIM-5, DIM-6: the usage by one label panel of the cost page. */
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { UsageByDimensionDto, UsageDimension } from '../src/dto';
import { MoneyContext } from '../src/views/cost/money';
import { WHOLE_CORPUS, type CostScopeChoice } from '../src/views/cost/scope';
import { UsageByDimensionPanel } from '../src/views/cost/UsageByDimensionPanel';
import {
  dimensionFigures,
  filledUsageByDimension,
  jsonResponse,
  usageByDimension,
} from './fixtures';

const fetchMock = vi.fn();
const onAuthRejected = vi.fn();

beforeEach(() => {
  fetchMock.mockReset();
  onAuthRejected.mockReset();
  vi.stubGlobal('fetch', fetchMock);
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

function panel(choice: CostScopeChoice = WHOLE_CORPUS, reload = 0) {
  return (
    <UsageByDimensionPanel
      token="secret-token"
      onAuthRejected={onAuthRejected}
      replayEpoch={0}
      reload={reload}
      choice={choice}
    />
  );
}

async function renderReport(report: UsageByDimensionDto): Promise<void> {
  fetchMock.mockResolvedValue(jsonResponse(200, report));
  render(panel());
  await screen.findByTestId('dimension-scope');
}

function rows(name = 'usage by skill'): (string | null)[][] {
  const [, ...body] = within(screen.getByRole('table', { name })).getAllByRole('row');
  return body.map((row) =>
    within(row)
      .getAllByRole('cell')
      .map((cell) => cell.textContent),
  );
}

const tiles = () => screen.getByRole('group', { name: 'usage by skill totals' }).textContent;
const text = (testId: string) => screen.getByTestId(testId).textContent;
const choose = (dimension: UsageDimension) =>
  fireEvent.change(screen.getByLabelText('Split usage by'), { target: { value: dimension } });
const urls = () => fetchMock.mock.calls.map(([url]) => String(url));

describe('UsageByDimensionPanel', () => {
  it('lists each skill and the usage without one, with what the dollars are', async () => {
    await renderReport(filledUsageByDimension());
    expect(urls()).toEqual(['/api/cost/by-dimension?dimension=skill']);
    expect(rows()).toEqual([
      [
        'gadget-kit:sort',
        '1,000',
        '25.0%',
        '$0.50',
        'API bill',
        '0',
        '2',
        '1',
        '1',
        '2026-12-28',
        'model-large 1,000',
      ],
      [
        'not recorded',
        '3,000',
        '75.0%',
        '$1.50',
        'API-equivalent',
        '0',
        '7',
        '2',
        '3',
        '2026-12-29',
        'model-large 2,500, model-small 500',
      ],
    ]);
    expect(tiles()).toContain('$2.00from 2026-12-24 UTC · 4,000 tokensmixed, not a bill');
    expect(tiles()).toContain('1,00025.0% of all tokens, 1 skill');
    expect(screen.queryByTestId('dimension-capped')).toBeNull();
  });

  it('leads its total with tokens when the page does', async () => {
    fetchMock.mockResolvedValue(jsonResponse(200, filledUsageByDimension()));
    render(<MoneyContext value={{ tokensFirst: true, summary: null }}>{panel()}</MoneyContext>);
    await screen.findByTestId('dimension-scope');
    expect(tiles()).toContain('4,000 tokensfrom 2026-12-24 UTC · $2.00');
  });

  it('says that runs and their duration are not recorded, and prints neither', async () => {
    await renderReport(filledUsageByDimension());
    expect(text('dimension-runs')).toBe(
      'How many times a skill ran, and for how long, is not recorded.',
    );
    expect(
      screen.getAllByRole('columnheader').some((head) => /run|duration/i.test(head.textContent)),
    ).toBe(false);
  });

  it('says which days it read when the page chose none', async () => {
    await renderReport(filledUsageByDimension());
    expect(text('dimension-scope')).toBe(
      'Scope: from 2026-12-24 UTC. No days are chosen on this page, so this panel reads the most recent ones; choose days above to read a longer period.',
    );
  });

  it('says so when the period has no usage', async () => {
    fetchMock.mockResolvedValue(jsonResponse(200, usageByDimension()));
    render(panel());
    expect(screen.getByText('Loading usage by skill…')).toBeTruthy();
    expect(await screen.findByText('No usage in this scope.')).toBeTruthy();
    expect(screen.queryByRole('table')).toBeNull();
  });

  it('never prints tokens without a price as $0, and keeps an empty line empty', async () => {
    const unpriced = {
      ...filledUsageByDimension().total,
      costUsd: 0,
      unpricedTokens: 4000,
    };
    await renderReport(
      filledUsageByDimension({
        total: unpriced,
        notRecorded: dimensionFigures(),
        values: [{ value: 'gadget-kit:sort', ...unpriced }],
      }),
    );
    expect(tiles()).toContain('4,000 tokens have no price');
    expect(rows().map((row) => [row[0], row[3], row[5], row[9]])).toEqual([
      ['gadget-kit:sort', 'unpriced', '~ 4,000', '2026-12-29'],
      ['not recorded', '$0.00', '0', '-'],
    ]);
  });

  it('accounts for the skills it does not list', async () => {
    const [skill] = filledUsageByDimension().values;
    await renderReport(
      filledUsageByDimension({ values: [{ ...skill!, tokens: 600 }], valueCount: 3 }),
    );
    expect(text('dimension-capped')).toBe(
      '2 more skills with fewer tokens not listed (400 tokens).',
    );
  });

  it('asks for the chosen scope and captions the one the answer echoes', async () => {
    const undatedExcluded = { tokens: 700, costUsd: 0, unpricedTokens: 700 };
    const scope = { from: '2026-12-01', to: '2026-12-02', project: 'kiko', undatedExcluded };
    fetchMock.mockResolvedValueOnce(jsonResponse(200, filledUsageByDimension()));
    const view = render(panel());
    await screen.findByTestId('dimension-scope');

    fetchMock.mockResolvedValueOnce(jsonResponse(200, filledUsageByDimension({ scope })));
    const choice: CostScopeChoice = {
      period: 'custom',
      customFrom: '2026-12-01',
      customTo: '2026-12-02',
      project: 'kiko',
    };
    view.rerender(panel(choice));
    // The answer to the old choice is not left standing under the new one.
    expect(screen.queryByTestId('dimension-scope')).toBeNull();
    await screen.findByTestId('dimension-scope');
    expect(text('dimension-scope')).toBe(
      'Scope: 2026-12-01 to 2026-12-02 UTC · kiko. 700 tokens carry no timestamp and are left out of every period.',
    );
    expect(urls()[1]).toBe(
      '/api/cost/by-dimension?dimension=skill&from=2026-12-01&to=2026-12-02&project=kiko',
    );

    // Refresh keeps the figures on screen until the new ones arrive.
    fetchMock.mockResolvedValueOnce(
      jsonResponse(200, filledUsageByDimension({ scope: { ...scope, project: null } })),
    );
    view.rerender(panel(choice, 1));
    expect(screen.getByTestId('dimension-scope')).toBeTruthy();
    await screen.findByText(/^Scope: 2026-12-01 to 2026-12-02 UTC\./);
  });

  it('keeps a failure to itself and offers a retry', async () => {
    fetchMock.mockResolvedValueOnce(jsonResponse(500, { error: 'Internal server error.' }));
    render(panel());
    await screen.findByText(/Could not load usage by skill: Internal server error\./);
    fetchMock.mockResolvedValueOnce(jsonResponse(200, filledUsageByDimension()));
    fireEvent.click(screen.getByRole('button', { name: 'Retry usage by skill' }));
    await screen.findByRole('table', { name: 'usage by skill' });
    expect(onAuthRejected).not.toHaveBeenCalled();
  });

  it.each([
    ['agent_type', 'agent type', 'Agent type', 'an', 'The main agent of a session has no type'],
    ['request_source', 'request source', 'Request source', 'a', '"sdk" is the main conversation'],
    ['effort', 'effort level', 'Effort level', 'an', 'not the one asked for when an agent was'],
    ['mcp_server', 'MCP server', 'MCP server', 'an', "not of the tool's answer alone"],
    ['mcp_tool', 'MCP tool', 'MCP tool', 'an', 'as "server/tool", because two servers'],
  ] as const)('splits the usage by %s on request', async (dimension, noun, head, article, rule) => {
    await renderReport(filledUsageByDimension());
    const [row] = filledUsageByDimension().values;
    const values = [{ ...row!, value: 'some-name', tokens: 600 }];
    fetchMock.mockResolvedValue(
      jsonResponse(200, filledUsageByDimension({ dimension, values, valueCount: 3 })),
    );
    choose(dimension);
    // The skills are gone at once: nothing stands under a name it was not read for.
    expect(screen.queryByRole('table')).toBeNull();
    expect(screen.getByText(`Loading usage by ${noun}…`)).toBeTruthy();
    await screen.findByRole('table', { name: `usage by ${noun}` });

    expect(urls()).toEqual([
      '/api/cost/by-dimension?dimension=skill',
      `/api/cost/by-dimension?dimension=${dimension}`,
    ]);
    expect(screen.getByRole('heading', { name: `Usage by ${noun}` })).toBeTruthy();
    expect(screen.getByRole('columnheader', { name: head })).toBeTruthy();
    expect(rows(`usage by ${noun}`).map(([name]) => name)).toEqual(['some-name', 'not recorded']);
    expect(screen.getByRole('group', { name: `usage by ${noun} totals` }).textContent).toContain(
      `Tokens with ${article} ${noun} recorded1,00025.0% of all tokens, 3 ${noun}s`,
    );
    expect(text('dimension-capped')).toContain(`2 more ${noun}s with fewer tokens`);
    expect(text('dimension-explained')).toContain(rule);
    expect(text('dimension-explained')).toContain('The rows add up to all usage in the scope.');
    // Only a skill has runs to speak of.
    expect(screen.queryByTestId('dimension-runs')).toBeNull();
  });

  it('says that the server of an MCP tool was not recorded', async () => {
    await renderReport(filledUsageByDimension());
    const [row] = filledUsageByDimension().values;
    const named = (value: string) => ({ ...row!, value });
    fetchMock.mockResolvedValue(
      jsonResponse(
        200,
        filledUsageByDimension({
          dimension: 'mcp_tool',
          values: [named('garden/water'), named('/water')],
        }),
      ),
    );
    choose('mcp_tool');
    await screen.findByRole('table', { name: 'usage by MCP tool' });
    expect(rows('usage by MCP tool').map(([name]) => name)).toEqual([
      'garden/water',
      'water (server not recorded)',
      'not recorded',
    ]);
  });

  it('names the largest models of a row and adds up the others', async () => {
    const models = [40, 30, 20, 7, 3].map((tokens, index) => ({
      model: `model-${index}`,
      tokens,
      messages: 1,
    }));
    await renderReport(
      filledUsageByDimension({ values: [], notRecorded: dimensionFigures({ models }) }),
    );
    expect(rows()[0]?.at(-1)).toBe('model-0 40, model-1 30, model-2 20, 2 more 10');
  });

  it('drops the answer for a dimension the reader left', async () => {
    let late!: (response: Response) => void;
    fetchMock.mockReturnValueOnce(new Promise<Response>((resolve) => (late = resolve)));
    render(panel());
    fetchMock.mockResolvedValueOnce(
      jsonResponse(200, filledUsageByDimension({ dimension: 'effort' })),
    );
    choose('effort');
    await screen.findByRole('table', { name: 'usage by effort level' });
    late(jsonResponse(200, filledUsageByDimension()));
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(screen.queryByRole('table', { name: 'usage by skill' })).toBeNull();
    expect(screen.getByRole('table', { name: 'usage by effort level' })).toBeTruthy();
  });

  it('hands a rejected token to the shell', async () => {
    fetchMock.mockResolvedValue(jsonResponse(401, { error: 'Unauthorized.' }));
    render(panel());
    await vi.waitFor(() => expect(onAuthRejected).toHaveBeenCalledTimes(1));
  });

  it('drops the answer to a read it gave up on', async () => {
    let answer!: (response: Response) => void;
    fetchMock.mockReturnValue(new Promise<Response>((resolve) => (answer = resolve)));
    render(panel()).unmount();
    answer(jsonResponse(401, { error: 'Unauthorized.' }));
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(onAuthRejected).not.toHaveBeenCalled();
  });
});
