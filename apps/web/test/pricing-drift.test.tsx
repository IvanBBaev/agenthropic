/**
 * CST-2 - the pricing drift panel: what it says for each verdict, that it
 * prints the served dollars unchanged, and that its failures stay its own.
 */
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { CostReconciliationDto } from '../src/dto';
import { PricingDriftPanel } from '../src/views/cost/PricingDriftPanel';
import {
  bandText,
  boundaryNote,
  headline,
  reasonText,
  skippedText,
  verdictText,
} from '../src/views/cost/pricing-drift-model';
import { costReconciliation, driftSession, jsonResponse } from './fixtures';

const fetchMock = vi.fn<typeof fetch>();

beforeEach(() => {
  fetchMock.mockReset();
  vi.stubGlobal('fetch', fetchMock);
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const [driftModel] = driftSession().models;

function panel(onAuthRejected = vi.fn(), reload = 0) {
  return (
    <PricingDriftPanel
      token="t0ken"
      onAuthRejected={onAuthRejected}
      replayEpoch={0}
      reload={reload}
    />
  );
}

async function renderReport(overrides: Partial<CostReconciliationDto>) {
  fetchMock.mockImplementation(() =>
    Promise.resolve(jsonResponse(200, costReconciliation(overrides))),
  );
  render(panel());
  await waitFor(() => expect(screen.queryByText('Loading pricing drift…')).toBeNull());
}

function rowsOf(name: string): string[][] {
  const table = screen.getByRole('table', { name, hidden: true });
  return within(table)
    .getAllByRole('row', { hidden: true })
    .slice(1)
    .map((row) => Array.from(row.querySelectorAll('td'), (cell) => cell.textContent));
}

describe('PricingDriftPanel', () => {
  it('says its scope and that it is advisory, before and after it answers', async () => {
    fetchMock.mockResolvedValue(jsonResponse(200, costReconciliation()));
    render(panel());
    expect(screen.getByText('Loading pricing drift…')).toBeTruthy();
    expect(
      await screen.findByText(/No session carries Claude Code's own cost record/),
    ).toBeTruthy();
    expect(screen.getByText(/^Advisory\..*all projects and all time/)).toBeTruthy();
    expect(screen.queryByTestId('drift-headline')).toBeNull();
    expect(fetchMock.mock.calls[0]![0]).toBe('/api/cost/reconciliation');
  });

  it('shows malformed records even when no session has a usable one', async () => {
    await renderReport({ malformedRecords: 1 });
    expect(screen.getByTestId('drift-malformed').textContent).toBe(
      '1 malformed cost record ignored while reading the transcripts.',
    );
  });

  it('raises a banner for drift and prints the served figures, session and model', async () => {
    await renderReport({
      sessionsWithCostState: 4,
      sessionsReconciled: 3,
      skipped: { noValidRecord: 1, noSpan: 0, unreadable: 0 },
      verdicts: { drift: 1, unpriced: 0, unverifiable: 0, inBand: 2 },
      reportedUsd: 12.5,
      sessions: [
        driftSession(),
        driftSession({ sessionId: 'quiet-one', verdict: 'in-band', models: [] }),
      ],
    });
    const headlineNode = screen.getByTestId('drift-headline');
    expect(headlineNode.className).toBe('truncation-banner');
    expect(headlineNode.textContent).toContain('1 of 3 checked sessions');
    expect(rowsOf('sessions outside the band')).toEqual([
      ['drift-se…', 'outside the band', '$3.00', 'per model', '$1.75'],
      ['↳ claude-opus-4-8', 'outside the band', '$3.00', '$1.50 to $2.00', 'per session'],
    ]);
    expect(screen.getByRole('link', { name: 'drift-se…' }).getAttribute('href')).toBe(
      '#/sessions/drift-session-1',
    );
    expect(screen.getByTestId('drift-skipped').textContent).toBe(
      'Not checked: 1 session without a valid cost record.',
    );
    expect(screen.getByTestId('drift-explained').textContent).toContain('$12.50 in total');
    expect(screen.queryByTestId('drift-capped')).toBeNull();
    expect(screen.queryByTestId('drift-unchecked')).toBeNull();
    expect(screen.queryByTestId('drift-malformed')).toBeNull();
    // An in-band session is counted, not listed.
    expect(screen.queryByText('quiet-one')).toBeNull();
  });

  it('folds away the sessions that could not be checked, and says why', async () => {
    await renderReport({
      sessionsWithCostState: 2,
      sessionsReconciled: 2,
      verdicts: { drift: 0, unpriced: 1, unverifiable: 1, inBand: 0 },
      sessions: [
        driftSession({
          sessionId: 'no-rate',
          verdict: 'unpriced',
          models: [
            {
              ...driftModel!,
              model: '',
              verdict: 'unpriced',
              computedLowUsd: null,
              computedHighUsd: null,
            },
          ],
        }),
        driftSession({
          sessionId: 'no-check',
          verdict: 'unverifiable',
          reason: 'unknown-model-cost',
          models: [],
        }),
      ],
    });
    expect(screen.getByTestId('drift-headline').className).toBe('');
    expect(screen.queryByRole('table', { name: 'sessions outside the band' })).toBeNull();
    expect(screen.getByTestId('drift-unchecked').querySelector('summary')!.textContent).toBe(
      '2 sessions with no rate or not checkable',
    );
    expect(rowsOf('sessions not fully checked')).toEqual([
      ['no-rate', 'no rate', '$3.00', 'per model', '$1.75'],
      ['↳ blank model ("")', 'no rate', '$3.00', 'no band', 'per session'],
      [
        'no-check',
        'cannot be checked - Claude Code itself had no price for a model',
        '$3.00',
        'per model',
        '$1.75',
      ],
    ]);
  });

  it('says how many it shows when the server sent only the worst', async () => {
    await renderReport({
      sessionsWithCostState: 80,
      sessionsReconciled: 80,
      verdicts: { drift: 80, unpriced: 0, unverifiable: 0, inBand: 0 },
      sessions: [driftSession()],
    });
    expect(screen.getByTestId('drift-capped').textContent).toContain('Showing 1 of 80');
  });

  it('keeps a failed read to itself and reads again on its own Retry', async () => {
    fetchMock.mockResolvedValueOnce(jsonResponse(500, { error: 'boom' }));
    render(panel());
    expect(await screen.findByText(/Could not load pricing drift: .*boom/)).toBeTruthy();
    fetchMock.mockResolvedValueOnce(jsonResponse(200, costReconciliation()));
    fireEvent.click(screen.getByRole('button', { name: 'Retry pricing drift' }));
    expect(await screen.findByText(/nothing to compare/)).toBeTruthy();
    expect(screen.queryByText(/Could not load/)).toBeNull();
  });

  it('reports a rejected token', async () => {
    const onAuthRejected = vi.fn();
    fetchMock.mockResolvedValue(jsonResponse(401, { error: 'no' }));
    render(panel(onAuthRejected));
    await waitFor(() => expect(onAuthRejected).toHaveBeenCalledTimes(1));
  });

  it('reads again when the page refreshes, and drops the answer it no longer wants', async () => {
    const onAuthRejected = vi.fn();
    let answerFirst!: (response: Response) => void;
    fetchMock.mockReturnValueOnce(new Promise((done) => (answerFirst = done)));
    fetchMock.mockResolvedValueOnce(jsonResponse(200, costReconciliation()));
    const view = render(panel(onAuthRejected, 0));
    view.rerender(panel(onAuthRejected, 1));
    expect(await screen.findByText(/nothing to compare/)).toBeTruthy();
    answerFirst(jsonResponse(401, { error: 'late' }));
    await new Promise((done) => setTimeout(done, 0));
    expect(onAuthRejected).not.toHaveBeenCalled();
  });
});

describe('pricing drift wording', () => {
  it('quotes a verdict or reason this build does not know', () => {
    expect(verdictText('odd')).toBe('unrecognised ("odd")');
    expect(verdictText(undefined)).toBe('unrecognised (no verdict sent)');
    expect(verdictText('in-band')).toBe('in band');
    expect(reasonText('odd')).toBe('unrecognised ("odd")');
    expect(reasonText(null)).toBeNull();
  });

  it('claims "no drift" for every session only when every one is in band', () => {
    const base = { sessionsWithCostState: 5, sessionsReconciled: 5 };
    const verdicts = { drift: 0, unpriced: 0, unverifiable: 0, inBand: 5 };
    expect(headline(costReconciliation({ ...base, verdicts })).text).toContain(
      'inside the band for every checked session (5)',
    );
    expect(
      headline(costReconciliation({ ...base, verdicts: { ...verdicts, unpriced: 2, inBand: 3 } }))
        .text,
    ).toBe('No drift found, but only 3 of 5 checked sessions could be confirmed in band.');
    expect(headline(costReconciliation({ sessionsWithCostState: 5 })).text).toBe(
      'No session could be checked.',
    );
  });

  it('names every reason a session was skipped, or says nothing', () => {
    expect(skippedText({ noValidRecord: 0, noSpan: 0, unreadable: 0 })).toBeNull();
    expect(skippedText({ noValidRecord: 0, noSpan: 2, unreadable: 1 })).toBe(
      'Not checked: 2 sessions without a start or end time, 1 session with a stored record that could not be read.',
    );
  });

  it('prints a band whose two ends read the same as one figure', () => {
    expect(bandText({ ...driftModel!, computedHighUsd: 1.5 })).toBe('$1.50');
    expect(bandText({ ...driftModel!, computedHighUsd: null })).toBeNull();
  });

  it('explains a drift row whose figure prints like a band edge', () => {
    const note = 'outside by less than the digits shown';
    expect(boundaryNote({ ...driftModel!, reportedUsd: 2.001 })).toBe(note);
    expect(boundaryNote({ ...driftModel!, reportedUsd: 1.499 })).toBe(note);
    expect(boundaryNote(driftModel!)).toBeNull();
    expect(boundaryNote({ ...driftModel!, verdict: 'in-band', reportedUsd: 2 })).toBeNull();
    expect(boundaryNote({ ...driftModel!, computedLowUsd: null })).toBeNull();
    expect(boundaryNote({ ...driftModel!, computedHighUsd: null })).toBeNull();
  });
});
