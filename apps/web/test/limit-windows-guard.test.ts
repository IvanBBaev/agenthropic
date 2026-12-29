/** `isLimitWindows` (LIM-4): a window that is not open says so with explicit nulls. */
import { describe, expect, it } from 'vitest';
import { isLimitWindows } from '../src/dto-guards';
import { limitWindow, limitWindows } from './fixtures';

type Body = Record<string, unknown>;

/** The fixture with the value at a dotted path replaced; `undefined` removes it. */
function withValue(path: string, value: unknown): Body {
  const body = structuredClone(limitWindows()) as unknown as Body;
  const keys = path.split('.');
  const last = keys.pop() as string;
  const holder = keys.reduce<Body>((node, key) => node[key] as Body, body);
  if (value === undefined) delete holder[last];
  else holder[last] = value;
  return body;
}

const closed = (state: 'idle' | 'unknown') =>
  limitWindow({ state, startsAt: null, resetsAt: null, anchor: null, usage: null });

describe('isLimitWindows', () => {
  it('accepts open windows, closed ones, no snapshot and coverage', () => {
    expect(isLimitWindows(limitWindows() as unknown as Body)).toBe(true);
    expect(isLimitWindows(withValue('windows', [closed('idle'), closed('unknown')]))).toBe(true);
    expect(isLimitWindows(withValue('windows.0.anchor', null))).toBe(true);
    expect(isLimitWindows(withValue('snapshot', null))).toBe(true);
    expect(isLimitWindows(withValue('snapshot.limits.0.resetsAt', null))).toBe(true);
    expect(
      isLimitWindows(
        withValue('coverage', { sessionsExcluded: 1, sessionsQuarantined: 0, sessionsStale: 1 }),
      ),
    ).toBe(true);
  });

  it.each([
    'at',
    'untimedUsage',
    'windows',
    'windows.0.window',
    'windows.0.state',
    'windows.0.anchor',
    'windows.0.anchor.seenAt',
    'windows.0.startsAt',
    'windows.0.resetsAt',
    'windows.0.usage',
    'windows.0.usage.requests',
    'windows.0.usage.tokens',
    'windows.0.usage.tokens.input',
    'windows.0.usage.tokens.cacheWrite',
    'windows.0.usage.tokens.output',
    'windows.0.usage.tokens.cacheRead',
    'snapshot',
    'snapshot.at',
    'snapshot.limits',
    'snapshot.limits.0.kind',
    'snapshot.limits.0.percent',
  ])('refuses a body without %s', (path) => {
    expect(isLimitWindows(withValue(path, undefined))).toBe(false);
  });

  it('refuses a coverage block it cannot read', () => {
    expect(isLimitWindows(withValue('coverage', {}))).toBe(false);
  });
});
