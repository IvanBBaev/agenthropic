/**
 * `resolveAgentRuns`: how the files say a run ended (DP-1). Each witness is
 * tested alone, then the order between them. All records are synthetic.
 */
import { describe, expect, it } from 'vitest';
import type { AgentRunEvidence } from '../src/index';
import {
  resolveAgentRuns,
  type OutcomeSubject,
  type OutcomeTranscript,
} from '../src/parser/agent-outcome';

const MAIN = 'main-session';
const CHILD = 'c0ffee01';

/** `10:00:<seconds>` of one synthetic day. */
function t(seconds: number): string {
  return `2026-03-01T10:00:${String(seconds).padStart(2, '0')}.000Z`;
}

function main(...records: unknown[]): OutcomeTranscript {
  return { owner: MAIN, isMain: true, records };
}

function child(...records: unknown[]): OutcomeTranscript {
  return { owner: CHILD, isMain: false, records };
}

function subject(overrides: Partial<OutcomeSubject> = {}): OutcomeSubject {
  return { agentId: CHILD, endedAt: t(10), finished: false, spawnError: undefined, ...overrides };
}

const user = (at: unknown, extra: object = {}): unknown => ({
  type: 'user',
  timestamp: at,
  message: { role: 'user', content: 'synthetic' },
  ...extra,
});
const assistant = (at: unknown, stopReason: string | null, ...content: unknown[]): unknown => ({
  type: 'assistant',
  timestamp: at,
  message: { role: 'assistant', stop_reason: stopReason, content },
});
const text = { type: 'text', text: 'synthetic' };
const toolUse = (id: string, name: string): unknown => ({ type: 'tool_use', id, name, input: {} });
const toolResult = (at: unknown, id: string, isError?: boolean): unknown =>
  user(at, {
    message: {
      role: 'user',
      content: [{ type: 'tool_result', tool_use_id: id, is_error: isError, content: 'ok' }],
    },
  });
const taskStatus = (at: unknown, status: string, extra: object = {}): unknown => ({
  type: 'attachment',
  timestamp: at,
  attachment: { type: 'task_status', taskType: 'local_agent', taskId: CHILD, status, ...extra },
});
const notification = (at: unknown, status: string, origin?: unknown): unknown =>
  user(at, {
    origin,
    message: {
      role: 'user',
      content: `<task-notification>\n<task-id>${CHILD}</task-id>\n<status>${status}</status>\n</task-notification>`,
    },
  });
const NOTIFIED = { kind: 'task-notification' };
/** The same notice as the parent gets it in the middle of a turn. */
const queued = (at: unknown, status: string, extra: object = {}): unknown => ({
  type: 'attachment',
  timestamp: at,
  attachment: {
    type: 'queued_command',
    commandMode: 'task-notification',
    prompt: `<task-notification>\n<task-id>${CHILD}</task-id>\n<status>${status}</status>\n</task-notification>`,
    ...extra,
  },
});
const interrupted = (at: unknown): unknown =>
  user(at, {
    message: { role: 'user', content: [{ type: 'text', text: '[Request interrupted by user]' }] },
  });

/** The child's ordinary transcript: a prompt, then a message at 10:00:10. */
const childRun = child(user(t(5)), assistant(t(10), 'end_turn', text));

function resolveOne(
  transcripts: readonly OutcomeTranscript[],
  overrides: Partial<OutcomeSubject> = {},
): Omit<AgentRunEvidence, 'agentId'> {
  const [run] = resolveAgentRuns(transcripts, [subject(overrides)]);
  if (run === undefined) throw new Error('no evidence for the subject');
  const { agentId, ...rest } = run;
  expect(agentId).toBe(overrides.agentId ?? CHILD);
  return rest;
}

const ACTIVE = { verdict: 'active', source: 'own_transcript', at: t(10) };

describe('resolveAgentRuns: one witness at a time', () => {
  it('reads no ending from a transcript that stopped growing, whatever its stop_reason', () => {
    for (const reason of ['end_turn', 'stop_sequence', 'tool_use', 'refusal', null]) {
      expect(resolveOne([child(assistant(t(10), reason, text))])).toEqual(ACTIVE);
    }
  });

  it.each(['completed', 'failed', 'killed'])('reads a %s task_status attachment', (status) => {
    expect(resolveOne([main(taskStatus(t(12), status)), childRun])).toEqual({
      verdict: status,
      source: 'parent_transcript',
      at: t(12),
    });
  });

  it('ignores attachments that end no agent', () => {
    const records = [
      taskStatus(t(12), 'running'),
      taskStatus(t(12), 'completed', { taskType: 'local_bash' }),
      taskStatus(t(12), 'completed', { type: 'something_else' }),
      taskStatus(t(12), 'completed', { taskId: 7 }),
      { type: 'attachment', timestamp: t(12), attachment: null },
    ];
    expect(resolveOne([main(...records), childRun])).toEqual(ACTIVE);
  });

  it('reads the result of a synchronous Agent call, not the answer to an async launch', () => {
    const result = (status: string): unknown =>
      user(t(12), { toolUseResult: { status, agentId: CHILD } });
    expect(resolveOne([main(result('completed')), childRun])).toEqual({
      verdict: 'completed',
      source: 'parent_transcript',
      at: t(12),
    });
    expect(resolveOne([main(result('async_launched')), childRun])).toEqual(ACTIVE);
  });

  it.each([
    ['completed', 'completed'],
    ['failed', 'failed'],
    ['killed', 'killed'],
    ['stopped', 'killed'],
  ])('reads a %s notification as %s, in either shape', (status, verdict) => {
    for (const record of [notification(t(12), status, NOTIFIED), queued(t(12), status)]) {
      expect(resolveOne([main(record), childRun])).toEqual({
        verdict,
        source: 'parent_transcript',
        at: t(12),
      });
    }
  });

  it('does not read a queued command that is no notification', () => {
    const records = [
      queued(t(12), 'failed', { commandMode: 'prompt' }),
      queued(t(12), 'failed', { commandMode: undefined }),
      queued(t(12), 'failed', { type: 'something_else' }),
      queued(t(12), 'failed', { prompt: [text] }),
      queued(t(12), 'failed', { prompt: 'synthetic' }),
      queued(t(12), 'paused'),
    ];
    expect(resolveOne([main(...records), childRun])).toEqual(ACTIVE);
  });

  it('does not read a notification that a prompt quotes, nor an unknown status', () => {
    const records = [
      notification(t(12), 'failed'),
      notification(t(12), 'failed', { kind: 'human' }),
      notification(t(12), 'paused', NOTIFIED),
      user(t(12), { origin: NOTIFIED }),
      user(t(12), { origin: NOTIFIED, message: { role: 'user', content: [text] } }),
    ];
    expect(resolveOne([main(...records), childRun])).toEqual(ACTIVE);
  });

  it('reads an answered hand-back, together with the closing sentence after it', () => {
    const run = child(
      user(t(5)),
      assistant(t(8), 'tool_use', toolUse('tu-1', 'SubagentHandback')),
      toolResult(t(9), 'tu-1'),
      assistant(t(11), 'end_turn', text),
    );
    expect(resolveOne([run])).toEqual({
      verdict: 'completed',
      source: 'own_transcript',
      at: t(11),
    });
  });

  it.each([
    ['refused', [toolResult(t(9), 'tu-1', true)]],
    ['followed by a new prompt', [toolResult(t(9), 'tu-1'), user(t(10))]],
    [
      'followed by another tool call',
      [toolResult(t(9), 'tu-1'), assistant(t(10), 'tool_use', toolUse('tu-2', 'Read'))],
    ],
    ['of another tool', [toolResult(t(9), 'tu-9')]],
  ])('does not read a hand-back that is %s', (_name, tail) => {
    const call = assistant(t(8), 'tool_use', toolUse('tu-1', 'SubagentHandback'));
    expect(resolveOne([child(call, ...tail)]).verdict).toBe('active');
  });

  it('does not let a main transcript hand itself back', () => {
    const run = main(
      assistant(t(8), 'tool_use', toolUse('tu-1', 'SubagentHandback')),
      toolResult(t(9), 'tu-1'),
    );
    expect(resolveOne([run], { agentId: MAIN }).verdict).toBe('active');
  });

  it("places the sidecar's finished flag at the last message", () => {
    expect(resolveOne([childRun], { finished: true, endedAt: t(30) })).toEqual({
      verdict: 'completed',
      source: 'sidecar',
      at: t(10),
    });
  });

  it.each([
    ['a prompt', user(t(12))],
    ['a tool call', assistant(t(12), 'tool_use', toolUse('tu-1', 'Bash'))],
    ['a tool result', toolResult(t(12), 'tu-1')],
  ])('takes the finished flag for stale when the last message is %s', (_name, record) => {
    const run = child(assistant(t(10), 'end_turn', text), record);
    expect(resolveOne([run], { finished: true, endedAt: t(12) })).toEqual({
      ...ACTIVE,
      at: t(12),
    });
  });

  it('reads a terminated spawn as failed and no other cause as an ending', () => {
    expect(
      resolveOne([childRun], { spawnError: { cause: 'terminated_early', at: t(12) } }),
    ).toEqual({ verdict: 'failed', source: 'parent_transcript', at: t(12) });
    for (const cause of ['user_interrupt', 'unclassified', 'concurrency_limit'] as const) {
      expect(resolveOne([childRun], { spawnError: { cause, at: t(12) } })).toEqual(ACTIVE);
    }
  });

  it('drops a witness whose record has no readable instant', () => {
    const records = [
      taskStatus(undefined, 'failed'),
      taskStatus('not a time', 'failed'),
      notification(undefined, 'failed', NOTIFIED),
    ];
    const spawnError = { cause: 'terminated_early', at: undefined } as const;
    expect(resolveOne([main(...records), childRun], { spawnError })).toEqual(ACTIVE);
  });
});

describe('resolveAgentRuns: the main agent', () => {
  it('has ended its turn when its last message is an end_turn', () => {
    const run = main(user(t(1)), assistant(t(9), 'end_turn', text), {
      type: 'system',
      timestamp: t(20),
    });
    expect(resolveOne([run], { agentId: MAIN, endedAt: t(20) })).toEqual({
      verdict: 'turn_ended',
      source: 'own_transcript',
      at: t(9),
    });
  });

  it('is active again after the next prompt', () => {
    const run = main(assistant(t(9), 'end_turn', text), user(t(10)));
    expect(resolveOne([run], { agentId: MAIN })).toEqual(ACTIVE);
  });

  it('does not take an inline sidechain message for its own', () => {
    const inline = { ...(assistant(t(9), 'end_turn', text) as object), isSidechain: true };
    const run = main(user(t(3)), inline);
    expect(resolveOne([run], { agentId: MAIN })).toEqual(ACTIVE);
  });
});

describe('resolveAgentRuns: precedence', () => {
  it('drops an ending that is older than the last message: the agent was resumed', () => {
    const old = main(taskStatus(t(9), 'completed'), notification(t(9), 'failed', NOTIFIED));
    expect(resolveOne([old, childRun])).toEqual(ACTIVE);
  });

  it('keeps an ending at the very instant of the last message', () => {
    expect(resolveOne([main(taskStatus(t(10), 'failed')), childRun]).verdict).toBe('failed');
  });

  it('lets the later of two endings win, in either file order', () => {
    const early = taskStatus(t(11), 'failed');
    const late = taskStatus(t(12), 'completed');
    expect(resolveOne([main(early, late), childRun]).verdict).toBe('completed');
    expect(resolveOne([main(late, early), childRun]).verdict).toBe('completed');
  });

  it('ranks failed over killed over completed at one instant', () => {
    const at = (...statuses: string[]): OutcomeTranscript =>
      main(...statuses.map((status) => taskStatus(t(12), status)));
    expect(resolveOne([at('completed', 'killed'), childRun]).verdict).toBe('killed');
    expect(resolveOne([at('killed', 'failed', 'completed'), childRun]).verdict).toBe('failed');
  });

  it('lets a failure the parent recorded later beat the finished flag', () => {
    for (const notice of [notification(t(12), 'failed', NOTIFIED), queued(t(12), 'failed')]) {
      expect(resolveOne([main(notice), childRun], { finished: true }).verdict).toBe('failed');
    }
  });

  it('does not take the interrupt marker after an ending for a resume', () => {
    const run = [assistant(t(10), 'tool_use', toolUse('tu-1', 'Bash')), interrupted(t(13))];
    const notice = main(queued(t(12), 'failed'));
    expect(resolveOne([notice, child(...run)]).verdict).toBe('failed');
    expect(resolveOne([notice, child(...run, user(t(14)))]).verdict).toBe('active');
    expect(resolveOne([child(...run)], { endedAt: t(13) })).toEqual({ ...ACTIVE, at: t(13) });
  });

  it('still counts an interrupt as the last message of a main agent', () => {
    const run = main(assistant(t(9), 'end_turn', text), interrupted(t(10)));
    expect(resolveOne([run], { agentId: MAIN })).toEqual(ACTIVE);
  });
});

describe('resolveAgentRuns: the instant of activity', () => {
  it('is the last record while work is in flight', () => {
    const run = child(assistant(t(10), 'tool_use', toolUse('tu-1', 'Bash')));
    expect(resolveOne([run], { endedAt: t(40) }).at).toBe(t(40));
  });

  it('is the last message once the agent is at rest', () => {
    expect(resolveOne([childRun], { endedAt: t(40) }).at).toBe(t(10));
  });

  it('falls back to the last record without a readable message', () => {
    const run = child(null, 'text', [1], assistant('not a time', 'end_turn', text), user(12));
    expect(resolveOne([run], { endedAt: t(40) }).at).toBe(t(40));
    expect(resolveOne([], { endedAt: t(40), finished: true })).toEqual({
      ...ACTIVE,
      at: t(40),
    });
  });

  it('ignores a message written out of order', () => {
    expect(resolveOne([child(assistant(t(10), 'end_turn', text), user(t(6)))])).toEqual(ACTIVE);
  });
});

it('returns one entry per subject, in subject order', () => {
  const runs = resolveAgentRuns(
    [main(user(t(1))), childRun],
    [subject({ agentId: MAIN }), subject()],
  );
  expect(runs.map((run) => run.agentId)).toEqual([MAIN, CHILD]);
});
