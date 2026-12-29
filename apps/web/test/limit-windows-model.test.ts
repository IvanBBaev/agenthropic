/** The pure half of the Limits page's open windows (LIM-4). */
import { describe, expect, it } from 'vitest';
import {
  basisText,
  snapshotLimitLabel,
  snapshotResetText,
  windowStateLabel,
} from '../src/views/limits/limit-windows-model';
import { limitWindow } from './fixtures';

const RESET = '2026-04-06T04:00:00.000Z';
const row = (kind: string, scopeModel: string | null = null) => ({
  kind,
  group: 'weekly',
  scopeModel,
  percent: 10,
  resetsAt: RESET,
});

describe('windowStateLabel', () => {
  it.each([
    ['observed', 'observed'],
    ['estimated', 'estimate'],
    ['idle', 'none open'],
    ['unknown', 'not known'],
    ['later', 'later'],
  ])('prints %s as %s', (state, label) => {
    expect(windowStateLabel(state)).toBe(label);
  });
});

describe('basisText', () => {
  const anchor = { resetsAt: RESET, seenAt: '2026-04-01T12:00:00.000Z' };

  it('names where a reset was seen and when', () => {
    expect(basisText(limitWindow({ anchor: { ...anchor, source: 'refusal' } }))).toBe(
      'reset seen in a refusal, 2026-04-01 12:00 UTC',
    );
    expect(basisText(limitWindow({ anchor: { ...anchor, source: 'usage_command' } }))).toBe(
      'reset seen in /usage, 2026-04-01 12:00 UTC',
    );
  });

  it('says when no reset is recorded', () => {
    expect(basisText(limitWindow({ anchor: null }))).toBe('usage only, no reset recorded');
    expect(basisText(limitWindow({ anchor: null, state: 'unknown' }))).toBe('no reset recorded');
  });
});

describe('snapshotLimitLabel', () => {
  it.each([
    [row('weekly_all'), '7 days, all models'],
    [row('weekly_scoped', 'model-a'), '7 days, model-a'],
    [row('weekly_scoped'), '7 days'],
    [row('session'), 'session'],
  ])('labels %o', (limit, label) => {
    expect(snapshotLimitLabel(limit)).toBe(label);
  });
});

describe('snapshotResetText', () => {
  it('says that a window whose reset has come is over', () => {
    const resetMs = Date.parse(RESET);
    expect(snapshotResetText(RESET, resetMs - 3_600_000)).toMatch(/^2026-04-06 04:00 UTC, in /);
    expect(snapshotResetText(RESET, resetMs)).toBe(
      '2026-04-06 04:00 UTC, passed: that window is over',
    );
    expect(snapshotResetText(null, resetMs)).toBe('not recorded');
  });
});
