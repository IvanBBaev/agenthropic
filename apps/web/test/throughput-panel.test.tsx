/**
 * The session Throughput panel (2026-12-22). fetch is mocked; nothing here
 * touches a server or the real ~/.claude tree.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { CLOCK_INTERVAL_MS } from '../src/clock';
import { ThroughputPanel } from '../src/views/session/ThroughputPanel';
import {
  OVERSIZE_PARTIAL,
  deferred,
  jsonResponse,
  sessionThroughput,
  throughputAgent,
} from './fixtures';

const fetchMock = vi.fn();
const onAuthRejected = vi.fn();
const SESSION_ID = 'aaaaaaaa-1111-2222-3333-444444444444';

beforeEach(() => {
  fetchMock.mockReset();
  onAuthRejected.mockReset();
  vi.stubGlobal('fetch', fetchMock);
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

function renderPanel() {
  return render(
    <ThroughputPanel token="secret-token" sessionId={SESSION_ID} onAuthRejected={onAuthRejected} />,
  );
}

describe('ThroughputPanel', () => {
  it('reads the session throughput with the Bearer header and draws it', async () => {
    fetchMock.mockResolvedValue(jsonResponse(200, sessionThroughput()));
    renderPanel();
    expect(screen.getByTestId('throughput-loading').textContent).toContain('aaaaaaaa…');
    const chart = await screen.findByRole('img', {
      name: `token throughput for session ${SESSION_ID}`,
    });
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe(`/api/sessions/${SESSION_ID}/throughput`);
    expect(new Headers(init.headers).get('authorization')).toBe('Bearer secret-token');

    // Fresh input: main has 210 then 20, the child 20 in the second bar.
    expect(chart.querySelectorAll('rect')).toHaveLength(3);
    expect(chart.querySelector('g.cat-0 rect title')?.textContent).toBe(
      '2026-04-02 00:00 UTC: main aaaaaaaa… 210 of 210 tokens - 1 agent in this bar',
    );
    expect(chart.querySelector('g.cat-1 rect title')?.textContent).toContain(
      '2 agents in this bar',
    );
    expect(chart.textContent).toContain('2026-04-02 00:01 UTC');

    const summaryId = `throughput-summary-${SESSION_ID}`;
    expect(chart.getAttribute('aria-describedby')).toBe(summaryId);
    expect(document.getElementById(summaryId)?.textContent).toContain(
      'Fresh input per 1 minute, 2 bars',
    );
    expect(screen.getByRole('list', { name: 'throughput legend' }).textContent).toContain(
      'Scan the repo agent-ch… - 20',
    );
    expect(screen.getByTestId('throughput-peak-fresh').textContent).toContain('210');
    expect(screen.getByTestId('throughput-peak-output').textContent).toContain('80');
    expect(screen.getByTestId('throughput-peak-cache').textContent).toContain('1,000');
    expect(screen.getByTestId('throughput-peak-agents').textContent).toContain(
      '2first in 2026-04-02 00:01 UTC',
    );
    expect(screen.getByTestId('throughput-provenance').textContent).toContain(
      'Throughput read just now.',
    );
    expect(screen.queryByTestId('throughput-untimed')).toBeNull();
    expect(screen.queryByTestId('throughput-honesty')).toBeNull();
  });

  it('switches the drawn measure without a new read', async () => {
    fetchMock.mockResolvedValue(jsonResponse(200, sessionThroughput()));
    renderPanel();
    const select = await screen.findByRole('combobox');
    fireEvent.change(select, { target: { value: 'cacheRead' } });
    expect(document.getElementById(`throughput-summary-${SESSION_ID}`)?.textContent).toContain(
      'Cache reads per 1 minute',
    );
    fireEvent.change(select, { target: { value: 'output' } });
    expect(document.getElementById(`throughput-summary-${SESSION_ID}`)?.textContent).toContain(
      'Output per 1 minute',
    );
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('draws a flat chart when the chosen measure is zero everywhere', async () => {
    const zeroOutput = { input: 5, cacheWrite: 0, output: 0, cacheRead: 0 };
    fetchMock.mockResolvedValue(
      jsonResponse(
        200,
        sessionThroughput({
          agents: [throughputAgent({ tokens: zeroOutput })],
          buckets: [
            { at: '2026-04-02T00:00:00.000Z', agents: 1, cells: [{ agent: 0, ...zeroOutput }] },
          ],
        }),
      ),
    );
    renderPanel();
    fireEvent.change(await screen.findByRole('combobox'), { target: { value: 'output' } });
    const chart = screen.getByRole('img');
    expect(chart.querySelectorAll('rect')).toHaveLength(0);
    expect(chart.textContent).toContain('0');
  });

  it('drops the gap between bars once a bar is too narrow to spare it', async () => {
    const tokens = { input: 5, cacheWrite: 0, output: 0, cacheRead: 0 };
    const count = 288;
    fetchMock.mockResolvedValue(
      jsonResponse(
        200,
        sessionThroughput({
          agents: [throughputAgent({ tokens: { ...tokens, input: 5 * count } })],
          buckets: Array.from({ length: count }, (_, index) => ({
            at: new Date(Date.UTC(2026, 3, 2, 0, index)).toISOString(),
            agents: 1,
            cells: [{ agent: 0, ...tokens }],
          })),
        }),
      ),
    );
    renderPanel();
    const chart = await screen.findByRole('img');
    const rects = [...chart.querySelectorAll('rect')];
    expect(rects).toHaveLength(count);
    // 576 drawing units over 288 bars: each bar keeps its full 2 units.
    expect(Number(rects[0]?.getAttribute('width'))).toBe(2);
  });

  it('says an untimed session in words, counts its untimed rows and the honesty pair', async () => {
    fetchMock.mockResolvedValue(
      jsonResponse(
        200,
        sessionThroughput({
          buckets: [],
          agents: [],
          peakMinute: { freshInput: null, output: null, cacheRead: null },
          peakConcurrency: null,
          untimed: { rows: 1, tokens: { input: 5, cacheWrite: 2, output: 3, cacheRead: 9 } },
          partial: OVERSIZE_PARTIAL,
          usageRecordsDropped: 2,
        }),
      ),
    );
    renderPanel();
    expect((await screen.findByTestId('throughput-empty')).textContent).toContain(
      'nothing to draw',
    );
    expect(screen.queryByRole('img')).toBeNull();
    expect(screen.getByTestId('throughput-untimed').textContent).toBe(
      '1 usage row carries no timestamp, so it is on no bar and in no peak: 7 fresh input, 3 output, 9 cache reads.',
    );
    expect(screen.getByTestId('throughput-peak-fresh').textContent).toContain('none');
    expect(screen.getByTestId('throughput-peak-agents').textContent).toContain(
      'no attributed agent has timed usage',
    );
    const honesty = screen.getByTestId('throughput-honesty');
    expect(honesty.textContent).toContain('lower bound');
    expect(honesty.textContent).toContain('2');
  });

  it('names the untimed and honesty notes in the chart description, in order', async () => {
    fetchMock.mockResolvedValue(
      jsonResponse(
        200,
        sessionThroughput({
          untimed: { rows: 3, tokens: { input: 1, cacheWrite: 0, output: 0, cacheRead: 0 } },
          usageRecordsDropped: 1,
        }),
      ),
    );
    renderPanel();
    const chart = await screen.findByRole('img');
    expect(chart.getAttribute('aria-describedby')).toBe(
      `throughput-summary-${SESSION_ID} throughput-untimed-${SESSION_ID} throughput-honesty-${SESSION_ID}`,
    );
    expect(screen.getByTestId('throughput-untimed').textContent).toContain(
      '3 usage rows carry no timestamp, so they are on no bar',
    );
  });

  it('names an untimed row count no read can produce', async () => {
    fetchMock.mockResolvedValue(
      jsonResponse(
        200,
        sessionThroughput({
          untimed: { rows: -1, tokens: { input: 0, cacheWrite: 0, output: 0, cacheRead: 0 } },
        }),
      ),
    );
    renderPanel();
    expect((await screen.findByTestId('throughput-untimed')).textContent).toContain(
      'The count of usage rows with no timestamp is -1, a count that cannot be right.',
    );
  });

  it('answers a 404 with its own sentence and retries on request', async () => {
    fetchMock.mockResolvedValueOnce(jsonResponse(404, { error: 'Session not found.' }));
    fetchMock.mockResolvedValueOnce(jsonResponse(200, sessionThroughput()));
    renderPanel();
    expect((await screen.findByTestId('throughput-error')).textContent).toContain(
      'The database holds no such session',
    );
    fireEvent.click(screen.getByRole('button', { name: 'Retry throughput' }));
    await screen.findByRole('img');
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('frames any other failure with the server sentence', async () => {
    fetchMock.mockResolvedValue(jsonResponse(500, { error: 'Internal server error.' }));
    renderPanel();
    expect((await screen.findByTestId('throughput-error')).textContent).toContain(
      'Could not load throughput: Internal server error.',
    );
  });

  it('names a quarantined session and offers no retry', async () => {
    fetchMock.mockResolvedValue(
      jsonResponse(409, { error: 'rejected', code: 'quarantined', reason: 'no price for m' }),
    );
    renderPanel();
    const error = await screen.findByTestId('throughput-error');
    expect(error.textContent).toContain('ingest quarantined this session: no price for m');
    expect(screen.queryByRole('button', { name: 'Retry throughput' })).toBeNull();
  });

  it('hands a 401 to the shell', async () => {
    fetchMock.mockResolvedValue(jsonResponse(401, { error: 'Unauthorized.' }));
    renderPanel();
    await waitFor(() => expect(onAuthRejected).toHaveBeenCalledTimes(1));
  });

  it('drops a read that lands after the panel is gone', async () => {
    const pending = deferred<Response>();
    fetchMock.mockReturnValue(pending.promise);
    const { unmount } = renderPanel();
    unmount();
    pending.resolve(jsonResponse(401, { error: 'Unauthorized.' }));
    await act(async () => {
      await pending.promise;
    });
    expect(onAuthRejected).not.toHaveBeenCalled();
  });

  it('ages its read, keeps it on screen through a refresh, and re-stamps it', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(Date.UTC(2026, 8, 2, 12, 0, 0));
    try {
      fetchMock.mockResolvedValue(jsonResponse(200, sessionThroughput()));
      renderPanel();
      await act(async () => {
        await vi.advanceTimersByTimeAsync(0);
      });
      await act(async () => {
        await vi.advanceTimersByTimeAsync(CLOCK_INTERVAL_MS * 4);
      });
      const aged = screen.getByTestId('throughput-provenance');
      expect(aged.textContent).toContain('Throughput read 2m ago - remembered, not observed');
      expect(aged.getAttribute('class')).toBe('truncation-banner');
      expect(document.getElementById(`throughput-summary-${SESSION_ID}`)?.textContent).toContain(
        'As read 2m ago.',
      );

      const pending = deferred<Response>();
      fetchMock.mockReturnValueOnce(pending.promise);
      fireEvent.click(screen.getByRole('button', { name: 'Refresh throughput' }));
      // The old read stays while the new one is on its way.
      expect(screen.getByRole('img')).toBeTruthy();
      pending.resolve(jsonResponse(200, sessionThroughput()));
      await act(async () => {
        await vi.advanceTimersByTimeAsync(0);
      });
      expect(screen.getByTestId('throughput-provenance').textContent).toContain(
        'Throughput read just now.',
      );
      expect(fetchMock).toHaveBeenCalledTimes(2);
    } finally {
      vi.useRealTimers();
    }
  });
});
