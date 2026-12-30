/** `isToolLatency` (LAT-2): every printed figure is a number, and a missing time is an explicit null. */
import { describe, expect, it } from 'vitest';
import { isToolLatency } from '../src/dto-guards';
import { toolLatency } from './fixtures';

type Body = Record<string, unknown>;

/** The fixture with the value at a dotted path replaced; `undefined` removes it. */
function withValue(path: string, value: unknown): Body {
  const body = structuredClone(toolLatency()) as unknown as Body;
  const keys = path.split('.');
  const last = keys.pop() as string;
  const holder = keys.reduce<Body>((node, key) => node[key] as Body, body);
  if (value === undefined) delete holder[last];
  else holder[last] = value;
  return body;
}

describe('isToolLatency', () => {
  it('accepts rows, none, what was not recorded, one project and coverage', () => {
    expect(isToolLatency(toolLatency() as unknown as Body)).toBe(true);
    for (const list of ['tools', 'slowest']) {
      expect(isToolLatency(withValue(list, []))).toBe(true);
    }
    for (const path of [
      'tools.0.toolName',
      'tools.0.p50Ms',
      'tools.0.p95Ms',
      'tools.0.longestMs',
      'slowest.0.toolName',
      'slowest.0.project',
    ]) {
      expect(isToolLatency(withValue(path, null))).toBe(true);
    }
    expect(isToolLatency(withValue('project', 'project-1'))).toBe(true);
    const coverage = { sessionsExcluded: 1, sessionsQuarantined: 0, sessionsStale: 1 };
    expect(isToolLatency(withValue('coverage', coverage))).toBe(true);
  });

  it.each([
    'project',
    'from',
    'until',
    'calls',
    'timed',
    'withoutResult',
    'untimed',
    'undated',
    'toolCount',
    'tools',
    'tools.0.toolName',
    'tools.0.calls',
    'tools.0.p50Ms',
    'tools.0.p95Ms',
    'tools.0.longestMs',
    'slowest',
    'slowest.0.toolUseId',
    'slowest.0.toolName',
    'slowest.0.sessionId',
    'slowest.0.project',
    'slowest.0.agentId',
    'slowest.0.calledAt',
    'slowest.0.durationMs',
  ])('refuses a body without %s', (path) => {
    expect(isToolLatency(withValue(path, undefined))).toBe(false);
  });

  it('refuses a coverage block it cannot read', () => {
    expect(isToolLatency(withValue('coverage', {}))).toBe(false);
  });
});
