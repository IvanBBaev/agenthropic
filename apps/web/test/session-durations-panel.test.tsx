/**
 * The session detail's "Where the time went" panel (LAT-1).
 *
 * What this suite pins:
 *  - the wall clock stands apart from the parts, with no total, share or rest;
 *  - an unrecorded part has no row and is named, a recorded 0 has one;
 *  - a session that was not read for durations says so and prints no 0;
 *  - a partial read and a failed ingest are said;
 *  - a rejected session is named, an error is retryable, a 401 goes to the
 *    auth handler; the read is aged on screen.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { SessionDurationsPanel } from '../src/views/session/SessionDurationsPanel';
import type { SessionDurationsDto } from '../src/dto';
import { jsonResponse, sessionDurations } from './fixtures';

const NOW = new Date(2026, 11, 26, 12, 0).getTime();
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

const panel = (nowMs = NOW) => (
  <SessionDurationsPanel
    token="secret-token"
    sessionId={SESSION}
    nowMs={nowMs}
    onAuthRejected={onAuthRejected}
  />
);

const durations = (overrides: Partial<SessionDurationsDto> = {}): SessionDurationsDto =>
  sessionDurations({
    sessionId: SESSION,
    wallMs: 60_000,
    modelMs: 90_000,
    retriesMs: 0,
    thinking: { ms: 30_000, timed: 1, recorded: 2 },
    ...overrides,
  });

async function renderDurations(body: SessionDurationsDto) {
  fetchMock.mockResolvedValue(jsonResponse(200, body));
  const view = render(panel());
  await screen.findByTestId('session-durations-summary');
  return view;
}

const text = (id: string): string => screen.getByTestId(id).textContent;

describe('the durations', () => {
  it('asks for the session it was given and says that it loads', async () => {
    fetchMock.mockResolvedValue(jsonResponse(200, durations()));
    render(panel());
    expect(text('session-durations')).toContain('Loading durations…');
    await screen.findByTestId('session-durations-wall');
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe(`/api/sessions/${SESSION}/durations`);
    expect(JSON.stringify(init.headers)).toContain('secret-token');
  });

  it('shows the wall clock beside the recorded parts, and no share or total', async () => {
    await renderDurations(durations());
    expect(text('session-durations-wall')).toBe('Wall clock: 1m 00s, waiting for you included.');
    const rows = within(screen.getByRole('table', { name: 'recorded durations' }))
      .getAllByRole('row')
      .map((row) => [...row.querySelectorAll('th, td')].map((cell) => cell.textContent));
    expect(rows.map((row) => row.slice(0, 2))).toEqual([
      ['Part', 'Time, summed over agents'],
      ['Model', '1m 30s'],
      ['Retries (part of model)', '0s'],
      ['Thinking (part of model)', '30s'],
    ]);
    expect(rows.every((row) => row[2] !== '')).toBe(true);
    expect(text('session-durations-missing')).toBe('Not recorded: tools, hooks, compaction.');
    expect(text('session-durations-summary')).toContain('do not add up to the wall clock');
    expect(text('session-durations')).not.toContain('%');
    for (const id of ['unread', 'partial', 'stale']) {
      expect(screen.queryByTestId(`session-durations-${id}`)).toBeNull();
    }
  });

  it('names nothing as missing when every part was recorded', async () => {
    const sum = { ms: 1_000, timed: 1, recorded: 1 };
    await renderDurations(durations({ toolsMs: 1_000, hooks: sum, compactions: sum }));
    expect(screen.queryByTestId('session-durations-missing')).toBeNull();
  });

  it('prints no table and no 0 for a session that was not read for durations', async () => {
    await renderDurations(
      sessionDurations({
        sessionId: SESSION,
        coverage: { readForDurations: false, partial: null },
      }),
    );
    expect(text('session-durations-unread')).toContain('not read again');
    expect(text('session-durations-wall')).toBe('Wall clock: not recorded.');
    expect(text('session-durations-missing')).toBe(
      'Not recorded: model, retries, thinking, tools, hooks, compaction.',
    );
    expect(screen.queryByRole('table')).toBeNull();
  });

  it('says that the session was read only in part, or that its latest ingest failed', async () => {
    await renderDurations(
      durations({
        coverage: {
          readForDurations: true,
          partial: { reason: 'main-transcript-oversize', skippedBytes: 999 },
          latestIngestFailed: true,
        },
      }),
    );
    expect(text('session-durations-partial')).toContain('too large to read');
    expect(text('session-durations-stale')).toContain('from an earlier read');
  });
});

describe('reading it', () => {
  it('shows an error, and reads again on Retry', async () => {
    fetchMock.mockResolvedValueOnce(jsonResponse(500, { error: 'boom' }));
    render(panel());
    expect((await screen.findByTestId('session-durations-error')).textContent).toContain(
      'Could not load the durations:',
    );
    fetchMock.mockResolvedValue(jsonResponse(200, durations()));
    fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
    await screen.findByTestId('session-durations-summary');
    expect(screen.queryByTestId('session-durations-error')).toBeNull();
  });

  it('names a rejected session', async () => {
    fetchMock.mockResolvedValue(
      jsonResponse(409, {
        error: 'Session rejected.',
        code: 'quarantined',
        reason: 'synthetic reason',
      }),
    );
    render(panel());
    const error = (await screen.findByTestId('session-durations-error')).textContent;
    expect(error).not.toContain('Could not load the durations');
  });

  it('hands a 401 to the auth handler', async () => {
    fetchMock.mockResolvedValue(jsonResponse(401, { error: 'Unauthorized' }));
    render(panel());
    await waitFor(() => expect(onAuthRejected).toHaveBeenCalledTimes(1));
    expect(screen.queryByTestId('session-durations-error')).toBeNull();
  });

  it('ages on screen, and Refresh reads it again', async () => {
    const { rerender } = await renderDurations(durations());
    expect(screen.getByTestId('session-durations-provenance').className).toContain('muted');
    rerender(panel(NOW + 60 * 60_000));
    expect(text('session-durations-provenance')).toContain('remembered, not observed');
    fetchMock.mockResolvedValue(jsonResponse(200, durations({ wallMs: null })));
    fireEvent.click(screen.getByRole('button', { name: 'Refresh durations' }));
    await waitFor(() => expect(text('session-durations-wall')).toContain('not recorded'));
  });

  it('drops an answer that arrives after the panel is gone', async () => {
    let answer: (response: Response) => void = () => undefined;
    fetchMock.mockReturnValue(new Promise<Response>((resolve) => (answer = resolve)));
    const { unmount } = render(panel());
    unmount();
    answer(jsonResponse(401, { error: 'Unauthorized' }));
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(onAuthRejected).not.toHaveBeenCalled();
  });
});
