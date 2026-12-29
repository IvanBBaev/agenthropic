/**
 * The hook health DTO (HK-1). The load-bearing assertions: a run may name no
 * script, event or exit code, a hook carries nothing but its label, and nothing
 * undeclared passes.
 */
import { describe, expect, it } from 'vitest';
import { Value } from '@sinclair/typebox/value';
import { type HookHealthDto, HookHealthSchema } from '../src/index';

const counts = { runs: 2, succeeded: 0, errors: 2, cancelled: 0, timedOut: 0 };
const time = { ms: 40, runs: 1 };
const lastAt = '2026-12-01T10:05:00.000Z';

const health: HookHealthDto = {
  sessionId: null,
  project: null,
  from: '2026-12-01T10:00:00.000Z',
  until: '2026-12-01T11:00:00.000Z',
  ...counts,
  time,
  asyncRuns: 0,
  unnamedRuns: 0,
  groupCount: 1,
  sessionCount: 1,
  toolCallCount: 1,
  toolCallTime: time,
  groups: [
    {
      label: 'guard.sh',
      event: 'PreToolUse',
      isAsync: false,
      exitCode: 127,
      ...counts,
      time,
      sessions: 1,
      lastAt,
    },
  ],
  sessions: [{ sessionId: 's', project: 'p', ...counts, time, lastAt }],
  toolCalls: [
    {
      toolUseId: 't',
      sessionId: 's',
      agentId: 'a',
      toolName: 'Bash',
      runs: 2,
      errors: 2,
      time,
      lastAt,
    },
  ],
};

const withGroup = (changes: object): unknown => ({
  ...health,
  groups: health.groups.map((group) => ({ ...group, ...changes })),
});

describe('HookHealthSchema', () => {
  it('takes a period, one session, and an answer with coverage', () => {
    expect(Value.Check(HookHealthSchema, health)).toBe(true);
    expect(
      Value.Check(HookHealthSchema, { ...health, sessionId: 's', from: null, until: null }),
    ).toBe(true);
    const coverage = { sessionsExcluded: 1, sessionsQuarantined: 1, sessionsStale: 0 };
    expect(Value.Check(HookHealthSchema, { ...health, coverage })).toBe(true);
  });

  it('takes a run that recorded no script, event or exit code', () => {
    const unknown = { label: null, event: null, exitCode: null, isAsync: true };
    expect(Value.Check(HookHealthSchema, withGroup(unknown))).toBe(true);
  });

  it.each([
    { command: '/home/x/guard.sh --flag' },
    { sessions: 0 },
    { time: { ms: 40 } },
    { exitCode: '127' },
  ])('refuses a group with %j', (changes) => {
    expect(Value.Check(HookHealthSchema, withGroup(changes))).toBe(false);
  });
});
