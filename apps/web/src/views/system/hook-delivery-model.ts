/**
 * What the delivery panel says (HK-2): do this dashboard's own hooks reach it?
 *
 * The events are exact and the runs are an upper bound, so every sentence says
 * "at most" of the runs and never says that a run was ours, or that it was lost.
 */
import type { HookDeliveryDto } from '../../dto';
import { formatTokens } from '../../format';
import { utcMinuteLabel } from '../session/throughput-model';

/** Fewer than one event for this many runs reads "almost nothing arrives". */
const ALMOST_NOTHING = 10;

const count = (value: number, noun: string): string =>
  `${formatTokens(value)} ${noun}${value === 1 ? '' : 's'}`;

export interface DeliveryVerdict {
  readonly text: string;
  /** Whether the text reports a gap, and is shown as a warning. */
  readonly warns: boolean;
}

/** The answer in one or two sentences. */
export function deliveryVerdict(read: HookDeliveryDto): DeliveryVerdict {
  const { runs, received, gap } = read;
  const events = count(received, 'event');
  if (runs === 0) {
    return {
      warns: false,
      text:
        received === 0
          ? "Nothing to compare. The transcripts record no run that can be one of this dashboard's own hooks here, and the receiver stored no event."
          : `${events} arrived. The transcripts record no run here to compare with.`,
    };
  }
  const atMost = `at most ${count(runs, 'run')} of this dashboard's own hooks`;
  if (received === 0) {
    return {
      warns: true,
      text: `No event arrived. The transcripts record ${atMost} here, and the receiver stored none. Either the hooks do not reach the dashboard, or they are not installed and the runs belong to other tools.`,
    };
  }
  if (gap === 0) {
    return {
      warns: false,
      text: `No gap shows: ${events} arrived against ${atMost}. This does not prove that every event arrived, because a transcript can miss a run.`,
    };
  }
  const lead = received * ALMOST_NOTHING < runs ? 'Almost nothing arrives: ' : '';
  return {
    warns: true,
    text: `${lead}${events} arrived against ${atMost}. For ${formatTokens(gap)} of those runs no event is stored for the same session and hook event.`,
  };
}

/** What the upper bound is made of; null when no run was counted. */
export function countedRuns(read: HookDeliveryDto): string | null {
  if (read.runs === 0) return null;
  const parts = [
    [read.asyncRuns, 'asynchronous (no script is recorded)'],
    [read.curlRuns, 'named curl, the program our hooks run'],
    [read.unnamedRuns, 'without a recorded name'],
  ] as const;
  const listed = parts
    .filter(([runs]) => runs > 0)
    .map(([runs, what]) => `${formatTokens(runs)} ${what}`)
    .join(', ');
  return `Counted runs: ${listed}. A transcript does not say whose hook ran, so hooks of other tools can be among them.`;
}

/** The events no row can hold; null when there are none, or the scope cannot tell. */
export function withoutSession(read: HookDeliveryDto): string | null {
  const events = read.receivedWithoutSession ?? 0;
  if (events === 0) return null;
  return `${count(events, 'received event')} named no session and ${events === 1 ? 'is' : 'are'} in no row below.`;
}

/** Since when the receiver has stored events of our hooks, whatever the scope. */
export const receiverHistory = (read: HookDeliveryDto): string =>
  read.firstReceivedAt === null
    ? 'The receiver has never stored an event of these hooks.'
    : `Of all time, the receiver stored the first event of these hooks at ${utcMinuteLabel(read.firstReceivedAt)} and the last at ${utcMinuteLabel(read.lastReceivedAt)}. Runs before the first can be older than the installation.`;
