/**
 * The hook delivery DTO (HK-2). The load-bearing assertions: no figure is
 * negative, a scope that cannot place an event says null, and nothing undeclared
 * passes.
 */
import { describe, expect, it } from 'vitest';
import { Value } from '@sinclair/typebox/value';
import { type HookDeliveryDto, HookDeliverySchema } from '../src/index';

const at = '2026-12-01T10:05:00.000Z';
const row = { sessionId: 's', project: 'p', event: 'Stop', runs: 2, received: 1, gap: 1 };

const delivery: HookDeliveryDto = {
  sessionId: null,
  project: null,
  from: '2026-12-01T10:00:00.000Z',
  until: '2026-12-01T11:00:00.000Z',
  runs: 2,
  asyncRuns: 2,
  curlRuns: 0,
  unnamedRuns: 0,
  received: 1,
  receivedWithoutSession: 0,
  gap: 1,
  firstReceivedAt: at,
  lastReceivedAt: at,
  rowCount: 1,
  rows: [{ ...row, lastAt: at }],
};
const check = (value: unknown): boolean => Value.Check(HookDeliverySchema, value);

describe('HookDeliverySchema', () => {
  it('accepts a period, and one session of an empty log', () => {
    expect(check(delivery)).toBe(true);
    expect(
      check({
        ...delivery,
        sessionId: 's',
        from: null,
        until: null,
        receivedWithoutSession: null,
        firstReceivedAt: null,
        lastReceivedAt: null,
        coverage: { sessionsExcluded: 0, sessionsQuarantined: 0, sessionsStale: 0 },
      }),
    ).toBe(true);
  });

  it('refuses a negative gap and an undeclared field', () => {
    expect(check({ ...delivery, gap: -1 })).toBe(false);
    expect(check({ ...delivery, rows: [{ ...row, lastAt: at, command: 'curl' }] })).toBe(false);
  });
});
