/**
 * The pure half of the Live page's "API errors" section (2026-12-22): the words
 * for a failure kind, the rolling windows, and the timelines' text alternative.
 */
import { describe, expect, it } from 'vitest';
import {
  HOUR_MS,
  apiErrorKindLabel,
  classTotal,
  describeApiErrorWindow,
  retryText,
  rollingWindow,
  utcClock,
  utcDayClock,
} from '../src/views/live/api-errors-model';
import { apiErrorHour } from './fixtures';

const NOW = Date.parse('2026-12-22T10:20:00.000Z');
const at = (iso: string): number => Date.parse(iso);

describe('apiErrorKindLabel', () => {
  it.each([
    [429, null, 'HTTP 429 rate limited'],
    [529, null, 'HTTP 529 overloaded'],
    [500, null, 'HTTP 500'],
    // A recorded status wins: the API did answer, whatever word came with it.
    [401, 'ECONNRESET', 'HTTP 401'],
    [null, 'ECONNRESET', 'ECONNRESET (no HTTP answer)'],
    [null, ' ', '" " (no HTTP answer)'],
    [null, null, 'nothing recorded (no status, no connection word)'],
  ] as const)('names status %s with connection word %s', (status, code, label) => {
    expect(apiErrorKindLabel(status, code)).toBe(label);
  });
});

describe('rollingWindow', () => {
  it('ends with the current UTC hour and keeps each hour in the bin it starts in', () => {
    const window = rollingWindow(
      [
        apiErrorHour({ hour: '2026-12-21T11:00:00.000Z' }), // the first bin's own start
        apiErrorHour({
          hour: '2026-12-22T10:00:00.000Z',
          attempts: 3,
          http529: 1,
          http429: 2,
        }),
      ],
      NOW,
      1,
      24,
    );
    expect(window.bins).toHaveLength(24);
    expect(window.bins[0]).toMatchObject({
      startMs: at('2026-12-21T11:00:00.000Z'),
      attempts: 1,
      http529: 1,
    });
    expect(window.bins[23]).toMatchObject({
      startMs: at('2026-12-22T10:00:00.000Z'),
      endMs: at('2026-12-22T11:00:00.000Z'),
      attempts: 3,
      http429: 2,
      http529: 1,
    });
    expect(window.attempts).toBe(4);
  });

  it('adds hours that share a 6-hour bin together', () => {
    const window = rollingWindow(
      [
        apiErrorHour({ hour: '2026-12-22T05:00:00.000Z' }),
        apiErrorHour({ hour: '2026-12-22T09:00:00.000Z', http529: 0, connection: 1 }),
        apiErrorHour({ hour: '2026-12-22T04:00:00.000Z' }), // the bin before
      ],
      NOW,
      6,
      28,
    );
    expect(window.bins[27]).toMatchObject({ attempts: 2, http529: 1, connection: 1 });
    expect(window.bins[26]).toMatchObject({ attempts: 1 });
    expect(window.bins[0]!.startMs).toBe(at('2026-12-22T11:00:00.000Z') - 28 * 6 * HOUR_MS);
  });

  it('leaves older hours out, and counts what is later or unreadable', () => {
    const window = rollingWindow(
      [
        apiErrorHour({ hour: '2026-12-21T10:00:00.000Z', attempts: 5 }),
        apiErrorHour({ hour: '2026-12-22T11:00:00.000Z', attempts: 7 }),
        apiErrorHour({ hour: 'not-an-hour', attempts: 9 }),
      ],
      NOW,
      1,
      24,
    );
    expect(window).toMatchObject({ attempts: 0, afterEnd: 7, unreadableHours: 1 });
  });
});

describe('describeApiErrorWindow', () => {
  it('says that an empty window is empty', () => {
    expect(describeApiErrorWindow(rollingWindow([], NOW, 1, 24), 'Last day', utcClock)).toBe(
      'Last day: no failed API attempts recorded in any of the 24 bins.',
    );
  });

  it('gives the total, the split and the busiest bin', () => {
    const window = rollingWindow(
      [
        apiErrorHour({ hour: '2026-12-22T08:00:00.000Z' }),
        apiErrorHour({
          hour: '2026-12-22T09:00:00.000Z',
          attempts: 3,
          http529: 1,
          connection: 2,
        }),
        apiErrorHour({ hour: '2026-12-22T10:00:00.000Z' }),
      ],
      NOW,
      1,
      24,
    );
    expect(describeApiErrorWindow(window, 'Last day', utcClock)).toBe(
      'Last day: 5 failed API attempts in 3 of 24 bins (3 HTTP 529 overloaded, ' +
        '2 no HTTP answer (connection error)). The most, 3, in the bin from 09:00.',
    );
  });

  it('counts one attempt in the singular', () => {
    const window = rollingWindow([apiErrorHour()], NOW, 6, 28);
    expect(describeApiErrorWindow(window, 'Last week', utcDayClock)).toBe(
      'Last week: 1 failed API attempt in 1 of 28 bins (1 HTTP 529 overloaded). ' +
        'The most, 1, in the bin from 12-22 05:00 UTC.',
    );
  });
});

describe('classTotal', () => {
  it('sums the five classes', () => {
    expect(
      classTotal({ http429: 1, http529: 2, httpOther: 3, connection: 4, unclassified: 5 }),
    ).toBe(15);
  });
});

describe('retryText', () => {
  it.each([
    [2, 10, 1200, 'attempt 2 of 10, next try in 1.2 s'],
    [1, 10, 2000, 'attempt 1 of 10, next try in 2 s'],
    [3, null, null, 'attempt 3'],
    [null, 10, null, 'attempt unrecorded'],
  ] as const)('words attempt %s of %s, wait %s', (attempt, max, wait, text) => {
    expect(retryText(attempt, max, wait)).toBe(text);
  });
});
