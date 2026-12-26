/**
 * Spawn facts (2026-12-26): the parameters of an `Agent` call and the worktree
 * fields of a sidecar - a closed set, attributed to the spawner, deduplicated
 * across fork copies, never thrown. Every record below is synthetic.
 */
import { describe, expect, it } from 'vitest';
import {
  extractSpawnCalls,
  readSpawnSidecar,
  type SpawnTranscript,
} from '../src/parser/spawn-facts';

const SESSION = 'e0e0e0e0-1111-4222-8333-444444444444';
const AGENT = 'a1a1a1a1';
const FORK = 'b2b2b2b2';
const AT = '2026-12-20T10:00:00.000Z';

const block = (id: unknown, input: unknown = {}, name = 'Agent') => ({
  type: 'tool_use',
  id,
  name,
  input,
});
const assistant = (content: unknown, record: Record<string, unknown> = {}) => ({
  type: 'assistant',
  timestamp: AT,
  message: { content },
  ...record,
});
const transcript = (owner: string, records: unknown[]): SpawnTranscript => ({
  owner,
  isMain: owner === SESSION,
  records,
});
const withInput = (input: unknown) =>
  extractSpawnCalls([transcript(SESSION, [assistant([block('toolu_1', input)])])]).calls[0];
const placed = (result: ReturnType<typeof extractSpawnCalls>) =>
  result.calls.map((call) => [call.toolUseId, call.agentId]);

describe('extractSpawnCalls', () => {
  it('reads the listed parameters and nothing else', () => {
    expect(
      withInput({
        prompt: 'private prompt',
        description: 'private description',
        name: 'private name',
        subagent_type: 'reviewer',
        run_in_background: true,
        model: 'sonnet',
        effort: 'high',
        isolation: 'worktree',
      }),
    ).toEqual({
      toolUseId: 'toolu_1',
      agentId: null,
      calledAt: AT,
      background: true,
      model: 'sonnet',
      effort: 'high',
      isolation: 'worktree',
      fork: false,
    });
  });

  it('reads a parameter the call did not give as not stated', () => {
    const nothing = { background: null, model: null, effort: null, isolation: null, fork: false };
    expect(withInput({})).toMatchObject(nothing);
    expect(withInput('not an object')).toMatchObject(nothing);
  });

  it.each([
    [true, true],
    [false, false],
    ['true', true],
    ['false', false],
    ['yes', null],
    [1, null],
  ])('reads run_in_background %j as %j', (given, expected) => {
    expect(withInput({ run_in_background: given })?.background).toBe(expected);
  });

  it('tells a fork by its agent type', () => {
    expect(withInput({ subagent_type: 'fork' })?.fork).toBe(true);
  });

  it('keeps a full model id and refuses text in place of a word', () => {
    const id = 'eu.vendor.model-4-5@20260101-v1:0[1m]';
    expect(withInput({ model: id })?.model).toBe(id);
    const text = 'a sentence\nin two lines';
    expect(withInput({ model: text, effort: text, isolation: text })).toMatchObject({
      model: null,
      effort: null,
      isolation: null,
    });
    expect(withInput({ model: 'm'.repeat(129), effort: 7 })).toMatchObject({
      model: null,
      effort: null,
    });
  });

  it('has no instant when the timestamp is missing or not one', () => {
    const at = (timestamp: unknown) =>
      extractSpawnCalls([transcript(SESSION, [assistant([block('toolu_1')], { timestamp })])])
        .calls[0]?.calledAt;
    expect(at(undefined)).toBeNull();
    expect(at('yesterday')).toBeNull();
  });

  it('ignores other tools, other record types and malformed records', () => {
    const result = extractSpawnCalls([
      transcript(SESSION, [
        null,
        'text',
        [],
        assistant([block('toolu_1', {}, 'Task'), block('toolu_2', {}, 'Bash')]),
        assistant([null, 'text', { type: 'text', name: 'Agent', id: 'toolu_3' }]),
        assistant('text'),
        { type: 'assistant' },
        { ...assistant([block('toolu_4')]), type: 'progress' },
      ]),
    ]);
    expect(result).toEqual({ calls: [], unreadable: 0 });
  });

  it('counts a call with no usable id', () => {
    const ids = [undefined, 7, '', 'has space', 'x'.repeat(129), 'toolu_1'];
    const result = extractSpawnCalls([
      transcript(SESSION, [assistant(ids.map((id) => block(id)))]),
    ]);
    expect(placed(result)).toEqual([['toolu_1', null]]);
    expect(result.unreadable).toBe(5);
  });

  it('attributes a call to the transcript it sits in and counts a repeat once', () => {
    const result = extractSpawnCalls([
      transcript(SESSION, [assistant([block('toolu_1')]), assistant([block('toolu_1')])]),
      transcript(AGENT, [assistant([block('toolu_2')]), assistant([block('toolu_1')])]),
    ]);
    expect(placed(result)).toEqual([
      ['toolu_1', null],
      ['toolu_2', AGENT],
    ]);
  });

  it("leaves a context-ref fork's copy of its spawning call to the parent", () => {
    const copy = assistant([block('toolu_1')], { parentUuid: null });
    const result = extractSpawnCalls([
      transcript(FORK, [
        { type: 'fork-context-ref' },
        copy,
        assistant([block('toolu_2')], { parentUuid: null }),
        assistant([block('toolu_3')], { parentUuid: 'record-1' }),
      ]),
      transcript(AGENT, [assistant([block('toolu_1')])]),
    ]);
    expect(placed(result)).toEqual([
      ['toolu_2', FORK],
      ['toolu_3', FORK],
      ['toolu_1', AGENT],
    ]);
  });

  it("leaves an inline fork's copied calls to its resolved parent", () => {
    const result = extractSpawnCalls(
      [
        transcript(FORK, [assistant([block('toolu_1')]), assistant([block('toolu_2')])]),
        transcript(AGENT, [assistant([block('toolu_1')])]),
      ],
      new Map([[FORK, AGENT]]),
    );
    expect(placed(result)).toEqual([
      ['toolu_2', FORK],
      ['toolu_1', AGENT],
    ]);
  });
});

describe('readSpawnSidecar', () => {
  const NOTHING = {
    background: null,
    worktreePath: null,
    worktreeBranch: null,
    worktreeRemoved: false,
  };

  it('reads the worktree and the request shape and nothing else', () => {
    expect(
      readSpawnSidecar({
        agentType: 'reviewer',
        description: 'private description',
        spawnDepth: 1,
        model: 'sonnet',
        requestShape: 'background',
        worktreePath: '/work/trees/agent one',
        worktreeBranch: 'worktree-agent-1',
      }),
    ).toEqual({
      background: true,
      worktreePath: '/work/trees/agent one',
      worktreeBranch: 'worktree-agent-1',
      worktreeRemoved: false,
    });
  });

  it('reads a foreground agent and a removed worktree', () => {
    expect(readSpawnSidecar({ requestShape: 'foreground', worktreeCleanlyRemoved: true })).toEqual({
      ...NOTHING,
      background: false,
      worktreeRemoved: true,
    });
  });

  it.each([[null], ['text'], [[]], [{}], [{ requestShape: 'other', worktreeCleanlyRemoved: 1 }]])(
    'reads %j as nothing recorded',
    (sidecar) => {
      expect(readSpawnSidecar(sidecar)).toEqual(NOTHING);
    },
  );

  it.each([[7], ['  '], ['two\nlines'], ['x'.repeat(1025)]])(
    'drops a path or branch that is not one bounded line (case %#)',
    (value) => {
      expect(readSpawnSidecar({ worktreePath: value, worktreeBranch: value })).toEqual(NOTHING);
    },
  );
});
