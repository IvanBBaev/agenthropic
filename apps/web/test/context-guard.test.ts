/** `isContext` (LIM-2): every printed figure is a number; an unknown window is an explicit null. */
import { describe, expect, it } from 'vitest';
import { isContext } from '../src/dto-guards';
import { context, contextRequest } from './fixtures';

type Body = Record<string, unknown>;

/** The fixture with the value at a dotted path replaced; `undefined` removes it. */
function withValue(path: string, value: unknown): Body {
  const body = structuredClone(context()) as unknown as Body;
  const keys = path.split('.');
  const last = keys.pop() as string;
  const holder = keys.reduce<Body>((node, key) => node[key] as Body, body);
  if (value === undefined) delete holder[last];
  else holder[last] = value;
  return body;
}

describe('isContext', () => {
  it('accepts an answer, an empty one, an unknown window and coverage', () => {
    expect(isContext(withValue('from', null))).toBe(true);
    expect(isContext(context({ largest: null, agents: [], requests: [] }) as unknown as Body)).toBe(
      true,
    );
    const unknown = contextRequest({ window: { tokens: null, source: 'default' } });
    expect(isContext(withValue('largest', unknown))).toBe(true);
    expect(
      isContext(
        withValue('coverage', { sessionsExcluded: 1, sessionsQuarantined: 0, sessionsStale: 1 }),
      ),
    ).toBe(true);
  });

  it.each([
    'requestCount',
    'agentCount',
    'largest',
    'largest.context',
    'largest.tokens',
    'largest.tokens.cacheWrite',
    'largest.window',
    'largest.window.tokens',
    'agents',
    'agents.0.requests',
    'agents.0.latest',
    'agents.0.largest.context',
    'requests',
    'requests.1.tokens.input',
    'settings',
    'settings.autoCompact',
    'untimedUsage',
  ])('refuses a body without %s', (path) => {
    expect(isContext(withValue(path, undefined))).toBe(false);
  });

  it('refuses a coverage block it cannot read', () => {
    expect(isContext(withValue('coverage', {}))).toBe(false);
  });
});
