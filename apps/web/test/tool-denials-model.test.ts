/** The words of the refused tool calls panel (LAT-9). */
import { describe, expect, it } from 'vitest';
import {
  notRecordedText,
  notRefusedText,
  refusedText,
  refuserLabel,
} from '../src/views/system/tool-denials-model';
import { toolDenials } from './fixtures';

describe('refuserLabel', () => {
  it.each([
    ['rule', 'Permission rule'],
    ['hook', 'Hook'],
    ['user', 'User'],
    ['autoMode', 'Auto mode'],
    ['autoModeUnavailable', 'Auto mode unavailable'],
    ['other', 'Other'],
    ['a-later-kind', 'Other'],
  ])('names %s', (by, label) => {
    expect(refuserLabel(by)).toBe(label);
  });
});

describe('refusedText', () => {
  it.each([
    [0, 0, 'No refused tool call was recorded here.'],
    [1, 1, '1 call was refused in 1 session.'],
    [1200, 2, '1,200 calls were refused in 2 sessions.'],
  ])('words %i refusals in %i sessions', (refused, sessionCount, text) => {
    expect(refusedText(toolDenials({ refused, sessionCount }))).toBe(text);
  });
});

describe('notRefusedText', () => {
  it.each([
    [0, 0, null],
    [1, 0, 'Did not run, but not refused: 1 interrupted, 0 cancelled.'],
    [0, 2, 'Did not run, but not refused: 0 interrupted, 2 cancelled.'],
  ])('words %i interrupted and %i cancelled calls', (interrupted, cancelled, text) => {
    expect(notRefusedText(toolDenials({ interrupted, cancelled }))).toBe(text);
  });
});

describe('notRecordedText', () => {
  it('is silent when every session was read, and never says zero otherwise', () => {
    expect(notRecordedText(toolDenials())).toBeNull();
    expect(notRecordedText(toolDenials({ sessionsNotRecorded: 1 }))).toBe(
      'Not recorded for 1 session of this period: not read again since refusals are stored, so any refused calls there are missing here.',
    );
    expect(notRecordedText(toolDenials({ sessionsNotRecorded: 3 }))).toContain('3 sessions');
  });
});
