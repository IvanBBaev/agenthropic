import { describe, expect, it } from 'vitest';
import {
  computeCostUsd,
  dedupeUsageByMessageId,
  hasLongPromptRate,
  isLongPrompt,
  priceUsage,
  PricingError,
} from '../src/index';
import type { DedupedUsage, PricingEntry, TokenBuckets } from '../src/index';

const EPOCH = '2020-01-01T00:00:00.000Z';

/** List-style seed for a fictional model: $3/$15 per MTok, cache-read x0.1, write x1.25 / x2.0. */
function sonnetPricing(effectiveFrom: string = EPOCH): PricingEntry[] {
  return [
    { model: 'claude-sonnet-5', bucket: 'input', usdPerMtok: 3, effectiveFrom },
    { model: 'claude-sonnet-5', bucket: 'output', usdPerMtok: 15, effectiveFrom },
    { model: 'claude-sonnet-5', bucket: 'cache_read', usdPerMtok: 0.3, effectiveFrom },
    { model: 'claude-sonnet-5', bucket: 'cache_write_5m', usdPerMtok: 3.75, effectiveFrom },
    { model: 'claude-sonnet-5', bucket: 'cache_write_1h', usdPerMtok: 6, effectiveFrom },
  ];
}

function usage(
  overrides: Partial<DedupedUsage> = {},
  buckets: Partial<TokenBuckets> = {},
): DedupedUsage {
  return {
    messageId: 'msg_001',
    model: 'claude-sonnet-5',
    timestamp: '2026-07-10T12:00:00.000Z',
    agentId: null,
    usage: {
      input: 0,
      output: 0,
      cacheRead: 0,
      cacheWrite5m: 0,
      cacheWrite1h: 0,
      ...buckets,
    },
    ...overrides,
  };
}

describe('computeCostUsd', () => {
  it('returns 0 for empty usage', () => {
    expect(computeCostUsd([], sonnetPricing())).toBe(0);
  });

  it('computes a hand-checked per-bucket total for one message', () => {
    // 1 MTok input ($3) + 0.2 MTok output ($3) + 10 MTok cache-read ($3)
    // + 0.4 MTok cache-write-5m ($1.50) + 0.5 MTok cache-write-1h ($3) = $13.50
    const entry = usage(
      {},
      {
        input: 1_000_000,
        output: 200_000,
        cacheRead: 10_000_000,
        cacheWrite5m: 400_000,
        cacheWrite1h: 500_000,
      },
    );
    expect(computeCostUsd([entry], sonnetPricing())).toBeCloseTo(13.5, 10);
  });

  it('sums across messages and models', () => {
    const pricing: PricingEntry[] = [
      ...sonnetPricing(),
      { model: 'claude-haiku-4-5', bucket: 'input', usdPerMtok: 1, effectiveFrom: EPOCH },
      { model: 'claude-haiku-4-5', bucket: 'output', usdPerMtok: 5, effectiveFrom: EPOCH },
    ];
    const entries = [
      usage({ messageId: 'm1' }, { input: 2_000_000 }), // $6.00
      usage(
        { messageId: 'm2', model: 'claude-haiku-4-5' },
        { input: 1_000_000, output: 1_000_000 },
      ), // $6.00
    ];
    expect(computeCostUsd(entries, pricing)).toBeCloseTo(12, 10);
  });

  it('resolves the OLD rate strictly before a price change and the NEW rate at/after (WP-C2)', () => {
    const changeAt = '2026-09-01T00:00:00.000Z';
    const pricing: PricingEntry[] = [
      { model: 'claude-sonnet-5', bucket: 'input', usdPerMtok: 2, effectiveFrom: EPOCH },
      { model: 'claude-sonnet-5', bucket: 'input', usdPerMtok: 3, effectiveFrom: changeAt },
    ];
    const oneMtokInput = (timestamp: string) =>
      computeCostUsd([usage({ timestamp }, { input: 1_000_000 })], pricing);

    expect(oneMtokInput('2026-08-31T23:59:59.999Z')).toBeCloseTo(2, 10); // old rate before
    expect(oneMtokInput(changeAt)).toBeCloseTo(3, 10); // new rate exactly at
    expect(oneMtokInput('2026-10-01T00:00:00.000Z')).toBeCloseTo(3, 10); // new rate after
  });

  it('picks the latest applicable row regardless of pricing-table order', () => {
    const pricing: PricingEntry[] = [
      {
        model: 'claude-sonnet-5',
        bucket: 'input',
        usdPerMtok: 5,
        effectiveFrom: '2026-06-01T00:00:00Z',
      },
      { model: 'claude-sonnet-5', bucket: 'input', usdPerMtok: 2, effectiveFrom: EPOCH },
      {
        model: 'claude-sonnet-5',
        bucket: 'input',
        usdPerMtok: 9,
        effectiveFrom: '2027-01-01T00:00:00Z',
      },
    ];
    const entry = usage({}, { input: 1_000_000 }); // 2026-07-10 -> the $5 row
    expect(computeCostUsd([entry], pricing)).toBeCloseTo(5, 10);
  });

  it('throws on an unknown model id — never silently prices at $0', () => {
    const entry = usage({ model: 'claude-unknown-99' }, { input: 1 });
    expect(() => computeCostUsd([entry], sonnetPricing())).toThrow(PricingError);
    expect(() => computeCostUsd([entry], sonnetPricing())).toThrow(/unknown model id/);
  });

  it('throws when a nonzero bucket has no price row for the model', () => {
    const pricing: PricingEntry[] = [
      { model: 'claude-sonnet-5', bucket: 'input', usdPerMtok: 3, effectiveFrom: EPOCH },
    ];
    const entry = usage({}, { input: 10, output: 10 });
    expect(() => computeCostUsd([entry], pricing)).toThrow(PricingError);
    expect(() => computeCostUsd([entry], pricing)).toThrow(/no price for bucket "output"/);
  });

  it('throws when no price row is effective yet at the usage timestamp', () => {
    const pricing: PricingEntry[] = [
      {
        model: 'claude-sonnet-5',
        bucket: 'input',
        usdPerMtok: 3,
        effectiveFrom: '2027-01-01T00:00:00Z',
      },
    ];
    const entry = usage({}, { input: 10 });
    expect(() => computeCostUsd([entry], pricing)).toThrow(/no price effective at/);
  });

  it('ignores zero-token buckets (they need no price row)', () => {
    const pricing: PricingEntry[] = [
      { model: 'claude-sonnet-5', bucket: 'output', usdPerMtok: 15, effectiveFrom: EPOCH },
    ];
    const entry = usage({}, { output: 100_000 });
    expect(computeCostUsd([entry], pricing)).toBeCloseTo(1.5, 10);
  });

  it('prices <synthetic> at $0 only via explicit seed rows, not via a fallback', () => {
    const syntheticSeed: PricingEntry[] = (
      ['input', 'output', 'cache_read', 'cache_write_5m', 'cache_write_1h'] as const
    ).map((bucket) => ({ model: '<synthetic>', bucket, usdPerMtok: 0, effectiveFrom: EPOCH }));

    const entry = usage({ model: '<synthetic>' }, { input: 500, output: 500 });
    expect(computeCostUsd([entry], syntheticSeed)).toBe(0);
    // Without the seed rows the same entry must throw, proving no fallback exists.
    expect(() => computeCostUsd([entry], sonnetPricing())).toThrow(PricingError);
  });

  it('throws on a negative or non-finite pricing rate', () => {
    const bad: PricingEntry[] = [
      { model: 'claude-sonnet-5', bucket: 'input', usdPerMtok: -1, effectiveFrom: EPOCH },
    ];
    expect(() => computeCostUsd([], bad)).toThrow(PricingError);
    const nan: PricingEntry[] = [
      { model: 'claude-sonnet-5', bucket: 'input', usdPerMtok: Number.NaN, effectiveFrom: EPOCH },
    ];
    expect(() => computeCostUsd([], nan)).toThrow(/non-negative finite/);
  });

  it('throws on an unparsable pricing effectiveFrom', () => {
    const bad: PricingEntry[] = [
      { model: 'claude-sonnet-5', bucket: 'input', usdPerMtok: 3, effectiveFrom: 'not-a-date' },
    ];
    expect(() => computeCostUsd([], bad)).toThrow(RangeError);
  });

  it('throws on an unparsable usage timestamp', () => {
    const entry = usage({ timestamp: 'garbage' }, { input: 1 });
    expect(() => computeCostUsd([entry], sonnetPricing())).toThrow(/unparsable ISO-8601/);
  });

  it('dedupe -> cost pipeline: duplicated raw lines do not inflate the bill', () => {
    const raw = Array.from({ length: 3 }, () => ({
      messageId: 'msg_dup',
      model: 'claude-sonnet-5',
      timestamp: '2026-07-10T12:00:00.000Z',
      usage: { input: 1_000_000, output: 0, cacheRead: 0, cacheWrite5m: 0, cacheWrite1h: 0 },
    }));
    const total = computeCostUsd(dedupeUsageByMessageId(raw), sonnetPricing());
    expect(total).toBeCloseTo(3, 10); // naive summation would report $9
  });

  /**
   * claude-haiku-5-5 is tiered by prompt length: a request over 100,000 prompt
   * tokens is charged at the long-prompt rate, whole.
   */
  describe('claude-haiku-5-5 long-prompt rate', () => {
    const RATES = [
      ['input', 0.1, 0.5],
      ['output', 0.5, 2.5],
      ['cache_read', 0.01, 0.05],
      ['cache_write_5m', 0.125, 0.625],
      ['cache_write_1h', 0.2, 1],
    ] as const;
    const haiku55Pricing = (): PricingEntry[] =>
      RATES.map(([bucket, usdPerMtok, usdPerMtokLong]) => ({
        model: 'claude-haiku-5-5',
        bucket,
        usdPerMtok,
        usdPerMtokLong,
        effectiveFrom: EPOCH,
      }));
    const baseOnly = (): PricingEntry[] =>
      haiku55Pricing().map((entry) => ({ ...entry, usdPerMtokLong: null }));
    const haiku = (buckets: Partial<TokenBuckets>): DedupedUsage =>
      usage({ messageId: 'msg_haiku', model: 'claude-haiku-5-5' }, buckets);

    it('prices a prompt under 100k tokens at the base-tier rates', () => {
      // 20k input ($0.002) + 50k cache read ($0.0005) + 8k 5m write ($0.001)
      // + 2k 1h write ($0.0004) + 10k output ($0.005) = $0.0089
      const entry = haiku({
        input: 20_000,
        cacheRead: 50_000,
        cacheWrite5m: 8_000,
        cacheWrite1h: 2_000,
        output: 10_000,
      });
      expect(computeCostUsd([entry], haiku55Pricing())).toBeCloseTo(0.0089, 12);
    });

    it('prices a prompt of exactly 100,000 tokens at the base tier (the limit is inclusive)', () => {
      // 10k input ($0.001) + 70k cache read ($0.0007) + 15k 5m write ($0.001875)
      // + 5k 1h write ($0.001) + 1k output ($0.0005) = $0.005075
      const entry = haiku({
        input: 10_000,
        cacheRead: 70_000,
        cacheWrite5m: 15_000,
        cacheWrite1h: 5_000,
        output: 1_000,
      });
      expect(computeCostUsd([entry], haiku55Pricing())).toBeCloseTo(0.005075, 12);
    });

    it('prices every bucket of a 100,001-token prompt at the long-prompt rate, output included', () => {
      // 1 input ($0.0000005) + 80k cache read ($0.004) + 10k 5m write ($0.00625)
      // + 10k 1h write ($0.01) + 1k output ($0.0025) = $0.0227505
      const entry = haiku({
        input: 1,
        cacheRead: 80_000,
        cacheWrite5m: 10_000,
        cacheWrite1h: 10_000,
        output: 1_000,
      });
      expect(computeCostUsd([entry], haiku55Pricing())).toBeCloseTo(0.0227505, 12);
    });

    it('judges each request on its own, never the sum', () => {
      const small = haiku({ input: 60_000 });
      const other = { ...small, messageId: 'msg_other' };
      expect(computeCostUsd([small, other], haiku55Pricing())).toBeCloseTo(0.012, 12);
    });

    it('counts every cache bucket toward the prompt, but not output', () => {
      for (const bucket of ['input', 'cacheRead', 'cacheWrite5m', 'cacheWrite1h'] as const) {
        expect(isLongPrompt('claude-haiku-5-5', haiku({ [bucket]: 100_001 }).usage)).toBe(true);
        expect(isLongPrompt('claude-haiku-5-5', haiku({ [bucket]: 100_000 }).usage)).toBe(false);
      }
      expect(
        computeCostUsd([haiku({ input: 1_000, output: 200_000 })], haiku55Pricing()),
      ).toBeCloseTo(0.1001, 12);
    });

    it('never charges a long prompt at the base rate when the row has no long-prompt rate', () => {
      const entry = haiku({ input: 100_001, output: 9 });
      expect(() => computeCostUsd([entry], baseOnly())).toThrow(PricingError);
      expect(() => computeCostUsd([entry], baseOnly())).toThrow(
        /no long-prompt rate, and the prompt of message "msg_haiku" is over the base tier/,
      );
      expect(priceUsage([entry], baseOnly())).toEqual({ costUsd: 0, unpricedTokens: 100_010 });
    });

    it.each([-1, Number.NaN, Number.POSITIVE_INFINITY])(
      'rejects a long-prompt rate of %s',
      (usdPerMtokLong) => {
        const pricing = haiku55Pricing().map((entry) => ({ ...entry, usdPerMtokLong }));
        expect(() => priceUsage([haiku({ input: 1 })], pricing)).toThrow(
          /usdPerMtokLong must be a non-negative finite number/,
        );
      },
    );

    it('names the tiered models', () => {
      expect(hasLongPromptRate('claude-haiku-5-5')).toBe(true);
      expect(hasLongPromptRate('claude-sonnet-5')).toBe(false);
    });

    it('leaves untiered models unlimited', () => {
      const entry = usage({}, { cacheRead: 1_000_000 });
      expect(computeCostUsd([entry], sonnetPricing())).toBeCloseTo(0.3, 10);
    });
  });
});

describe('priceUsage (R2 - the ingest-side price never halts on a missing price)', () => {
  it('equals computeCostUsd with nothing unpriced when every bucket resolves', () => {
    const entry = usage({}, { input: 1_000_000, output: 1_000_000, cacheRead: 1_000_000 });
    expect(priceUsage([entry], sonnetPricing())).toEqual({
      costUsd: computeCostUsd([entry], sonnetPricing()),
      unpricedTokens: 0,
    });
  });

  it('counts every token of an unknown model as unpriced and prices the rest', () => {
    const known = usage({ messageId: 'msg_known' }, { input: 1_000_000 });
    const unknown = usage(
      { messageId: 'msg_unknown', model: 'claude-unknown-99' },
      { input: 10, output: 20, cacheRead: 30, cacheWrite5m: 40, cacheWrite1h: 50 },
    );
    const priced = priceUsage([known, unknown], sonnetPricing());
    expect(priced.costUsd).toBeCloseTo(3, 10);
    expect(priced.unpricedTokens).toBe(150);
  });

  it('counts only the bucket that has no price row, pricing its siblings', () => {
    const pricing: PricingEntry[] = [
      { model: 'claude-sonnet-5', bucket: 'input', usdPerMtok: 3, effectiveFrom: EPOCH },
    ];
    const priced = priceUsage([usage({}, { input: 1_000_000, output: 7 })], pricing);
    expect(priced.costUsd).toBeCloseTo(3, 10);
    expect(priced.unpricedTokens).toBe(7);
  });

  it('counts a bucket whose only rate is not yet effective at the usage timestamp', () => {
    const priced = priceUsage([usage({}, { input: 42 })], sonnetPricing('2027-01-01T00:00:00Z'));
    expect(priced).toEqual({ costUsd: 0, unpricedTokens: 42 });
  });

  it('still halts on a malformed pricing table', () => {
    const pricing: PricingEntry[] = [
      { model: 'claude-sonnet-5', bucket: 'input', usdPerMtok: -1, effectiveFrom: EPOCH },
    ];
    expect(() => priceUsage([usage({}, { input: 1 })], pricing)).toThrow(PricingError);
  });
});
