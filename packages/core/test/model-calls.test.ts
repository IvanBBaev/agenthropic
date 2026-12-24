/**
 * `subagents/model-calls/calls.jsonl.record`: the calls Claude Code makes for
 * itself (compactions). They are billed and appear in no transcript, so the
 * parser reads them into the session's usage.
 */
import { describe, expect, it } from 'vitest';
import { modelCallsAsAssistantRecords } from '../src/parser/model-calls';
import { parseSession, type SessionSubstrate } from '../src/index';

type Rec = Record<string, unknown>;

const SESSION = 'eeeeeeee-1111-4222-8333-555555555555';
const AGENT_HEX = 'a1b2c3d4e5f60718';
const CALLS_PATH = 'subagents/model-calls/calls.jsonl.record';
const MODEL = 'claude-opus-4-8';
const USAGE = {
  input_tokens: 7,
  output_tokens: 900,
  cache_read_input_tokens: 5000,
  cache_creation_input_tokens: 40,
  cache_creation: { ephemeral_5m_input_tokens: 40, ephemeral_1h_input_tokens: 0 },
};

function base(uuid: string, parentUuid: string | null): Rec {
  return {
    uuid,
    parentUuid,
    sessionId: SESSION,
    agentId: 'model-calls',
    timestamp: '2026-07-01T10:05:00.000Z',
    gitBranch: 'main',
    version: '2.1.357',
  };
}

function sent(uuid: string, model: unknown = MODEL, parentUuid: string | null = null): Rec {
  return {
    ...base(uuid, parentUuid),
    type: 'attachment',
    attachment: { type: 'model_call', source: 'compact', sent: { model } },
  };
}

function prompt(uuid: string, parentUuid: string): Rec {
  return {
    ...base(uuid, parentUuid),
    type: 'user',
    message: { role: 'user', content: 'synthetic prompt text' },
  };
}

function came(uuid: string, parentUuid: string | null, payload: Rec): Rec {
  return {
    ...base(uuid, parentUuid),
    type: 'attachment',
    attachment: { type: 'model_call', source: 'compact', came: payload },
  };
}

function substrate(files: readonly { path: string; records: readonly unknown[] }[]) {
  return {
    files: files.map((file) => ({
      relativePath: file.path,
      lines: file.records.map((record) => JSON.stringify(record)),
    })),
  } satisfies SessionSubstrate;
}

function turn(id: string, extra: Rec = {}): Rec {
  return {
    type: 'assistant',
    sessionId: SESSION,
    timestamp: '2026-07-01T10:00:00.000Z',
    message: { id, model: MODEL, usage: { input_tokens: 1, output_tokens: 2 } },
    ...extra,
  };
}

describe('modelCallsAsAssistantRecords', () => {
  it('joins a response to its request through the prompt record, and drops the prompt text', () => {
    const calls = modelCallsAsAssistantRecords([
      sent('s1'),
      prompt('u1', 's1'),
      came('c1', 'u1', { requestId: 'req_1', usage: USAGE }),
    ]);

    expect(calls).toEqual([
      {
        type: 'assistant',
        timestamp: '2026-07-01T10:05:00.000Z',
        gitBranch: 'main',
        version: '2.1.357',
        message: { id: 'req_1', model: MODEL, usage: USAGE },
      },
    ]);
    expect(JSON.stringify(calls)).not.toContain('synthetic prompt text');
  });

  it('takes the model of the NEAREST request, not of an earlier one in the chain', () => {
    const calls = modelCallsAsAssistantRecords([
      sent('s1', 'claude-haiku-4-5'),
      came('c1', 's1', { requestId: 'req_1', usage: USAGE }),
      sent('s2', MODEL, 'c1'),
      came('c2', 's2', { requestId: 'req_2', usage: USAGE }),
    ]);

    expect(calls.map((call) => call['message'])).toEqual([
      { id: 'req_1', model: 'claude-haiku-4-5', usage: USAGE },
      { id: 'req_2', model: MODEL, usage: USAGE },
    ]);
  });

  it('yields nothing for a response without usage or for any other record', () => {
    expect(
      modelCallsAsAssistantRecords([
        null,
        'text',
        [1],
        sent('s1'),
        came('c1', 's1', { requestId: 'req_1', isAborted: true }),
        {
          ...base('x1', 's1'),
          type: 'attachment',
          attachment: { type: 'other', came: { usage: USAGE } },
        },
        { ...base('x2', 's1'), type: 'attachment' },
      ]),
    ).toEqual([]);
  });

  it.each([
    ['no request id', [sent('s1'), came('c1', 's1', { usage: USAGE })]],
    ['no parent link', [sent('s1'), came('c1', null, { requestId: 'req_1', usage: USAGE })]],
    [
      'a parent that is not in the file',
      [came('c1', 'gone', { requestId: 'req_1', usage: USAGE })],
    ],
    [
      'a request without a model',
      [sent('s1', 42), came('c1', 's1', { requestId: 'r', usage: USAGE })],
    ],
    [
      'a prompt that leads to no request',
      [
        { ...prompt('u1', 's1'), parentUuid: null },
        came('c1', 'u1', { requestId: 'r', usage: USAGE }),
      ],
    ],
    [
      'parent links that form a loop',
      [prompt('u1', 'u2'), prompt('u2', 'u1'), came('c1', 'u1', { requestId: 'r', usage: USAGE })],
    ],
  ])('returns a call without an id when it has %s', (_name, records) => {
    expect(modelCallsAsAssistantRecords(records).map((call) => call['message'])).toEqual([
      { usage: USAGE },
    ]);
  });
});

describe('parseSession with a model-calls file', () => {
  const calls = [
    sent('s1'),
    prompt('u1', 's1'),
    came('c1', 'u1', { requestId: 'req_1', usage: USAGE }),
  ];

  it('adds the call to the main agent usage and changes nothing else', () => {
    const main = { path: `${SESSION}.jsonl`, records: [turn('msg_1')] };
    const without = parseSession(substrate([main]));
    const parsed = parseSession(substrate([main, { path: CALLS_PATH, records: calls }]));

    expect(parsed.usage.map((row) => [row.messageId, row.agentId, row.model])).toEqual([
      ['msg_1', null, MODEL],
      ['req_1', null, MODEL],
    ]);
    expect(parsed.usage[1]).toMatchObject({
      usage: { input: 7, output: 900, cacheRead: 5000, cacheWrite5m: 40, cacheWrite1h: 0 },
      timestamp: '2026-07-01T10:05:00.000Z',
      gitBranch: 'main',
    });
    expect(parsed.usageRecordsDropped).toBe(0);
    expect(parsed.agents).toEqual(without.agents);
    expect(parsed.toolCalls).toEqual(without.toolCalls);
    expect(parsed.apiErrors).toEqual(without.apiErrors);
  });

  it('still counts the call when only a subagent transcript survived', () => {
    const parsed = parseSession(
      substrate([
        {
          path: `subagents/agent-${AGENT_HEX}.jsonl`,
          records: [turn('msg_2', { agentId: AGENT_HEX, isSidechain: true })],
        },
        { path: CALLS_PATH, records: calls },
      ]),
    );

    expect(parsed.agents.map((agent) => agent.id)).toEqual([AGENT_HEX]);
    expect(parsed.usage.map((row) => [row.messageId, row.agentId])).toEqual([
      ['msg_2', AGENT_HEX],
      ['req_1', null],
    ]);
  });

  it('counts a call it cannot price as dropped, and reports its unknown usage keys', () => {
    const parsed = parseSession(
      substrate([
        { path: `${SESSION}.jsonl`, records: [turn('msg_1')] },
        {
          path: CALLS_PATH,
          records: [came('c1', 'gone', { requestId: 'req_1', usage: { ...USAGE, new_tokens: 3 } })],
        },
      ]),
    );

    expect(parsed.usage.map((row) => row.messageId)).toEqual(['msg_1']);
    expect(parsed.usageRecordsDropped).toBe(1);
    expect(JSON.stringify(parsed.formatCensus)).toContain('new_tokens');
  });
});
