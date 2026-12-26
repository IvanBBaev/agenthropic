/** The pure half of the Limits page's throughput panel (LIM-1). */
import { describe, expect, it } from 'vitest';
import { MAX_THROUGHPUT_BUCKETS } from '../../../packages/shared/src/index';
import {
  DEFAULT_WINDOW_HOURS,
  THROUGHPUT_WINDOWS,
  buildMinuteChart,
  describeMinutes,
  minuteBarTitle,
  minuteFigure,
  peakOf,
} from '../src/views/limits/all-throughput-model';
import { idleThroughput, throughput } from './fixtures';

const at = '2026-04-02T00:00:00.000Z';

describe('buildMinuteChart', () => {
  it('draws the busiest minute of each bucket, never its sum', () => {
    const [first] = throughput().buckets;
    const wide = throughput({
      bucketSeconds: 600,
      buckets: [{ ...(first as NonNullable<typeof first>), requests: 40 }],
    });
    expect(buildMinuteChart(wide, 'requests')).toMatchObject({
      bars: [{ at, values: [1] }],
      max: 1,
    });
  });

  it('draws each measure on its own and takes the highest bar as the scale', () => {
    const maxOf = (measure: Parameters<typeof buildMinuteChart>[1]) =>
      buildMinuteChart(throughput(), measure).max;
    expect(maxOf('freshInput')).toBe(210);
    expect(maxOf('output')).toBe(120);
    expect(maxOf('cacheRead')).toBe(1500);
    expect(maxOf('requests')).toBe(4);
    expect(maxOf('agents')).toBe(3);
  });

  it('has a scale of zero for an idle window', () => {
    expect(buildMinuteChart(idleThroughput(), 'output').max).toBe(0);
  });
});

describe('words', () => {
  it('counts tokens, requests and agents with their own noun', () => {
    expect(minuteFigure('output', 1)).toBe('1 tokens');
    expect(minuteFigure('requests', 1)).toBe('1 request');
    expect(minuteFigure('agents', 2)).toBe('2 agents');
  });

  it('says that a wide bar shows its busiest minute', () => {
    const bar = { at, values: [3] };
    expect(minuteBarTitle(throughput(), 'agents', bar, 3)).toBe('2026-04-02 00:00 UTC: 3 agents');
    expect(minuteBarTitle(throughput({ bucketSeconds: 240 }), 'agents', bar, 3)).toBe(
      '2026-04-02 00:00 UTC: 3 agents in its busiest minute',
    );
  });

  it('describes a chart with its peak and the window total', () => {
    expect(describeMinutes(throughput(), 'freshInput', undefined)).toBe(
      'Fresh input per minute, one bar for every minute. The highest is 210 tokens, in the minute from 2026-04-02 00:00 UTC. The whole window has 270 tokens.',
    );
    expect(describeMinutes(throughput({ bucketSeconds: 240 }), 'requests', '5m ago')).toBe(
      'Requests per minute, one bar for every 4 minutes, as high as its busiest minute. The highest is 4 requests, in the minute from 2026-04-02 00:01 UTC. The whole window has 5 requests. As read 5m ago.',
    );
  });

  it('gives agents no sum, because one agent works in many minutes', () => {
    expect(describeMinutes(throughput(), 'agents', undefined)).not.toContain('whole window');
  });

  it('says that nothing was recorded instead of a peak of zero', () => {
    for (const measure of ['output', 'requests', 'agents'] as const) {
      expect(peakOf(idleThroughput(), measure)).toBeNull();
      expect(describeMinutes(idleThroughput(), measure, undefined)).toContain(
        'Nothing was recorded in this window.',
      );
    }
  });
});

it('offers the default window, and none shorter than one full chart of minutes', () => {
  const hours = THROUGHPUT_WINDOWS.map((window) => window.hours);
  expect(hours).toContain(DEFAULT_WINDOW_HOURS);
  expect(Math.min(...hours) * 60).toBe(MAX_THROUGHPUT_BUCKETS);
});
