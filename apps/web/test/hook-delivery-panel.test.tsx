/** The System page's delivery check (HK-2). fetch is mocked. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { CLOCK_INTERVAL_MS } from '../src/clock';
import { HookDeliveryPanel } from '../src/views/system/HookDeliveryPanel';
import { hookDelivery, hookDeliveryRow, jsonResponse } from './fixtures';

const fetchMock = vi.fn();
const onAuthRejected = vi.fn();

beforeEach(() => {
  fetchMock.mockReset();
  onAuthRejected.mockReset();
  vi.stubGlobal('fetch', fetchMock);
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

type Props = Parameters<typeof HookDeliveryPanel>[0];

function panel(replayEpoch = 0) {
  return (
    <HookDeliveryPanel
      token="secret-token"
      sse={{} as Props['sse']}
      onAuthRejected={onAuthRejected}
      replayEpoch={replayEpoch}
    />
  );
}

const text = (testId: string) => screen.getByTestId(testId).textContent;
const answer = (status: number, body: unknown) =>
  fetchMock.mockImplementation(() => Promise.resolve(jsonResponse(status, body)));
const press = (name: string) => fireEvent.click(screen.getByRole('button', { name }));
const lastUrl = () => fetchMock.mock.lastCall?.[0] as string;

async function show(body = hookDelivery()) {
  answer(200, body);
  const rendered = render(panel());
  await screen.findByTestId('system-delivery');
  return rendered;
}

const rows = () =>
  [
    ...screen
      .getByRole('table', { name: 'own hook delivery by session and event' })
      .querySelectorAll('tbody tr'),
  ].map((row) => [...row.querySelectorAll('td')].map((cell) => cell.textContent));

describe('HookDeliveryPanel', () => {
  it('reads the last 24 hours and says that no event arrived', async () => {
    await show();
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe('/api/hooks/delivery?hours=24&limit=50');
    expect(new Headers(init.headers).get('authorization')).toBe('Bearer secret-token');
    expect(text('system-delivery-provenance')).toContain(
      '2026-04-01 00:30 UTC to 2026-04-02 00:30 UTC, read just now.',
    );
    expect(text('system-delivery-verdict')).toContain('No event arrived.');
    expect(screen.getByTestId('system-delivery-verdict').className).toBe('truncation-banner');
    expect(text('system-delivery-counted')).toContain('12 asynchronous');
    expect(text('system-delivery-history')).toContain('never stored an event');
    expect(text('system-delivery-note')).toContain('never pruned');
    expect(rows()).toEqual([
      [
        'session-1',
        'project-1',
        'Stop',
        '12',
        '0',
        '12',
        '2026-04-02 00:10 UTC',
        'session project',
      ],
    ]);
    for (const absent of ['slice', 'unplaced', 'coverage']) {
      expect(screen.queryByTestId(`system-delivery-${absent}`)).toBeNull();
    }
  });

  it('lists a part of the rows, events without a session and a session not stored', async () => {
    await show(
      hookDelivery({
        received: 14,
        gap: 0,
        receivedWithoutSession: 2,
        rowCount: 3,
        rows: [hookDeliveryRow({ project: null, received: 12, gap: 0 })],
        coverage: { sessionsExcluded: 1, sessionsQuarantined: 0, sessionsStale: 1 },
      }),
    );
    expect(screen.getByTestId('system-delivery-verdict').className).toBe('');
    expect(text('system-delivery-slice')).toBe('Showing 1 of 3 rows, the largest gap first.');
    expect(text('system-delivery-unplaced')).toContain('2 received events named no session');
    expect(text('system-delivery-coverage')).toContain('1 session could not be ingested');
    expect(rows()[0]?.slice(1)).toEqual([
      'session not stored',
      'Stop',
      '12',
      '12',
      'none',
      '2026-04-02 00:10 UTC',
      '',
    ]);
  });

  it('shows no table when there is nothing to compare', async () => {
    await show(hookDelivery({ runs: 0, asyncRuns: 0, gap: 0, rowCount: 0, rows: [] }));
    expect(text('system-delivery-verdict')).toContain('Nothing to compare.');
    expect(screen.queryByTestId('system-delivery-counted')).toBeNull();
    expect(screen.queryByRole('table')).toBeNull();
  });

  it('narrows to a project, keeps it over another period, and widens again', async () => {
    await show();
    press('Delivery of project project-1, Stop row');
    await waitFor(() =>
      expect(lastUrl()).toBe('/api/hooks/delivery?hours=24&project=project-1&limit=50'),
    );
    fireEvent.change(screen.getByLabelText('Deliveries in'), { target: { value: '168' } });
    await waitFor(() =>
      expect(lastUrl()).toBe('/api/hooks/delivery?hours=168&project=project-1&limit=50'),
    );
    press('Check all deliveries');
    await waitFor(() => expect(lastUrl()).toBe('/api/hooks/delivery?hours=168&limit=50'));
    expect(screen.queryByRole('button', { name: 'Check all deliveries' })).toBeNull();
  });

  it('reads one session whole, and leads back when that fails', async () => {
    await show();
    answer(200, hookDelivery({ sessionId: 'session-1', from: null, until: null }));
    press('Delivery of session session-1, Stop row');
    await waitFor(() =>
      expect(text('system-delivery-provenance')).toContain('Session session-1, all of it, read'),
    );
    expect(lastUrl()).toBe('/api/hooks/delivery?session=session-1&limit=50');
    expect(screen.queryByLabelText('Deliveries in')).toBeNull();

    answer(404, { error: 'gone' });
    press('Refresh delivery check');
    await screen.findByTestId('system-delivery-error');
    answer(200, hookDelivery());
    press('Check all deliveries');
    await screen.findByTestId('system-delivery');
    expect(lastUrl()).toBe('/api/hooks/delivery?hours=24&limit=50');
  });

  it('offers a retry after an error', async () => {
    answer(500, { error: 'boom' });
    render(panel());
    expect((await screen.findByTestId('system-delivery-error')).textContent).toContain(
      'Could not load the delivery check: ',
    );
    answer(200, hookDelivery());
    press('Retry delivery check');
    expect(await screen.findByTestId('system-delivery')).toBeDefined();
  });

  it('hands a refused token up', async () => {
    answer(401, {});
    render(panel());
    await waitFor(() => expect(onAuthRejected).toHaveBeenCalledTimes(1));
  });

  it('reads again when a replay ends', async () => {
    const { rerender } = await show();
    rerender(panel(1));
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(2));
  });

  it('drops an answer that arrives after it is gone', async () => {
    let settle: (response: Response) => void = () => undefined;
    fetchMock.mockImplementation(() => new Promise<Response>((resolve) => (settle = resolve)));
    const { unmount } = render(panel());
    unmount();
    await act(async () => {
      settle(jsonResponse(401, {}));
      await Promise.resolve();
    });
    expect(onAuthRejected).not.toHaveBeenCalled();
  });

  it('says that an old read is remembered', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    await show();
    act(() => {
      vi.advanceTimersByTime(CLOCK_INTERVAL_MS + 60 * 60_000);
    });
    expect(screen.getByTestId('system-delivery-provenance').className).toBe('truncation-banner');
    expect(text('system-delivery-provenance')).toContain('events since are not in it');
  });
});
