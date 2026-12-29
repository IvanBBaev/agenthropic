/** `isHookDelivery` (HK-2): every count is a number, and what does not apply is an explicit null. */
import { describe, expect, it } from 'vitest';
import { isHookDelivery } from '../src/dto-guards';
import { hookDelivery, hookDeliveryRow } from './fixtures';

type Body = Record<string, unknown>;

const body = (overrides: Body = {}): Body => ({ ...hookDelivery(), ...overrides });
const without = (record: object, key: string): Body =>
  Object.fromEntries(Object.entries(record).filter(([name]) => name !== key));

describe('isHookDelivery', () => {
  it('accepts a gap, no row, one session and coverage', () => {
    expect(isHookDelivery(body())).toBe(true);
    expect(isHookDelivery(body({ rows: [] }))).toBe(true);
    expect(isHookDelivery(body({ rows: [hookDeliveryRow({ project: null })] }))).toBe(true);
    expect(
      isHookDelivery(
        body({
          sessionId: 'session-1',
          from: null,
          until: null,
          receivedWithoutSession: null,
          firstReceivedAt: '2026-04-02T00:00:00.000Z',
          lastReceivedAt: '2026-04-02T00:00:00.000Z',
          coverage: { sessionsExcluded: 1, sessionsQuarantined: 0, sessionsStale: 1 },
        }),
      ),
    ).toBe(true);
  });

  it.each(Object.keys(hookDelivery()))('refuses a body without %s', (key) => {
    expect(isHookDelivery(without(hookDelivery(), key))).toBe(false);
  });

  it.each(Object.keys(hookDeliveryRow()))('refuses a row without %s', (key) => {
    expect(isHookDelivery(body({ rows: [without(hookDeliveryRow(), key)] }))).toBe(false);
  });

  it('refuses a coverage block it cannot read', () => {
    expect(isHookDelivery(body({ coverage: {} }))).toBe(false);
  });
});
