/** `isThroughput` (LIM-1): every drawn or printed figure is a number; null peaks pass. */
import { describe, expect, it } from 'vitest';
import { isThroughput } from '../src/dto-guards';
import { idleThroughput, throughput } from './fixtures';

type Body = Record<string, unknown>;

/** The fixture with the value at a dotted path replaced; `undefined` removes it. */
function withValue(path: string, value: unknown): Body {
  const body = structuredClone(throughput()) as unknown as Body;
  const keys = path.split('.');
  const last = keys.pop() as string;
  const holder = keys.reduce<Body>((node, key) => node[key] as Body, body);
  if (value === undefined) delete holder[last];
  else holder[last] = value;
  return body;
}

describe('isThroughput', () => {
  it('accepts a busy window, an idle one and one with coverage', () => {
    expect(isThroughput(withValue('from', '2026-04-02T00:00:00.000Z'))).toBe(true);
    expect(isThroughput(idleThroughput() as unknown as Body)).toBe(true);
    expect(
      isThroughput(
        withValue('coverage', { sessionsExcluded: 1, sessionsQuarantined: 0, sessionsStale: 1 }),
      ),
    ).toBe(true);
  });

  it.each([
    'bucketSeconds',
    'requests',
    'untimedUsage',
    'tokens',
    'tokens.cacheWrite',
    'buckets',
    'buckets.1.busiest',
    'buckets.0.busiest.freshInput',
    'buckets.0.busiest.output',
    'buckets.0.busiest.cacheRead',
    'buckets.0.busiest.requests',
    'buckets.0.busiest.agents',
    'peakMinute',
    'peakMinute.freshInput',
    'peakMinute.output.tokens',
    'peakMinute.cacheRead',
    'peakMinute.requests.requests',
    'peakMinute.agents.agents',
  ])('refuses a body without %s', (path) => {
    expect(isThroughput(withValue(path, undefined))).toBe(false);
  });

  it('refuses a coverage block it cannot read', () => {
    expect(isThroughput(withValue('coverage', {}))).toBe(false);
  });
});
