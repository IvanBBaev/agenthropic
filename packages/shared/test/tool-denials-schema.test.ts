/**
 * The refused tool calls DTO (LAT-9). The load-bearing assertions: an interrupted
 * call is not a listed refusal, and a refusal carries no reason or anything undeclared.
 */
import { describe, expect, it } from 'vitest';
import { Value } from '@sinclair/typebox/value';
import { type ToolDenialsDto, ToolDenialsSchema } from '../src/index';

const counts = {
  refused: 2,
  rule: 1,
  hook: 1,
  user: 0,
  autoMode: 0,
  autoModeUnavailable: 0,
  other: 0,
  interrupted: 1,
  cancelled: 0,
};
const denials: ToolDenialsDto = {
  from: '2026-12-01T10:00:00.000Z',
  until: '2026-12-01T11:00:00.000Z',
  ...counts,
  sessionCount: 1,
  sessionsNotRecorded: 0,
  toolCount: 1,
  tools: [{ toolName: 'Bash', ...counts }],
  latest: [
    {
      uuid: 'u',
      refusedAt: '2026-12-01T10:05:00.000Z',
      by: 'hook',
      toolName: 'Bash',
      sessionId: 's',
      agentId: 'a',
    },
  ],
};

const withRow = (list: 'tools' | 'latest', changes: object): unknown => ({
  ...denials,
  [list]: denials[list].map((row) => ({ ...row, ...changes })),
});

describe('ToolDenialsSchema', () => {
  it('takes an answer with and without coverage, and an unknown tool', () => {
    const coverage = { sessionsExcluded: 1, sessionsQuarantined: 1, sessionsStale: 0 };
    for (const value of [
      denials,
      { ...denials, coverage },
      withRow('tools', { toolName: null }),
      withRow('latest', { toolName: null, by: 'other' }),
    ]) {
      expect(Value.Check(ToolDenialsSchema, value)).toBe(true);
    }
  });

  it.each([
    ['tools', { hook: -1 }],
    ['tools', { refused: null }],
    ['latest', { by: 'interrupted' }],
    ['latest', { by: null }],
    ['latest', { reason: 'no' }],
  ] as const)('refuses %s with %j', (list, changes) => {
    expect(Value.Check(ToolDenialsSchema, withRow(list, changes))).toBe(false);
  });
});
