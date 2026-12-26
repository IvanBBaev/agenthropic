/**
 * The session detail's "Models" panel (SES-2).
 *
 * What this suite pins:
 *  - each figure is the one the server sent, the total row included, even when
 *    the rows do not add up to it;
 *  - rows keep the served order, and one model gets no total row to repeat it;
 *  - unpriced, partial and dropped usage are said when present, absent when not;
 *  - a rejected session is named like the tree names it, an error is
 *    retryable, a 401 goes to the auth handler;
 *  - the read is made once, aged on screen, and repeated on Refresh.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { SessionModelsPanel } from '../src/views/session/SessionModelsPanel';
import type { SessionDetailDto } from '../src/dto';
import { OVERSIZE_PARTIAL, jsonResponse, sessionDetail } from './fixtures';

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
    <SessionModelsPanel
      token="secret-token"
      sessionId={SESSION}
      nowMs={nowMs}
      onAuthRejected={onAuthRejected}
    />
  );
}

async function renderDetail(detail: SessionDetailDto) {
  fetchMock.mockResolvedValue(jsonResponse(200, detail));
  const view = render(panel());
  await screen.findByTestId('session-models-summary');
  return view;
}

const text = (id: string): string => screen.getByTestId(id).textContent;

function rows(): string[][] {
  return within(screen.getByRole('table', { name: 'session cost per model' }))
    .getAllByRole('row')
    .map((row) => [...row.querySelectorAll('th, td')].map((c) => c.textContent));
}

describe('reading the breakdown', () => {
  it('asks for the session it was given, with the token', async () => {
    await renderDetail(sessionDetail());
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe(`/api/sessions/${SESSION}`);
    expect(JSON.stringify(init.headers)).toContain('secret-token');
  });

  it('prints the served rows in the served order and the served totals, never a sum', async () => {
    // The totals disagree with the rows on purpose: only the served ones show.
    await renderDetail(
      sessionDetail({
        totalTokens: 5000,
        totalCostUsd: 9,
        unpricedTokens: 7,
        models: [
          { model: 'model-b', tokens: 100, costUsd: 0.25, unpricedTokens: 0 },
          { model: 'model-a', tokens: 900, costUsd: 3, unpricedTokens: 0 },
        ],
      }),
    );
    expect(rows()).toEqual([
      ['Model', 'Tokens', 'Cost', 'Unpriced'],
      ['model-b', '100', '$0.25', '0'],
      ['model-a', '900', '$3.00', '0'],
      ['All models', '5,000', '$9.00', '~ 7'],
    ]);
    expect(text('session-models-summary')).toContain('2 models, 5,000 tokens, $9.00.');
  });

  it('draws no total row for one model, and marks a blank name', async () => {
    await renderDetail(
      sessionDetail({ models: [{ model: '', tokens: 100, costUsd: 1, unpricedTokens: 0 }] }),
    );
    expect(rows()).toEqual([
      ['Model', 'Tokens', 'Cost', 'Unpriced'],
      ['blank model name ("")', '100', '$1.00', '0'],
    ]);
    expect(text('session-models-summary')).toContain('1 model, ');
  });

  it('says that no usage was recorded instead of drawing an empty table', async () => {
    await renderDetail(sessionDetail({ models: [] }));
    expect(text('session-models-summary')).toContain(
      'No model usage recorded for this session in the transcripts ingested so far.',
    );
    expect(screen.queryByRole('table')).toBeNull();
  });
});

describe('what the figures leave out', () => {
  it('names the models with no price row', async () => {
    await renderDetail(
      sessionDetail({
        models: [
          { model: 'model-a', tokens: 900, costUsd: 3, unpricedTokens: 0 },
          { model: 'model-new', tokens: 300, costUsd: 0, unpricedTokens: 300 },
        ],
      }),
    );
    expect(text('unpriced-models-banner')).toContain('model-new (~300 tokens)');
    expect(rows()[2]).toEqual(['model-new', '300', '$0.00', '~ 300']);
  });

  it('says a partial read and dropped usage, together or alone', async () => {
    const view = await renderDetail(
      sessionDetail({ partial: OVERSIZE_PARTIAL, usageRecordsDropped: 2 }),
    );
    expect(text('session-models-honesty')).toMatch(
      /totals are a lower bound.* · 2 usage records could not be deduplicated/,
    );
    view.unmount();
    await renderDetail(sessionDetail({ usageRecordsDropped: 1 }));
    expect(text('session-models-honesty')).toBe(
      '1 usage record could not be deduplicated and was excluded',
    );
  });

  it('keeps quiet when there is nothing to disclose', async () => {
    await renderDetail(sessionDetail());
    expect(screen.queryByTestId('session-models-honesty')).toBeNull();
    expect(screen.queryByTestId('unpriced-models-banner')).toBeNull();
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
      .mockResolvedValueOnce(jsonResponse(200, sessionDetail()));
    render(panel());
    await screen.findByText(/Could not load models: Internal server error\./);
    fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
    await screen.findByRole('table', { name: 'session cost per model' });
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
    const view = await renderDetail(sessionDetail());
    expect(text('session-models-provenance')).toContain('Models read just now.');
    view.rerender(panel(NOW + 5 * 60_000));
    expect(text('session-models-provenance')).toContain('remembered, not observed');
    expect(screen.getByTestId('session-models-provenance').getAttribute('class')).toBe(
      'truncation-banner',
    );
    fireEvent.click(screen.getByRole('button', { name: 'Refresh models' }));
    await vi.waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(2));
  });
});
