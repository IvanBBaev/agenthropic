import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { CostView } from '../src/views/CostView';
import { createSseClient } from '../src/sse';
import { jsonResponse } from './fixtures';
import { MockEventSource } from './mock-event-source';

/**
 * CST-4 changed labels and the order of presentation, and no figure. `BEFORE`
 * is what the page printed from the recorded P0 corpus on the commit before it:
 * every tile and every table row, with the hover title that carries the
 * unrounded amount. One line changed since: DIM-1 names a session by the title
 * the person set, and the corpus has one. The usage by skill came later, with
 * its own lines.
 */
const BEFORE: readonly string[] = [
  'Today (local time) | $0.20 | since 00:00 · 201.7k tokens',
  'Last 7 days (local time) | $0.20 | since Fri 27 Mar 2026 00:00 · 201.7k tokens',
  'Saved by delegation | ~ $0.00 | all time, estimated - savings are counted by UTC day, not by local day',
  'Total cost | $0.20 | all time',
  'Total tokens | 201.7k | all time',
  'Unpriced tokens | 0',
  'Today (UTC) | $0.0017 | 2026-04-02 · 1,675 tokens',
  'Last 7 days (UTC) | $0.0017 | 2026-03-27 → 2026-04-02 · 1,675 tokens',
  'This month (UTC) | $0.0017 | 2026-04-01 → 2026-04-02 · 1,675 tokens',
  'Straight-line projection (UTC) | $0.03 | 2026-04 · month to date over 1.5 of 30 days - a straight line, not a forecast',
  'Last month (UTC) | $0.00 | 2026-03-01 → 2026-03-31 · 0 tokens',
  'Saved by delegating | ~ $0.00 | estimated over 12 sessions',
  'Subagent spend, actual | $0.0059 | measured',
  'Same work, no delegation | ~ $0.0059 | estimated, subagents only, on synthetic-model-a',
  "Tokens on the parent's model | 2,364 | by 5 subagents",
  'What they cost | $0.0024 | at the price of their date',
  'Share of subagent tokens | 1.3% | of 187.0k subagent tokens',
  'All usage in this scope | $0.20 | from 2026-01-01 UTC · 201.7k tokens',
  'Tokens with a skill recorded | 950 | 0.5% of all tokens, 1 skill',
  'delegation leakage by model: synthetic-model-a | 5 | 2,364 | 1.3% | <$0.01 | 0',
  'delegation leakage by agent type: general-purpose | 2 | 1,287 | 0.7% | <$0.01 | 0',
  'delegation leakage by agent type: depth1-agent | 1 | 760 | 0.4% | <$0.01 | 0',
  'delegation leakage by agent type: Explore | 1 | 292 | 0.2% | <$0.01 | 0',
  'delegation leakage by agent type: grandchild-agent | 1 | 25 | under 0.1% | <$0.01 | 0',
  'usage by skill: gadget-kit:sort | 950 | 0.5% | <$0.01 | 0 | 1 | 1 | 1 | 2026-01-22 | synthetic-model-a 950',
  'usage by skill: not recorded | 200.7k | 99.5% | $0.20 | 0 | 30 | 12 | 24 | 2026-04-02 | synthetic-model-a 119.7k, synthetic-model-b 81.0k',
  'cost per model: synthetic-model-a | 120.7k | $0.12 | 0 | 507 | 1,209 | 750 | 118.2k | 98.9%',
  'cost per model: synthetic-model-b | 81.0k | $0.08 | 0 | 761 | 523 | 16.7k | 63.1k | 78.3%',
  'cost per project: -Users-synthetic-p0-project | 12 | 201.7k | $0.20 | 0 | 1,268 | 1,732 | 17.4k | 181.3k | 90.6% | Show only this',
  'cost per branch: -Users-synthetic-p0-project | no branch recorded | 12 | 201.7k | $0.20 | 0',
  'cost per day: 2026-04-02 | 1,675 | <$0.01 [$0.0017] | 0 | 60 | 115 | 200 | 1,300 | 83.3% | ',
  'cost per day: 2026-01-22 | 7,656 | <$0.01 [$0.0077] | 0 | 202 | 254 | 400 | 6,800 | 91.9% | ',
  'cost per day: 2026-01-21 | 1,798 | <$0.01 [$0.0018] | 0 | 64 | 114 | 260 | 1,360 | 80.8% | ',
  'cost per day: 2026-01-20 | 1,815 | <$0.01 [$0.0018] | 0 | 67 | 128 | 220 | 1,400 | 83.0% | ',
  'cost per day: 2026-01-19 | 177.3k | $0.18 | 0 | 665 | 659 | 15.0k | 161.0k | 91.1% | ',
  'cost per day: 2026-01-18 | 1,887 | <$0.01 [$0.0019] | 0 | 79 | 158 | 750 | 900 | 52.1% | ',
  'cost per day: 2026-01-17 | 3,183 | <$0.01 [$0.0032] | 0 | 19 | 64 | 0 | 3,100 | 99.4% | ',
  'cost per day: 2026-01-16 | 4,686 | <$0.01 [$0.0047] | 0 | 55 | 131 | 300 | 4,200 | 92.2% | ',
  'cost per day: 2026-01-15 | 1,666 | <$0.01 [$0.0017] | 0 | 57 | 109 | 300 | 1,200 | 77.1% | ',
  'top agents by token burn: 1 | subagent facade07 | synthetic-model-a, synthetic-model-b | 55555555… | 177.3k | $0.18 | 0',
  'top agents by token burn: 2 | subagent c0ffee42 | synthetic-model-a | 33333333… | 3,183 | <$0.01 [$0.0032] | 0',
  'top agents by token burn: 3 | main 22222222… | synthetic-model-a | 22222222… | 2,484 | <$0.01 [$0.0025] | 0',
  'top agents by token burn: 4 | main c0c0a000… | synthetic-model-a | c0c0a000… | 2,175 | <$0.01 [$0.0022] | 0',
  'top agents by token burn: 5 | main c0c0b000… | synthetic-model-a | c0c0b000… | 2,175 | <$0.01 [$0.0022] | 0',
  'top agents by token burn: 6 | main d2d2d2d2… | synthetic-model-a | d2d2d2d2… | 1,900 | <$0.01 [$0.0019] | 0',
  'top agents by token burn: 7 | main a9c0de00… | synthetic-model-a | a9c0de00… | 1,544 | <$0.01 [$0.0015] | 0',
  'top agents by token burn: 8 | main 11111111… | synthetic-model-a | 11111111… | 1,329 | <$0.01 [$0.0013] | 0',
  'top agents by token burn: 9 | main c7a5bed0… | synthetic-model-a | c7a5bed0… | 1,202 | <$0.01 [$0.0012] | 0',
  'top agents by token burn: 10 | general-purpose deadbe01 | synthetic-model-b | 22222222… | 1,101 | <$0.01 [$0.0011] | 0',
  'top sessions by cost: 55555555… Open | -Users-synthetic-p0-project | 177.3k | $0.18 | 0',
  'top sessions by cost: 22222222… Open | -Users-synthetic-p0-project | 4,686 | <$0.01 [$0.0047] | 0',
  'top sessions by cost: 33333333… Open | -Users-synthetic-p0-project | 3,183 | <$0.01 [$0.0032] | 0',
  'top sessions by cost: Gadget sorting, second try d2d2d2d2… Open | -Users-synthetic-p0-project | 2,850 | <$0.01 [$0.0029] | 0',
  'top sessions by cost: c0c0a000… Open | -Users-synthetic-p0-project | 2,403 | <$0.01 [$0.0024] | 0',
];

function recorded(name: string): unknown {
  return JSON.parse(readFileSync(join(import.meta.dirname, 'recorded', `${name}.json`), 'utf8'));
}

/** The days of the payload are January 2026 and 2026-04-02: "today" is the last one. */
const NOON = Date.UTC(2026, 3, 2, 12);

const ROUTES: readonly (readonly [string, string])[] = [
  ['/api/cost/summary', 'p0-cost-summary'],
  ['/api/cost/delegation-savings', 'p0-delegation-savings'],
  ['/api/cost/delegation-leakage', 'p0-delegation-leakage'],
  ['/api/cost/by-dimension', 'p0-by-dimension'],
  ['/api/cost/top-agents', 'p0-top-agents'],
  ['/api/changes', 'p0-changes'],
];

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'], now: NOON });
  vi.stubGlobal('EventSource', MockEventSource);
  vi.stubGlobal(
    'fetch',
    vi.fn((url: string) => {
      const route = ROUTES.find(([path]) => url.includes(path));
      return Promise.resolve(
        route === undefined
          ? jsonResponse(500, { error: 'not recorded' })
          : jsonResponse(200, recorded(route[1])),
      );
    }),
  );
});

afterEach(() => {
  cleanup();
  window.localStorage.clear();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

async function renderPage(): Promise<HTMLElement> {
  render(
    <CostView
      token="secret-token"
      sse={createSseClient('secret-token')}
      onAuthRejected={() => undefined}
    />,
  );
  const page = await screen.findByRole('region', { name: 'cost summary' });
  await waitFor(() => expect(within(page).queryAllByText(/^Loading /)).toEqual([]));
  return page;
}

/** The text of a node with its hover title, which carries the unrounded amount. */
function shown(node: Element): string {
  const title = node.getAttribute('title');
  const text = node.textContent ?? '';
  return title === null ? text : `${text} [${title}]`;
}

/** One line per tile and per table row, in reading order, without the labels CST-4 added. */
function figures(page: HTMLElement): readonly string[] {
  const copy = page.cloneNode(true) as HTMLElement;
  for (const added of copy.querySelectorAll('.money-basis')) added.remove();
  const tiles = [...copy.querySelectorAll('.kpi')].map((tile) =>
    [...tile.children].map(shown).join(' | '),
  );
  const rows = [...copy.querySelectorAll('tbody tr')].map((row) => {
    const table = row.closest('table')?.getAttribute('aria-label') ?? '';
    return `${table}: ${[...row.querySelectorAll('td')].map(shown).join(' | ')}`;
  });
  return [...tiles, ...rows];
}

/** The amounts and counts in a line, in an order that does not depend on the lead. */
function amounts(line: string): string {
  return (line.match(/[$\d][\d.,]*[kM%]?/g) ?? []).sort().join(' ');
}

describe('the figures of the cost page', () => {
  it('are what they were before the labels', async () => {
    expect(figures(await renderPage())).toEqual(BEFORE);
  });

  it('are the same numbers with tokens first', async () => {
    const page = await renderPage();
    fireEvent.click(screen.getByRole('checkbox', { name: 'Tokens first' }));
    const now = figures(page);
    expect(now).not.toEqual(BEFORE);
    expect(now.map(amounts).sort()).toEqual(BEFORE.map(amounts).sort());
    fireEvent.click(screen.getByRole('checkbox', { name: 'Tokens first' }));
    expect(figures(page)).toEqual(BEFORE);
  });
});
