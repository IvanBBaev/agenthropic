/** `isCompactions` (LIM-5): every printed figure is a number, and an unrecorded one is an explicit null. */
import { describe, expect, it } from 'vitest';
import { isCompactions } from '../src/dto-guards';
import { compactions } from './fixtures';

type Body = Record<string, unknown>;

/** The fixture with the value at a dotted path replaced; `undefined` removes it. */
function withValue(path: string, value: unknown): Body {
  const body = structuredClone(compactions()) as unknown as Body;
  const keys = path.split('.');
  const last = keys.pop() as string;
  const holder = keys.reduce<Body>((node, key) => node[key] as Body, body);
  if (value === undefined) delete holder[last];
  else holder[last] = value;
  return body;
}

describe('isCompactions', () => {
  it('accepts rows, none, unrecorded counts and coverage', () => {
    expect(isCompactions(compactions() as unknown as Body)).toBe(true);
    expect(isCompactions(withValue('sessions', []))).toBe(true);
    expect(isCompactions(withValue('agents', []))).toBe(true);
    expect(isCompactions(withValue('agents.0.latest.tokensBefore', null))).toBe(true);
    expect(isCompactions(withValue('agents.0.latest.tokensAfter', null))).toBe(true);
    expect(
      isCompactions(
        withValue('coverage', { sessionsExcluded: 1, sessionsQuarantined: 0, sessionsStale: 1 }),
      ),
    ).toBe(true);
  });

  it.each([
    'compactionCount',
    'sessionCount',
    'agentCount',
    'thrashingAgentCount',
    'dropped',
    'dropped.tokens',
    'dropped.compactions',
    'duration',
    'duration.ms',
    'duration.compactions',
    'rule',
    'rule.requests',
    'rule.inARow',
    'sessions',
    'sessions.0.sessionId',
    'sessions.0.compactions',
    'sessions.0.agents',
    'sessions.0.thrashingAgents',
    'sessions.0.dropped',
    'agents',
    'agents.0.sessionId',
    'agents.0.compactions',
    'agents.0.thrashing',
    'agents.0.duration',
    'agents.0.latest',
    'agents.0.latest.tokensBefore',
    'agents.0.latest.tokensAfter',
  ])('refuses a body without %s', (path) => {
    expect(isCompactions(withValue(path, undefined))).toBe(false);
  });

  it('refuses a coverage block it cannot read', () => {
    expect(isCompactions(withValue('coverage', {}))).toBe(false);
  });
});
