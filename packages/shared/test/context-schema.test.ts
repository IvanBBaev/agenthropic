/**
 * The context DTO (LIM-2). The load-bearing assertions: a request always
 * carries its split and the window's source, a window may be unknown but never
 * zero, and nothing undeclared passes.
 */
import { describe, expect, it } from 'vitest';
import { Value } from '@sinclair/typebox/value';
import { type ContextDto, type ContextRequestDto, ContextSchema } from '../src/index';

const request: ContextRequestDto = {
  sessionId: 's',
  agentId: 'a',
  at: '2026-12-01T10:00:00.000Z',
  model: 'synthetic-model',
  tokens: { input: 1, cacheRead: 2, cacheWrite: 3 },
  context: 6,
  window: { tokens: 400_000, source: 'default' },
};

const valid: ContextDto = {
  sessionId: null,
  agentId: null,
  from: '2026-12-01T09:00:00.000Z',
  until: '2026-12-01T10:00:00.000Z',
  requestCount: 1,
  agentCount: 1,
  largest: request,
  agents: [
    {
      sessionId: 's',
      agentId: 'a',
      type: 'subagent',
      subagentType: 'x',
      description: 'd',
      requests: 1,
      latest: request,
      largest: request,
    },
  ],
  requests: [request],
  settings: { file: 'read', autoCompact: true },
  untimedUsage: false,
};

const withRequest = (change: object): object => ({
  ...valid,
  requests: [{ ...request, ...change }],
});

describe('ContextSchema', () => {
  it('accepts a period, a session and an empty answer', () => {
    expect(Value.Check(ContextSchema, valid)).toBe(true);
    expect(
      Value.Check(ContextSchema, {
        ...valid,
        sessionId: 's',
        from: null,
        until: null,
        coverage: { sessionsExcluded: 1, sessionsQuarantined: 0, sessionsStale: 0 },
      }),
    ).toBe(true);
    expect(Value.Check(ContextSchema, { ...valid, largest: null, agents: [], requests: [] })).toBe(
      true,
    );
  });

  it('lets a window, an agent and a time be unknown', () => {
    expect(
      Value.Check(
        ContextSchema,
        withRequest({ at: null, agentId: null, window: { tokens: null, source: 'settings' } }),
      ),
    ).toBe(true);
  });

  it.each([
    withRequest({ tokens: { input: 1, cacheRead: 2 } }),
    withRequest({ context: 0 }),
    withRequest({ window: { tokens: 0, source: 'default' } }),
    withRequest({ window: { tokens: 1, source: 'guess' } }),
    withRequest({ remaining: 5 }),
    { ...valid, settings: { file: 'read' } },
    { ...valid, limit: 5 },
  ])('refuses a missing split, a zero or an undeclared field (%#)', (value) => {
    expect(Value.Check(ContextSchema, value)).toBe(false);
  });
});
