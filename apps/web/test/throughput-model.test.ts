/**
 * The pure half of the session Throughput panel (2026-12-22): the measure
 * split, the seven-slot fold, the stacking and the prose alternative.
 */
import { describe, expect, it } from 'vitest';
import {
  NAMED_SERIES_SLOTS,
  bucketWidthLabel,
  buildThroughputChart,
  describeThroughput,
  measureOf,
  seriesLabel,
  utcMinuteLabel,
} from '../src/views/session/throughput-model';
import { sessionThroughput, throughputAgent } from './fixtures';

const T = { input: 1, cacheWrite: 2, output: 4, cacheRead: 8 };

describe('measureOf', () => {
  it('folds cache writes into fresh input and keeps cache reads apart', () => {
    expect(measureOf(T, 'freshInput')).toBe(3);
    expect(measureOf(T, 'output')).toBe(4);
    expect(measureOf(T, 'cacheRead')).toBe(8);
  });
});

describe('seriesLabel', () => {
  it('names a series like the tree: description, else type, then the short id', () => {
    expect(seriesLabel(throughputAgent({ agentId: 'agent-child', description: 'Scan' }))).toBe(
      'Scan agent-ch…',
    );
    expect(
      seriesLabel(
        throughputAgent({ agentId: 'abcdefgh-1234', subagentType: 'Explore', description: '  ' }),
      ),
    ).toBe('Explore abcdefgh…');
    expect(seriesLabel(throughputAgent({ agentId: null }))).toBe('unattributed usage');
  });
});

describe('buildThroughputChart', () => {
  it('stacks each bucket per series in the server order', () => {
    const chart = buildThroughputChart(sessionThroughput(), 'freshInput');
    expect(chart.series.map((series) => [series.label, series.className, series.total])).toEqual([
      ['main aaaaaaaa…', 'cat-0', 230],
      ['Scan the repo agent-ch…', 'cat-1', 20],
    ]);
    expect(chart.bars.map((bar) => bar.values)).toEqual([
      [210, 0],
      [20, 20],
    ]);
    expect(chart.max).toBe(210);
    expect(chart.total).toBe(250);
  });

  it(`keeps ${String(NAMED_SERIES_SLOTS)} named series and folds the rest into one band`, () => {
    const agents = Array.from({ length: 10 }, (_, index) =>
      throughputAgent({
        agentId: `agent-${String(index)}`,
        tokens: { input: 0, cacheWrite: 0, output: index + 1, cacheRead: 0 },
      }),
    );
    const throughput = sessionThroughput({
      agents,
      buckets: [
        {
          at: '2026-04-02T00:00:00.000Z',
          agents: 10,
          cells: agents.map((agent, index) => ({ agent: index, ...agent.tokens })),
        },
      ],
    });
    const chart = buildThroughputChart(throughput, 'output');
    // The three smallest (outputs 1, 2, 3) are folded.
    expect(chart.series.map((series) => series.kind)).toEqual([
      ...Array.from({ length: NAMED_SERIES_SLOTS }, () => 'agent'),
      'other',
    ]);
    expect(chart.series.at(-1)).toMatchObject({
      label: 'other 3 series',
      className: 'flow-neutral',
      total: 6,
      members: 3,
    });
    expect(chart.bars[0]?.values.at(-1)).toBe(6);
    expect(chart.total).toBe(55);
  });

  it('gives the last named slot to the earlier of two equal series', () => {
    const agents = Array.from({ length: NAMED_SERIES_SLOTS + 1 }, (_, index) =>
      throughputAgent({ agentId: `agent-${String(index)}`, description: `task ${String(index)}` }),
    );
    const chart = buildThroughputChart(sessionThroughput({ agents, buckets: [] }), 'output');
    expect(chart.series.map((series) => series.label.slice(0, 6))).toEqual([
      ...Array.from({ length: NAMED_SERIES_SLOTS }, (_, index) => `task ${String(index)}`),
      'other ',
    ]);
  });

  it('gives the unattributed series the gap colour, and folds a measure-less series', () => {
    const throughput = sessionThroughput({
      agents: [
        throughputAgent({ tokens: { input: 0, cacheWrite: 0, output: 0, cacheRead: 5 } }),
        throughputAgent({ agentId: null, type: null, tokens: { ...T, output: 3 } }),
      ],
      buckets: [
        {
          at: '2026-04-02T00:00:00.000Z',
          agents: 1,
          cells: [
            { agent: 0, input: 0, cacheWrite: 0, output: 0, cacheRead: 5 },
            { agent: 1, ...T, output: 3 },
          ],
        },
      ],
    });
    const chart = buildThroughputChart(throughput, 'output');
    expect(chart.series).toEqual([
      {
        kind: 'unattributed',
        label: 'unattributed usage',
        className: 'throughput-unattributed',
        total: 3,
        members: 1,
      },
      { kind: 'other', label: 'other 1 series', className: 'flow-neutral', total: 0, members: 1 },
    ]);
  });

  it.each([1.5, -1, 99])('draws a cell whose index (%s) names no series in the fold', (agent) => {
    const throughput = sessionThroughput({
      buckets: [
        {
          at: '2026-04-02T00:00:00.000Z',
          agents: 1,
          cells: [
            { agent: 0, ...T },
            { agent, ...T },
          ],
        },
      ],
    });
    const chart = buildThroughputChart(throughput, 'cacheRead');
    expect(chart.series.at(-1)).toMatchObject({
      kind: 'other',
      label: 'usage naming no series',
      members: 0,
      total: 8,
    });
    expect(chart.bars[0]?.total).toBe(16);
  });
});

describe('utcMinuteLabel', () => {
  it('prints a served instant as its UTC minute and names anything else', () => {
    expect(utcMinuteLabel('2026-04-02T00:01:00.000Z')).toBe('2026-04-02 00:01 UTC');
    expect(utcMinuteLabel('yesterday')).toBe('unreadable time ("yesterday")');
    expect(utcMinuteLabel(7)).toBe('unreadable time (7)');
    expect(utcMinuteLabel(undefined)).toBe('unreadable time (absent)');
  });
});

describe('bucketWidthLabel', () => {
  it('names the width in its largest whole unit', () => {
    expect(bucketWidthLabel(60)).toBe('1 minute');
    expect(bucketWidthLabel(600)).toBe('10 minutes');
    expect(bucketWidthLabel(3600)).toBe('1 hour');
    expect(bucketWidthLabel(7200)).toBe('2 hours');
    expect(bucketWidthLabel(86_400)).toBe('1 day');
    expect(bucketWidthLabel(172_800)).toBe('2 days');
  });
});

describe('describeThroughput', () => {
  it('says what the chart shows, every peak and the concurrency, dated when aged', () => {
    const throughput = sessionThroughput();
    const chart = buildThroughputChart(throughput, 'freshInput');
    expect(describeThroughput(throughput, chart, 'freshInput', '5m ago')).toBe(
      'Fresh input per 1 minute, 2 bars from 2026-04-02 00:00 UTC to 2026-04-02 00:01 UTC: 250 tokens in all, the tallest bar 210. ' +
        'Stacked by series: main aaaaaaaa… 230, Scan the repo agent-ch… 20. ' +
        'Per minute, fresh input peaked at 210 tokens in the minute from 2026-04-02 00:00 UTC; output peaked at 80 tokens in the minute from 2026-04-02 00:01 UTC; cache reads peaked at 1,000 tokens in the minute from 2026-04-02 00:01 UTC. ' +
        'At most 2 agents consumed tokens in one minute, first in the minute from 2026-04-02 00:01 UTC. ' +
        'As read 5m ago.',
    );
  });

  it('names the absences: no timed rows, no peaks, one bar, one agent, an all-folded measure', () => {
    const empty = sessionThroughput({
      buckets: [],
      agents: [],
      peakMinute: { freshInput: null, output: null, cacheRead: null },
      peakConcurrency: null,
    });
    expect(
      describeThroughput(empty, buildThroughputChart(empty, 'output'), 'output', undefined),
    ).toBe(
      'No usage row of this session carries a timestamp, so there is nothing to draw. ' +
        'Per minute, fresh input had no timed minute with any; output had no timed minute with any; cache reads had no timed minute with any. ' +
        'No minute shows an attributed agent consuming tokens.',
    );

    const single = sessionThroughput({
      agents: [throughputAgent({ tokens: { input: 1, cacheWrite: 0, output: 0, cacheRead: 0 } })],
      buckets: [
        {
          at: '2026-04-02T00:00:00.000Z',
          agents: 1,
          cells: [{ agent: 0, input: 1, cacheWrite: 0, output: 0, cacheRead: 0 }],
        },
      ],
      peakConcurrency: { at: '2026-04-02T00:00:00.000Z', agents: 1 },
    });
    const text = describeThroughput(
      single,
      buildThroughputChart(single, 'cacheRead'),
      'cacheRead',
      undefined,
    );
    expect(text).toContain('Cache reads per 1 minute, 1 bar from');
    expect(text).toContain('Stacked by series: none with any of it; other 1 series 0 together.');
    expect(text).toContain('At most 1 agent consumed tokens');
  });
});
