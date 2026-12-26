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
  ThroughputSchema,
  type ThroughputDto,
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

/** LIM-1: the all-sessions window beside it. */
const at = '2026-12-01T10:00:00.000Z';
const busiest = { freshInput: 3, output: 3, cacheRead: 4, requests: 1, agents: 1 };
const window: ThroughputDto = {
  from: at,
  until: '2026-12-01T10:01:00.000Z',
  bucketSeconds: 60,
  buckets: [{ at, tokens, requests: 1, busiest }],
  tokens,
  requests: 1,
  peakMinute: {
    freshInput: { at, tokens: 3 },
    output: { at, tokens: 3 },
    cacheRead: { at, tokens: 4 },
    requests: { at, requests: 1 },
    agents: { at, agents: 1 },
  },
  untimedUsage: false,
};

describe('ThroughputSchema', () => {
  it('accepts a populated window, an idle one, and one with coverage', () => {
    const none = { freshInput: null, output: null, cacheRead: null, requests: null, agents: null };
    expect(Value.Check(ThroughputSchema, window)).toBe(true);
    expect(Value.Check(ThroughputSchema, { ...window, peakMinute: none })).toBe(true);
    expect(
      Value.Check(ThroughputSchema, {
        ...window,
        coverage: { sessionsExcluded: 1, sessionsQuarantined: 0, sessionsStale: 0 },
      }),
    ).toBe(true);
  });

  it('refuses a bucket without its busiest minute, an undeclared limit and a missing flag', () => {
    expect(
      Value.Check(ThroughputSchema, { ...window, buckets: [{ at, tokens, requests: 1 }] }),
    ).toBe(false);
    expect(Value.Check(ThroughputSchema, { ...window, limit: 1 })).toBe(false);
    expect(Value.Check(ThroughputSchema, { ...window, untimedUsage: undefined })).toBe(false);
  });
});
