/** The words of the limits-reached log (LIM-3). */
import { describe, expect, it } from 'vitest';
import {
  hitsSummary,
  limitWindowLabel,
  overageText,
  resetText,
} from '../src/views/limits/limit-hits-model';
import { limitHits } from './fixtures';

describe('limitWindowLabel', () => {
  it.each([
    ['five_hour', '5 hours'],
    ['seven_day', '7 days'],
    ['seven_day_overage_included', '7 days, extra usage included'],
    ['a_later_window', 'a_later_window'],
    [null, 'not recorded'],
  ])('reads %s as %s', (window, label) => {
    expect(limitWindowLabel(window)).toBe(label);
  });
});

describe('resetText', () => {
  const RESET = '2026-04-02T03:00:00.000Z';
  const resetMs = Date.parse(RESET);

  it('counts down to the reset and says when it is over', () => {
    expect(resetText(RESET, resetMs - 125 * 60_000)).toBe('2026-04-02 03:00 UTC, in 2h 05m');
    expect(resetText(RESET, resetMs - 1)).toBe('2026-04-02 03:00 UTC, in under 1m');
    expect(resetText(RESET, resetMs)).toBe('2026-04-02 03:00 UTC, passed');
  });

  it('claims neither for a time it cannot read', () => {
    expect(resetText('soon', resetMs)).toBe('unreadable time ("soon")');
  });
});

describe('overageText', () => {
  it.each([
    [{ status: 'rejected', disabledReason: 'off', using: false }, 'rejected (off)'],
    [{ status: 'allowed', disabledReason: null, using: null }, 'allowed'],
    [{ status: 'allowed', disabledReason: null, using: true }, 'in use'],
    [{ status: null, disabledReason: null, using: false }, 'not in use'],
    [{ status: null, disabledReason: null, using: null }, 'not recorded'],
  ])('reads %o as %s', (overage, text) => {
    expect(overageText(overage)).toBe(text);
  });
});

describe('hitsSummary', () => {
  it('counts limits and refused requests', () => {
    expect(hitsSummary(limitHits())).toBe('1 limit reached, 3 requests refused.');
    expect(hitsSummary(limitHits({ hitCount: 0, refusalCount: 1 }))).toBe(
      '0 limits reached, 1 request refused.',
    );
  });
});
