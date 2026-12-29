/**
 * The geometry and the words of the session "Timeline" panel (SES-5), kept
 * apart from the component so each rule below is pinned by a plain test.
 *
 * - NOTHING IS DRAWN THAT WAS NOT RECORDED. A call with no result, or whose
 *   result carried no instant, is a tick at its start - never a bar up to now.
 * - A LONG QUIET STRETCH IS CUT, AND SAYS SO. A session left overnight would
 *   press every call into two slivers, so a stretch longer than `QUIET_MS` with
 *   nothing recorded takes a narrow fixed width and is listed with its times.
 * - POSITIONS ARE PERCENTAGES of the drawing's width, so it follows its column
 *   without stretching text or strokes.
 */
import type {
  SessionTimelineDto,
  TimelineCallDto,
  TimelineLaneDto,
  TimelineMarkDto,
} from '../../dto';
import { formatDuration, formatLocalClock, localDayLabel } from '../../format';
import { countText, plural, toolLabel } from './tools-model';

/** A stretch with nothing recorded is cut out of the axis above this length. */
export const QUIET_MS = 30 * 60_000;
/** The least time one stretch of activity is drawn as, so a lone call has a place. */
const MIN_STRETCH_MS = 60_000;
/** The width of one cut, and the most all cuts may take together, in percent. */
const CUT_WIDTH = 2;
const MAX_CUT_WIDTH = 30;
/** A bar is never thinner than this, in percent. */
const MIN_BAR = 0.3;
const TICK_POSITIONS = [0, 25, 50, 75];
/** Below this much drawn time the ticks are under a minute apart: seconds are printed. */
const SECONDS_BELOW_MS = 4 * 60_000;

/** How a call ended, as far as the transcript says. */
export type CallOutcome = 'answered' | 'error' | 'open';

export interface TimelineBar {
  readonly x: number;
  readonly width: number;
  readonly outcome: CallOutcome;
  readonly title: string;
}

export interface TimelineMarkLine {
  readonly x: number;
  readonly kind: TimelineMarkDto['kind'];
  readonly title: string;
}

export interface TimelineRow {
  readonly lane: TimelineLaneDto;
  readonly bars: readonly TimelineBar[];
  readonly marks: readonly TimelineMarkLine[];
  readonly callsText: string;
  readonly spanText: string;
}

export interface TimelineCut {
  readonly x: number;
  readonly width: number;
  readonly text: string;
}

export interface TimelineTick {
  readonly x: number;
  /** The local day, only where it changes and is not today. */
  readonly day: string | null;
  readonly clock: string;
}

export interface TimelineDrawing {
  readonly rows: readonly TimelineRow[];
  readonly cuts: readonly TimelineCut[];
  readonly ticks: readonly TimelineTick[];
}

/** One stretch of activity: its times, and where it is drawn. */
interface Stretch {
  readonly start: number;
  end: number;
  x: number;
  width: number;
}

const readable = (instant: string): boolean => !Number.isNaN(Date.parse(instant));

/**
 * The page without what has no place on an axis: one unreadable instant would
 * move every position to NaN. The calls left out join the calls with no time.
 */
export function placeable(timeline: SessionTimelineDto): SessionTimelineDto {
  const lanes = timeline.lanes.map((lane) => ({
    ...lane,
    calls: lane.calls.filter((call) => readable(call.calledAt)),
  }));
  const kept = lanes.reduce((sum, lane) => sum + lane.calls.length, 0);
  const served = timeline.lanes.reduce((sum, lane) => sum + lane.calls.length, 0);
  const { coverage } = timeline;
  return {
    ...timeline,
    lanes,
    marks: timeline.marks.filter((mark) => readable(mark.at)),
    coverage: { ...coverage, undatedCalls: coverage.undatedCalls + served - kept },
  };
}

const dayOf =
  (nowMs: number) =>
  (at: number): string =>
    localDayLabel(at, nowMs);

/** Local day and time; the day is left out when it is today. */
function whenText(at: number, nowMs: number): string {
  const day = localDayLabel(at, nowMs);
  return `${day === 'Today' ? '' : `${day} `}${formatLocalClock(at)}`;
}

/** `09:05 - 09:47`, with the second day only when it differs from the first. */
function spanText(from: number, to: number, nowMs: number): string {
  const sameDay = localDayLabel(from, nowMs) === localDayLabel(to, nowMs);
  return `${whenText(from, nowMs)} - ${sameDay ? formatLocalClock(to) : whenText(to, nowMs)}`;
}

/** The call's end, or null when none can be drawn. A result before its call is none. */
function endOf(call: TimelineCallDto): number | null {
  const end = call.resultAt === null ? Number.NaN : Date.parse(call.resultAt);
  return end >= Date.parse(call.calledAt) ? end : null;
}

function outcomeOf(call: TimelineCallDto): CallOutcome {
  if (!call.resultRecorded) return 'open';
  return call.isError === true ? 'error' : 'answered';
}

/** Under a minute the seconds matter: most calls take a few. */
function lengthText(spanMs: number): string {
  if (spanMs < 1000) return 'under 1s';
  return spanMs < 60_000 ? `${String(Math.floor(spanMs / 1000))}s` : formatDuration(spanMs);
}

function callTitle(call: TimelineCallDto, nowMs: number): string {
  const start = Date.parse(call.calledAt);
  const end = endOf(call);
  const ending =
    outcomeOf(call) === 'open'
      ? 'no result recorded'
      : `${call.isError === true ? 'error' : 'answered'}${
          end === null ? ', end time not recorded' : ` after ${lengthText(end - start)}`
        }`;
  return `${toolLabel(call.tool)}, ${whenText(start, nowMs)}: ${ending}`;
}

const MARK_LABELS: Readonly<Record<TimelineMarkDto['kind'], string>> = {
  compaction: 'context compaction',
  limit: 'usage limit reached',
  question: 'question to you',
};

/** The letter drawn on a mark, so its kind never rests on colour alone. */
export const MARK_LETTERS: Readonly<Record<TimelineMarkDto['kind'], string>> = {
  compaction: 'C',
  limit: 'L',
  question: 'Q',
};

export function markLabel(kind: TimelineMarkDto['kind']): string {
  return MARK_LABELS[kind];
}

/** When a mark happened, as the list prints it. */
export function markWhen(mark: TimelineMarkDto, nowMs: number): string {
  return whenText(Date.parse(mark.at), nowMs);
}

/** The stretches of activity, oldest first, with quiet time between them. */
function stretchesOf(timeline: SessionTimelineDto): Stretch[] {
  const spans = timeline.lanes
    .flatMap((lane) => lane.calls)
    .map((call) => {
      const start = Date.parse(call.calledAt);
      return { start, end: endOf(call) ?? start };
    });
  for (const mark of timeline.marks) {
    const at = Date.parse(mark.at);
    spans.push({ start: at, end: at });
  }
  spans.sort((a, b) => a.start - b.start);
  const stretches: Stretch[] = [];
  for (const span of spans) {
    const last = stretches.at(-1);
    if (last !== undefined && span.start - last.end <= QUIET_MS) {
      last.end = Math.max(last.end, span.end);
    } else {
      stretches.push({ ...span, x: 0, width: 0 });
    }
  }
  return stretches;
}

const lengthOf = (stretch: Stretch): number =>
  Math.max(MIN_STRETCH_MS, stretch.end - stretch.start);

/** Gives every stretch its share of the width that the cuts leave. */
function layOut(stretches: readonly Stretch[]): number {
  const cuts = stretches.length - 1;
  const cutWidth = cuts < 1 ? 0 : Math.min(CUT_WIDTH, MAX_CUT_WIDTH / cuts);
  const total = stretches.reduce((sum, stretch) => sum + lengthOf(stretch), 0);
  let x = 0;
  for (const stretch of stretches) {
    stretch.x = x;
    stretch.width = (lengthOf(stretch) / total) * (100 - cuts * cutWidth);
    x += stretch.width + cutWidth;
  }
  return cutWidth;
}

/** Every drawn instant is inside a stretch: the stretches are made of them. */
function positionOf(at: number, stretches: readonly Stretch[]): number {
  const stretch = stretches.findLast((candidate) => candidate.start <= at)!;
  return stretch.x + ((at - stretch.start) / lengthOf(stretch)) * stretch.width;
}

/** The clock at even positions; one that falls on a cut has no time to show. */
function ticksOf(stretches: readonly Stretch[], nowMs: number): TimelineTick[] {
  const total = stretches.reduce((sum, stretch) => sum + lengthOf(stretch), 0);
  const ticks: TimelineTick[] = [];
  let day = 'Today';
  for (const x of TICK_POSITIONS) {
    const stretch = stretches.find((item) => item.x <= x && x <= item.x + item.width);
    if (stretch === undefined) continue;
    const at = stretch.start + ((x - stretch.x) / stretch.width) * lengthOf(stretch);
    const label = localDayLabel(at, nowMs);
    const seconds = `:${String(new Date(at).getSeconds()).padStart(2, '0')}`;
    ticks.push({
      x,
      day: label === day ? null : label,
      clock: `${formatLocalClock(at)}${total < SECONDS_BELOW_MS ? seconds : ''}`,
    });
    day = label;
  }
  return ticks;
}

/** `12 calls (1 error, 2 with no result)`. */
function laneCallsText(calls: readonly TimelineCallDto[]): string {
  const count = (outcome: CallOutcome) =>
    calls.filter((call) => outcomeOf(call) === outcome).length;
  const notes: string[] = [];
  if (count('error') > 0) notes.push(plural(count('error'), 'error', 'errors'));
  if (count('open') > 0) notes.push(`${countText(count('open'))} with no result`);
  const base = plural(calls.length, 'call', 'calls');
  return notes.length === 0 ? base : `${base} (${notes.join(', ')})`;
}

/** Drawn last, so on top: an error is never hidden under a longer answered call. */
const DRAW_ORDER: Readonly<Record<CallOutcome, number>> = { answered: 0, open: 1, error: 2 };

export function timelineDrawing(timeline: SessionTimelineDto, nowMs: number): TimelineDrawing {
  const stretches = stretchesOf(timeline);
  const cutWidth = layOut(stretches);
  // One day for the whole page is printed once, on the axis, not on every row.
  const days = new Set(stretches.flatMap(({ start, end }) => [start, end].map(dayOf(nowMs))));
  const laneSpan = (from: number, to: number): string =>
    days.size === 1
      ? `${formatLocalClock(from)} - ${formatLocalClock(to)}`
      : spanText(from, to, nowMs);
  const rows = timeline.lanes.map((lane): TimelineRow => {
    const bars = lane.calls.map((call): TimelineBar => {
      const start = Date.parse(call.calledAt);
      const x = positionOf(start, stretches);
      const width = Math.max(MIN_BAR, positionOf(endOf(call) ?? start, stretches) - x);
      return {
        x: Math.min(x, 100 - width),
        width,
        outcome: outcomeOf(call),
        title: callTitle(call, nowMs),
      };
    });
    bars.sort((a, b) => DRAW_ORDER[a.outcome] - DRAW_ORDER[b.outcome]);
    const starts = lane.calls.map((call) => Date.parse(call.calledAt));
    const ends = lane.calls.map((call) => endOf(call) ?? Date.parse(call.calledAt));
    return {
      lane,
      bars,
      marks: timeline.marks
        .filter((mark) => mark.agentId === lane.agentId)
        .map((mark) => ({
          x: positionOf(Date.parse(mark.at), stretches),
          kind: mark.kind,
          title: `${markLabel(mark.kind)}, ${markWhen(mark, nowMs)}`,
        })),
      callsText: laneCallsText(lane.calls),
      spanText: starts.length === 0 ? '-' : laneSpan(Math.min(...starts), Math.max(...ends)),
    };
  });
  const cuts = stretches.slice(1).map((stretch, index): TimelineCut => {
    const before = stretches[index]!;
    const quiet = formatDuration(stretch.start - before.end);
    return {
      x: before.x + before.width,
      width: cutWidth,
      text: `${spanText(before.end, stretch.start, nowMs)} (${quiet})`,
    };
  });
  return { rows, cuts, ticks: ticksOf(stretches, nowMs) };
}

/** The line under the heading: how much of the session is on this page. */
export function timelineSummaryText({ lanes, coverage }: SessionTimelineDto): string {
  if (coverage.sessionCalls === 0) return 'No tool call is recorded for this session.';
  const total = plural(coverage.sessionCalls, 'tool call', 'tool calls');
  if (coverage.calls === 0) return `${total}, none of them on this page.`;
  const agents = plural(lanes.length, 'agent', 'agents');
  return coverage.calls === coverage.sessionCalls
    ? `${total} by ${agents}.`
    : `${countText(coverage.calls)} of ${total}, by ${agents}.`;
}
