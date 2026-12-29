/** The wire contract of `GET /api/limits/windows` (LIM-4). */
import { describe, expect, it } from 'vitest';
import { Value } from '@sinclair/typebox/value';
import { LimitWindowsSchema } from '../src/index';

const fiveHour = {
  window: 'five_hour',
  state: 'observed',
  startsAt: '2026-12-01T08:00:00.000Z',
  resetsAt: '2026-12-01T13:00:00.000Z',
  anchor: {
    resetsAt: '2026-12-01T13:00:00.000Z',
    seenAt: '2026-12-01T10:00:00.000Z',
    source: 'refusal',
  },
  usage: { tokens: { input: 1, cacheWrite: 2, output: 3, cacheRead: 4 }, requests: 1 },
};
const sevenDay = {
  window: 'seven_day',
  state: 'unknown',
  startsAt: null,
  resetsAt: null,
  anchor: null,
  usage: null,
};
const row = {
  kind: 'weekly_all',
  group: 'weekly',
  scopeModel: null,
  percent: 41.5,
  resetsAt: null,
};
const valid = {
  at: '2026-12-01T11:00:00.000Z',
  windows: [fiveHour, sevenDay],
  snapshot: { at: '2026-12-01T09:00:00.000Z', limits: [row] },
  untimedUsage: false,
};

describe('LimitWindowsSchema', () => {
  it('accepts windows with and without a snapshot, and with coverage', () => {
    expect([...Value.Errors(LimitWindowsSchema, valid)]).toEqual([]);
    expect(
      Value.Check(LimitWindowsSchema, {
        ...valid,
        snapshot: null,
        coverage: { sessionsExcluded: 1, sessionsQuarantined: 0, sessionsStale: 0 },
      }),
    ).toBe(true);
  });

  it.each([
    ['one window', { windows: [fiveHour] }],
    ['an unknown state', { windows: [{ ...fiveHour, state: 'open' }, sevenDay] }],
    ['an unknown window', { windows: [{ ...fiveHour, window: 'one_hour' }, sevenDay] }],
    ['a snapshot without a limit', { snapshot: { at: valid.at, limits: [] } }],
    ['a negative percent', { snapshot: { at: valid.at, limits: [{ ...row, percent: -1 }] } }],
    ['an undeclared field', { remaining: 10 }],
  ])('refuses %s', (_name, change) => {
    expect(Value.Check(LimitWindowsSchema, { ...valid, ...change })).toBe(false);
  });
});
