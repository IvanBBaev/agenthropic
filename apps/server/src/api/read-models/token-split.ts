/**
 * The token split of a usage group and its cache-hit ratio (2026-12-26).
 *
 * This is the one place the ratio is computed: the cost summary serves it and
 * every client prints it as served.
 */
import type { TokenBucket, TokenBucketsDto } from '@agenthropic/shared';

/** The DTO field each stored bucket is served as. */
const FIELD_OF: Readonly<Record<TokenBucket, keyof TokenBucketsDto>> = {
  input: 'input',
  output: 'output',
  cache_read: 'cacheRead',
  cache_write_5m: 'cacheWrite5m',
  cache_write_1h: 'cacheWrite1h',
};

export function emptySplit(): TokenBucketsDto {
  return { input: 0, output: 0, cacheRead: 0, cacheWrite5m: 0, cacheWrite1h: 0 };
}

export function addToSplit(split: TokenBucketsDto, bucket: TokenBucket, tokens: number): void {
  split[FIELD_OF[bucket]] += tokens;
}

/**
 * The share of the prompt tokens that was read from the prompt cache:
 *
 *     cacheRead / (input + cacheWrite5m + cacheWrite1h + cacheRead)
 *
 * The denominator is every token of the prompt, whichever way it was billed;
 * output tokens are in neither part. Null when there are no prompt tokens.
 *
 * Null too when the counts cannot be a part and its whole, which takes a
 * negative count in a damaged ledger. The damage stays visible in the counts,
 * which are served as they are; a ratio over 1 would break the response schema
 * and lose the whole summary.
 */
export function cacheHitRatio(split: TokenBucketsDto): number | null {
  const { input, cacheRead, cacheWrite5m, cacheWrite1h } = split;
  const prompt = input + cacheWrite5m + cacheWrite1h + cacheRead;
  return prompt > 0 && cacheRead >= 0 && cacheRead <= prompt ? cacheRead / prompt : null;
}
