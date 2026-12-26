/**
 * The records about a session, end to end through `parseSession` on the
 * `session-records` fixture: every reader is wired, attributes to the agent
 * whose transcript holds the record, and hands on no command line, output or
 * message. The readers' own rules are tested beside them.
 */
import { describe, expect, it } from 'vitest';
import {
  getFixture,
  SESSION_RECORDS_AGENT_ID as CHILD,
  type FixtureFile,
} from '@agenthropic/test-fixtures';
import { parseSession } from '../src/index';

const fixture = getFixture('session-records');
const RESET = '2026-01-22T13:00:00.000Z';

describe('parseSession - session records', () => {
  const parsed = parseSession(fixture);

  it('reads the hook runs of both agents', () => {
    expect(
      parsed.hookRuns!.map((run) => [
        run.agentId,
        run.event,
        run.label,
        run.isAsync,
        run.outcome,
        run.timedOut,
        run.exitCode,
        run.durationMs,
      ]),
    ).toEqual([
      [null, 'PreToolUse', 'guard.mjs', false, 'success', null, 0, 41],
      [null, 'PostToolUse', null, true, 'success', null, 0, null],
      [CHILD, 'Stop', 'slow-check.sh', false, 'cancelled', true, null, 60_000],
    ]);
  });

  it('reads one refusal per refused request, both naming the same reset', () => {
    expect(parsed.limitRefusals!.map((r) => [r.agentId, r.window, r.resetsAt])).toEqual([
      [null, 'five_hour', RESET],
      [CHILD, 'five_hour', RESET],
    ]);
  });

  it('reads the percentages of a /usage answer', () => {
    expect(parsed.usageSnapshots!.map((s) => s.limits)).toEqual([
      [
        { group: 'session', kind: 'session', percent: 100, resetsAt: RESET, scopeModel: null },
        {
          group: 'weekly',
          kind: 'weekly_scoped',
          percent: 41.5,
          resetsAt: '2026-01-26T07:00:00.000Z',
          scopeModel: 'Synthetic Model',
        },
      ],
    ]);
  });

  it('reads the compactions of both agents', () => {
    expect(
      parsed.compactions!.map((c) => [c.agentId, c.trigger, c.tokensBefore, c.tokensAfter]),
    ).toEqual([
      [null, 'manual', 150_000, 18_000],
      [CHILD, 'auto', 167_000, 21_000],
    ]);
  });

  it('hands on no command line, output or message', () => {
    expect(JSON.stringify(parsed)).not.toContain('private');
  });

  it('counts the records it could not key, per kind', () => {
    const withoutUuid = (file: FixtureFile): FixtureFile => ({
      ...file,
      lines: file.lines.map((line) => {
        const record = JSON.parse(line) as Record<string, unknown>;
        delete record['uuid'];
        return JSON.stringify(record);
      }),
    });
    const torn = parseSession({ files: fixture.files.map(withoutUuid) });
    expect(torn).toMatchObject({
      hookRuns: [],
      hookRunRecordsUnreadable: 3,
      limitRefusals: [],
      usageSnapshots: [],
      usageLimitRecordsUnreadable: 3,
      compactions: [],
      compactionRecordsUnreadable: 2,
    });
    expect(parsed).toMatchObject({
      hookRunRecordsUnreadable: 0,
      usageLimitRecordsUnreadable: 0,
      compactionRecordsUnreadable: 0,
    });
  });
});
