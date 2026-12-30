/**
 * The session detail's "Prompts" panel (LAT-7).
 *
 * What this suite pins:
 *  - a prompt is its number and its time, with the served figures beside it;
 *  - usage without a prompt and prompts that are not listed are rows, and the
 *    total row is the served one;
 *  - a row with no priced token says "unpriced", never $0;
 *  - a session read before prompts were stored says so and shows no count;
 *  - partial, dropped and stale reads are said when present, absent when not;
 *  - errors, a rejected session, a 401, Refresh and the age of the read.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { SessionPromptsPanel } from '../src/views/session/SessionPromptsPanel';
import { originText, promptModelsText } from '../src/views/session/prompts-model';
import type { SessionPromptsDto } from '../src/dto';
import {
  OVERSIZE_PARTIAL,
  jsonResponse,
  promptFigures,
  sessionPrompt,
  sessionPrompts,
} from './fixtures';

const NOW = Date.parse('2026-12-26T10:00:00.000Z');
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
    <SessionPromptsPanel
      token="secret-token"
      sessionId={SESSION}
      nowMs={nowMs}
      onAuthRejected={onAuthRejected}
    />
  );
}

async function renderAnswer(answer: SessionPromptsDto) {
  fetchMock.mockResolvedValue(jsonResponse(200, answer));
  const view = render(panel());
  await screen.findByTestId('session-prompts-summary');
  return view;
}

const text = (id: string): string => screen.getByTestId(id).textContent;

function rows(): string[][] {
  return within(screen.getByRole('table', { name: 'session usage per prompt' }))
    .getAllByRole('row')
    .map((row) => [...row.querySelectorAll('th, td')].map((c) => c.textContent));
}

const coverage = (overrides: Partial<SessionPromptsDto['coverage']>) => ({
  ...sessionPrompts().coverage,
  ...overrides,
});

const TOTAL = promptFigures({
  tokens: 5000,
  costUsd: 9,
  messages: 6,
  agents: 2,
  models: [{ model: 'model-a', tokens: 5000, unpricedTokens: 0 }],
});

describe('reading the prompts', () => {
  it('asks for the session it was given, with the token', async () => {
    fetchMock.mockResolvedValue(jsonResponse(200, sessionPrompts()));
    render(panel());
    expect(screen.getByText('Loading prompts…')).toBeTruthy();
    await screen.findByTestId('session-prompts-summary');
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe(`/api/sessions/${SESSION}/prompts`);
    expect(JSON.stringify(init.headers)).toContain('secret-token');
  });

  it('prints every part of the session as a row, and the served total', async () => {
    await renderAnswer(
      sessionPrompts({
        total: TOTAL,
        notListed: promptFigures({ tokens: 700, costUsd: 2, messages: 2, agents: 1 }),
        notRecorded: promptFigures({ tokens: 300, costUsd: 0.25, messages: 1, agents: 1 }),
        prompts: [
          sessionPrompt({ number: 4, origin: 'task-notification' }),
          sessionPrompt({ number: 3, submittedAt: '2026-12-26T08:00:00.000Z', origin: null }),
        ],
        coverage: coverage({ prompts: 4 }),
      }),
    );
    const table = rows();
    expect(table[0]).toEqual([
      'Prompt',
      'Submitted',
      'From',
      'Tokens',
      'Cost',
      'Unpriced',
      'Model calls',
      'Agents',
      'Models',
    ]);
    expect(table[1]!.filter((_, column) => column !== 1)).toEqual([
      '4',
      'a finished background task',
      '1,000',
      '$0.50',
      '0',
      '1',
      '1',
      'model-a 1,000',
    ]);
    expect(table[2]!.slice(0, 1)).toEqual(['3']);
    expect(table[2]![2]).toBe('not said');
    expect(table.slice(3)).toEqual([
      ['2 older prompts, not listed', '700', '$2.00', '0', '2', '1', '-'],
      ['no prompt recorded', '300', '$0.25', '0', '1', '1', '-'],
      ['Whole session', '5,000', '$9.00', '0', '6', '2', 'model-a 5,000'],
    ]);
    expect(text('session-prompts-summary')).toContain('4 prompts, 5,000 tokens, $9.00.');
    expect(text('session-prompts')).toContain('Only the newest 2 of 4 are listed.');
    expect(text('session-basis')).toContain('API-equivalent');
  });

  it('draws only the rows there are', async () => {
    await renderAnswer(sessionPrompts({ total: TOTAL, prompts: [sessionPrompt()] }));
    expect(rows().map((row) => row[0])).toEqual(['Prompt', '1', 'Whole session']);
    expect(text('session-prompts')).not.toContain('are listed.');
    expect(text('session-prompts-summary')).toContain('1 prompt, ');
  });

  it('draws no table for a session with nothing in it', async () => {
    await renderAnswer(sessionPrompts());
    expect(text('session-prompts-summary')).toContain('0 prompts, no usage recorded.');
    expect(screen.queryByRole('table')).toBeNull();
    expect(screen.queryByTestId('session-prompts-not-recorded')).toBeNull();
  });

  it('says that prompts were not recorded instead of counting none', async () => {
    await renderAnswer(
      sessionPrompts({ total: TOTAL, notRecorded: TOTAL, coverage: coverage({ recorded: false }) }),
    );
    expect(text('session-prompts-summary')).toContain('Prompts not recorded, 5,000 tokens');
    expect(text('session-prompts-summary')).not.toContain('0 prompts');
    expect(text('session-prompts-not-recorded')).toContain('did not record prompts');
    expect(rows().map((row) => row[0])).toEqual(['Prompt', 'no prompt recorded', 'Whole session']);
  });
});

describe('what the figures leave out', () => {
  it('says unpriced in place of dollars and names the model', async () => {
    const unpriced = {
      tokens: 300,
      costUsd: 0,
      unpricedTokens: 300,
      models: [{ model: 'model-new', tokens: 300, unpricedTokens: 300 }],
    };
    await renderAnswer(
      sessionPrompts({ total: promptFigures(unpriced), prompts: [sessionPrompt(unpriced)] }),
    );
    expect(rows()[1]!.slice(3, 6)).toEqual(['300', 'unpriced', '~ 300']);
    expect(text('session-prompts-summary')).toContain('300 tokens, unpriced.');
    expect(text('session-prompts')).not.toContain('$0');
    expect(text('unpriced-models-banner')).toContain('model-new (~300 tokens)');
  });

  it('says a partial read, dropped usage and a failed latest read', async () => {
    const view = await renderAnswer(
      sessionPrompts({
        coverage: coverage({
          partial: OVERSIZE_PARTIAL,
          usageRecordsDropped: 2,
          latestIngestFailed: true,
        }),
      }),
    );
    expect(text('session-prompts-honesty')).toMatch(
      /totals are a lower bound.* · 2 usage records could not be deduplicated/,
    );
    expect(text('session-prompts-stale')).toContain('from an earlier read');
    view.unmount();
    await renderAnswer(sessionPrompts({ coverage: coverage({ usageRecordsDropped: 1 }) }));
    expect(text('session-prompts-honesty')).toBe(
      '1 usage record could not be deduplicated and was excluded',
    );
    expect(screen.queryByTestId('session-prompts-stale')).toBeNull();
  });

  it('keeps quiet when there is nothing to disclose', async () => {
    await renderAnswer(sessionPrompts({ total: TOTAL, prompts: [sessionPrompt()] }));
    expect(screen.queryByTestId('session-prompts-honesty')).toBeNull();
    expect(screen.queryByTestId('unpriced-models-banner')).toBeNull();
  });
});

describe('the words of a row', () => {
  it('names three models and sums the others', () => {
    const models = ['a', '', 'c', 'd', 'e'].map((model, index) => ({
      model,
      tokens: 50 - index * 10,
      unpricedTokens: 0,
    }));
    expect(promptModelsText(models)).toBe('a 50, blank model name ("") 40, c 30, 2 more 30');
  });

  it('prints an origin it does not know as it came', () => {
    expect(originText('human')).toBe('a person');
    expect(originText('constructor')).toBe('constructor');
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
      .mockResolvedValueOnce(jsonResponse(200, sessionPrompts()));
    render(panel());
    await screen.findByText(/Could not load prompts: Internal server error\./);
    fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
    await screen.findByTestId('session-prompts-summary');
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
  it('ages the read on screen and reads again on Refresh', async () => {
    const view = await renderAnswer(sessionPrompts());
    expect(text('session-prompts-provenance')).toContain('Prompts read just now.');
    view.rerender(panel(NOW + 5 * 60_000));
    expect(text('session-prompts-provenance')).toContain('remembered, not observed');
    expect(screen.getByTestId('session-prompts-provenance').getAttribute('class')).toBe(
      'truncation-banner',
    );
    fireEvent.click(screen.getByRole('button', { name: 'Refresh prompts' }));
    await vi.waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(2));
  });
});
