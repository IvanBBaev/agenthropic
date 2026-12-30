/**
 * The session detail's "Where it came from" panel (LAT-5).
 *
 * What this suite pins:
 *  - resumed and compacted are said as facts, with no count, time or link;
 *  - a stored session is linked, one that is not stored is named in full;
 *  - an empty answer says "recorded", and the limits of the records are said;
 *  - a cut list, a partial read, an old read and a failed ingest are said;
 *  - an error is retryable, a rejected session is named, a 401 goes to the
 *    auth handler; the read is aged on screen.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { SessionLineagePanel } from '../src/views/session/SessionLineagePanel';
import type { SessionLineageDto } from '../src/dto';
import { jsonResponse, lineageLink, OVERSIZE_PARTIAL, sessionLineage } from './fixtures';

const NOW = new Date(2026, 11, 26, 12, 0).getTime();
const SESSION = 'aaaaaaaa-1111-2222-3333-444444444444';
const OTHER = 'bbbbbbbb-1111-2222-3333-444444444444';
const SOURCES = 'Derives from';
const DERIVED = 'Sessions that derive from this one';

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
  <SessionLineagePanel
    token="secret-token"
    sessionId={SESSION}
    nowMs={nowMs}
    onAuthRejected={onAuthRejected}
  />
);

async function renderLineage(body: SessionLineageDto) {
  fetchMock.mockResolvedValue(jsonResponse(200, body));
  const view = render(panel());
  await screen.findByTestId('session-lineage-facts');
  return view;
}

const text = (id: string): string => screen.getByTestId(id).textContent;
const cells = (table: string): (string | null)[][] =>
  within(screen.getByRole('table', { name: table }))
    .getAllByRole('row')
    .slice(1)
    .map((row) => [...row.querySelectorAll('td')].map((cell) => cell.textContent));

describe('where it came from', () => {
  it('asks for the session it was given and says that it loads', async () => {
    fetchMock.mockResolvedValue(jsonResponse(200, sessionLineage()));
    render(panel());
    expect(text('session-lineage')).toContain('Loading where it came from…');
    await screen.findByTestId('session-lineage-facts');
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe(`/api/sessions/${SESSION}/lineage`);
    expect(JSON.stringify(init.headers)).toContain('secret-token');
  });

  it('says what is not recorded, and lists nothing, when no record names anything', async () => {
    await renderLineage(sessionLineage());
    expect(text('session-lineage-facts')).toContain('no link to another session is recorded');
    expect(text('session-lineage-limits')).toContain('A fork from another session is not recorded');
    expect(screen.queryByRole('table')).toBeNull();
    for (const id of ['not-recorded', 'partial', 'stale']) {
      expect(screen.queryByTestId(`session-lineage-${id}`)).toBeNull();
    }
  });

  it('says that the session was resumed and compacted, without a link', async () => {
    await renderLineage(sessionLineage({ resumed: true, compacted: true }));
    expect(text('session-lineage-facts')).toContain('was resumed and compacted');
    expect(screen.queryByRole('link')).toBeNull();
  });

  it('links a stored session and names one that is not stored in full', async () => {
    await renderLineage(
      sessionLineage({
        sources: [
          lineageLink({ sessionId: OTHER }),
          lineageLink({ sessionId: SESSION, relation: 'other', startedAt: null, known: false }),
        ],
      }),
    );
    expect(screen.getByRole('link').getAttribute('href')).toBe(`#/sessions/${OTHER}`);
    const [stored, missing] = cells(SOURCES);
    expect(stored?.[0]).toBe('bbbbbbbb…');
    expect(stored?.[2]).toBe('as a subprocess');
    expect(missing).toEqual([
      `${SESSION} not in this database`,
      'no time recorded',
      'in a way this version does not know',
    ]);
    expect(screen.queryByRole('table', { name: DERIVED })).toBeNull();
  });

  it('lists the sessions that name this one, and says when the list is cut', async () => {
    await renderLineage(
      sessionLineage({
        derived: [lineageLink({ sessionId: OTHER })],
        coverage: { partial: null, recorded: true, sources: 0, derived: 3 },
      }),
    );
    expect(cells(DERIVED)).toHaveLength(1);
    expect(text('session-lineage')).toContain('Only the newest 1 of 3 are listed.');
    expect(screen.queryByRole('table', { name: SOURCES })).toBeNull();
  });

  it('says that the read was partial, too old, or that the latest ingest failed', async () => {
    await renderLineage(
      sessionLineage({
        coverage: {
          partial: OVERSIZE_PARTIAL,
          recorded: false,
          sources: 0,
          derived: 0,
          latestIngestFailed: true,
        },
      }),
    );
    expect(text('session-lineage-not-recorded')).toContain('nothing was looked for');
    expect(text('session-lineage-partial')).toContain('too large to read');
    expect(text('session-lineage-stale')).toContain('from an earlier read');
  });
});

describe('reading it', () => {
  it('shows an error, and reads again on Retry', async () => {
    fetchMock.mockResolvedValueOnce(jsonResponse(500, { error: 'boom' }));
    render(panel());
    expect((await screen.findByTestId('session-lineage-error')).textContent).toContain(
      'Could not load where it came from:',
    );
    fetchMock.mockResolvedValue(jsonResponse(200, sessionLineage()));
    fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
    await screen.findByTestId('session-lineage-facts');
    expect(screen.queryByTestId('session-lineage-error')).toBeNull();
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
    const error = (await screen.findByTestId('session-lineage-error')).textContent;
    expect(error).not.toContain('Could not load');
  });

  it('hands a 401 to the auth handler', async () => {
    fetchMock.mockResolvedValue(jsonResponse(401, { error: 'Unauthorized' }));
    render(panel());
    await waitFor(() => expect(onAuthRejected).toHaveBeenCalledTimes(1));
    expect(screen.queryByTestId('session-lineage-error')).toBeNull();
  });

  it('ages on screen, and Refresh reads it again', async () => {
    const { rerender } = await renderLineage(sessionLineage());
    expect(screen.getByTestId('session-lineage-provenance').className).toContain('muted');
    rerender(panel(NOW + 60 * 60_000));
    expect(text('session-lineage-provenance')).toContain('remembered, not observed');
    fetchMock.mockResolvedValue(jsonResponse(200, sessionLineage({ resumed: true })));
    fireEvent.click(screen.getByRole('button', { name: 'Refresh origin' }));
    await waitFor(() => expect(text('session-lineage-facts')).toContain('was resumed'));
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
