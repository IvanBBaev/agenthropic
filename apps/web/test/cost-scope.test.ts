/**
 * The cost page's scope helpers (2026-12-19): the form's choice turned into a
 * concrete query, and a served scope turned into words. Pure functions - the
 * view's behaviour around them is in cost-scope-view.test.tsx.
 */
import { describe, expect, it } from 'vitest';
import {
  COST_PERIODS,
  WHOLE_CORPUS,
  costQueryOf,
  customPeriodError,
  isScoped,
  isWindowed,
  scopeNote,
  totalPhrase,
  utcDayOf,
  windowText,
  type CostScopeChoice,
} from '../src/views/cost/scope';
import { costScope } from './fixtures';

const TODAY = '2026-12-19';

function choice(overrides: Partial<CostScopeChoice> = {}): CostScopeChoice {
  return { ...WHOLE_CORPUS, ...overrides };
}

describe('utcDayOf', () => {
  it('names the UTC calendar day of an instant, whatever the local zone', () => {
    expect(utcDayOf(Date.UTC(2026, 11, 19, 0, 0, 0))).toBe('2026-12-19');
    expect(utcDayOf(Date.UTC(2026, 11, 19, 23, 59, 59, 999))).toBe('2026-12-19');
    expect(utcDayOf(Date.UTC(2026, 11, 20, 0, 0, 0))).toBe('2026-12-20');
  });
});

describe('costQueryOf', () => {
  it('asks for nothing when nothing is chosen', () => {
    expect(costQueryOf(WHOLE_CORPUS, TODAY)).toEqual({});
  });

  it('turns "today" into a one-day window', () => {
    expect(costQueryOf(choice({ period: 'today' }), TODAY)).toEqual({ from: TODAY, to: TODAY });
  });

  it('counts today as one of the last 7 and the last 30 days', () => {
    expect(costQueryOf(choice({ period: 'last7' }), TODAY)).toEqual({
      from: '2026-12-13',
      to: TODAY,
    });
    expect(costQueryOf(choice({ period: 'last30' }), TODAY)).toEqual({
      from: '2026-11-20',
      to: TODAY,
    });
  });

  it('walks back across a month, a year and a leap day', () => {
    expect(costQueryOf(choice({ period: 'last7' }), '2027-01-03').from).toBe('2026-12-28');
    expect(costQueryOf(choice({ period: 'last7' }), '2028-03-02').from).toBe('2028-02-25');
    expect(costQueryOf(choice({ period: 'last30' }), '2028-03-01').from).toBe('2028-02-01');
  });

  it('passes a custom period through, leaving an unset bound open', () => {
    const custom = choice({ period: 'custom', customFrom: '2026-12-01', customTo: '2026-12-10' });
    expect(costQueryOf(custom, TODAY)).toEqual({ from: '2026-12-01', to: '2026-12-10' });
    expect(costQueryOf({ ...custom, customTo: '' }, TODAY)).toEqual({ from: '2026-12-01' });
    expect(costQueryOf({ ...custom, customFrom: '' }, TODAY)).toEqual({ to: '2026-12-10' });
  });

  it('ignores custom bounds left in the form under another period', () => {
    const stale = choice({ period: 'today', customFrom: '2020-01-01', customTo: '2020-01-02' });
    expect(costQueryOf(stale, TODAY)).toEqual({ from: TODAY, to: TODAY });
  });

  it('adds the project to any period', () => {
    for (const { value } of COST_PERIODS) {
      const query = costQueryOf(choice({ period: value, project: 'agenthropic' }), TODAY);
      expect(query.project, value).toBe('agenthropic');
    }
    expect(costQueryOf(choice({ project: 'agenthropic' }), TODAY)).toEqual({
      project: 'agenthropic',
    });
  });
});

describe('customPeriodError', () => {
  it('accepts whole, half-open and empty custom periods', () => {
    expect(customPeriodError('2026-12-01', '2026-12-10')).toBeNull();
    expect(customPeriodError('2026-12-10', '2026-12-10')).toBeNull();
    expect(customPeriodError('2026-12-01', '')).toBeNull();
    expect(customPeriodError('', '2026-12-10')).toBeNull();
    expect(customPeriodError('', '')).toBeNull();
  });

  it('names the bound that is not a calendar day', () => {
    expect(customPeriodError('2026-02-30', '')).toBe(
      'The first day is not a calendar day (YYYY-MM-DD).',
    );
    expect(customPeriodError('2026-12-01', 'tomorrow')).toBe(
      'The last day is not a calendar day (YYYY-MM-DD).',
    );
  });

  it('refuses a period that is inside out', () => {
    expect(customPeriodError('2026-12-10', '2026-12-01')).toBe(
      'The first day is after the last day.',
    );
  });
});

describe('describing a served scope', () => {
  const whole = costScope();
  const week = costScope({ from: '2026-12-13', to: '2026-12-19' });
  const project = costScope({ project: 'agenthropic' });

  it('tells a window from a project from neither', () => {
    expect([isWindowed(whole), isScoped(whole)]).toEqual([false, false]);
    expect([isWindowed(week), isScoped(week)]).toEqual([true, true]);
    expect([isWindowed(project), isScoped(project)]).toEqual([false, true]);
    expect(isWindowed(costScope({ from: '2026-12-13' }))).toBe(true);
    expect(isWindowed(costScope({ to: '2026-12-19' }))).toBe(true);
  });

  it('words the window, always naming UTC when a day is named', () => {
    expect(windowText(whole)).toBe('all time');
    expect(windowText(week)).toBe('2026-12-13 to 2026-12-19 UTC');
    expect(windowText(costScope({ from: '2026-12-19', to: '2026-12-19' }))).toBe(
      'on 2026-12-19 UTC',
    );
    expect(windowText(costScope({ from: '2026-12-13' }))).toBe('from 2026-12-13 UTC');
    expect(windowText(costScope({ to: '2026-12-19' }))).toBe('up to 2026-12-19 UTC');
  });

  it('captions a figure with the window and, when chosen, the project', () => {
    expect(scopeNote(whole)).toBe('all time');
    expect(scopeNote(project)).toBe('all time · agenthropic');
    expect(scopeNote({ ...week, project: 'agenthropic' })).toBe(
      '2026-12-13 to 2026-12-19 UTC · agenthropic',
    );
  });

  it('calls the total all-time only when nothing narrowed it', () => {
    expect(totalPhrase(whole)).toBe('all-time total');
    expect(totalPhrase(week)).toBe('total in this scope');
    expect(totalPhrase(project)).toBe('total in this scope');
  });
});
