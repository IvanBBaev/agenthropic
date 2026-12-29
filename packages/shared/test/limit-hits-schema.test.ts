/**
 * The limit-hits DTO (LIM-3). The load-bearing assertions: a hit always has a
 * reset time and at least one refusal, what was not recorded may be null, and
 * nothing undeclared passes.
 */
import { describe, expect, it } from 'vitest';
import { Value } from '@sinclair/typebox/value';
import { type LimitHitDto, type LimitHitsDto, LimitHitsSchema } from '../src/index';

const hit: LimitHitDto = {
  window: 'five_hour',
  resetsAt: '2026-12-01T13:00:00.000Z',
  firstAt: '2026-12-01T10:00:00.000Z',
  lastAt: '2026-12-01T10:05:00.000Z',
  refusals: 3,
  sessions: 2,
  agents: 3,
  first: {
    sessionId: 's',
    agentId: 'a',
    type: 'subagent',
    subagentType: 'x',
    description: 'd',
  },
  overage: { status: 'rejected', disabledReason: 'org_level_disabled', using: false },
};

const valid: LimitHitsDto = {
  hitCount: 1,
  refusalCount: 4,
  withoutReset: { refusals: 1, lastAt: '2026-12-01T09:00:00.000Z' },
  hits: [hit],
};

const withHit = (change: object): object => ({ ...valid, hits: [{ ...hit, ...change }] });

describe('LimitHitsSchema', () => {
  it('accepts a log, an empty log and one with coverage', () => {
    expect(Value.Check(LimitHitsSchema, valid)).toBe(true);
    expect(
      Value.Check(LimitHitsSchema, {
        hitCount: 0,
        refusalCount: 0,
        withoutReset: { refusals: 0, lastAt: null },
        hits: [],
        coverage: { sessionsExcluded: 1, sessionsQuarantined: 0, sessionsStale: 0 },
      }),
    ).toBe(true);
  });

  it('accepts a hit whose window, agent and extra usage were not recorded', () => {
    expect(
      Value.Check(
        LimitHitsSchema,
        withHit({
          window: null,
          first: { ...hit.first, type: null, subagentType: null, description: null },
          overage: { status: null, disabledReason: null, using: null },
        }),
      ),
    ).toBe(true);
  });

  it.each([
    ['no reset time', { resetsAt: null }],
    ['no refusal', { refusals: 0 }],
    ['no session', { sessions: 0 }],
    ['no agent', { agents: 0 }],
    ['an undeclared field', { message: 'x' }],
  ])('refuses a hit with %s', (_name, change) => {
    expect(Value.Check(LimitHitsSchema, withHit(change))).toBe(false);
  });
});
