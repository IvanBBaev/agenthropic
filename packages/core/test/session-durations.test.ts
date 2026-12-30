/**
 * How long a session ran (2026-12-30), from the last readable `cost-state`
 * record. Every record below is synthetic.
 */
import { describe, expect, it } from 'vitest';
import { extractSessionDurations, milliseconds } from '../src/parser/session-durations';

const state = (wall: unknown, api: unknown, withoutRetries: unknown, tool: unknown) => ({
  type: 'cost-state',
  totalDuration: wall,
  totalAPIDuration: api,
  totalAPIDurationWithoutRetries: withoutRetries,
  totalToolDuration: tool,
});

describe('extractSessionDurations', () => {
  it('takes all four figures from the last readable record', () => {
    expect(
      extractSessionDurations([
        state(10_000, 6_000, 5_000, 1_000),
        state(90_000, 95_000, 80_000, 0),
        { type: 'user', totalDuration: 1 },
        state('private', -1, 1.5, undefined),
        null,
      ]),
    ).toEqual({ wallMs: 90_000, apiMs: 95_000, apiWithoutRetriesMs: 80_000, toolMs: 0 });
  });

  it('leaves a missing figure null and borrows none from an earlier record', () => {
    expect(
      extractSessionDurations([
        state(10_000, 6_000, 5_000, 1_000),
        state(20_000, null, null, null),
      ]),
    ).toEqual({ wallMs: 20_000, apiMs: null, apiWithoutRetriesMs: null, toolMs: null });
  });

  it('is null for a session that records none', () => {
    expect(extractSessionDurations([])).toBeNull();
  });
});

describe('milliseconds', () => {
  it('reads a non-negative integer and nothing else', () => {
    expect([0, 41, -1, 0.5, Number.NaN, '41', null].map(milliseconds)).toEqual([
      0,
      41,
      null,
      null,
      null,
      null,
      null,
    ]);
  });
});
