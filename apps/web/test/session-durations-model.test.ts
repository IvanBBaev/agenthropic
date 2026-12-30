/**
 * The words of the "Where the time went" panel (LAT-1): a recorded 0 is a time,
 * an unrecorded part is a name in the list of what is missing, and every part
 * names its source.
 */
import { describe, expect, it } from 'vitest';
import { durationParts, durationText, wallClockText } from '../src/views/session/durations-model';
import { sessionDurations } from './fixtures';

describe('durationText', () => {
  it.each([
    [0, '0s'],
    [41, '<1s'],
    [2_400, '2s'],
    [3_725_000, '1h 02m 05s'],
  ])('prints %i ms as %s', (ms, text) => {
    expect(durationText(ms)).toBe(text);
  });
});

describe('durationParts', () => {
  it('keeps a recorded 0 and names what was not recorded', () => {
    const { recorded, missing } = durationParts(
      sessionDurations({
        modelMs: 90_000,
        retriesMs: 0,
        hooks: { ms: null, timed: 0, recorded: 3 },
      }),
    );
    expect(recorded.map(({ name, time }) => [name, time])).toEqual([
      ['Model', '1m 30s'],
      ['Retries', '0s'],
    ]);
    expect(missing).toEqual(['thinking', 'tools', 'hooks', 'compaction']);
  });

  it('gives every part a source, and a sum the records behind it', () => {
    const { recorded, missing } = durationParts(
      sessionDurations({
        modelMs: 1_000,
        retriesMs: 1_000,
        toolsMs: 1_000,
        thinking: { ms: 1_000, timed: 1, recorded: 2 },
        hooks: { ms: 1_000, timed: 3, recorded: 4 },
        compactions: { ms: 1_000, timed: 5, recorded: 5 },
      }),
    );
    expect(missing).toEqual([]);
    expect(recorded.map(({ source }) => source)).toEqual([
      'last cost record of the main transcript',
      'last cost record of the main transcript: model time with and without retries',
      'model answers in all transcripts; answers with a duration: 1 of 2',
      'last cost record of the main transcript',
      'hook runs in all transcripts; runs with a duration: 3 of 4',
      'compactions in all transcripts; compactions with a duration: 5 of 5',
    ]);
    expect(recorded.filter(({ insideModel }) => insideModel).map(({ name }) => name)).toEqual([
      'Retries',
      'Thinking',
    ]);
  });
});

describe('wallClockText', () => {
  it('says what the wall clock includes, or that it was not recorded', () => {
    expect(wallClockText(sessionDurations({ wallMs: 60_000 }))).toBe(
      'Wall clock: 1m 00s, waiting for you included.',
    );
    expect(wallClockText(sessionDurations())).toBe('Wall clock: not recorded.');
  });
});
