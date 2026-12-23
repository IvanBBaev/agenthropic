/**
 * The words of the session "Tools" panel (2026-12-23). Each rule is the
 * panel's honesty contract in one sentence: a flag nothing recorded is "not
 * recorded", a call nothing answered is "no result yet", and a count no real
 * read can produce is named.
 */
import { describe, expect, it } from 'vitest';
import {
  NO_ANSWER,
  agentHeading,
  answered,
  countText,
  errorsText,
  interruptedText,
  plural,
  sessionSummaryText,
  timedOutText,
  toolLabel,
} from '../src/views/session/tools-model';
import { agentTools, toolCallCounts } from './fixtures';

const SESSION = 'sess-1111-2222-3333-444444444444';

describe('counts', () => {
  it('pluralises and names an impossible count', () => {
    expect(plural(1, 'call', 'calls')).toBe('1 call');
    expect(plural(2, 'call', 'calls')).toBe('2 calls');
    expect(plural(Number.NaN, 'call', 'calls')).toBe('unreadable calls');
    expect(countText(3)).toBe('3');
    expect(countText(-1)).toBe('-1, a count that cannot be right');
  });

  it('answers is calls minus the unanswered ones', () => {
    expect(answered(toolCallCounts({ calls: 5, noResult: 2 }))).toBe(3);
  });
});

describe('outcome cells', () => {
  it('say "no result yet" for a row nothing answered, never a zero', () => {
    const open = toolCallCounts({ calls: 2, noResult: 2, interruptFlagRecorded: 0 });
    expect(errorsText(open)).toBe(NO_ANSWER);
    expect(interruptedText(open)).toBe(NO_ANSWER);
    expect(timedOutText(open)).toBe(NO_ANSWER);
  });

  it('print errors with the results that carried no flag', () => {
    expect(errorsText(toolCallCounts({ calls: 3, errors: 1 }))).toBe('1');
    expect(errorsText(toolCallCounts({ calls: 3, errors: 1, errorFlagMissing: 2 }))).toBe(
      '1 (2 unflagged)',
    );
  });

  it('print interruptions against the calls that recorded the flag', () => {
    expect(interruptedText(toolCallCounts({ calls: 4, interruptFlagRecorded: 0 }))).toBe(
      'not recorded',
    );
    expect(
      interruptedText(toolCallCounts({ calls: 4, interrupted: 1, interruptFlagRecorded: 2 })),
    ).toBe('1 of 2 recorded');
    expect(
      interruptedText(
        toolCallCounts({ calls: 4, noResult: 1, interrupted: 1, interruptFlagRecorded: 3 }),
      ),
    ).toBe('1');
  });

  it('print timeouts against the answered calls that carried a detail', () => {
    expect(timedOutText(toolCallCounts({ calls: 2, detailMissing: 2 }))).toBe('not recorded');
    expect(timedOutText(toolCallCounts({ calls: 3, timedOut: 1, detailMissing: 1 }))).toBe(
      '1 of 2 recorded',
    );
    expect(timedOutText(toolCallCounts({ calls: 3, timedOut: 1 }))).toBe('1');
  });
});

describe('labels', () => {
  it('names the unnamed group and a blank name for what they are', () => {
    expect(toolLabel('mcp__server__tool')).toBe('mcp__server__tool');
    expect(toolLabel(null)).toBe('unnamed tool');
    expect(toolLabel('  ')).toContain('tool name');
  });

  it('heads the main agent and a subagent by what is recorded of them', () => {
    expect(agentHeading(agentTools(), SESSION)).toBe('Main agent');
    expect(
      agentHeading(
        agentTools({
          agentId: 'abcdef0123456789',
          agentType: 'subagent',
          subagentType: 'Explore',
          agentDescription: 'Map the code',
        }),
        SESSION,
      ),
    ).toBe('Explore "Map the code" abcdef01…');
    expect(
      agentHeading(agentTools({ agentId: 'ghost', agentType: null, subagentType: null }), SESSION),
    ).toBe('agent not stored ghost');
  });
});

describe('sessionSummaryText', () => {
  it('says that nothing was recorded rather than printing zeros', () => {
    expect(sessionSummaryText(toolCallCounts({ calls: 0 }), 0, 0)).toBe(
      'No tool call recorded for this session in the transcripts ingested so far.',
    );
  });

  it('counts calls, tools, agents, errors and the unanswered calls', () => {
    expect(sessionSummaryText(toolCallCounts({ calls: 1 }), 1, 1)).toBe(
      '1 call to 1 tool by 1 agent, 0 flagged errors.',
    );
    expect(sessionSummaryText(toolCallCounts({ calls: 9, errors: 1, noResult: 2 }), 3, 2)).toBe(
      '9 calls to 3 tools by 2 agents, 1 flagged error, 2 calls with no result recorded.',
    );
  });
});
