/**
 * Hook runs, read from the hook attachments of a transcript (2026-12-26): the
 * enumerated fields only, the script's base name in place of the command line,
 * attributed like usage, deduplicated by record `uuid`, never thrown. Every
 * record below is synthetic.
 */
import { describe, expect, it } from 'vitest';
import { extractHookRuns, hookLabel, type HookRunTranscript } from '../src/parser/hook-runs';

const RUN_1 = '0b0b0b01-0000-4000-8000-000000000001';
const RUN_2 = '0b0b0b01-0000-4000-8000-000000000002';
const KEPT = '0b0b0b01-0000-4000-8000-000000000003';
const OF_PARENT = '0b0b0b01-0000-4000-8000-000000000004';
const OF_FORK = '0b0b0b01-0000-4000-8000-000000000005';
const SESSION = 'e0e0e0e0-1111-4222-8333-444444444444';
const AGENT = 'a1a1a1a1';
const AT = '2026-12-20T10:00:00.000Z';

/** A synthetic hook attachment record; `record` overrides the envelope. */
function hook(
  attachment: Record<string, unknown>,
  record: Record<string, unknown> = {},
): Record<string, unknown> {
  return { type: 'attachment', uuid: RUN_1, timestamp: AT, attachment, ...record };
}

const SUCCESS = {
  type: 'hook_success',
  hookName: 'PreToolUse:Bash',
  hookEvent: 'PreToolUse',
  toolUseID: 'toolu_synthetic1',
  command: 'node "/opt/private-place/guard.js" --private-flag',
  content: 'private content',
  stdout: 'private output',
  stderr: 'private errors',
  exitCode: 0,
  durationMs: 41,
};

const transcript = (owner: string, records: unknown[]): HookRunTranscript => ({
  owner,
  isMain: owner === SESSION,
  records,
});
const only = (attachment: Record<string, unknown>) =>
  extractHookRuns([transcript(SESSION, [hook(attachment)])]).runs[0];

describe('extractHookRuns', () => {
  it('reads the enumerated fields of a successful run and nothing else', () => {
    const result = extractHookRuns([transcript(SESSION, [hook(SUCCESS)])]);
    expect(result).toEqual({
      runs: [
        {
          uuid: RUN_1,
          agentId: null,
          recordedAt: AT,
          event: 'PreToolUse',
          label: 'guard.js',
          toolUseId: 'toolu_synthetic1',
          isAsync: false,
          outcome: 'success',
          timedOut: null,
          exitCode: 0,
          durationMs: 41,
        },
      ],
      unreadable: 0,
    });
    expect(JSON.stringify(result)).not.toContain('private');
  });

  it('reads a failed run with its exit code', () => {
    expect(only({ ...SUCCESS, type: 'hook_non_blocking_error', exitCode: 127 })).toMatchObject({
      outcome: 'error',
      exitCode: 127,
      durationMs: 41,
    });
  });

  it('tells a timed out run from one cancelled for an unrecorded reason', () => {
    const cancelled = {
      type: 'hook_cancelled',
      hookEvent: 'PostToolUse',
      toolUseID: 'toolu_synthetic1',
    };
    const timed = { ...cancelled, command: 'python3 /x/a.py', timedOut: true, durationMs: 10_000 };
    expect(only(timed)).toMatchObject({
      outcome: 'cancelled',
      timedOut: true,
      exitCode: null,
      durationMs: 10_000,
    });
    expect(only({ ...timed, timedOut: false })?.timedOut).toBe(false);
    expect(only(cancelled)).toMatchObject({
      outcome: 'cancelled',
      label: null,
      timedOut: null,
      exitCode: null,
      durationMs: null,
    });
  });

  it('takes the outcome of an asynchronous run from its exit code', () => {
    const run = (exitCode: unknown) =>
      only({ type: 'async_hook_response', hookEvent: 'Stop', response: {}, exitCode });
    expect(run(0)).toMatchObject({
      isAsync: true,
      outcome: 'success',
      label: null,
      durationMs: null,
    });
    expect(run(7)).toMatchObject({ outcome: 'error', exitCode: 7 });
    expect(run(-1)).toMatchObject({ outcome: 'error', exitCode: -1 });
    expect(run('0')).toMatchObject({ outcome: null, exitCode: null });
  });

  it('keeps the tool call id on tool events only', () => {
    for (const hookEvent of ['PreToolUse', 'PostToolUse', 'PostToolUseFailure']) {
      expect(only({ ...SUCCESS, hookEvent })?.toolUseId).toBe('toolu_synthetic1');
    }
    expect(only({ ...SUCCESS, hookEvent: 'Stop' })?.toolUseId).toBeNull();
    for (const toolUseID of [undefined, 5, '', 'two words', 'x'.repeat(129)]) {
      expect(only({ ...SUCCESS, toolUseID })?.toolUseId).toBeNull();
    }
    expect(only({ ...SUCCESS, toolUseID: 'x'.repeat(128) })?.toolUseId).toHaveLength(128);
  });

  it('turns malformed fields into null, never a guess', () => {
    expect(
      only({ ...SUCCESS, hookEvent: ' ', exitCode: 1.5, durationMs: -1, timedOut: 'yes' }),
    ).toMatchObject({ event: null, exitCode: null, durationMs: null, timedOut: null });
    expect(only({ ...SUCCESS, durationMs: 0.5 })?.durationMs).toBeNull();
    expect(only({ ...SUCCESS, durationMs: 0 })?.durationMs).toBe(0);
  });

  it('ignores every record that is not a hook run', () => {
    expect(
      extractHookRuns([
        transcript(SESSION, [
          null,
          'text',
          [hook(SUCCESS)],
          hook(SUCCESS, { type: 'system' }),
          { type: 'attachment' },
          hook({ ...SUCCESS, type: 'hook_system_message' }),
          hook({ ...SUCCESS, type: 'hook_additional_context' }),
        ]),
      ]),
    ).toEqual({ runs: [], unreadable: 0 });
  });

  it('counts a run with no usable uuid or timestamp as unreadable', () => {
    const { runs, unreadable } = extractHookRuns([
      transcript(SESSION, [
        hook(SUCCESS, { uuid: undefined }),
        hook(SUCCESS, { uuid: ' ' }),
        hook(SUCCESS, { uuid: 'free text' }),
        hook(SUCCESS, { uuid: `${RUN_1} and more` }),
        hook(SUCCESS, { timestamp: undefined }),
        hook(SUCCESS, { timestamp: 'yesterday' }),
        hook(SUCCESS, { uuid: KEPT, timestamp: '2026-12-20T12:00:00+02:00' }),
      ]),
    ]);
    expect(unreadable).toBe(6);
    expect(runs.map((r) => [r.uuid, r.recordedAt])).toEqual([[KEPT, AT]]);
  });

  it('attributes a run to its transcript and keeps one entry per uuid', () => {
    const { runs } = extractHookRuns([
      transcript(SESSION, [hook(SUCCESS), hook(SUCCESS)]),
      transcript(AGENT, [hook(SUCCESS), hook(SUCCESS, { uuid: RUN_2 })]),
    ]);
    expect(runs.map((r) => [r.uuid, r.agentId])).toEqual([
      [RUN_1, null],
      [RUN_2, AGENT],
    ]);
  });

  it("skips an inline fork's copy of its parent's run, whichever is read first", () => {
    const parent = transcript('b0b0b0b0', [
      null,
      { type: 'user' },
      hook(SUCCESS, { uuid: undefined }),
      hook(SUCCESS, { uuid: OF_PARENT }),
    ]);
    const fork = transcript('f0f0f0f0', [
      hook(SUCCESS, { uuid: OF_PARENT }),
      hook(SUCCESS, { uuid: OF_FORK }),
    ]);
    for (const order of [
      [parent, fork],
      [fork, parent],
    ]) {
      const { runs } = extractHookRuns(order, new Map([['f0f0f0f0', 'b0b0b0b0']]));
      expect(new Map(runs.map((r) => [r.uuid, r.agentId]))).toEqual(
        new Map([
          [OF_PARENT, 'b0b0b0b0'],
          [OF_FORK, 'f0f0f0f0'],
        ]),
      );
    }
  });

  it('keeps the runs of a fork whose parent has no transcript', () => {
    const { runs } = extractHookRuns(
      [transcript('f0f0f0f0', [hook(SUCCESS)])],
      new Map([['f0f0f0f0', 'gone']]),
    );
    expect(runs.map((r) => r.agentId)).toEqual(['f0f0f0f0']);
  });
});

describe('hookLabel', () => {
  it.each([
    ['node /x/y/guard.js', 'guard.js'],
    ['python3 "${PLUGIN_ROOT}/hooks/pre.py"', 'pre.py'],
    ["bash '/with space/run it/go.sh' /x/second.py", 'go.sh'],
    ['~/hooks/wrap.sh', 'wrap.sh'],
    ['C:\\hooks\\check.PS1 -Quiet', 'check.PS1'],
    ['MODE=/a/b.js node /x/real.mjs', 'real.mjs'],
    ['cd /x && ./late.ts; true', 'late.ts'],
    ['node --require=/x/pre.js /x/main.cjs', 'main.cjs'],
    ['/opt/bin/my-hook check', 'my-hook'],
    ['curl -s https://host.example/install.sh', 'curl'],
    ['TOKEN="a b" runner send', 'runner'],
  ])('names %s as %s', (command, label) => {
    expect(hookLabel(command)).toBe(label);
  });

  it.each([
    ['KEY=abc\\ def cmd', 'cmd'],
    ['KEY="a\\"b c" cmd', 'cmd'],
    ['KEY="x y" cmd', 'cmd'],
    ['KEY="${ROOT}/x" cmd', 'cmd'],
    ['KEY="$(id -u)" OTHER=${ROOT} cmd "$PRIVATE"', 'cmd'],
    ['KEY="unterminated', null],
    ["KEY='unterminated value", null],
    ["KEY=$'a\\'b c d\\'e' cmd", null],
    ['KEY="$(echo "a b c")" cmd', null],
    ['KEY="${X:-"a b c"}" cmd', null],
    ['KEY=${X:-a b c} cmd', null],
    ['KEY=`echo a b c` cmd', null],
    ['KEY=(a b c) cmd', null],
    ['KEY=$(echo a b c) cmd', null],
    ['"KEY=/x/value.sh" cmd', 'cmd'],
    ['runner "a\\"b.sh"', 'runner'],
    ['runner "open /x/value.sh', 'runner'],
    ['export KEY=/x/value.sh', 'export'],
    ['/with\\ space/go.sh', 'go.sh'],
    ['bash "$(git rev-parse)/x/go.sh"', 'go.sh'],
  ])('takes no part of a value for a name: %s', (command, label) => {
    expect(hookLabel(command)).toBe(label);
  });

  it('never returns inline code, arguments or an expansion', () => {
    expect(hookLabel('bash -c "node /x/a.js --token private"')).toBe('bash');
    expect(hookLabel('"$PRIVATE" /x/data')).toBeNull();
    expect(hookLabel('"private words here"')).toBeNull();
    expect(hookLabel('x'.repeat(101))).toBeNull();
  });

  it('has no label for a placeholder, an empty command or a value that is not text', () => {
    for (const command of ['command hook', 'command hook 12', '', ' ', 'A=1', '"', undefined, 7]) {
      expect(hookLabel(command)).toBeNull();
    }
  });
});
