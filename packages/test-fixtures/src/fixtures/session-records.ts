/**
 * Fixture `session-records` - the records Claude Code writes about a session
 * beside its conversation: hook runs, usage-limit refusals, a `/usage` answer,
 * context compactions, the route of the requests, the names a person gave, the
 * linked pull request, git operations, how the subagent was spawned, what each
 * message's tokens were spent on, the prompts, messages to and from agents and
 * sessions, a resume, MCP servers that were not ready and a refused call.
 *
 * Flat layout, base join path 1 (like `flat-tool-use`): one `Agent` spawn, and
 * the child transcript carries a hook run, a refusal and a compaction of its
 * own, so a reader that attributes everything to the main agent is wrong here.
 *
 * WHAT A CONSUMER MUST GET RIGHT:
 * - each record belongs to the agent whose transcript holds it;
 * - two agents refused in the same window are two refusals and ONE limit hit;
 * - an async hook run carries no command and no duration, a cancelled run
 *   carries no exit code, and none of that is a zero;
 * - the hook is known by its script's base name - the directory, the flags and
 *   the output (all marked `private` below) must reach no store;
 * - the last request route that names a credential kind decides, and the later
 *   `unrecorded` takes nothing back;
 * - the last title and name win; a pull request is its repository and number;
 * - the spawn asked for the background and ran in the foreground: two facts;
 * - a message says its skill, MCP server and tool, agent type and effort itself,
 *   and names the request that says who asked; the second main message says none
 *   of it, which is unknown and not "no skill";
 * - the child's message was spent on the main session's first prompt, and what
 *   another session sent is a prompt with another origin;
 * - the message to another session has an id both sides record, the handback is
 *   known by its call; neither makes an agent or an edge;
 * - the resumed session is this session: a source is not always another one;
 * - a failed MCP server's error text and the reason of a refusal are private.
 *
 * All content is SYNTHETIC - invented ids, hex, timestamps and prose.
 */
import { type Fixture, jsonLine } from './types.js';

export const SESSION_RECORDS_SESSION_ID = 'd2d2d2d2-1111-4222-8333-444444444444';
export const SESSION_RECORDS_AGENT_ID = 'd2d2d201';

const SPAWN_ID = 'toolu_01SynthRecordsSpawn0001';
const BASH_ID = 'toolu_01SynthRecordsBash0002';
const SEND_ID = 'toolu_01SynthRecordsSend0003';
const FETCH_ID = 'toolu_01SynthRecordsFetch0004';
const HANDBACK_ID = 'toolu_01SynthRecordsHandback0005';

const PROMPT_ID = 'd2d2d2d8-0000-4000-8000-000000000001';
const PEER_PROMPT_ID = 'd2d2d2d8-0000-4000-8000-000000000002';
const SENT_MESSAGE_ID = 'd2d2d2d9-0000-4000-8000-000000000001';
const RECEIVED_MESSAGE_ID = 'd2d2d2d9-0000-4000-8000-000000000002';

/** `n`-th record of the main (`0`) or the child (`1`) transcript, `n` seconds in. */
function record(
  transcript: 0 | 1,
  n: number,
  fields: Record<string, unknown>,
): Record<string, unknown> {
  const uuid = (index: number): string =>
    `d2d2d2d${transcript}-0000-4000-8000-${String(index).padStart(12, '0')}`;
  return {
    parentUuid: n === 1 ? null : uuid(n - 1),
    isSidechain: transcript === 1,
    sessionId: SESSION_RECORDS_SESSION_ID,
    ...(transcript === 1 ? { agentId: SESSION_RECORDS_AGENT_ID } : {}),
    version: '2.1.355',
    uuid: uuid(n),
    timestamp: `2026-01-22T09:0${transcript}:${String(n).padStart(2, '0')}.000Z`,
    ...fields,
  };
}

function turn(
  id: string,
  content: unknown[],
  labels: Record<string, unknown> = {},
): Record<string, unknown> {
  return {
    type: 'assistant',
    ...labels,
    message: {
      id,
      type: 'message',
      role: 'assistant',
      model: 'synthetic-model-a',
      content,
      usage: {
        input_tokens: 20,
        cache_creation_input_tokens: 0,
        cache_read_input_tokens: 900,
        output_tokens: 30,
      },
    },
  };
}

function hook(attachment: Record<string, unknown>): Record<string, unknown> {
  return { type: 'attachment', attachment };
}

function refusal(): Record<string, unknown> {
  return {
    type: 'assistant',
    isApiErrorMessage: true,
    message: {
      id: 'synthetic-refusal',
      type: 'message',
      role: 'assistant',
      model: '<synthetic>',
      content: [{ type: 'text', text: 'Synthetic private refusal text.' }],
    },
    quotaLimits: {
      status: 'rejected',
      resetsAt: 1769086800,
      rateLimitType: 'five_hour',
      overageStatus: 'rejected',
      overageDisabledReason: 'org_level_disabled',
      isUsingOverage: false,
    },
  };
}

function compaction(trigger: string, pre: number, post: number): Record<string, unknown> {
  return {
    type: 'system',
    subtype: 'compact_boundary',
    content: 'Synthetic private summary.',
    compactMetadata: { trigger, preTokens: pre, postTokens: post, durationMs: 42_000 },
  };
}

function route(credential: string): Record<string, unknown> {
  return {
    type: 'api-request-route',
    provider: credential === 'unrecorded' ? 'unrecorded' : 'anthropic',
    credential,
    sessionId: SESSION_RECORDS_SESSION_ID,
  };
}

/** A record that names something about the session; these carry no `uuid`. */
function named(type: string, fields: Record<string, unknown>): Record<string, unknown> {
  return { type, sessionId: SESSION_RECORDS_SESSION_ID, ...fields };
}

/** The request a message's `requestRef` names; it carries no `uuid` either. */
function request(id: string, querySource: string): Record<string, unknown> {
  return named('api-request', { id, querySource });
}

const mainLines = [
  record(0, 1, {
    type: 'user',
    cwd: '/home/synthetic/project',
    promptId: PROMPT_ID,
    origin: { kind: 'human' },
    message: { role: 'user', content: 'Synthetic user prompt: list the gadgets, then delegate.' },
  }),
  route('unrecorded'),
  route('login'),
  request('req_synth_records_0001', 'sdk'),
  record(
    0,
    2,
    turn(
      'msg_synth_records_0001',
      [{ type: 'tool_use', id: BASH_ID, name: 'Bash', input: { command: 'ls synthetic-gadgets' } }],
      {
        attributionSkill: 'gadget-kit:sort',
        attributionPlugin: 'gadget-kit',
        attributionMcpServer: 'gadget-store',
        attributionMcpTool: 'list_gadgets',
        requestRef: 'req_synth_records_0001',
        effort: 'high',
        thinkingDurationMs: 2_400,
      },
    ),
  ),
  record(
    0,
    3,
    hook({
      type: 'hook_success',
      hookName: 'PreToolUse:Bash',
      hookEvent: 'PreToolUse',
      toolUseID: BASH_ID,
      command: 'node "/opt/private-place/guard.mjs" --private-flag',
      content: 'private content',
      stdout: 'private output',
      stderr: '',
      exitCode: 0,
      durationMs: 41,
    }),
  ),
  record(0, 4, {
    type: 'user',
    message: {
      role: 'user',
      content: [
        { type: 'tool_result', tool_use_id: BASH_ID, content: 'gadget-a', is_error: false },
      ],
    },
    toolUseResult: {
      stdout: 'gadget-a',
      stderr: '',
      interrupted: false,
      gitOperation: {
        commit: { kind: 'committed', sha: 'private-sha', branch: 'feat/gadgets' },
        pr: {
          action: 'created',
          number: 7,
          url: 'https://github.com/example-org/gadgets/pull/7',
        },
      },
    },
  }),
  record(
    0,
    5,
    hook({
      type: 'async_hook_response',
      hookName: 'PostToolUse:Bash',
      hookEvent: 'PostToolUse',
      toolUseID: BASH_ID,
      processId: 'synthetic-process',
      response: {},
      stdout: 'private output',
      stderr: '',
      exitCode: 0,
    }),
  ),
  record(
    0,
    6,
    turn('msg_synth_records_0002', [
      {
        type: 'tool_use',
        id: SPAWN_ID,
        name: 'Agent',
        input: {
          prompt: 'Synthetic subagent task: sort them.',
          subagent_type: 'general-purpose',
          run_in_background: true,
          model: 'haiku',
          effort: 'high',
          isolation: 'worktree',
        },
      },
      {
        type: 'tool_use',
        id: SEND_ID,
        name: 'SendMessage',
        input: {
          to: 'gadget-buyer',
          recipient_kind: 'name',
          message: 'Synthetic private message.',
        },
      },
      {
        type: 'tool_use',
        id: FETCH_ID,
        name: 'WebFetch',
        input: { url: 'https://example.com/private-gadgets' },
      },
    ]),
  ),
  record(0, 7, refusal()),
  record(0, 8, {
    type: 'system',
    subtype: 'local_command',
    content: 'Synthetic private command output.',
    usageReport: {
      rate_limits: {
        limits: [
          {
            group: 'session',
            kind: 'session',
            percent: 100,
            resets_at: '2026-01-22T13:00:00.000Z',
            scope: null,
          },
          {
            group: 'weekly',
            kind: 'weekly_scoped',
            percent: 41.5,
            resets_at: '2026-01-26T07:00:00.000Z',
            scope: { model: { id: null, display_name: 'Synthetic Model' } },
          },
        ],
      },
    },
  }),
  record(0, 9, compaction('manual', 150_000, 18_000)),
  record(0, 10, {
    type: 'user',
    promptId: PROMPT_ID,
    message: {
      role: 'user',
      content: [{ type: 'tool_result', tool_use_id: SEND_ID, content: 'Sent.', is_error: false }],
    },
    toolUseResult: { success: true, msg_id: SENT_MESSAGE_ID },
  }),
  record(0, 11, {
    type: 'user',
    promptId: PROMPT_ID,
    message: {
      role: 'user',
      content: [
        {
          type: 'tool_result',
          tool_use_id: FETCH_ID,
          content: 'Synthetic private reason.',
          is_error: true,
        },
      ],
    },
    toolDenialKind: 'permission-rule',
    permissionDecision: { source: 'hook', reason: 'Synthetic private reason.' },
  }),
  record(0, 12, {
    type: 'attachment',
    attachment: {
      type: 'deferred_tools_delta',
      pendingMcpServers: ['gadget-index'],
      failedMcpServers: [
        {
          name: 'gadget-store',
          errorCode: 'ECONNREFUSED',
          error: 'connect ECONNREFUSED private-address',
          willRetry: true,
        },
      ],
    },
  }),
  record(0, 13, {
    type: 'user',
    promptId: PROMPT_ID,
    message: { role: 'user', content: 'Synthetic private report.' },
    origin: {
      kind: 'peer',
      name: 'general-purpose',
      handback: true,
      handbackToolUseId: HANDBACK_ID,
    },
  }),
  record(0, 14, {
    type: 'user',
    promptId: PEER_PROMPT_ID,
    message: { role: 'user', content: 'Synthetic private answer.' },
    origin: {
      kind: 'peer',
      from: 'uds:/tmp/private-place/gadget.sock',
      name: 'gadget-buyer',
      msg_id: RECEIVED_MESSAGE_ID,
    },
  }),
  named('derived-from', { sessions: [{ id: SESSION_RECORDS_SESSION_ID, via: 'resume' }] }),
  named('custom-title', { customTitle: 'Gadget sorting' }),
  named('custom-title', { customTitle: 'Gadget sorting, second try' }),
  named('agent-name', { agentName: 'gadget-sorter' }),
  named('pr-link', {
    prNumber: 7,
    prRepository: 'example-org/gadgets',
    prUrl: 'https://github.com/example-org/gadgets/pull/7',
    timestamp: '2026-01-22T09:00:10.000Z',
  }),
  route('unrecorded'),
].map(jsonLine);

const childLines = [
  record(1, 1, {
    type: 'user',
    promptId: PROMPT_ID,
    message: { role: 'user', content: 'Synthetic subagent task: sort them.' },
  }),
  request('req_synth_records_0002', 'agent:builtin:general-purpose'),
  record(
    1,
    2,
    turn(
      'msg_synth_records_child_0001',
      [
        { type: 'text', text: 'Sorting.' },
        {
          type: 'tool_use',
          id: HANDBACK_ID,
          name: 'SubagentHandback',
          input: { message: 'Synthetic private report.' },
        },
      ],
      {
        attributionAgent: 'general-purpose',
        requestRef: 'req_synth_records_0002',
        effort: 'low',
      },
    ),
  ),
  record(
    1,
    3,
    hook({
      type: 'hook_cancelled',
      hookName: 'Stop',
      hookEvent: 'Stop',
      toolUseID: 'synthetic-stop-run',
      command: '/opt/private-place/slow-check.sh',
      durationMs: 60_000,
      timedOut: true,
    }),
  ),
  record(1, 4, compaction('auto', 167_000, 21_000)),
  record(1, 5, refusal()),
  record(1, 6, {
    type: 'user',
    message: { role: 'user', content: 'Synthetic tool result.' },
    toolUseResult: { gitOperation: { push: { branch: 'agent/sort' } } },
  }),
].map(jsonLine);

const childMeta = [
  jsonLine({
    agentType: 'general-purpose',
    description: 'Synthetic subagent task: sort them.',
    toolUseId: SPAWN_ID,
    spawnDepth: 1,
    requestShape: 'foreground',
    worktreePath: '/tmp/synthetic-worktrees/sort',
    worktreeBranch: 'agent/sort',
  }),
];

export const sessionRecords: Fixture = {
  name: 'session-records',
  description:
    'Records about the session beside its conversation: hook runs (sync, async, cancelled), ' +
    'usage-limit refusals on two agents, a /usage answer, compactions on two agents and the ' +
    'request routes, the title and name a person gave, a linked pull request, git operations, ' +
    'the spawn parameters, what each message was spent on, the prompts, messages between agents ' +
    'and sessions, a resume, MCP servers that were not ready and a refused call. Flat layout, ' +
    'base join path 1. Each record belongs to the agent whose ' +
    'transcript holds it, and no command line, output or message may be stored.',
  files: [
    { relativePath: `${SESSION_RECORDS_SESSION_ID}.jsonl`, lines: mainLines },
    { relativePath: `subagents/agent-${SESSION_RECORDS_AGENT_ID}.jsonl`, lines: childLines },
    { relativePath: `subagents/agent-${SESSION_RECORDS_AGENT_ID}.meta.json`, lines: childMeta },
  ],
};
