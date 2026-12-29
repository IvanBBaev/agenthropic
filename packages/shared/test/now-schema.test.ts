/**
 * The `/api/now` DTO (CLI-3). The load-bearing assertions: tokens without a
 * price have a field of their own, a session that is not stored is a valid
 * answer, and nothing undeclared passes.
 */
import { describe, expect, it } from 'vitest';
import { Value } from '@sinclair/typebox/value';
import { type NowDto, NowSchema } from '../src/index';

const valid: NowDto = {
  at: '2026-12-01T10:00:00.000Z',
  sessions: { working: 1, waiting: 2 },
  agents: { working: 3, waiting: 2 },
  subagents: { working: 2, waiting: 0 },
  today: {
    day: '2026-12-01',
    tokens: 10,
    costUsd: 0.5,
    costBasis: 'API bill',
    unpricedTokens: 4,
    sessions: 2,
  },
  limits: {
    lastHit: {
      window: 'five_hour',
      resetsAt: '2026-12-01T13:00:00.000Z',
      firstAt: '2026-12-01T09:00:00.000Z',
      lastAt: '2026-12-01T09:05:00.000Z',
      refusals: 1,
      sessions: 1,
      agents: 1,
      first: {
        sessionId: 's',
        agentId: 's',
        type: 'main',
        subagentType: null,
        description: null,
      },
      overage: { status: null, disabledReason: null, using: null },
    },
    lastWithoutResetAt: null,
  },
  session: {
    sessionId: 's',
    stored: true,
    status: 'working',
    context: {
      sessionId: 's',
      agentId: 's',
      at: '2026-12-01T09:59:00.000Z',
      model: 'm',
      tokens: { input: 1, cacheRead: 2, cacheWrite: 3 },
      context: 6,
      window: { tokens: null, source: 'default' },
    },
  },
};

describe('NowSchema', () => {
  it('accepts a full answer, one with coverage and one with nothing to report', () => {
    expect(Value.Check(NowSchema, valid)).toBe(true);
    expect(
      Value.Check(NowSchema, {
        ...valid,
        limits: { lastHit: null, lastWithoutResetAt: '2026-12-01T09:00:00.000Z' },
        session: null,
        coverage: { sessionsExcluded: 1, sessionsQuarantined: 0, sessionsStale: 0 },
      }),
    ).toBe(true);
  });

  it('accepts a session that is not stored', () => {
    const session = { sessionId: 'new', stored: false, status: null, context: null };
    expect(Value.Check(NowSchema, { ...valid, session })).toBe(true);
  });

  it.each([
    ['a missing session', { session: undefined }],
    ['a negative count', { agents: { working: -1, waiting: 0 } }],
    ['no field for unpriced tokens', { today: { ...valid.today, unpricedTokens: undefined } }],
    ['an unknown status', { session: { ...valid.session, status: 'asleep' } }],
    ['an undeclared field', { extra: 1 }],
  ])('rejects %s', (_name, change) => {
    expect(Value.Check(NowSchema, { ...valid, ...change })).toBe(false);
  });
});
