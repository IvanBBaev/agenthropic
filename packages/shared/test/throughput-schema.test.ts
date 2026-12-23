/**
 * The session throughput DTO (2026-12-22). The load-bearing assertions: the
 * four token kinds are required everywhere (a figure without its split is the
 * one-number chart the split exists to prevent), peaks are nullable, the
 * honesty pair is required, and nothing undeclared passes.
 */
import { describe, expect, it } from 'vitest';
import { Value } from '@sinclair/typebox/value';
import {
  MAX_THROUGHPUT_BUCKETS,
  SessionThroughputSchema,
  type SessionThroughputDto,
} from '../src/index';

const tokens = { input: 1, cacheWrite: 2, output: 3, cacheRead: 4 };

const valid: SessionThroughputDto = {
  sessionId: 's',
  bucketSeconds: 60,
  buckets: [{ at: '2026-12-01T10:00:00.000Z', agents: 1, cells: [{ agent: 0, ...tokens }] }],
  agents: [{ agentId: 'a', type: 'subagent', subagentType: 'x', description: 'd', tokens }],
  peakMinute: {
    freshInput: { at: '2026-12-01T10:00:00.000Z', tokens: 3 },
    output: null,
    cacheRead: null,
  },
  peakConcurrency: { at: '2026-12-01T10:00:00.000Z', agents: 1 },
  timed: tokens,
  untimed: { rows: 0, tokens: { input: 0, cacheWrite: 0, output: 0, cacheRead: 0 } },
  partial: null,
  usageRecordsDropped: 0,
};

describe('SessionThroughputSchema', () => {
  it('accepts a populated read and an empty one', () => {
    expect(Value.Check(SessionThroughputSchema, valid)).toBe(true);
    expect(
      Value.Check(SessionThroughputSchema, {
        ...valid,
        buckets: [],
        agents: [],
        peakMinute: { freshInput: null, output: null, cacheRead: null },
        peakConcurrency: null,
      }),
    ).toBe(true);
    expect(MAX_THROUGHPUT_BUCKETS).toBe(360);
  });

  it('refuses a cell without its split, an extra field, a sub-minute bucket', () => {
    const partialTokens: Partial<typeof tokens> = { ...tokens };
    delete partialTokens.cacheRead;
    expect(
      Value.Check(SessionThroughputSchema, {
        ...valid,
        buckets: [{ at: 'x', agents: 1, cells: [{ agent: 0, ...partialTokens }] }],
      }),
    ).toBe(false);
    expect(
      Value.Check(SessionThroughputSchema, {
        ...valid,
        buckets: [{ at: 'x', agents: 1, cells: [{ agent: 0, ...tokens, total: 10 }] }],
      }),
    ).toBe(false);
    expect(Value.Check(SessionThroughputSchema, { ...valid, bucketSeconds: 30 })).toBe(false);
    expect(
      Value.Check(SessionThroughputSchema, { ...valid, peakConcurrency: { at: 'x', agents: 0 } }),
    ).toBe(false);
  });

  it('requires the honesty pair', () => {
    const rest: Partial<SessionThroughputDto> = { ...valid };
    delete rest.usageRecordsDropped;
    expect(Value.Check(SessionThroughputSchema, rest)).toBe(false);
  });
});
