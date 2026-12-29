/**
 * Usage attribution, read from the assistant records that carry usage
 * (2026-12-27): bounded labels only, one entry per usage ledger row, the request
 * source joined from the `api-request` record, never thrown. Every record below
 * is synthetic.
 */
import { describe, expect, it } from 'vitest';
import { parseSession } from '../src/parser/parse-session';
import {
  extractUsageAttribution,
  type UsageAttributionTranscript,
} from '../src/parser/usage-attribution';

const SESSION = 'e0e0e0e0-1111-4222-8333-444444444444';
const AGENT = 'a1a1a1a1';
const PARENT = 'b0b0b0b0';
const FORK = 'f0f0f0f0';
const AT = '2026-12-20T10:00:00.000Z';
const USAGE = { input_tokens: 3, output_tokens: 5 };

/** A synthetic assistant record with usage; `labels` go on the envelope. */
function said(id: unknown, labels: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    type: 'assistant',
    timestamp: AT,
    message: { id, model: 'model-x', usage: USAGE, content: 'private content' },
    ...labels,
  };
}

const request = (id: unknown, querySource: unknown): Record<string, unknown> => ({
  type: 'api-request',
  id,
  querySource,
  params: { system: 'private prompt' },
});

const transcript = (owner: string, records: unknown[]): UsageAttributionTranscript => ({
  owner,
  isMain: owner === SESSION,
  records,
});

const NONE = {
  skill: null,
  plugin: null,
  mcpServer: null,
  mcpTool: null,
  agentType: null,
  requestSource: null,
  effort: null,
};

const LABELS = {
  attributionSkill: 'worklog',
  attributionPlugin: 'feature-dev',
  attributionMcpServer: 'tracker',
  attributionMcpTool: 'list_items',
  attributionAgent: 'feature-dev:code-explorer',
  effort: 'high',
};

const only = (labels: Record<string, unknown>) =>
  extractUsageAttribution([transcript(SESSION, [said('msg_1', labels)])])[0];
const owned = (
  transcripts: UsageAttributionTranscript[],
  forkParents?: ReadonlyMap<string, string>,
) =>
  extractUsageAttribution(transcripts, forkParents).map((e) => [e.messageId, e.agentId, e.skill]);

describe('extractUsageAttribution', () => {
  it('reads the labels of a message and nothing else', () => {
    const result = extractUsageAttribution([
      transcript(SESSION, [
        request('req_1', 'agent:custom:feature-dev:code-explorer'),
        said('msg_1', { ...LABELS, requestRef: 'req_1', cwd: '/private/place' }),
      ]),
    ]);
    expect(result).toEqual([
      {
        messageId: 'msg_1',
        agentId: null,
        skill: 'worklog',
        plugin: 'feature-dev',
        mcpServer: 'tracker',
        mcpTool: 'list_items',
        agentType: 'feature-dev:code-explorer',
        requestSource: 'agent:custom',
        effort: 'high',
      },
    ]);
    expect(JSON.stringify(result)).not.toContain('private');
  });

  it('gives a message with usage and no labels an entry of nulls', () => {
    expect(only({})).toEqual({ messageId: 'msg_1', agentId: null, ...NONE });
  });

  it('ignores labels on a record the usage ledger does not bill', () => {
    expect(
      extractUsageAttribution([
        transcript(SESSION, [
          null,
          'text',
          [said('msg_1', LABELS)],
          said('msg_1', { ...LABELS, type: 'user' }),
          said('msg_1', { ...LABELS, message: { id: 'msg_1' } }),
          said('msg_1', { ...LABELS, message: { id: 'msg_1', usage: [] } }),
          said('msg_1', { ...LABELS, message: null }),
          said(undefined, LABELS),
          said(7, LABELS),
        ]),
      ]),
    ).toEqual([]);
    expect(extractUsageAttribution([transcript(SESSION, []), transcript(AGENT, [null])])).toEqual(
      [],
    );
  });

  it.each([
    'worklog',
    '%-start-on-roadmap',
    'plugin:skill_name',
    'apps/web:deploy',
    '@scope/tool',
    'v1.2',
    'x'.repeat(100),
  ])('keeps the name %s', (name) => {
    expect(only({ attributionSkill: name })?.skill).toBe(name);
  });

  it.each([
    undefined,
    null,
    7,
    {},
    '',
    ' ',
    'two words',
    'line\nbreak',
    '-flag',
    '/absolute/path',
    '../up',
    'https://host.example/x',
    'a//b',
    'a:',
    '$(run)',
    'x'.repeat(101),
  ])('returns nothing for %j in any name field', (value) => {
    expect(
      only({
        attributionSkill: value,
        attributionPlugin: value,
        attributionMcpServer: value,
        attributionMcpTool: value,
        attributionAgent: value,
      }),
    ).toEqual({ messageId: 'msg_1', agentId: null, ...NONE });
  });

  it('names an MCP server, never its address or command', () => {
    const server = (value: string) => only({ attributionMcpServer: value })?.mcpServer;
    for (const name of ['tracker', 'plugin:kit:tracker', 'claude.ai Some Docs']) {
      expect(server(name)).toBe(name);
    }
    for (const value of [
      'host.example/mcp',
      'npx tracker --key abc',
      'claude.ai --key abc',
      'claude.ai https://host.example',
      'claude.ai  Docs',
      `claude.ai ${'x'.repeat(100)}`,
    ]) {
      expect(server(value)).toBeNull();
    }
  });

  it('accepts the known effort levels only', () => {
    for (const effort of ['low', 'medium', 'high', 'xhigh', 'max']) {
      expect(only({ effort })?.effort).toBe(effort);
    }
    for (const effort of [undefined, null, 3, '', 'High', 'huge']) {
      expect(only({ effort })?.effort).toBeNull();
    }
  });

  it('reads the request source from the request the record refers to', () => {
    const source = (querySource: unknown) =>
      extractUsageAttribution([
        transcript(SESSION, [
          said('msg_1', { requestRef: 'req_1' }),
          request('req_2', 'sdk'),
          request('req_1', querySource),
        ]),
      ])[0]?.requestSource;
    expect(source('sdk')).toBe('sdk');
    expect(source('agent:builtin:Explore')).toBe('agent:builtin');
    expect(source('agent:custom')).toBe('agent:custom');
    expect(source('agent:custom:kit:reviewer')).toBe('agent:custom');
    for (const value of [undefined, 4, '', 'sdk:x', 'agent:other', 'agent:customs', 'private']) {
      expect(source(value)).toBeNull();
    }
  });

  it('finds a request another transcript of the session recorded, its own first', () => {
    const source = (own: unknown[]) =>
      extractUsageAttribution([
        transcript(SESSION, [request('req_1', 'sdk')]),
        transcript(AGENT, [said('msg_1', { requestRef: 'req_1' }), ...own]),
      ])[0]?.requestSource;
    expect(source([])).toBe('sdk');
    expect(source([request('req_1', 'agent:custom')])).toBe('agent:custom');
    expect(source([request('req_1', 'not-a-source')])).toBe('sdk');
  });

  it('has no request source when the reference or the request id is unusable', () => {
    const records = [request(undefined, 'sdk'), request(5, 'sdk'), request('req_1', 'sdk')];
    for (const requestRef of [undefined, 5, 'req_gone']) {
      const [entry] = extractUsageAttribution([
        transcript(SESSION, [...records, said('msg_1', { requestRef })]),
      ]);
      expect(entry?.requestSource).toBeNull();
    }
  });

  it('keeps one entry per message: the first valid value, gaps filled by later records', () => {
    expect(
      extractUsageAttribution([
        transcript(SESSION, [
          said('msg_1', { attributionSkill: 'first', effort: 'huge' }),
          said('msg_2'),
          said('msg_2', { attributionSkill: 'later' }),
          said('msg_1', { ...LABELS, requestRef: 'req_1' }),
          said('msg_1', { attributionAgent: 'late', effort: 'low' }),
          request('req_1', 'sdk'),
        ]),
      ]),
    ).toEqual([
      {
        messageId: 'msg_1',
        agentId: null,
        skill: 'first',
        plugin: 'feature-dev',
        mcpServer: 'tracker',
        mcpTool: 'list_items',
        agentType: 'feature-dev:code-explorer',
        requestSource: 'sdk',
        effort: 'high',
      },
      { messageId: 'msg_2', agentId: null, ...NONE, skill: 'later' },
    ]);
  });

  it('attributes a message to its transcript, the first one when two unrelated hold it', () => {
    expect(
      owned([
        transcript(SESSION, [said('msg_1', { attributionSkill: 'main' })]),
        transcript(AGENT, [said('msg_1', { attributionSkill: 'copy' }), said('msg_2')]),
      ]),
    ).toEqual([
      ['msg_1', null, 'main'],
      ['msg_2', AGENT, null],
    ]);
  });

  it("skips an inline fork's copy of its parent's message, whichever is read first", () => {
    const parent = transcript(PARENT, [said('msg_p', { attributionSkill: 'parent' })]);
    const fork = transcript(FORK, [said('msg_p', { attributionSkill: 'copy' }), said('msg_f')]);
    for (const order of [
      [parent, fork],
      [fork, parent],
    ]) {
      expect(owned(order, new Map([[FORK, PARENT]])).sort()).toEqual([
        ['msg_f', FORK, null],
        ['msg_p', PARENT, 'parent'],
      ]);
    }
  });

  it('keeps the messages of an inline fork whose parent has no transcript', () => {
    expect(owned([transcript(FORK, [said('msg_1')])], new Map([[FORK, 'gone']]))).toEqual([
      ['msg_1', FORK, null],
    ]);
  });

  it('skips the copy at the head of a referencing fork, not its own first message', () => {
    const parent = transcript(PARENT, [said('msg_p', { attributionSkill: 'parent' })]);
    const fork = transcript(FORK, [
      null,
      { type: 'fork-context-ref' },
      said('msg_p', { parentUuid: null, attributionSkill: 'copy' }),
      said('msg_own', { parentUuid: null }),
      said('msg_next', { parentUuid: 'u-1' }),
    ]);
    expect(owned([fork, parent])).toEqual([
      ['msg_own', FORK, null],
      ['msg_next', FORK, null],
      ['msg_p', PARENT, 'parent'],
    ]);
  });

  it('matches the usage ledger of parseSession one to one', () => {
    const main = [
      said('msg_1', LABELS),
      said('msg_1'),
      said(undefined, LABELS),
      { ...said('msg_x'), message: { id: 'msg_x' } },
      said('msg_2'),
    ].map((record) => ({ ...record, sessionId: SESSION }));
    const agent = [said('msg_3', LABELS)].map((record) => ({ ...record, sessionId: SESSION }));
    const { usage } = parseSession({
      files: [
        { relativePath: `${SESSION}.jsonl`, lines: main.map((r) => JSON.stringify(r)) },
        {
          relativePath: `${SESSION}/subagents/agent-${AGENT}.jsonl`,
          lines: agent.map((r) => JSON.stringify(r)),
        },
      ],
    });
    const entries = extractUsageAttribution([transcript(SESSION, main), transcript(AGENT, agent)]);
    expect(usage).toHaveLength(3);
    expect(entries.map((e) => [e.messageId, e.agentId])).toEqual(
      usage.map((row) => [row.messageId, row.agentId]),
    );
  });
});
