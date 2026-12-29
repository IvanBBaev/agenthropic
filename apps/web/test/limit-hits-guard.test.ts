/** `isLimitHits` (LIM-3): every printed count is a number, and a missing fact is an explicit null. */
import { describe, expect, it } from 'vitest';
import { isLimitHits } from '../src/dto-guards';
import { limitHits } from './fixtures';

type Body = Record<string, unknown>;

/** The fixture with the value at a dotted path replaced; `undefined` removes it. */
function withValue(path: string, value: unknown): Body {
  const body = structuredClone(limitHits()) as unknown as Body;
  const keys = path.split('.');
  const last = keys.pop() as string;
  const holder = keys.reduce<Body>((node, key) => node[key] as Body, body);
  if (value === undefined) delete holder[last];
  else holder[last] = value;
  return body;
}

describe('isLimitHits', () => {
  it('accepts a log, an empty one, unrecorded facts and coverage', () => {
    expect(isLimitHits(limitHits() as unknown as Body)).toBe(true);
    expect(isLimitHits(withValue('hits', []))).toBe(true);
    expect(isLimitHits(withValue('hits.0.window', null))).toBe(true);
    expect(isLimitHits(withValue('hits.0.overage.using', null))).toBe(true);
    expect(
      isLimitHits(
        withValue('coverage', { sessionsExcluded: 1, sessionsQuarantined: 0, sessionsStale: 1 }),
      ),
    ).toBe(true);
  });

  it.each([
    'hitCount',
    'refusalCount',
    'withoutReset',
    'withoutReset.refusals',
    'hits',
    'hits.0.refusals',
    'hits.0.sessions',
    'hits.0.agents',
    'hits.0.resetsAt',
    'hits.0.first',
    'hits.0.first.sessionId',
    'hits.0.overage',
    'hits.0.overage.using',
  ])('refuses a body without %s', (path) => {
    expect(isLimitHits(withValue(path, undefined))).toBe(false);
  });

  it('refuses a coverage block it cannot read', () => {
    expect(isLimitHits(withValue('coverage', {}))).toBe(false);
  });
});
