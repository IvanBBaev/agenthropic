/**
 * The tool latency DTO (LAT-2). The load-bearing assertions: a tool with no timed
 * call has null times, and a call carries no input, output or anything undeclared.
 */
import { describe, expect, it } from 'vitest';
import { Value } from '@sinclair/typebox/value';
import { type ToolLatencyDto, ToolLatencySchema } from '../src/index';

const counts = { calls: 3, timed: 1, withoutResult: 1, untimed: 1 };
const latency: ToolLatencyDto = {
  project: null,
  from: '2026-12-01T10:00:00.000Z',
  until: '2026-12-01T11:00:00.000Z',
  ...counts,
  undated: 0,
  toolCount: 1,
  tools: [{ toolName: 'Bash', ...counts, p50Ms: 5, p95Ms: 5, longestMs: 5 }],
  slowest: [
    {
      toolUseId: 't',
      toolName: 'Bash',
      sessionId: 's',
      project: 'p',
      agentId: 'a',
      calledAt: '2026-12-01T10:05:00.000Z',
      durationMs: 5,
    },
  ],
};

const withRow = (list: 'tools' | 'slowest', changes: object): unknown => ({
  ...latency,
  [list]: latency[list].map((row) => ({ ...row, ...changes })),
});

describe('ToolLatencySchema', () => {
  it('takes every project, one project, and an answer with coverage', () => {
    const coverage = { sessionsExcluded: 1, sessionsQuarantined: 1, sessionsStale: 0 };
    for (const changes of [{}, { project: 'p' }, { coverage }]) {
      expect(Value.Check(ToolLatencySchema, { ...latency, ...changes })).toBe(true);
    }
  });

  it('takes a tool without a name or a timed call, and a call of no stored session', () => {
    const none = { toolName: null, timed: 0, p50Ms: null, p95Ms: null, longestMs: null };
    expect(Value.Check(ToolLatencySchema, withRow('tools', none))).toBe(true);
    const unknown = { toolName: null, project: null };
    expect(Value.Check(ToolLatencySchema, withRow('slowest', unknown))).toBe(true);
  });

  it.each([
    ['tools', { p50Ms: -1 }],
    ['tools', { p95Ms: 1.5 }],
    ['slowest', { durationMs: null }],
    ['slowest', { input: 'ls' }],
  ] as const)('refuses %s with %j', (list, changes) => {
    expect(Value.Check(ToolLatencySchema, withRow(list, changes))).toBe(false);
  });
});
