/**
 * The session detail's "Tools" panel (2026-12-23).
 *
 * What this suite pins:
 *  - a session with no call is a sentence, not an empty table;
 *  - one accessible table per agent, main agent first, with an "All tools"
 *    row only when there is more than one tool to add up;
 *  - every coverage note is said when it applies and absent when it does not;
 *  - a rejected session is named like the tree names it, an error is
 *    retryable, a 401 goes to the auth handler;
 *  - the read is made once, aged on screen, and repeated on Refresh.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { SessionToolsPanel } from '../src/views/session/SessionToolsPanel';
import type { SessionToolsDto } from '../src/dto';
import {
  agentTool,
  agentTools,
  jsonResponse,
  sessionTools,
  sessionToolsWith,
  toolCallCounts,
} from './fixtures';

const NOW = Date.parse('2026-12-23T10:00:00.000Z');
const SESSION = 'sess-1111-2222-3333-444444444444';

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
    <SessionToolsPanel
      token="secret-token"
      sessionId={SESSION}
      nowMs={nowMs}
      onAuthRejected={onAuthRejected}
    />
  );
}

async function renderProfile(profile: SessionToolsDto) {
  fetchMock.mockResolvedValue(jsonResponse(200, profile));
  const view = render(panel());
  await screen.findByTestId('session-tools-summary');
  return view;
}

const text = (id: string): string => screen.getByTestId(id).textContent;

function rows(name: string): string[][] {
  const table = screen.getByRole('table', { name });
  return within(table)
    .getAllByRole('row')
    .map((row) => [...row.querySelectorAll('th, td')].map((c) => c.textContent));
}

describe('reading the profile', () => {
  it('asks for the session it was given, with the token', async () => {
    await renderProfile(sessionTools());
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe(`/api/sessions/${SESSION}/tools`);
    expect(JSON.stringify(init.headers)).toContain('secret-token');
  });

  it('says that no call was recorded instead of drawing an empty table', async () => {
    await renderProfile(sessionTools());
    expect(text('session-tools-summary')).toContain(
      'No tool call recorded for this session in the transcripts ingested so far.',
    );
    expect(screen.queryByRole('table')).toBeNull();
    for (const id of ['session-tools-partial', 'session-tools-stale', 'session-tools-unnamed']) {
      expect(screen.queryByTestId(id)).toBeNull();
    }
  });

  it('draws one table per agent, main first, with each outcome against what recorded it', async () => {
    const bash = agentTool({
      calls: 5,
      errors: 2,
      errorFlagMissing: 1,
      interrupted: 1,
      interruptFlagRecorded: 3,
      detailMissing: 1,
    });
    const read = agentTool({ tool: 'Read', calls: 2, noResult: 2, interruptFlagRecorded: 0 });
    const profile = sessionTools({
      totals: toolCallCounts({ calls: 8, errors: 2, noResult: 2 }),
      toolCount: 3,
      agents: [
        agentTools({
          totals: toolCallCounts({
            calls: 7,
            noResult: 2,
            errors: 2,
            errorFlagMissing: 1,
            interrupted: 1,
            interruptFlagRecorded: 3,
            detailMissing: 1,
          }),
          tools: [bash, read],
        }),
        agentTools({
          agentId: 'abcdef0123456789',
          agentType: 'subagent',
          subagentType: 'Explore',
          agentDescription: 'Map the code',
          tools: [agentTool({ tool: null, interruptFlagRecorded: 0, detailMissing: 1 })],
        }),
      ],
      coverage: { partial: null, unnamedCalls: 1 },
    });
    await renderProfile(profile);

    expect(text('session-tools-summary')).toContain(
      '8 calls to 3 tools by 2 agents, 2 flagged errors, 2 calls with no result recorded.',
    );
    const headings = screen.getAllByRole('heading', { level: 4 }).map((h) => h.textContent);
    expect(headings).toEqual(['Main agent', 'Explore "Map the code" abcdef01…']);

    expect(rows('tool calls of Main agent')).toEqual([
      ['Tool', 'Calls', 'Errors', 'Interrupted', 'Timed out', 'No result'],
      ['Bash', '5', '2 (1 unflagged)', '1 of 3 recorded', '0 of 4 recorded', '0'],
      ['Read', '2', 'no result yet', 'no result yet', 'no result yet', '2'],
      ['All tools', '7', '2 (1 unflagged)', '1 of 3 recorded', '0 of 4 recorded', '2'],
    ]);
    // One tool: no total row to repeat it.
    expect(rows('tool calls of Explore "Map the code" abcdef01…')).toEqual([
      ['Tool', 'Calls', 'Errors', 'Interrupted', 'Timed out', 'No result'],
      ['unnamed tool', '1', '0', 'not recorded', 'not recorded', '0'],
    ]);
    expect(text('session-tools-unnamed')).toContain('1 call carries a tool name');
  });

  it('names a partial read and a failed latest ingest', async () => {
    await renderProfile(
      sessionTools({
        ...sessionToolsWith(),
        coverage: {
          partial: { reason: 'main-transcript-oversize', skippedBytes: 10 },
          unnamedCalls: 0,
          latestIngestFailed: true,
        },
      }),
    );
    expect(text('session-tools-partial')).toContain('these counts are a lower bound');
    expect(text('session-tools-stale')).toContain('from an earlier read');
  });

  it('keeps quiet about ingest when the latest read succeeded', async () => {
    await renderProfile(
      sessionTools({
        ...sessionToolsWith(),
        coverage: { partial: null, unnamedCalls: 0, latestIngestFailed: false },
      }),
    );
    expect(screen.queryByTestId('session-tools-stale')).toBeNull();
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
      .mockResolvedValueOnce(jsonResponse(200, sessionToolsWith()));
    render(panel());
    await screen.findByText(/Could not load tool calls: Internal server error\./);
    fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
    await screen.findByRole('table', { name: 'tool calls of Main agent' });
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
    const view = await renderProfile(sessionToolsWith());
    expect(text('session-tools-provenance')).toContain('Tool calls read just now.');
    view.rerender(panel(NOW + 5 * 60_000));
    expect(text('session-tools-provenance')).toContain('remembered, not observed');
    expect(screen.getByTestId('session-tools-provenance').getAttribute('class')).toBe(
      'truncation-banner',
    );
    fireEvent.click(screen.getByRole('button', { name: 'Refresh tools' }));
    await vi.waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(2));
  });
});
