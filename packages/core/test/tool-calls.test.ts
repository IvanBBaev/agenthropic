/**
 * Tool calls, read from the transcripts' `tool_use` / `tool_result` blocks
 * (2026-12-23). The parser's half of the contract: names, ids and outcome
 * flags only, attributed like usage, deduplicated by `tool_use` id, matched
 * to their results across transcripts, never thrown. Every record below is
 * synthetic.
 */
import { describe, expect, it } from 'vitest';
import { getFixture, listFixtures } from '@agenthropic/test-fixtures';
import {
  MAX_TOOL_USE_ID_LENGTH,
  extractToolCalls,
  parseSession,
  type ToolCallTranscript,
} from '../src/index';

const SESSION = 'c0c0c0c0-1111-4222-8333-444444444444';
const AGENT = 'b1b1b1b1';
const PARENT = 'd2d2d2d2';

/** An assistant record carrying `blocks`. */
function assistant(
  blocks: unknown[],
  extra: Record<string, unknown> = {},
): Record<string, unknown> {
  return {
    parentUuid: 'p-1',
    type: 'assistant',
    timestamp: '2026-12-20T10:00:00.000Z',
    message: { id: 'msg-1', role: 'assistant', content: blocks },
    ...extra,
  };
}

function toolUse(id: unknown, name: unknown = 'Bash'): Record<string, unknown> {
  return { type: 'tool_use', id, name, input: { command: 'synthetic input never read' } };
}

/** A user record answering one or more calls; `toolUseResult` is the record-level detail. */
function user(blocks: unknown[], toolUseResult?: unknown): Record<string, unknown> {
  return {
    type: 'user',
    timestamp: '2026-12-20T10:00:01.000Z',
    message: { role: 'user', content: blocks },
    ...(toolUseResult === undefined ? {} : { toolUseResult }),
  };
}

function toolResult(id: unknown, isError?: unknown): Record<string, unknown> {
  return {
    type: 'tool_result',
    tool_use_id: id,
    content: 'synthetic output never read',
    ...(isError === undefined ? {} : { is_error: isError }),
  };
}

const main = (records: unknown[]): ToolCallTranscript => ({
  owner: SESSION,
  isMain: true,
  records,
});
const agent = (owner: string, records: unknown[]): ToolCallTranscript => ({
  owner,
  isMain: false,
  records,
});

const BASE = {
  agentId: null,
  name: 'Bash',
  calledAt: '2026-12-20T10:00:00.000Z',
  resultRecorded: true,
  resultAt: '2026-12-20T10:00:01.000Z',
  isError: false,
  detailRecorded: true,
  interrupted: false,
  timedOutAfterMs: null,
};

describe('extractToolCalls', () => {
  it('reads a call, its error flag and its result detail, and nothing else', () => {
    const { calls, unreadable } = extractToolCalls([
      main([
        assistant([{ type: 'text', text: 'synthetic prose' }, toolUse('toolu_1')]),
        user([toolResult('toolu_1', false)], {
          stdout: 'synthetic stdout',
          interrupted: false,
          isImage: false,
        }),
      ]),
    ]);
    expect(unreadable).toBe(0);
    expect(calls).toEqual([{ toolUseId: 'toolu_1', ...BASE }]);
    expect(JSON.stringify(calls)).not.toContain('synthetic');
  });

  it('reads an interruption and a timeout from an object toolUseResult', () => {
    const { calls } = extractToolCalls([
      main([
        assistant([toolUse('toolu_1'), toolUse('toolu_2', 'Monitor')]),
        user([toolResult('toolu_1', true)], { interrupted: true }),
        user([toolResult('toolu_2', false)], { timedOutAfterMs: 0 }),
      ]),
    ]);
    expect(calls).toEqual([
      { toolUseId: 'toolu_1', ...BASE, isError: true, interrupted: true },
      { toolUseId: 'toolu_2', ...BASE, name: 'Monitor', interrupted: null, timedOutAfterMs: 0 },
    ]);
  });

  it('treats a string, an array or a missing toolUseResult as no detail, never as false', () => {
    const { calls } = extractToolCalls([
      main([
        assistant([toolUse('toolu_s'), toolUse('toolu_a'), toolUse('toolu_n')]),
        user([toolResult('toolu_s', true)], 'Error: synthetic text'),
        user([toolResult('toolu_a', false)], [{ type: 'text', text: 'synthetic' }]),
        user([toolResult('toolu_n')]),
      ]),
    ]);
    const detail = { detailRecorded: false, interrupted: null, timedOutAfterMs: null };
    expect(calls).toEqual([
      { toolUseId: 'toolu_s', ...BASE, ...detail, isError: true },
      { toolUseId: 'toolu_a', ...BASE, ...detail },
      // `is_error` absent: unrecorded, not "no error".
      { toolUseId: 'toolu_n', ...BASE, ...detail, isError: null },
    ]);
  });

  it('gives no call the detail of a record that answers several', () => {
    const { calls } = extractToolCalls([
      main([
        assistant([toolUse('toolu_1'), toolUse('toolu_2')]),
        user([toolResult('toolu_1', false), toolResult('toolu_2', true)], { interrupted: true }),
      ]),
    ]);
    const detail = { detailRecorded: false, interrupted: null };
    expect(calls).toEqual([
      { toolUseId: 'toolu_1', ...BASE, ...detail },
      { toolUseId: 'toolu_2', ...BASE, ...detail, isError: true },
    ]);
  });

  it('records a call with no result as unanswered, with every outcome unknown', () => {
    const { calls } = extractToolCalls([main([assistant([toolUse('toolu_open')])])]);
    expect(calls).toEqual([
      {
        toolUseId: 'toolu_open',
        ...BASE,
        resultRecorded: false,
        resultAt: null,
        isError: null,
        detailRecorded: false,
        interrupted: null,
      },
    ]);
  });

  it('turns malformed outcome fields, names and instants into null, never a guess', () => {
    const { calls } = extractToolCalls([
      main([
        assistant([toolUse('toolu_1', 42), toolUse('toolu_2', '   ')], { timestamp: 'yesterday' }),
        assistant([toolUse('toolu_3')], { timestamp: 7 }),
        user([toolResult('toolu_1', 'true')], { interrupted: 'yes', timedOutAfterMs: 1.5 }),
        user([toolResult('toolu_2')], { timedOutAfterMs: -1 }),
      ]),
    ]);
    expect(calls).toEqual([
      {
        toolUseId: 'toolu_1',
        ...BASE,
        name: null,
        calledAt: null,
        isError: null,
        interrupted: null,
      },
      {
        toolUseId: 'toolu_2',
        ...BASE,
        name: null,
        calledAt: null,
        isError: null,
        interrupted: null,
      },
      {
        toolUseId: 'toolu_3',
        ...BASE,
        calledAt: null,
        resultRecorded: false,
        resultAt: null,
        isError: null,
        detailRecorded: false,
        interrupted: null,
      },
    ]);
  });

  it('canonicalizes the call instant', () => {
    const { calls } = extractToolCalls([
      main([assistant([toolUse('toolu_1')], { timestamp: '2026-12-20T12:00:00+02:00' })]),
    ]);
    expect(calls[0]?.calledAt).toBe('2026-12-20T10:00:00.000Z');
  });

  it('reads when the result was recorded, canonicalized, and null when that is unreadable', () => {
    const { calls } = extractToolCalls([
      main([
        assistant([toolUse('toolu_1'), toolUse('toolu_2')]),
        { ...user([toolResult('toolu_1')]), timestamp: '2026-12-20T12:00:09+02:00' },
        { ...user([toolResult('toolu_2')]), timestamp: 'later' },
        // A repeat of the result: the first one is when the call was answered.
        { ...user([toolResult('toolu_1')]), timestamp: '2026-12-20T11:00:00.000Z' },
      ]),
    ]);
    expect(calls.map((call) => [call.resultRecorded, call.resultAt])).toEqual([
      [true, '2026-12-20T10:00:09.000Z'],
      [true, null],
    ]);
  });

  it('counts a block with no usable id as unreadable instead of keying it', () => {
    const tooLong = 'x'.repeat(MAX_TOOL_USE_ID_LENGTH + 1);
    const { calls, unreadable } = extractToolCalls([
      main([
        assistant([
          toolUse(undefined),
          toolUse(''),
          toolUse(12),
          toolUse('has space'),
          toolUse(tooLong),
          toolUse('x'.repeat(MAX_TOOL_USE_ID_LENGTH)),
        ]),
        user([toolResult(undefined), toolResult(tooLong)]),
      ]),
    ]);
    expect(unreadable).toBe(5);
    expect(calls.map((call) => call.toolUseId)).toEqual(['x'.repeat(MAX_TOOL_USE_ID_LENGTH)]);
  });

  it('reads tool_use only from assistant records and tool_result only from user records', () => {
    const { calls } = extractToolCalls([
      main([
        // A copy of a request, carrying both block kinds: neither is a call or a result.
        {
          type: 'api-request-blob',
          message: { content: [toolUse('toolu_1'), toolResult('toolu_1')] },
        },
        assistant([toolResult('toolu_2', true)]),
        assistant([toolUse('toolu_2')]),
        user([toolUse('toolu_3')]),
        { type: 'assistant', message: { content: 'not an array' } },
        { type: 'assistant', message: 'not an object' },
        { type: 'assistant' },
        assistant(['a string block', null, [1]]),
        'a string record',
        null,
        [toolUse('toolu_4')],
      ]),
    ]);
    expect(calls).toEqual([
      {
        toolUseId: 'toolu_2',
        ...BASE,
        resultRecorded: false,
        resultAt: null,
        isError: null,
        detailRecorded: false,
        interrupted: null,
      },
    ]);
  });

  it('keeps one call per id however often a transcript repeats it, and the first result', () => {
    const { calls } = extractToolCalls([
      main([
        assistant([toolUse('toolu_1')]),
        assistant([toolUse('toolu_1', 'Renamed')]),
        user([toolResult('toolu_1', true)], { interrupted: true }),
        user([toolResult('toolu_1', false)], { interrupted: false }),
      ]),
    ]);
    expect(calls).toEqual([{ toolUseId: 'toolu_1', ...BASE, isError: true, interrupted: true }]);
  });

  it('attributes a subagent transcript call to that agent, like usage', () => {
    const { calls } = extractToolCalls([
      main([assistant([toolUse('toolu_m')])]),
      agent(AGENT, [
        assistant([toolUse('toolu_a')], { isSidechain: true }),
        user([toolResult('toolu_a')]),
      ]),
    ]);
    expect(calls.map((call) => [call.toolUseId, call.agentId, call.resultRecorded])).toEqual([
      ['toolu_m', null, false],
      ['toolu_a', AGENT, true],
    ]);
  });

  it('matches a result written on another transcript, preferring the call’s own', () => {
    const { calls } = extractToolCalls([
      main([assistant([toolUse('toolu_1')]), user([toolResult('toolu_2', false)])]),
      agent(AGENT, [
        assistant([toolUse('toolu_2')]),
        user([toolResult('toolu_1', true)]),
        user([toolResult('toolu_2', true)]),
      ]),
    ]);
    expect(calls.map((call) => [call.toolUseId, call.isError])).toEqual([
      ['toolu_1', true],
      ['toolu_2', true],
    ]);
  });

  it('keeps an id repeated on two unrelated transcripts once, the first read winning', () => {
    const { calls } = extractToolCalls([
      main([assistant([toolUse('toolu_1')])]),
      agent(AGENT, [assistant([toolUse('toolu_1')])]),
    ]);
    expect(calls.map((call) => call.agentId)).toEqual([null]);
  });

  it("skips an inline fork's copy of its resolved parent's call, whichever is read first", () => {
    const parentRecords = [assistant([toolUse('toolu_p')]), user([toolResult('toolu_p', false)])];
    const forkRecords = [...parentRecords, assistant([toolUse('toolu_f')])];
    const forkParents = new Map([[AGENT, PARENT]]);
    for (const order of [
      [agent(PARENT, parentRecords), agent(AGENT, forkRecords)],
      [agent(AGENT, forkRecords), agent(PARENT, parentRecords)],
    ]) {
      const { calls } = extractToolCalls(order, forkParents);
      expect(
        calls
          .map((call) => [call.toolUseId, call.agentId])
          .sort((a, b) => String(a[0]).localeCompare(String(b[0]))),
      ).toEqual([
        ['toolu_f', AGENT],
        ['toolu_p', PARENT],
      ]);
    }
  });

  it('keeps a fork call whose resolved parent has no transcript to copy from', () => {
    const { calls } = extractToolCalls(
      [agent(AGENT, [assistant([toolUse('toolu_f')])])],
      new Map([[AGENT, PARENT]]),
    );
    expect(calls.map((call) => call.agentId)).toEqual([AGENT]);
  });

  it("skips a fork-context-ref fork's parent-less copy of the spawning call", () => {
    const spawning = assistant([toolUse('toolu_spawn', 'Agent')]);
    const { calls } = extractToolCalls([
      agent(AGENT, [
        null,
        { type: 'fork-context-ref', parentSessionId: SESSION },
        { ...spawning, parentUuid: null },
        assistant([toolUse('toolu_own')], { parentUuid: null }),
      ]),
      main([spawning]),
    ]);
    expect(calls.map((call) => [call.toolUseId, call.agentId])).toEqual([
      ['toolu_own', AGENT],
      ['toolu_spawn', null],
    ]);
  });

  it('keeps a parented record of a fork-context-ref fork even when the id is shared', () => {
    const { calls } = extractToolCalls([
      agent(AGENT, [{ type: 'fork-context-ref' }, assistant([toolUse('toolu_1')])]),
      main([assistant([toolUse('toolu_1')])]),
    ]);
    expect(calls.map((call) => call.agentId)).toEqual([AGENT]);
  });
});

describe('parseSession - tool calls', () => {
  it('reads every shipped fixture without an unreadable block', () => {
    for (const name of listFixtures()) {
      const parsed = parseSession(getFixture(name));
      expect(parsed.toolUseBlocksUnreadable, name).toBe(0);
      expect(Array.isArray(parsed.toolCalls), name).toBe(true);
    }
  });

  it("reads the flat fixture's spawning call as the main agent's, with no result recorded", () => {
    const parsed = parseSession(getFixture('flat-tool-use'));
    expect(parsed.toolCalls).toEqual([
      {
        toolUseId: 'toolu_01SynthFlatSpawn0001',
        agentId: null,
        name: 'Agent',
        calledAt: '2026-01-15T10:00:05.000Z',
        resultRecorded: false,
        resultAt: null,
        isError: null,
        detailRecorded: false,
        interrupted: null,
        timedOutAfterMs: null,
      },
    ]);
  });
});
