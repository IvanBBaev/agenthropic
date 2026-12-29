/**
 * The compactions DTO (LIM-5). The load-bearing assertions: what a compaction
 * did not record may be null, every group holds at least one compaction, and
 * nothing undeclared passes.
 */
import { describe, expect, it } from 'vitest';
import { Value } from '@sinclair/typebox/value';
import {
  type CompactionAgentDto,
  type CompactionsDto,
  type CompactionSessionDto,
  CompactionsSchema,
} from '../src/index';

const dropped = { tokens: 300_000, compactions: 2 };
const duration = { ms: 90_000, compactions: 1 };

const agent: CompactionAgentDto = {
  sessionId: 's',
  agentId: 'a',
  type: 'subagent',
  subagentType: 'x',
  description: 'd',
  compactions: 2,
  thrashing: false,
  dropped,
  duration,
  latest: {
    at: '2026-12-01T10:05:00.000Z',
    trigger: 'auto',
    tokensBefore: 160_000,
    tokensAfter: 10_000,
    durationMs: 90_000,
  },
};

const session: CompactionSessionDto = {
  sessionId: 's',
  compactions: 2,
  agents: 1,
  thrashingAgents: 0,
  lastAt: '2026-12-01T10:05:00.000Z',
  dropped,
  duration,
};

const valid: CompactionsDto = {
  sessionId: null,
  from: '2026-12-01T10:00:00.000Z',
  until: '2026-12-01T11:00:00.000Z',
  compactionCount: 2,
  sessionCount: 1,
  agentCount: 1,
  thrashingAgentCount: 0,
  dropped,
  duration,
  rule: { requests: 3, inARow: 3 },
  sessions: [session],
  agents: [agent],
};

const check = (body: object): boolean => Value.Check(CompactionsSchema, body);

describe('CompactionsSchema', () => {
  it('accepts a period, one session and an empty answer with coverage', () => {
    expect(check(valid)).toBe(true);
    expect(check({ ...valid, sessionId: 's', from: null, until: null })).toBe(true);
    expect(
      check({
        ...valid,
        compactionCount: 0,
        sessionCount: 0,
        agentCount: 0,
        dropped: { tokens: 0, compactions: 0 },
        duration: { ms: 0, compactions: 0 },
        sessions: [],
        agents: [],
        coverage: { sessionsExcluded: 1, sessionsQuarantined: 0, sessionsStale: 0 },
      }),
    ).toBe(true);
  });

  it('accepts unrecorded facts and a summary larger than what it replaced', () => {
    const latest = {
      at: agent.latest.at,
      trigger: null,
      tokensBefore: null,
      tokensAfter: null,
      durationMs: null,
    };
    const unlabelled = { ...agent, type: null, subagentType: null, description: null, latest };
    expect(check({ ...valid, agents: [unlabelled] })).toBe(true);
    expect(check({ ...valid, dropped: { tokens: -5, compactions: 1 } })).toBe(true);
  });

  it.each([
    ['an agent with no compaction', { agents: [{ ...agent, compactions: 0 }] }],
    ['an agent with an undeclared field', { agents: [{ ...agent, summary: 'x' }] }],
    ['a session with no agent', { sessions: [{ ...session, agents: 0 }] }],
    ['a negative duration', { duration: { ms: -1, compactions: 1 } }],
    ['no rule', { rule: undefined }],
  ])('refuses %s', (_name, change) => {
    expect(check({ ...valid, ...change })).toBe(false);
  });
});
