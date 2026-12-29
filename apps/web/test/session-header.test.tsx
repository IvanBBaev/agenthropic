/**
 * The header line of a selected session (views/session/SessionHeader.tsx):
 * only for a session with a title of the person or an agent name, from the
 * list's row when there is one and from the session's own read when not.
 */
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { SessionHeader } from '../src/views/session/SessionHeader';
import { jsonResponse, sessionSummary } from './fixtures';

const ID = sessionSummary().id;
const NAMED = { title: 'Generated', customTitle: 'Mine', agentName: 'sorter' };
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

type Names = Parameters<typeof SessionHeader>[0]['listed'];

function renderHeader(listed?: Names) {
  return render(
    <SessionHeader token="t" sessionId={ID} listed={listed} onAuthRejected={onAuthRejected} />,
  );
}

function detail(names: object) {
  return { ...sessionSummary(names), edgeCount: 0, models: [] };
}

describe('SessionHeader', () => {
  it('names the session from its list row, without a read of its own', () => {
    renderHeader(NAMED);
    expect(screen.getByTestId('session-header').textContent).toBe(
      'Mine aaaaaaaa… agent name sorter · generated title: Generated',
    );
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('shows an agent name alone, with no generated title to add', () => {
    renderHeader({ title: 'Generated', customTitle: null, agentName: 'sorter' });
    expect(screen.getByTestId('session-header').textContent).toBe(
      'Generated aaaaaaaa… agent name sorter',
    );
  });

  it('renders nothing for a session without the two facts', () => {
    const { container } = renderHeader({ title: 'Generated', customTitle: null, agentName: null });
    expect(container.innerHTML).toBe('');
  });

  it('reads the session itself when the list does not hold it', async () => {
    fetchMock.mockResolvedValue(jsonResponse(200, detail(NAMED)));
    const { container } = renderHeader();
    expect(container.innerHTML).toBe('');
    expect((await screen.findByTestId('session-header')).textContent).toContain('Mine');
    expect(String(fetchMock.mock.calls[0]?.[0])).toContain(`/api/sessions/${ID}`);
  });

  it('stays away when that read fails, and reports a rejected token', async () => {
    fetchMock.mockResolvedValueOnce(jsonResponse(404, { error: 'not found' }));
    const failed = renderHeader();
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));
    await Promise.resolve();
    expect(failed.container.innerHTML).toBe('');
    expect(onAuthRejected).not.toHaveBeenCalled();
    failed.unmount();

    fetchMock.mockResolvedValueOnce(jsonResponse(401, {}));
    renderHeader();
    await waitFor(() => expect(onAuthRejected).toHaveBeenCalledTimes(1));
  });

  it('ignores an answer that lands after the header is gone', async () => {
    let answer: (response: Response) => void = () => undefined;
    fetchMock.mockReturnValue(new Promise<Response>((resolve) => (answer = resolve)));
    renderHeader().unmount();
    answer(jsonResponse(401, {}));
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(onAuthRejected).not.toHaveBeenCalled();
  });
});
