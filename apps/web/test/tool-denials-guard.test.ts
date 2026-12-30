/** `isToolDenials` (LAT-9): every printed figure is a number, and an unknown tool is an explicit null. */
import { describe, expect, it } from 'vitest';
import { isToolDenials } from '../src/dto-guards';
import { toolDenials } from './fixtures';

type Body = Record<string, unknown>;

/** The fixture with the value at a dotted path replaced; `undefined` removes it. */
function withValue(path: string, value: unknown): Body {
  const body = structuredClone(toolDenials()) as unknown as Body;
  const keys = path.split('.');
  const last = keys.pop() as string;
  const holder = keys.reduce<Body>((node, key) => node[key] as Body, body);
  if (value === undefined) delete holder[last];
  else holder[last] = value;
  return body;
}

const COUNTS = [
  'refused',
  'rule',
  'hook',
  'user',
  'autoMode',
  'autoModeUnavailable',
  'other',
  'interrupted',
  'cancelled',
];

describe('isToolDenials', () => {
  it('accepts rows, none, an unknown tool, a refuser it does not know, and coverage', () => {
    const coverage = { sessionsExcluded: 1, sessionsQuarantined: 0, sessionsStale: 1 };
    for (const body of [
      toolDenials() as unknown as Body,
      withValue('tools', []),
      withValue('latest', []),
      withValue('tools.0.toolName', null),
      withValue('latest.0.toolName', null),
      withValue('latest.0.by', 'a-later-kind'),
      withValue('coverage', coverage),
    ]) {
      expect(isToolDenials(body)).toBe(true);
    }
  });

  it.each([
    'from',
    'until',
    ...COUNTS,
    'sessionCount',
    'sessionsNotRecorded',
    'toolCount',
    'tools',
    'tools.0.toolName',
    ...COUNTS.map((key) => `tools.0.${key}`),
    'latest',
    'latest.0.uuid',
    'latest.0.refusedAt',
    'latest.0.by',
    'latest.0.toolName',
    'latest.0.sessionId',
    'latest.0.agentId',
  ])('refuses a body without %s', (path) => {
    expect(isToolDenials(withValue(path, undefined))).toBe(false);
  });

  it('refuses a coverage block it cannot read', () => {
    expect(isToolDenials(withValue('coverage', {}))).toBe(false);
  });
});
