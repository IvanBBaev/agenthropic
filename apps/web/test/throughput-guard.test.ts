/**
 * `isSessionThroughput` (2026-12-22): every figure the panel sums or prints
 * is held to a number; null peaks pass, because the panel says them in words.
 */
import { describe, expect, it } from 'vitest';
import { isSessionThroughput } from '../src/dto-guards';
import { OVERSIZE_PARTIAL, sessionThroughput } from './fixtures';

function body(value: unknown): Record<string, unknown> {
  return value as Record<string, unknown>;
}

function without(key: string, value: Record<string, unknown> = body(sessionThroughput())) {
  const rest = { ...value };
  delete rest[key];
  return rest;
}

describe('isSessionThroughput', () => {
  it('accepts a populated read, an empty one and a partial one', () => {
    expect(isSessionThroughput(body(sessionThroughput()))).toBe(true);
    expect(
      isSessionThroughput(
        body(
          sessionThroughput({
            buckets: [],
            agents: [],
            peakMinute: { freshInput: null, output: null, cacheRead: null },
            peakConcurrency: null,
            partial: OVERSIZE_PARTIAL,
          }),
        ),
      ),
    ).toBe(true);
  });

  it.each([
    'bucketSeconds',
    'buckets',
    'agents',
    'peakMinute',
    'peakConcurrency',
    'timed',
    'untimed',
    'usageRecordsDropped',
  ])('refuses a body with no `%s`', (key) => {
    expect(isSessionThroughput(without(key))).toBe(false);
  });

  it('refuses a bucket with no agent count, a cell with no kind or no index', () => {
    const read = sessionThroughput();
    const bucket = read.buckets[0]!;
    const cell = bucket.cells[0]!;
    const withBucket = (value: unknown) => body({ ...read, buckets: [value] });
    expect(isSessionThroughput(withBucket(without('agents', body(bucket))))).toBe(false);
    expect(isSessionThroughput(withBucket({ ...bucket, cells: {} }))).toBe(false);
    for (const key of ['agent', 'input', 'cacheWrite', 'output', 'cacheRead']) {
      expect(
        isSessionThroughput(withBucket({ ...bucket, cells: [without(key, body(cell))] })),
      ).toBe(false);
    }
  });

  it('refuses a series without its token kinds', () => {
    const read = sessionThroughput();
    const agent = read.agents[0]!;
    expect(isSessionThroughput(body({ ...read, agents: [without('tokens', body(agent))] }))).toBe(
      false,
    );
    expect(
      isSessionThroughput(
        body({ ...read, agents: [{ ...agent, tokens: without('output', body(agent.tokens)) }] }),
      ),
    ).toBe(false);
  });

  it('refuses a present peak with no figure, and a peak that is not a record', () => {
    const read = sessionThroughput();
    for (const key of ['freshInput', 'output', 'cacheRead']) {
      expect(
        isSessionThroughput(body({ ...read, peakMinute: { ...read.peakMinute, [key]: {} } })),
      ).toBe(false);
    }
    expect(isSessionThroughput(body({ ...read, peakConcurrency: { at: 'x' } }))).toBe(false);
    expect(isSessionThroughput(body({ ...read, peakConcurrency: 3 }))).toBe(false);
  });

  it('refuses `timed` or `untimed` without their figures', () => {
    const read = sessionThroughput();
    expect(isSessionThroughput(body({ ...read, timed: without('input', body(read.timed)) }))).toBe(
      false,
    );
    expect(
      isSessionThroughput(body({ ...read, untimed: without('rows', body(read.untimed)) })),
    ).toBe(false);
    expect(isSessionThroughput(body({ ...read, untimed: { rows: 1, tokens: {} } }))).toBe(false);
  });
});
