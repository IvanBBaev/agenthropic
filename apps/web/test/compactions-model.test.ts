/** The words of the compaction panel (LIM-5). */
import { describe, expect, it } from 'vitest';
import {
  compactionSlice,
  compactionTime,
  compactionsSummary,
  droppedText,
  durationText,
  latestText,
  ruleText,
} from '../src/views/limits/compactions-model';
import { compactionAgent, compactions } from './fixtures';

describe('compactionTime', () => {
  it.each([
    [0, '<1s'],
    [499, '<1s'],
    [45_000, '45s'],
    [59_600, '1m 00s'],
    [125_000, '2m 05s'],
    [3_725_000, '1h 02m 05s'],
  ])('reads %i ms as %s', (ms, label) => {
    expect(compactionTime(ms)).toBe(label);
  });
});

describe('the two sums', () => {
  it.each([
    [2, '9,000', '45s'],
    [1, '9,000 (1 of 2)', '45s (1 of 2)'],
    [0, 'not recorded', 'not recorded'],
  ])('with %i of 2 compactions recorded', (recorded, dropped, duration) => {
    const row = compactionAgent({
      compactions: 2,
      dropped: { tokens: 9_000, compactions: recorded },
      duration: { ms: 45_000, compactions: recorded },
    });
    expect(droppedText(row)).toBe(dropped);
    expect(durationText(row)).toBe(duration);
  });
});

describe('latestText', () => {
  it.each([
    [160_000, 9_000, '160.0k to 9,000'],
    [null, 9_000, 'not recorded to 9,000'],
    [160_000, null, '160.0k to not recorded'],
    [null, null, 'not recorded'],
  ])('reads %s and %s as %s', (tokensBefore, tokensAfter, label) => {
    expect(latestText({ ...compactionAgent().latest, tokensBefore, tokensAfter })).toBe(label);
  });
});

describe('compactionsSummary', () => {
  it('uses the plural and the singular', () => {
    const sums = {
      dropped: { tokens: 10, compactions: 1 },
      duration: { ms: 1_000, compactions: 1 },
    };
    expect(
      compactionsSummary(
        compactions({ compactionCount: 1, agentCount: 1, sessionCount: 1, ...sums }),
      ),
    ).toBe('1 compaction of 1 agent in 1 session. Tokens dropped: 10. Time spent compacting: 1s.');
    expect(
      compactionsSummary(compactions({ compactionCount: 5, agentCount: 3, sessionCount: 2 })),
    ).toContain('5 compactions of 3 agents in 2 sessions.');
  });
});

describe('ruleText', () => {
  it('prints the numbers the server used', () => {
    expect(ruleText({ requests: 3, inARow: 4 })).toContain(
      'within 3 requests of a compaction, 4 times in a row',
    );
  });
});

describe('compactionSlice', () => {
  it('speaks only when rows are missing', () => {
    expect(compactionSlice(50, 50, 'agents')).toBeNull();
    expect(compactionSlice(50, 120, 'agents')).toBe(
      'Showing 50 of 120 agents, the thrashing ones first, then the most recent.',
    );
  });
});
