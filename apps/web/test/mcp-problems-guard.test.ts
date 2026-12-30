/** `isMcpProblems` (LAT-8): every printed figure is a number, and a missing name is an explicit null. */
import { describe, expect, it } from 'vitest';
import { isMcpProblems } from '../src/dto-guards';
import { mcpProblems } from './fixtures';

type Body = Record<string, unknown>;

/** The fixture with the value at a dotted path replaced; `undefined` removes it. */
function withValue(path: string, value: unknown): Body {
  const body = structuredClone(mcpProblems()) as unknown as Body;
  const keys = path.split('.');
  const last = keys.pop() as string;
  const holder = keys.reduce<Body>((node, key) => node[key] as Body, body);
  if (value === undefined) delete holder[last];
  else holder[last] = value;
  return body;
}

describe('isMcpProblems', () => {
  it('accepts rows, none, what was not recorded, and coverage', () => {
    expect(isMcpProblems(mcpProblems() as unknown as Body)).toBe(true);
    expect(isMcpProblems(withValue('servers', []))).toBe(true);
    expect(isMcpProblems(withValue('servers.0.server', null))).toBe(true);
    expect(isMcpProblems(withValue('servers.0.lastErrorCode', null))).toBe(true);
    const coverage = { sessionsExcluded: 1, sessionsQuarantined: 0, sessionsStale: 1 };
    expect(isMcpProblems(withValue('coverage', coverage))).toBe(true);
  });

  it.each([
    'from',
    'until',
    'sessionCount',
    'times',
    'serverCount',
    'servers',
    'servers.0.server',
    'servers.0.sessions',
    'servers.0.pendingSessions',
    'servers.0.failedSessions',
    'servers.0.pendingTimes',
    'servers.0.failedTimes',
    'servers.0.lastErrorCode',
    'servers.0.lastAt',
    'servers.0.lastSessionId',
  ])('refuses a body without %s', (path) => {
    expect(isMcpProblems(withValue(path, undefined))).toBe(false);
  });

  it('refuses a coverage block it cannot read', () => {
    expect(isMcpProblems(withValue('coverage', {}))).toBe(false);
  });
});
