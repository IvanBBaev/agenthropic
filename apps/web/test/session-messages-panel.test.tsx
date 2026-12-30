/**
 * The session detail's "Messages between agents" panel (LAT-4).
 *
 * What this suite pins:
 *  - it is absent while it loads and for a session known to have no message;
 *  - a session whose messages were never read says "not recorded", never 0;
 *  - a recipient that names no stored agent keeps its row and opens nothing;
 *  - what arrived without a send here is a sentence apart, never added;
 *  - a cut list, a partial read and a failed ingest are said;
 *  - a rejected session is named, an error is retryable, a 401 goes to the
 *    auth handler; the read is aged on screen.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { SessionMessagesPanel } from '../src/views/session/SessionMessagesPanel';
import type { SessionMessagesDto } from '../src/dto';
import { jsonResponse, messagePair, sessionMessages } from './fixtures';

const NOW = new Date(2026, 11, 26, 12, 0).getTime();
const at = (hour: number, minute: number): string =>
  new Date(2026, 11, 26, hour, minute).toISOString();
const SESSION = 'aaaaaaaa-1111-2222-3333-444444444444';

const fetchMock = vi.fn();
const onAuthRejected = vi.fn();

beforeEach(() => {
  vi.spyOn(Date, 'now').mockReturnValue(NOW);
  vi.stubGlobal('fetch', fetchMock);
  window.location.hash = '';
});

afterEach(() => {
  cleanup();
  fetchMock.mockReset();
  onAuthRejected.mockReset();
  window.location.hash = '';
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const panel = (nowMs = NOW) => (
  <SessionMessagesPanel
    token="secret-token"
    sessionId={SESSION}
    nowMs={nowMs}
    onAuthRejected={onAuthRejected}
  />
);

const CHILD = 'abcdef0123456789';
const toChild = messagePair({
  sender: { agentId: SESSION, agentType: 'main', subagentType: null, agentDescription: null },
  messages: 3,
  delivered: 1,
  notDelivered: 1,
  firstAt: at(9, 10),
  lastAt: at(9, 40),
});
const unstored = { agentType: null, subagentType: null, agentDescription: null };

const sent = (pairs = [toChild]): SessionMessagesDto =>
  sessionMessages({ sessionId: SESSION, pairs });

async function renderMessages(body: SessionMessagesDto) {
  fetchMock.mockResolvedValue(jsonResponse(200, body));
  const view = render(panel());
  await screen.findByTestId('session-messages');
  return view;
}

const text = (id: string): string => screen.getByTestId(id).textContent;

function rows(): (string | null)[][] {
  return within(screen.getByRole('table', { name: 'messages by sender and recipient' }))
    .getAllByRole('row')
    .map((row) => [...row.querySelectorAll('th, td')].map((cell) => cell.textContent));
}

describe('the pairs', () => {
  it('asks for the session it was given and shows nothing until the answer', async () => {
    fetchMock.mockResolvedValue(jsonResponse(200, sent()));
    const { container } = render(panel());
    expect(container.innerHTML).toBe('');
    await screen.findByTestId('session-messages');
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe(`/api/sessions/${SESSION}/messages`);
    expect(JSON.stringify(init.headers)).toContain('secret-token');
  });

  it('is absent for a session known to have no message', async () => {
    const response = jsonResponse(200, sent([]));
    const read = vi.spyOn(response, 'json');
    fetchMock.mockResolvedValue(response);
    const { container } = render(panel());
    await waitFor(() => expect(read).toHaveBeenCalled());
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(container.innerHTML).toBe('');
  });

  it('says "not recorded" for a session whose messages were never read, and no 0', async () => {
    await renderMessages({ ...sent([]), recorded: false });
    expect(text('session-messages-not-recorded')).toContain('Not recorded');
    expect(screen.queryByTestId('session-messages-summary')).toBeNull();
    expect(screen.queryByRole('table')).toBeNull();
    expect(text('session-messages')).not.toMatch(/\b0\b/);
  });

  it('lists who messaged whom, and says that the count is a sum over all agents', async () => {
    await renderMessages(sent());
    const [head, row] = rows();
    expect(head).toEqual(['Sender', 'Recipient', 'Messages', 'Delivery', 'First', 'Last']);
    expect(row?.slice(1, 4)).toEqual([
      'Explore "Map the code" abcdef01…',
      '3',
      '1 delivered, 1 not delivered, 1 not said',
    ]);
    expect(row?.[4]).toContain('09:10');
    expect(row?.[5]).toContain('09:40');
    expect(text('session-messages-summary')).toContain(
      '3 messages sent by all agents of this session together',
    );
    for (const id of ['arrivals', 'partial', 'stale', 'not-recorded']) {
      expect(screen.queryByTestId(`session-messages-${id}`)).toBeNull();
    }
    expect(screen.queryByText(/^Only the/)).toBeNull();
  });

  it('opens a stored agent, and only names a recipient that is not stored', async () => {
    const other = (kind: 'agent' | 'name' | 'session', agentId: string | null, names: string[]) =>
      messagePair({ recipient: { ...unstored, kind, agentId, names } });
    await renderMessages(
      sent([
        toChild,
        other('agent', 'ghost', []),
        other('name', null, ['gadget-buyer']),
        other('session', null, []),
      ]),
    );
    expect(
      rows()
        .slice(2)
        .map((row) => row[1]),
    ).toEqual([
      'agent not stored ghost',
      'agent not identified, sent to as "gadget-buyer"',
      'another session',
    ]);
    expect(screen.queryByRole('button', { name: /ghost|gadget-buyer|another/ })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Explore "Map the code" abcdef01…' }));
    expect(window.location.hash).toContain(CHILD);
  });
});

describe('what the list leaves out', () => {
  it('says what arrived without a send in this session, and does not add it', async () => {
    const whole = sent();
    await renderMessages({
      ...whole,
      coverage: { ...whole.coverage, arrivals: { matched: 1, unmatched: 2, unkeyed: 0 } },
    });
    expect(text('session-messages-arrivals')).toContain('2 messages arrived here');
    expect(text('session-messages-summary')).toContain('3 messages sent');
  });

  it('says that the list was cut', async () => {
    const whole = sent();
    await renderMessages({ ...whole, coverage: { ...whole.coverage, pairs: 201 } });
    expect(screen.getByText('Only the busiest 1 of 201 are listed.')).toBeDefined();
  });

  it('says that the session was read only in part, or that its latest ingest failed', async () => {
    const whole = sent();
    await renderMessages({
      ...whole,
      coverage: {
        ...whole.coverage,
        partial: { reason: 'main-transcript-oversize', skippedBytes: 999 },
        latestIngestFailed: true,
      },
    });
    expect(text('session-messages-partial')).toContain('too large to read');
    expect(text('session-messages-stale')).toContain('from an earlier read');
  });
});

describe('reading it', () => {
  it('shows an error, and reads again on Retry', async () => {
    fetchMock.mockResolvedValueOnce(jsonResponse(500, { error: 'boom' }));
    render(panel());
    expect((await screen.findByTestId('session-messages-error')).textContent).toContain(
      'Could not load the messages:',
    );
    fetchMock.mockResolvedValue(jsonResponse(200, sent()));
    fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
    await screen.findByTestId('session-messages-summary');
    expect(screen.queryByTestId('session-messages-error')).toBeNull();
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
    const error = (await screen.findByTestId('session-messages-error')).textContent;
    expect(error).not.toContain('Could not load the messages');
  });

  it('hands a 401 to the auth handler', async () => {
    fetchMock.mockResolvedValue(jsonResponse(401, { error: 'Unauthorized' }));
    render(panel());
    await waitFor(() => expect(onAuthRejected).toHaveBeenCalledTimes(1));
    expect(screen.queryByTestId('session-messages')).toBeNull();
  });

  it('ages on screen, and Refresh reads it again', async () => {
    const { rerender } = await renderMessages(sent());
    expect(screen.getByTestId('session-messages-provenance').className).toContain('muted');
    rerender(panel(NOW + 60 * 60_000));
    expect(text('session-messages-provenance')).toContain('remembered, not observed');
    fetchMock.mockResolvedValue(jsonResponse(200, sent([messagePair({ messages: 9 })])));
    fireEvent.click(screen.getByRole('button', { name: 'Refresh messages' }));
    await waitFor(() => expect(text('session-messages-summary')).toContain('9 messages sent'));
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
