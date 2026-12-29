/**
 * The session detail's "Git and pull requests" panel (DIM-2).
 *
 * What this suite pins:
 *  - it is absent while it loads and for a session with neither;
 *  - linked pull requests and operations are two tables with two counts;
 *  - a pull request is a link that is only ever clicked, never requested;
 *  - an agent opens its drawer, unless the session has no such agent stored;
 *  - a cut list, a partial read and a failed ingest are said;
 *  - a rejected session is named, an error is retryable, a 401 goes to the
 *    auth handler; the read is aged on screen.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { SessionGitPanel } from '../src/views/session/SessionGitPanel';
import type { SessionGitDto } from '../src/dto';
import { gitOperation, jsonResponse, sessionGit } from './fixtures';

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
  <SessionGitPanel
    token="secret-token"
    sessionId={SESSION}
    nowMs={nowMs}
    onAuthRejected={onAuthRejected}
  />
);

const pull = { repository: 'example-org/gadgets', number: 7, linkedAt: at(9, 10) };
const mainCommit = gitOperation({ agentId: SESSION, occurredAt: at(9, 0) });

const git = (overrides: Partial<SessionGitDto> = {}): SessionGitDto =>
  sessionGit({
    sessionId: SESSION,
    pullRequests: [pull],
    operations: [mainCommit],
    ...overrides,
  });

async function renderGit(body: SessionGitDto) {
  fetchMock.mockResolvedValue(jsonResponse(200, body));
  const view = render(panel());
  await screen.findByTestId('session-git-summary');
  return view;
}

const text = (id: string): string => screen.getByTestId(id).textContent;

function rows(name: string): (string | null)[][] {
  return within(screen.getByRole('table', { name }))
    .getAllByRole('row')
    .map((row) => [...row.querySelectorAll('th, td')].map((cell) => cell.textContent));
}

describe('the two lists', () => {
  it('asks for the session it was given and shows nothing until the answer', async () => {
    fetchMock.mockResolvedValue(jsonResponse(200, git()));
    const { container } = render(panel());
    expect(container.innerHTML).toBe('');
    await screen.findByTestId('session-git');
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe(`/api/sessions/${SESSION}/git`);
    expect(JSON.stringify(init.headers)).toContain('secret-token');
  });

  it('is absent for a session with no pull request and no operation', async () => {
    const response = jsonResponse(200, sessionGit({ sessionId: SESSION }));
    const read = vi.spyOn(response, 'json');
    fetchMock.mockResolvedValue(response);
    const { container } = render(panel());
    await waitFor(() => expect(read).toHaveBeenCalled());
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(container.innerHTML).toBe('');
  });

  it('lists the linked pull requests and the operations apart', async () => {
    await renderGit(
      git({
        pullRequests: [pull, { ...pull, number: 9, linkedAt: null }],
        operations: [
          gitOperation({
            kind: 'pr',
            action: 'created',
            branch: null,
            pullRequest: { number: 7, repository: 'example-org/gadgets' },
            agentId: SESSION,
            occurredAt: at(9, 5),
          }),
          gitOperation({ kind: 'push', action: null, branch: null, occurredAt: at(9, 1) }),
          mainCommit,
        ],
      }),
    );
    expect(rows('linked pull requests')).toEqual([
      ['Pull request', 'First linked'],
      ['example-org/gadgets#7', expect.stringContaining('09:10')],
      ['example-org/gadgets#9', 'no time recorded'],
    ]);
    const operations = rows('git operations');
    expect(operations.map((row) => row.slice(1, 3))).toEqual([
      ['Operation', 'Branch or pull request'],
      ['pull request created', 'example-org/gadgets#7'],
      ['push', 'not recorded'],
      ['commit', 'feat/gadgets'],
    ]);
    expect(operations[3]?.[0]).toContain('09:00');
    expect(text('session-git-summary')).toContain(
      '2 pull requests linked to this session. ' +
        '3 git operations recorded: 1 commit, 1 push, 1 pull request action.',
    );
    for (const id of ['partial', 'stale']) {
      expect(screen.queryByTestId(`session-git-${id}`)).toBeNull();
    }
    expect(screen.queryByText(/^Only the/)).toBeNull();
  });

  it('leaves out the table of the list that is empty', async () => {
    await renderGit(git({ pullRequests: [] }));
    expect(screen.queryByRole('table', { name: 'linked pull requests' })).toBeNull();
    cleanup();
    await renderGit(git({ operations: [] }));
    expect(screen.queryByRole('table', { name: 'git operations' })).toBeNull();
  });

  it('makes a pull request a link to click, and never requests it', async () => {
    await renderGit(git());
    const link = screen.getByRole('link', { name: 'example-org/gadgets#7' });
    expect(link.getAttribute('href')).toBe('https://github.com/example-org/gadgets/pull/7');
    expect(link.getAttribute('target')).toBe('_blank');
    expect(link.getAttribute('rel')).toBe('noopener noreferrer');
    expect(fetchMock.mock.calls.map(([url]) => String(url))).toEqual([
      `/api/sessions/${SESSION}/git`,
    ]);
  });

  it('prints a pull request it has no address for as text', async () => {
    const pullRequest = { number: 12, repository: null };
    await renderGit(
      git({
        pullRequests: [],
        operations: [gitOperation({ kind: 'pr', action: 'closed', branch: null, pullRequest })],
      }),
    );
    expect(rows('git operations')[1]?.[2]).toBe('#12');
    expect(screen.queryByRole('link')).toBeNull();
  });

  it('opens the agent that ran an operation, and names one that is not stored', async () => {
    await renderGit(
      git({
        operations: [
          gitOperation({
            agentId: 'abcdef0123456789',
            agentType: 'subagent',
            subagentType: 'Explore',
            agentDescription: 'Map the code',
          }),
          gitOperation({ agentId: 'ghost', agentType: null }),
        ],
      }),
    );
    expect(rows('git operations')[2]?.[3]).toBe('agent not stored ghost');
    expect(screen.queryByRole('button', { name: /ghost/ })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Explore "Map the code" abcdef01…' }));
    expect(window.location.hash).toContain('abcdef0123456789');
  });
});

describe('what the lists leave out', () => {
  it('says that a list was cut', async () => {
    const whole = git();
    await renderGit({
      ...whole,
      coverage: {
        ...whole.coverage,
        pullRequests: 201,
        operations: { ...whole.coverage.operations, push: 600 },
      },
    });
    expect(screen.getByText('Only the last linked 1 of 201 are listed.')).toBeDefined();
    expect(screen.getByText('Only the newest 1 of 601 are listed.')).toBeDefined();
  });

  it('says that the session was read only in part, or that its latest ingest failed', async () => {
    const whole = git();
    await renderGit({
      ...whole,
      coverage: {
        ...whole.coverage,
        partial: { reason: 'main-transcript-oversize', skippedBytes: 999 },
        latestIngestFailed: true,
      },
    });
    expect(text('session-git-partial')).toContain('too large to read');
    expect(text('session-git-stale')).toContain('from an earlier read');
  });
});

describe('reading it', () => {
  it('shows an error, and reads again on Retry', async () => {
    fetchMock.mockResolvedValueOnce(jsonResponse(500, { error: 'boom' }));
    render(panel());
    expect((await screen.findByTestId('session-git-error')).textContent).toContain(
      'Could not load the git operations:',
    );
    fetchMock.mockResolvedValue(jsonResponse(200, git()));
    fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
    await screen.findByTestId('session-git-summary');
    expect(screen.queryByTestId('session-git-error')).toBeNull();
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
    const error = (await screen.findByTestId('session-git-error')).textContent;
    expect(error).not.toContain('Could not load the git operations');
  });

  it('hands a 401 to the auth handler', async () => {
    fetchMock.mockResolvedValue(jsonResponse(401, { error: 'Unauthorized' }));
    render(panel());
    await waitFor(() => expect(onAuthRejected).toHaveBeenCalledTimes(1));
    expect(screen.queryByTestId('session-git')).toBeNull();
  });

  it('ages on screen, and Refresh reads it again', async () => {
    const { rerender } = await renderGit(git());
    expect(screen.getByTestId('session-git-provenance').className).toContain('muted');
    rerender(panel(NOW + 60 * 60_000));
    expect(text('session-git-provenance')).toContain('remembered, not observed');
    fetchMock.mockResolvedValue(jsonResponse(200, git({ pullRequests: [] })));
    fireEvent.click(screen.getByRole('button', { name: 'Refresh git operations' }));
    await waitFor(() => expect(text('session-git-summary')).toContain('No pull request is linked'));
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
