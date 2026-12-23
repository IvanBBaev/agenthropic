/**
 * API errors, read from Claude Code's `api_error` records (2026-12-22). The
 * parser's half of the contract: a tolerant field read of the enumerated
 * fields only, attributed like usage, deduplicated by record `uuid`, never
 * thrown. Every record below is synthetic.
 */
import { describe, expect, it } from 'vitest';
import { getFixture, listFixtures } from '@agenthropic/test-fixtures';
import {
  API_ERROR_SUBTYPE,
  extractApiErrors,
  parseSession,
  type ApiErrorTranscript,
  type SessionSubstrate,
} from '../src/index';

const SESSION = 'e0e0e0e0-1111-4222-8333-444444444444';
const AGENT = 'a1a1a1a1';

/** A synthetic `api_error` record; `overrides` replace or (as undefined) drop keys. */
function apiError(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  const record: Record<string, unknown> = {
    parentUuid: null,
    isSidechain: false,
    type: 'system',
    subtype: API_ERROR_SUBTYPE,
    level: 'error',
    error: {
      message: 'synthetic message text that must never be read',
      formatted: 'synthetic formatted text',
      status: 529,
      connection: null,
      isNetworkDown: false,
      rateLimits: null,
    },
    retryInMs: 1200,
    retryAttempt: 2,
    maxRetries: 10,
    source: 'request_retry',
    timestamp: '2026-12-20T10:00:00.000Z',
    uuid: 'err-1',
    sessionId: SESSION,
  };
  for (const [key, value] of Object.entries(overrides)) {
    if (value === undefined) delete record[key];
    else record[key] = value;
  }
  return record;
}

const main = (records: unknown[]): ApiErrorTranscript => ({
  owner: SESSION,
  isMain: true,
  records,
});
const agent = (owner: string, records: unknown[]): ApiErrorTranscript => ({
  owner,
  isMain: false,
  records,
});

describe('extractApiErrors', () => {
  it('reads the enumerated fields of an HTTP failure and nothing else', () => {
    const { errors, unreadable } = extractApiErrors([main([apiError()])]);
    expect(unreadable).toBe(0);
    expect(errors).toEqual([
      {
        uuid: 'err-1',
        agentId: null,
        occurredAt: '2026-12-20T10:00:00.000Z',
        status: 529,
        connectionCode: null,
        networkDown: false,
        source: 'request_retry',
        retryAttempt: 2,
        maxRetries: 10,
        retryInMs: 1200,
      },
    ]);
    expect(JSON.stringify(errors)).not.toContain('synthetic');
  });

  it('reads the connection code of a failure that got no HTTP answer', () => {
    const { errors } = extractApiErrors([
      main([
        apiError({
          error: {
            message: 'synthetic',
            connection: { code: 'ECONNRESET', isSSLError: false, message: 'synthetic' },
            isNetworkDown: true,
          },
          source: 'connection_retry',
        }),
      ]),
    ]);
    expect(errors[0]).toMatchObject({
      status: null,
      connectionCode: 'ECONNRESET',
      networkDown: true,
      source: 'connection_retry',
    });
  });

  it('attributes a subagent transcript record to that agent, like usage', () => {
    const { errors } = extractApiErrors([main([]), agent(AGENT, [apiError({ uuid: 'err-a' })])]);
    expect(errors.map((e) => [e.uuid, e.agentId])).toEqual([['err-a', AGENT]]);
  });

  it('canonicalizes the timestamp', () => {
    const { errors } = extractApiErrors([
      main([apiError({ timestamp: '2026-12-20T12:00:00+02:00' })]),
    ]);
    expect(errors[0]?.occurredAt).toBe('2026-12-20T10:00:00.000Z');
  });

  it('turns every missing or malformed enumerated field into null, never a guess', () => {
    const malformed = [
      apiError({ error: undefined, source: undefined, retryAttempt: undefined }),
      apiError({ error: 'not an object', source: '   ', maxRetries: -1, retryInMs: 1.5 }),
      apiError({
        error: { status: '529', connection: 'ECONNRESET', isNetworkDown: 'yes' },
        retryAttempt: '2',
        maxRetries: Number.MAX_SAFE_INTEGER + 2,
      }),
      apiError({ error: { status: 99, connection: { code: '' } } }),
      apiError({ error: { status: 600, connection: { code: 42 } } }),
      apiError({ error: { status: 529.5, connection: ['ECONNRESET'] } }),
    ].map((record, index) => ({ ...record, uuid: `err-${String(index)}` }));
    const { errors, unreadable } = extractApiErrors([main(malformed)]);
    expect(unreadable).toBe(0);
    for (const error of errors) {
      expect(error.status, error.uuid).toBeNull();
      expect(error.connectionCode, error.uuid).toBeNull();
      expect(error.networkDown, error.uuid).toBeNull();
    }
    expect(errors.map((e) => e.source)).toEqual([
      null,
      null,
      'request_retry',
      'request_retry',
      'request_retry',
      'request_retry',
    ]);
    expect(errors.map((e) => [e.retryAttempt, e.maxRetries, e.retryInMs])).toEqual([
      [null, 10, 1200],
      [2, null, null],
      [null, null, 1200],
      [2, 10, 1200],
      [2, 10, 1200],
      [2, 10, 1200],
    ]);
  });

  it('accepts the status range bounds and zero counters', () => {
    const { errors } = extractApiErrors([
      main([
        apiError({ uuid: 'a', error: { status: 100 }, retryAttempt: 0 }),
        apiError({ uuid: 'b', error: { status: 599 }, retryInMs: 0 }),
      ]),
    ]);
    expect(errors.map((e) => e.status)).toEqual([100, 599]);
    expect(errors[0]?.retryAttempt).toBe(0);
    expect(errors[1]?.retryInMs).toBe(0);
  });

  it('counts a record with no usable uuid or timestamp as unreadable instead of keying it', () => {
    const { errors, unreadable } = extractApiErrors([
      main([
        apiError({ uuid: undefined }),
        apiError({ uuid: '  ' }),
        apiError({ uuid: 7 }),
        apiError({ uuid: 'x', timestamp: undefined }),
        apiError({ uuid: 'y', timestamp: '2026-12-20 10:00' }),
        apiError({ uuid: 'z', timestamp: '9999-12-31T23:00:00-05:00' }),
        apiError({ uuid: 'kept' }),
      ]),
    ]);
    expect(unreadable).toBe(6);
    expect(errors.map((e) => e.uuid)).toEqual(['kept']);
  });

  it('reads only system records of the api_error subtype', () => {
    const { errors, unreadable } = extractApiErrors([
      main([
        null,
        'text',
        [apiError()],
        apiError({ type: 'assistant' }),
        apiError({ subtype: 'stop_hook_summary' }),
        { type: 'system' },
      ]),
    ]);
    expect(errors).toEqual([]);
    expect(unreadable).toBe(0);
  });

  it('keeps one entry per uuid, the first transcript read winning', () => {
    const { errors } = extractApiErrors([
      main([apiError(), apiError()]),
      agent(AGENT, [apiError(), apiError({ uuid: 'err-2' })]),
    ]);
    expect(errors.map((e) => [e.uuid, e.agentId])).toEqual([
      ['err-1', null],
      ['err-2', AGENT],
    ]);
  });

  it("skips an inline fork's copy of its resolved parent's record, whichever is read first", () => {
    const parent = agent('p1p1p1p1', [apiError({ uuid: 'err-parent' })]);
    const fork = agent('f1f1f1f1', [
      apiError({ uuid: 'err-parent' }),
      apiError({ uuid: 'err-fork' }),
    ]);
    const forkParents = new Map([['f1f1f1f1', 'p1p1p1p1']]);
    for (const order of [
      [parent, fork],
      [fork, parent],
    ]) {
      const { errors } = extractApiErrors(order, forkParents);
      expect(new Map(errors.map((e) => [e.uuid, e.agentId]))).toEqual(
        new Map([
          ['err-parent', 'p1p1p1p1'],
          ['err-fork', 'f1f1f1f1'],
        ]),
      );
    }
  });

  it('keeps a fork record whose resolved parent has no transcript to copy from', () => {
    const fork = agent('f1f1f1f1', [apiError({ uuid: 'err-fork' })]);
    const { errors } = extractApiErrors([fork], new Map([['f1f1f1f1', 'gone']]));
    expect(errors.map((e) => e.agentId)).toEqual(['f1f1f1f1']);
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

const USER = { type: 'user', sessionId: SESSION, timestamp: '2026-12-20T09:59:00.000Z' };

describe('parseSession - api errors', () => {
  it('reports none, and nothing unreadable, on every shipped fixture but the one carrying them', () => {
    for (const name of listFixtures()) {
      const parsed = parseSession(getFixture(name));
      expect(parsed.apiErrorRecordsUnreadable, name).toBe(0);
      if (name !== 'flat-tool-use') expect(parsed.apiErrors, name).toEqual([]);
    }
    expect(parseSession(getFixture('flat-tool-use')).apiErrors?.length).toBeGreaterThan(0);
  });

  it('reads the main and the subagent transcripts, attributing each record to its file', () => {
    const parsed = parseSession(
      substrate([
        { path: `${SESSION}.jsonl`, records: [USER, apiError({ uuid: 'err-main' })] },
        {
          path: `${SESSION}/subagents/agent-${AGENT}.jsonl`,
          records: [
            { ...USER, agentId: AGENT },
            apiError({ uuid: 'err-agent', agentId: AGENT, isSidechain: true }),
            apiError({ uuid: undefined }),
          ],
        },
      ]),
    );
    expect(parsed.apiErrors?.map((e) => [e.uuid, e.agentId])).toEqual([
      ['err-main', null],
      ['err-agent', AGENT],
    ]);
    expect(parsed.apiErrorRecordsUnreadable).toBe(1);
  });

  it("drops an inline fork's verbatim copy of its parent's record", () => {
    const PARENT = 'b0b0b0b0';
    const FORK = 'f0f0f0f0';
    const spawn = (owner: string | undefined, toolUseId: string) => ({
      sessionId: SESSION,
      ...(owner === undefined ? {} : { agentId: owner }),
      type: 'assistant',
      uuid: `spawn-${toolUseId}`,
      timestamp: '2026-12-20T09:59:30.000Z',
      message: {
        id: `msg-${toolUseId}`,
        model: 'synthetic-model',
        usage: { input_tokens: 1 },
        content: [{ type: 'tool_use', id: toolUseId, name: 'Agent', input: {} }],
      },
    });
    const parentRecords = [
      { ...USER, agentId: PARENT },
      apiError({ uuid: 'err-parent' }),
      spawn(PARENT, 'toolu_fork'),
    ];
    const parsed = parseSession(
      substrate([
        { path: `${SESSION}.jsonl`, records: [USER, spawn(undefined, 'toolu_parent')] },
        { path: `subagents/agent-${PARENT}.jsonl`, records: parentRecords },
        {
          path: `subagents/agent-${PARENT}.meta.json`,
          records: [{ agentType: 'general-purpose', toolUseId: 'toolu_parent' }],
        },
        {
          path: `subagents/agent-${FORK}.jsonl`,
          records: [
            ...parentRecords.slice(0, 2).map((r) => ({ ...r, agentId: FORK })),
            apiError({ uuid: 'err-fork' }),
          ],
        },
        {
          path: `subagents/agent-${FORK}.meta.json`,
          records: [{ agentType: 'fork', isFork: true, toolUseId: 'toolu_fork' }],
        },
      ]),
    );
    expect(parsed.agents.find((a) => a.id === FORK)?.parentAgentId).toBe(PARENT);
    expect(parsed.apiErrors?.map((e) => [e.uuid, e.agentId])).toEqual([
      ['err-parent', PARENT],
      ['err-fork', FORK],
    ]);
  });
});
