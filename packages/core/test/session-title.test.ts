/**
 * The session title, read from Claude Code's `ai-title` records. The parser's
 * half of the contract is a tolerant, verbatim field read: the last usable
 * value of the MAIN transcript, never thrown, never shaped. Masking and
 * bounding are the normalizer's (apps/server `ingest/label.ts`).
 */
import { describe, expect, it } from 'vitest';
import {
  AI_TITLE_RECORD_TYPE,
  extractSessionTitle,
  parseSession,
  type SessionSubstrate,
} from '../src/index';
import { getFixture, listFixtures } from '@agenthropic/test-fixtures';

const SESSION = 'eeeeeeee-1111-4222-8333-444444444444';
const AGENT_HEX = 'a1b2c3d4e5f60718';

function aiTitle(value: unknown): Record<string, unknown> {
  return { type: AI_TITLE_RECORD_TYPE, sessionId: SESSION, aiTitle: value };
}

describe('extractSessionTitle', () => {
  it('is null when the transcript carries no ai-title record', () => {
    expect(extractSessionTitle([])).toBeNull();
    expect(extractSessionTitle([{ type: 'user' }, null, 'text', [1], 7])).toBeNull();
  });

  it('returns the title verbatim - no trimming, no cap', () => {
    const long = `  ${'x'.repeat(500)}\n`;
    expect(extractSessionTitle([aiTitle('Fix the flaky retention test')])).toBe(
      'Fix the flaky retention test',
    );
    expect(extractSessionTitle([aiTitle(long)])).toBe(long);
  });

  it('keeps the LAST usable title - the transcript is append-only', () => {
    expect(extractSessionTitle([aiTitle('first'), { type: 'assistant' }, aiTitle('second')])).toBe(
      'second',
    );
  });

  it('skips a record whose aiTitle is not a visible string, without erasing an earlier one', () => {
    for (const unusable of [
      undefined,
      null,
      42,
      '',
      '   \n\t',
      '\u200b\u202e\u0007',
      '\u3164',
      '\ufe0f',
      ['a'],
      { text: 'a' },
    ]) {
      expect(extractSessionTitle([aiTitle(unusable)]), String(unusable)).toBeNull();
      expect(extractSessionTitle([aiTitle('kept'), aiTitle(unusable)]), String(unusable)).toBe(
        'kept',
      );
    }
  });

  it('reads only the ai-title record type', () => {
    expect(extractSessionTitle([{ type: 'user', aiTitle: 'not a title record' }])).toBeNull();
  });
});

function substrate(files: Array<{ path: string; records: unknown[] }>): SessionSubstrate {
  return {
    files: files.map((f) => ({
      relativePath: f.path,
      lines: f.records.map((r) => JSON.stringify(r)),
    })),
  };
}

const USER = { type: 'user', sessionId: SESSION, timestamp: '2026-01-01T00:00:00.000Z' };

describe('parseSession - title', () => {
  it('is null on every shipped fixture (none carries an ai-title record)', () => {
    for (const name of listFixtures()) {
      expect(parseSession(getFixture(name)).title, name).toBeNull();
    }
  });

  it('reads the title of the main transcript', () => {
    const parsed = parseSession(
      substrate([{ path: `${SESSION}.jsonl`, records: [USER, aiTitle('Add session titles')] }]),
    );
    expect(parsed.title).toBe('Add session titles');
  });

  it('ignores an ai-title record inside a subagent transcript', () => {
    const parsed = parseSession(
      substrate([
        { path: `${SESSION}.jsonl`, records: [USER] },
        {
          path: `${SESSION}/subagents/agent-${AGENT_HEX}.jsonl`,
          records: [{ ...USER, agentId: AGENT_HEX }, aiTitle('a subagent cannot name the session')],
        },
      ]),
    );
    expect(parsed.title).toBeNull();
  });

  it('is null when only subagent transcripts were read (no main)', () => {
    const parsed = parseSession(
      substrate([
        {
          path: `${SESSION}/subagents/agent-${AGENT_HEX}.jsonl`,
          records: [{ ...USER, agentId: AGENT_HEX }],
        },
      ]),
    );
    expect(parsed.title).toBeNull();
  });
});
