/**
 * LAT-10: when the prompt cache of a live session runs out. The lifetime comes
 * from the buckets the usage rows recorded and never from a default, so most
 * cases here are about when there is no row at all.
 */
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { Value } from '@sinclair/typebox/value';
import { SessionListResponseSchema, type SessionListDto } from '@agenthropic/shared';
import { listPromptCaches } from '../src/api/queries';
import { EARLIER_WRITE_SQL, LAST_REQUEST_CACHE_SQL } from '../src/api/read-models/prompt-cache';
import { buildServer } from '../src/server';
import { createMigratedTempDb, TEST_TOKEN, type TempDb } from './helpers';

const OPUS = 'claude-opus-5';
const at = (time: string): string => `2026-12-02T${time}.000Z`;

let temp: TempDb;

beforeEach(() => {
  temp = createMigratedTempDb();
});

afterEach(() => {
  temp.cleanup();
});

function insertSession(id: string, status: string | null): void {
  temp.db
    .prepare('INSERT INTO sessions (id, project_slug, status) VALUES (?, ?, ?)')
    .run(id, 'proj', status);
  insertAgent(id, id, 'main', status);
}

function insertAgent(id: string, sessionId: string, type: string, status: string | null): void {
  temp.db
    .prepare('INSERT INTO agents (id, session_id, type, status) VALUES (?, ?, ?, ?)')
    .run(id, sessionId, type, status);
}

let messages = 0;

/** One request; the agent is the session's main one unless named. */
function request(
  occurredAt: string | null,
  buckets: Readonly<Record<string, number>>,
  {
    sessionId = 'S',
    agentId = sessionId,
    model = OPUS,
  }: { readonly sessionId?: string; readonly agentId?: string; readonly model?: string } = {},
): void {
  messages += 1;
  const insert = temp.db.prepare(
    `INSERT INTO token_usage (session_id, agent_id, message_id, model, bucket, tokens, is_compaction_baseline, occurred_at)
     VALUES (?, ?, ?, ?, ?, ?, 0, ?)`,
  );
  for (const [bucket, tokens] of Object.entries(buckets)) {
    insert.run(sessionId, agentId, `m${String(messages)}`, model, bucket, tokens, occurredAt);
  }
}

const cachesOf = (status: 'working' | 'waiting' | 'completed' | 'error' | 'unknown' | null) =>
  listPromptCaches(temp.db, [{ id: 'S', status }]);

const FIVE_MINUTES = { lifetimeSeconds: 300, expiresAt: at('10:05:00') };
const ONE_HOUR = { lifetimeSeconds: 3600, expiresAt: at('11:00:00') };

describe('listPromptCaches', () => {
  beforeEach(() => {
    insertSession('S', 'working');
  });

  it.each([
    ['5 minutes', { cache_write_5m: 9 }, [FIVE_MINUTES]],
    ['1 hour', { cache_write_1h: 9 }, [ONE_HOUR]],
    ['both', { cache_write_1h: 9, cache_write_5m: 9 }, [FIVE_MINUTES, ONE_HOUR]],
  ])('takes %s from the last request that wrote the cache', (_name, writes, parts) => {
    // An earlier request under the other lifetime does not count.
    request(at('09:00:00'), { cache_write_5m: 1, cache_write_1h: 1 });
    request(at('10:00:00'), { input: 1, cache_read: 50, output: 7, ...writes });
    expect(cachesOf('working')).toEqual([
      { sessionId: 'S', lastRequestAt: at('10:00:00'), parts, lifetimeFrom: 'request' },
    ]);
  });

  it('decides the last request by its time, not by the order it was stored in', () => {
    request(at('10:00:00'), { cache_write_5m: 9 });
    request(at('09:00:00'), { cache_write_1h: 9 });
    request(null, { cache_write_1h: 9 });
    expect(cachesOf('working')[0]?.parts).toEqual([FIVE_MINUTES]);
  });

  it('restarts the lifetime of the latest earlier write when the last request only read', () => {
    request(at('08:00:00'), { cache_write_5m: 9 });
    request(at('09:00:00'), { cache_write_1h: 9 });
    request(at('09:30:00'), { cache_read: 9, cache_write_5m: 0, cache_write_1h: 0 });
    request(at('10:00:00'), { input: 1, cache_read: 9 });
    expect(cachesOf('waiting')).toEqual([
      {
        sessionId: 'S',
        lastRequestAt: at('10:00:00'),
        parts: [ONE_HOUR],
        lifetimeFrom: 'earlier-write',
      },
    ]);
  });

  it.each([
    ['no write is recorded', () => undefined],
    [
      'the write was made by another model',
      () => {
        request(at('09:00:00'), { cache_write_1h: 9 }, { model: 'claude-haiku-4-5' });
      },
    ],
    [
      'the write has no time, so it may not be an earlier one',
      () => {
        request(null, { cache_write_1h: 9 });
      },
    ],
    [
      'only a subagent wrote',
      () => {
        insertAgent('a1', 'S', 'subagent', 'working');
        request(at('09:00:00'), { cache_write_1h: 9 }, { agentId: 'a1' });
      },
    ],
  ])('says nothing about a read when %s', (_name, seed) => {
    seed();
    request(at('10:00:00'), { cache_read: 9 });
    expect(cachesOf('working')).toEqual([]);
  });

  it('says nothing when the last request used no cache, whatever the ones before it did', () => {
    request(at('09:59:00'), { cache_read: 9, cache_write_1h: 9 });
    request(at('10:00:00'), { input: 9, cache_read: 0, cache_write_5m: 0, output: 3 });
    expect(cachesOf('working')).toEqual([]);
  });

  it('says nothing without a request, or with a request without a readable time', () => {
    expect(cachesOf('working')).toEqual([]);
    request(null, { cache_write_5m: 9 });
    expect(cachesOf('working')).toEqual([]);
  });

  it("ignores a subagent's later request", () => {
    insertAgent('a1', 'S', 'subagent', 'working');
    request(at('10:00:00'), { cache_write_5m: 9 });
    request(at('10:30:00'), { cache_write_1h: 9 }, { agentId: 'a1' });
    expect(cachesOf('working')[0]).toMatchObject({
      lastRequestAt: at('10:00:00'),
      parts: [FIVE_MINUTES],
    });
  });

  it.each(['completed', 'error', 'unknown', null] as const)(
    'has no row for a session whose status is %s',
    (status) => {
      request(at('10:00:00'), { cache_write_5m: 9 });
      expect(cachesOf(status)).toEqual([]);
    },
  );

  it('reads only the rows of the main agent, through the agent index', () => {
    const plan = (sql: string, params: object): string[] =>
      (temp.db.prepare(`EXPLAIN QUERY PLAN ${sql}`).all(params) as { detail: string }[])
        .map((step) => step.detail)
        .filter((detail) => /^(SEARCH|SCAN)/.test(detail));
    const searches = [
      'SEARCH u USING INDEX idx_token_usage_agent_id (agent_id=?)',
      'SEARCH l USING INDEX idx_token_usage_agent_id (agent_id=?)',
    ];
    expect(plan(LAST_REQUEST_CACHE_SQL, { id: 'S' })).toEqual(searches);
    expect(plan(EARLIER_WRITE_SQL, { id: 'S', model: OPUS })).toEqual(searches);
  });
});

describe('GET /api/sessions', () => {
  it('serves the caches of the listed live sessions, expired ones included', async () => {
    insertSession('S', 'working');
    insertSession('T', 'waiting');
    insertSession('U', 'completed');
    request(at('10:00:00'), { cache_write_5m: 9 });
    request(at('10:00:00'), { cache_write_1h: 9 }, { sessionId: 'T' });
    request(at('10:00:00'), { cache_write_1h: 9 }, { sessionId: 'U' });
    const app = await buildServer({ token: TEST_TOKEN, schemaVersion: 7, db: temp.db });
    try {
      const response = await app.inject({
        method: 'GET',
        url: '/api/sessions',
        headers: { authorization: `Bearer ${TEST_TOKEN}` },
      });
      expect(response.statusCode).toBe(200);
      const list = response.json<SessionListDto>();
      expect(Value.Check(SessionListResponseSchema, list)).toBe(true);
      const caches = [...list.promptCaches].sort((a, b) => a.sessionId.localeCompare(b.sessionId));
      expect(caches.map(({ sessionId, parts }) => [sessionId, parts])).toEqual([
        ['S', [FIVE_MINUTES]],
        ['T', [ONE_HOUR]],
      ]);
    } finally {
      await app.close();
    }
  });
});
