/**
 * The pure half of the session detail's "Where the time went" panel (LAT-1):
 * which parts have a recorded duration, how each reads, and which have none.
 *
 * A part without a recorded duration is not a row with a 0: it is left out of
 * the rows and named apart. Nothing here adds two parts or compares one with
 * the wall clock.
 */
import type { SessionDurationsDto } from '../../dto';
import { compactionTime } from '../limits/compactions-model';
import { countText } from './tools-model';

export interface DurationPart {
  readonly name: string;
  /** Whether the time lies inside the model time, so the row is set under it. */
  readonly insideModel: boolean;
  readonly time: string;
  readonly source: string;
}

/** A recorded 0 is `0s`; anything under half a second is `<1s`. */
export const durationText = (ms: number): string => (ms === 0 ? '0s' : compactionTime(ms));

const LAST_COST_RECORD = 'last cost record of the main transcript';

/** The source of a sum, with how many of its records carry a duration. */
function timedSource(
  source: string,
  what: string,
  { timed, recorded }: SessionDurationsDto['hooks'],
): string {
  return `${source}; ${what} with a duration: ${countText(timed)} of ${countText(recorded)}`;
}

/** The parts that were recorded, in reading order, and the names of the rest. */
export function durationParts(durations: SessionDurationsDto): {
  readonly recorded: readonly DurationPart[];
  readonly missing: readonly string[];
} {
  const { modelMs, retriesMs, toolsMs, thinking, hooks, compactions } = durations;
  const all = [
    { name: 'Model', insideModel: false, ms: modelMs, source: LAST_COST_RECORD },
    {
      name: 'Retries',
      insideModel: true,
      ms: retriesMs,
      source: `${LAST_COST_RECORD}: model time with and without retries`,
    },
    {
      name: 'Thinking',
      insideModel: true,
      ms: thinking.ms,
      source: timedSource('model answers in all transcripts', 'answers', thinking),
    },
    { name: 'Tools', insideModel: false, ms: toolsMs, source: LAST_COST_RECORD },
    {
      name: 'Hooks',
      insideModel: false,
      ms: hooks.ms,
      source: timedSource('hook runs in all transcripts', 'runs', hooks),
    },
    {
      name: 'Compaction',
      insideModel: false,
      ms: compactions.ms,
      source: timedSource('compactions in all transcripts', 'compactions', compactions),
    },
  ];
  return {
    recorded: all.flatMap(({ ms, ...part }) =>
      ms === null ? [] : [{ ...part, time: durationText(ms) }],
    ),
    missing: all.filter(({ ms }) => ms === null).map(({ name }) => name.toLowerCase()),
  };
}

/** The wall clock as its own sentence, beside the parts and never their total. */
export function wallClockText({ wallMs }: SessionDurationsDto): string {
  return wallMs === null
    ? 'Wall clock: not recorded.'
    : `Wall clock: ${durationText(wallMs)}, waiting for you included.`;
}
