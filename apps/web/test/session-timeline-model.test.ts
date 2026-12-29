/**
 * The geometry and words of the session "Timeline" panel (SES-5): what is a bar
 * and what is only a tick, where a quiet stretch is cut, and that nothing is
 * drawn outside the axis.
 */
import { describe, expect, it } from 'vitest';
import type { TimelineCallDto, TimelineMarkDto } from '../src/dto';
import {
  placeable,
  timelineDrawing,
  timelineSummaryText,
} from '../src/views/session/timeline-model';
import { sessionTimeline, timelineCall, timelineLane } from './fixtures';

// Local wall-clock instants, so the printed clock holds in any timezone.
const NOW = new Date(2026, 11, 26, 12, 0).getTime();
const at = (day: number, hour: number, minute: number, second = 0): string =>
  new Date(2026, 11, day, hour, minute, second).toISOString();
const MAIN = timelineLane().agentId;

const call = (from: string, to: string | null, more: Partial<TimelineCallDto> = {}) =>
  timelineCall({ calledAt: from, resultAt: to, ...more });

const draw = (calls: TimelineCallDto[], marks: TimelineMarkDto[] = []) =>
  timelineDrawing(sessionTimeline({ lanes: [timelineLane({ calls })], marks }), NOW);

describe('bars', () => {
  it('runs from the call to its result, in shares of the recorded time', () => {
    const { rows, cuts } = draw([
      call(at(26, 9, 0), at(26, 9, 5)),
      call(at(26, 9, 5), at(26, 9, 20)),
    ]);
    expect(rows[0]!.bars.map(({ x, width }) => [x, width])).toEqual([
      [0, 25],
      [25, 75],
    ]);
    expect(cuts).toEqual([]);
    expect(rows[0]!.spanText).toBe('09:00 - 09:20');
  });

  it('says how each call ended, and draws no length that was not recorded', () => {
    const open = { resultRecorded: false, isError: null };
    const { rows } = draw([
      call(at(26, 9, 0), at(26, 9, 0)),
      call(at(26, 9, 1), at(26, 9, 1, 7), { tool: null }),
      call(at(26, 9, 2), at(26, 9, 4), { isError: true }),
      call(at(26, 9, 5), null, open),
      call(at(26, 9, 6), null),
      call(at(26, 9, 7), 'soon', { isError: true }),
      call(at(26, 9, 10), at(26, 9, 8), { isError: null }),
    ]);
    const { bars, callsText } = rows[0]!;
    expect(bars.map((bar) => bar.outcome)).toEqual([
      'answered',
      'answered',
      'answered',
      'answered',
      'open',
      'error',
      'error',
    ]);
    const titles = bars.map((bar) => bar.title);
    expect(titles[0]).toBe('Bash, 09:00: answered after under 1s');
    expect(titles[1]).toMatch(/, 09:01: answered after 7s$/);
    expect(titles[2]).toBe('Bash, 09:06: answered, end time not recorded');
    expect(titles[3]).toBe('Bash, 09:10: answered, end time not recorded');
    expect(titles[4]).toBe('Bash, 09:05: no result recorded');
    expect(titles[5]).toMatch(/^Bash, 09:02: error after 2m/);
    expect(titles[6]).toBe('Bash, 09:07: error, end time not recorded');
    expect(callsText).toBe('7 calls (2 errors, 1 with no result)');
    for (const bar of bars) {
      if (bar.title.includes('not recorded') || bar.outcome === 'open') expect(bar.width).toBe(0.3);
      expect(bar.x + bar.width).toBeLessThanOrEqual(100);
    }
  });

  it('gives a lone instant a place instead of dividing by nothing', () => {
    const { rows, ticks } = draw([call(at(26, 9, 0), at(26, 9, 0))]);
    expect(rows[0]!.bars[0]).toMatchObject({ x: 0, width: 0.3 });
    expect(rows[0]!.callsText).toBe('1 call');
    expect(ticks[0]).toEqual({ x: 0, day: null, clock: '09:00:00' });
    // Under a minute apart, so the seconds tell the ticks from each other.
    expect(ticks.map((tick) => tick.clock)).toEqual([
      '09:00:00',
      '09:00:15',
      '09:00:30',
      '09:00:45',
    ]);
  });
});

describe('quiet stretches', () => {
  it('cuts a stretch with nothing recorded and prints its times', () => {
    const { rows, cuts, ticks } = draw([
      call(at(25, 18, 0), at(25, 18, 10)),
      call(at(26, 9, 0), at(26, 9, 10)),
    ]);
    expect(rows[0]!.bars.map(({ x, width }) => [x, width])).toEqual([
      [0, 49],
      [51, 49],
    ]);
    expect(cuts).toHaveLength(1);
    expect(cuts[0]).toMatchObject({ x: 49, width: 2 });
    expect(cuts[0]!.text).toMatch(/^Yesterday 18:10 - 09:00 \(14h/);
    expect(rows[0]!.spanText).toBe('Yesterday 18:00 - 09:10');
    // The tick at 50 falls on the cut; the day is named where it changes.
    expect(ticks.map((tick) => tick.x)).toEqual([0, 25, 75]);
    expect(ticks.map((tick) => tick.day)).toEqual(['Yesterday', null, 'Today']);
    expect(ticks.map((tick) => tick.clock)).toEqual(['18:00', '18:05', '09:04']);
  });

  it('prints the one day of an older page once, on the axis', () => {
    const { rows, ticks } = draw([call(at(25, 18, 0), at(25, 18, 10))]);
    expect(ticks.map((tick) => tick.day)).toEqual(['Yesterday', null, null, null]);
    expect(rows[0]!.spanText).toBe('18:00 - 18:10');
  });

  it('does not cut half an hour, nor time a long call was running', () => {
    expect(
      draw([call(at(26, 9, 0), at(26, 9, 0)), call(at(26, 9, 30), at(26, 9, 30))]).cuts,
    ).toEqual([]);
    const long = [
      call(at(26, 7, 0), at(26, 11, 0)),
      call(at(26, 7, 5), at(26, 7, 6)),
      call(at(26, 10, 0), at(26, 10, 1)),
    ];
    expect(draw(long).cuts).toEqual([]);
  });

  it('keeps most of the width for activity however many cuts there are', () => {
    const calls = Array.from({ length: 41 }, (_, i) => {
      const start = new Date(2026, 11, 20, i * 2).toISOString();
      return call(start, start);
    });
    const { cuts, rows } = draw(calls);
    expect(cuts.reduce((sum, cut) => sum + cut.width, 0)).toBeCloseTo(30);
    expect(Math.max(...rows[0]!.bars.map((bar) => bar.x + bar.width))).toBeLessThanOrEqual(100);
  });
});

describe('marks', () => {
  it('puts each on its own agent, also on one with no call here', () => {
    const quiet = timelineLane({ agentId: 'agent-2', agentType: 'subagent', calls: [] });
    const { rows } = timelineDrawing(
      sessionTimeline({
        lanes: [timelineLane({ calls: [call(at(26, 9, 0), at(26, 9, 10))] }), quiet],
        marks: [
          { kind: 'limit', agentId: MAIN, at: at(26, 9, 5) },
          { kind: 'compaction', agentId: 'agent-2', at: at(26, 9, 10) },
        ],
      }),
      NOW,
    );
    expect(rows[0]!.marks).toEqual([{ x: 50, kind: 'limit', title: 'usage limit reached, 09:05' }]);
    expect(rows[1]).toMatchObject({
      bars: [],
      callsText: '0 calls',
      spanText: '-',
      marks: [{ x: 100, kind: 'compaction', title: 'context compaction, 09:10' }],
    });
  });
});

describe('an instant that cannot be read', () => {
  it('is left out of the drawing, and its call is counted', () => {
    const page = sessionTimeline({
      lanes: [timelineLane({ calls: [timelineCall(), timelineCall({ calledAt: 'soon' })] })],
      marks: [
        { kind: 'limit', agentId: MAIN, at: 'soon' },
        { kind: 'question', agentId: MAIN, at: at(26, 9, 5) },
      ],
    });
    const kept = placeable({ ...page, coverage: { ...page.coverage, undatedCalls: 2 } });
    expect(kept.lanes[0]!.calls).toEqual([timelineCall()]);
    expect(kept.marks.map((mark) => mark.kind)).toEqual(['question']);
    expect(kept.coverage).toMatchObject({ undatedCalls: 3, calls: 2, marks: 2 });
  });
});

describe('the summary line', () => {
  it('says how much of the session is on the page', () => {
    const one = sessionTimeline({ lanes: [timelineLane()] });
    expect(timelineSummaryText(sessionTimeline())).toBe(
      'No tool call is recorded for this session.',
    );
    expect(timelineSummaryText(one)).toBe('1 tool call by 1 agent.');
    const coverage = { ...one.coverage, sessionCalls: 1200 };
    expect(timelineSummaryText({ ...one, coverage })).toMatch(
      /^1 of 1.?200 tool calls, by 1 agent\.$/,
    );
    expect(timelineSummaryText({ ...one, coverage: { ...coverage, calls: 0 } })).toMatch(
      /^1.?200 tool calls, none of them on this page\.$/,
    );
  });
});
