/** `isHookHealth` (HK-1): every printed figure is a number, and an unrecorded one is an explicit null. */
import { describe, expect, it } from 'vitest';
import { isHookHealth } from '../src/dto-guards';
import { hookHealth } from './fixtures';

type Body = Record<string, unknown>;

/** The fixture with the value at a dotted path replaced; `undefined` removes it. */
function withValue(path: string, value: unknown): Body {
  const body = structuredClone(hookHealth()) as unknown as Body;
  const keys = path.split('.');
  const last = keys.pop() as string;
  const holder = keys.reduce<Body>((node, key) => node[key] as Body, body);
  if (value === undefined) delete holder[last];
  else holder[last] = value;
  return body;
}

describe('isHookHealth', () => {
  it('accepts rows, none, unrecorded values, one session and coverage', () => {
    expect(isHookHealth(hookHealth() as unknown as Body)).toBe(true);
    for (const list of ['groups', 'sessions', 'toolCalls']) {
      expect(isHookHealth(withValue(list, []))).toBe(true);
    }
    for (const path of [
      'groups.0.label',
      'groups.0.event',
      'groups.0.exitCode',
      'sessions.0.project',
      'toolCalls.0.toolName',
    ]) {
      expect(isHookHealth(withValue(path, null))).toBe(true);
    }
    expect(isHookHealth(withValue('sessionId', 'session-1'))).toBe(true);
    expect(isHookHealth(withValue('project', 'project-1'))).toBe(true);
    expect(
      isHookHealth(
        withValue('coverage', { sessionsExcluded: 1, sessionsQuarantined: 0, sessionsStale: 1 }),
      ),
    ).toBe(true);
  });

  it.each([
    'sessionId',
    'project',
    'runs',
    'succeeded',
    'errors',
    'cancelled',
    'timedOut',
    'time',
    'time.ms',
    'time.runs',
    'asyncRuns',
    'unnamedRuns',
    'groupCount',
    'sessionCount',
    'toolCallCount',
    'toolCallTime',
    'groups',
    'groups.0.label',
    'groups.0.event',
    'groups.0.isAsync',
    'groups.0.exitCode',
    'groups.0.sessions',
    'groups.0.runs',
    'groups.0.time',
    'sessions',
    'sessions.0.sessionId',
    'sessions.0.project',
    'sessions.0.errors',
    'toolCalls',
    'toolCalls.0.toolUseId',
    'toolCalls.0.sessionId',
    'toolCalls.0.agentId',
    'toolCalls.0.toolName',
    'toolCalls.0.runs',
    'toolCalls.0.errors',
    'toolCalls.0.time',
  ])('refuses a body without %s', (path) => {
    expect(isHookHealth(withValue(path, undefined))).toBe(false);
  });

  it('refuses a coverage block it cannot read', () => {
    expect(isHookHealth(withValue('coverage', {}))).toBe(false);
  });
});
