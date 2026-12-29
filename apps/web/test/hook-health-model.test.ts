/** The words of the System page's hook panel (HK-1). */
import { describe, expect, it } from 'vitest';
import {
  cancelledText,
  exitText,
  hookName,
  hookSlice,
  hookSummary,
  hookTime,
  timeText,
  topFailure,
  unknownRuns,
} from '../src/views/system/hook-health-model';
import { hookGroup, hookHealth } from './fixtures';

describe('hook-health-model', () => {
  it('prints milliseconds, then seconds and up', () => {
    expect([0, 41, 999, 1000, 65_000, 3_725_000].map(hookTime)).toEqual([
      '0ms',
      '41ms',
      '999ms',
      '1s',
      '1m 05s',
      '1h 02m 05s',
    ]);
  });

  it('says how many runs stand behind a time', () => {
    expect(timeText({ ms: 41, runs: 3 }, 3)).toBe('41ms');
    expect(timeText({ ms: 41, runs: 3 }, 5)).toBe('41ms (3 of 5 runs)');
    expect(timeText({ ms: 0, runs: 0 }, 5)).toBe('not recorded');
  });

  it('names a hook, or says why it cannot', () => {
    expect(hookName({ label: 'a.sh', isAsync: false })).toBe('a.sh');
    expect(hookName({ label: null, isAsync: true })).toBe('asynchronous, script not recorded');
    expect(hookName({ label: null, isAsync: false })).toBe('script not named');
  });

  it('explains the exit codes of a hook that never ran', () => {
    expect([null, 0, 2, 126, 127].map(exitText)).toEqual([
      'not recorded',
      '0',
      '2',
      '126, command not executable',
      '127, command not found',
    ]);
  });

  it('counts the timeouts among the cancelled runs', () => {
    expect(cancelledText({ cancelled: 0, timedOut: 0 })).toBe('none');
    expect(cancelledText({ cancelled: 3, timedOut: 0 })).toBe('3');
    expect(cancelledText({ cancelled: 3, timedOut: 2 })).toBe('3 (2 timed out)');
  });

  it('sums a read up in one line', () => {
    expect(hookSummary(hookHealth())).toBe(
      '2 runs in 1 session: 0 succeeded, 2 failed, none cancelled. Time in hooks: 30ms (1 of 2 runs).',
    );
    expect(
      hookSummary(hookHealth({ runs: 1, sessionCount: 2, errors: 0, cancelled: 1, timedOut: 1 })),
    ).toBe(
      '1 run in 2 sessions: 0 succeeded, 0 failed, cancelled: 1 (1 timed out). Time in hooks: 30ms.',
    );
  });

  it('names the most frequent failure', () => {
    expect(topFailure(hookHealth({ errors: 5 }))).toBe(
      'Most frequent failure: notify.sh on PostToolUse, exit code 127, command not found, 2 of 5 failed runs.',
    );
    expect(topFailure(hookHealth({ groups: [hookGroup({ event: null })] }))).toContain(
      'notify.sh, exit code 127',
    );
    expect(topFailure(hookHealth({ groups: [hookGroup({ errors: 0 })] }))).toBeNull();
    expect(topFailure(hookHealth({ groups: [] }))).toBeNull();
  });

  it('says what some runs did not record', () => {
    expect(unknownRuns(hookHealth())).toBeNull();
    expect(unknownRuns(hookHealth({ asyncRuns: 1 }))).toBe(
      '1 asynchronous run: Claude Code records neither the script nor the duration.',
    );
    expect(unknownRuns(hookHealth({ asyncRuns: 2, unnamedRuns: 3 }))).toBe(
      '2 asynchronous runs: Claude Code records neither the script nor the duration. 3 runs whose record names no script.',
    );
  });

  it('says how many rows it lists of how many', () => {
    expect(hookSlice(1, 1, 'groups', 'the most errors')).toBeNull();
    expect(hookSlice(50, 120, 'groups', 'the most errors')).toBe(
      'Showing 50 of 120 groups, the most errors first.',
    );
  });
});
