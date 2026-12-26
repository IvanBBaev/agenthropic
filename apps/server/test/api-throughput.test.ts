/**
 * `GET /api/throughput` (LIM-1) over a hand-checkable ledger. Every expected
 * figure is summed by hand from the rows seeded in `seedFixture`, so a reader
 * can check the read model without running it.
 */
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { Value } from '@sinclair/typebox/value';
import { MAX_THROUGHPUT_BUCKETS, ThroughputSchema, type ThroughputDto } from '@agenthropic/shared';
import { getThroughput } from '../src/api/queries';
import { WINDOW_SQL } from '../src/api/read-models/all-throughput';
import { openDatabase, type SqliteDatabase } from '../src/db/connection';
import { MAX_THROUGHPUT_WINDOW_HOURS } from '../src/limits';
import { buildServer, type BuildServerOptions } from '../src/server';
import { createMigratedTempDb, TEST_TOKEN, type TempDb } from './helpers';

const AUTH = { authorization: `Bearer ${TEST_TOKEN}` };
/** Mid-minute on purpose: the window must end with this whole minute. */
const UNTIL = '2026-12-01T10:59:20.000Z';

function insertSession(db: SqliteDatabase, id: string): void {
  db.prepare(
    `INSERT INTO sessions (id, project_slug, started_at, last_activity_at, status)
     VALUES (?, 'proj', '2026-12-01T10:00:00.000Z', '2026-12-01T10:02:00.000Z', 'active')`,
  ).run(id);
  insertAgent(db, id, id, 'main');
}

function insertAgent(db: SqliteDatabase, id: string, sessionId: string, type: string): void {
  db.prepare(
    `INSERT INTO agents (id, session_id, type, status, first_seen_at, last_seen_at)
     VALUES (?, ?, ?, 'completed', '2026-12-01T10:00:00.000Z', '2026-12-01T10:02:00.000Z')`,
  ).run(id, sessionId, type);
}

let messageSeq = 0;

/** One message's rows: one per named bucket, zero-token buckets included. */
function insertMessage(
  db: SqliteDatabase,
  sessionId: string,
  agentId: string | null,
  occurredAt: string | null,
  buckets: Readonly<Record<string, number>>,
): void {
  messageSeq += 1;
  const insert = db.prepare(
    `INSERT INTO token_usage (session_id, agent_id, message_id, model, bucket, tokens, is_compaction_baseline, occurred_at)
     VALUES (?, ?, ?, 'synthetic-model-a', ?, ?, 0, ?)`,
  );
  for (const [bucket, tokens] of Object.entries(buckets)) {
    insert.run(sessionId, agentId, `msg-${String(messageSeq)}`, bucket, tokens, occurredAt);
  }
}

/**
 * Sessions S (main `S`, subagent `a1`) and T (main `T`):
 *
 *   09:59:59 S     output 9999   (one second before a one-hour window)
 *   10:00:00 S     input 100, cache_write_5m 200, output 50, cache_read 10000
 *   10:00:20 S     cache_write_1h 40, output 1       (second request, same minute)
 *   10:00:30 a1    input 300, output 20, cache_read 5000
 *   10:00:59 T     output 7
 *   10:03:00 T     input 5, output 500
 *   10:03:10 a1    named by a row of T -> unattributed, output 2
 *   10:04:00 null  input 6       (no agent -> unattributed)
 *   10:30:00 S     output 0      (no tokens: neither a request nor activity)
 *   10:59:59 T     output 3      (last second of the window)
 *   11:00:00 T     output 8888   (first instant after it)
 */
function seedFixture(db: SqliteDatabase): void {
  insertSession(db, 'S');
  insertSession(db, 'T');
  insertAgent(db, 'a1', 'S', 'subagent');
  insertMessage(db, 'S', 'S', '2026-12-01T09:59:59.000Z', { output: 9999 });
  insertMessage(db, 'S', 'S', '2026-12-01T10:00:00.000Z', {
    input: 100,
    cache_write_5m: 200,
    output: 50,
    cache_read: 10000,
  });
  insertMessage(db, 'S', 'S', '2026-12-01T10:00:20.000Z', { cache_write_1h: 40, output: 1 });
  insertMessage(db, 'S', 'a1', '2026-12-01T10:00:30.000Z', {
    input: 300,
    output: 20,
    cache_read: 5000,
  });
  insertMessage(db, 'T', 'T', '2026-12-01T10:00:59.000Z', { output: 7 });
  insertMessage(db, 'T', 'T', '2026-12-01T10:03:00.000Z', { input: 5, output: 500 });
  insertMessage(db, 'T', 'a1', '2026-12-01T10:03:10.000Z', { output: 2 });
  insertMessage(db, 'S', null, '2026-12-01T10:04:00.000Z', { input: 6 });
  insertMessage(db, 'S', 'S', '2026-12-01T10:30:00.000Z', { input: 0, output: 0 });
  insertMessage(db, 'T', 'T', '2026-12-01T10:59:59.000Z', { output: 3 });
  insertMessage(db, 'T', 'T', '2026-12-01T11:00:00.000Z', { output: 8888 });
}

const tokens = (input: number, cacheWrite: number, output: number, cacheRead: number) => ({
  input,
  cacheWrite,
  output,
  cacheRead,
});

const minute = (
  freshInput: number,
  output: number,
  cacheRead: number,
  requests: number,
  agents: number,
) => ({ freshInput, output, cacheRead, requests, agents });

let temp: TempDb;
let db: SqliteDatabase;

beforeEach(() => {
  temp = createMigratedTempDb();
  db = openDatabase(temp.path);
});

afterEach(() => {
  db.close();
  temp.cleanup();
});

describe('getThroughput', () => {
  it('sums one hour minute by minute over every session, edges included', () => {
    seedFixture(db);
    const read = getThroughput(db, Date.parse(UNTIL), 1);
    expect(read.from).toBe('2026-12-01T10:00:00.000Z');
    expect(read.until).toBe('2026-12-01T11:00:00.000Z');
    expect(read.bucketSeconds).toBe(60);
    expect(read.buckets).toHaveLength(60);
    expect(read.buckets[0]).toEqual({
      at: '2026-12-01T10:00:00.000Z',
      tokens: tokens(400, 240, 78, 15000),
      requests: 4,
      busiest: minute(640, 78, 15000, 4, 3),
    });
    // T's own request, and one that names an agent of another session: a
    // request like any other, but no agent.
    expect(read.buckets[3]?.busiest).toEqual(minute(5, 502, 0, 2, 1));
    expect(read.buckets[4]?.busiest).toEqual(minute(6, 0, 0, 1, 0));
    expect(read.buckets[30]).toEqual({
      at: '2026-12-01T10:30:00.000Z',
      tokens: tokens(0, 0, 0, 0),
      requests: 0,
      busiest: minute(0, 0, 0, 0, 0),
    });
    expect(read.buckets[59]?.busiest).toEqual(minute(0, 3, 0, 1, 1));
    expect(read.tokens).toEqual(tokens(411, 240, 583, 15000));
    expect(read.requests).toBe(8);
    expect(read.peakMinute).toEqual({
      freshInput: { at: '2026-12-01T10:00:00.000Z', tokens: 640 },
      output: { at: '2026-12-01T10:03:00.000Z', tokens: 502 },
      cacheRead: { at: '2026-12-01T10:00:00.000Z', tokens: 15000 },
      requests: { at: '2026-12-01T10:00:00.000Z', requests: 4 },
      agents: { at: '2026-12-01T10:00:00.000Z', agents: 3 },
    });
  });

  it('keeps the busiest minute of a wider bucket apart from its sum', () => {
    seedFixture(db);
    const read = getThroughput(db, Date.parse(UNTIL), 24);
    expect(read.from).toBe('2026-11-30T11:00:00.000Z');
    expect(read.bucketSeconds).toBe(300);
    expect(read.buckets).toHaveLength(288);
    const bucket = read.buckets.find((entry) => entry.at === '2026-12-01T10:00:00.000Z');
    expect(bucket).toEqual({
      at: '2026-12-01T10:00:00.000Z',
      tokens: tokens(411, 240, 580, 15000),
      requests: 7,
      // Fresh input and output peak in different minutes of this bucket.
      busiest: minute(640, 502, 15000, 4, 3),
    });
  });

  it('starts the first bucket before the window when the width does not divide it', () => {
    const read = getThroughput(db, Date.parse('2026-12-01T10:02:00.000Z'), 24);
    expect(read.from).toBe('2026-11-30T10:03:00.000Z');
    expect(read.buckets[0]?.at).toBe('2026-11-30T10:00:00.000Z');
    expect(read.buckets.at(-1)?.at).toBe('2026-12-01T10:00:00.000Z');
  });

  it('answers an empty window with idle buckets and no peak', () => {
    const read = getThroughput(db, Date.parse(UNTIL), 1);
    expect(read.requests).toBe(0);
    expect(read.untimedUsage).toBe(false);
    expect(read.peakMinute).toEqual({
      freshInput: null,
      output: null,
      cacheRead: null,
      requests: null,
      agents: null,
    });
  });

  it('says that usage without a timestamp exists and puts it in no figure', () => {
    insertSession(db, 'S');
    insertMessage(db, 'S', 'S', null, { output: 4 });
    const read = getThroughput(db, Date.parse(UNTIL), 1);
    expect(read.untimedUsage).toBe(true);
    expect(read.tokens).toEqual(tokens(0, 0, 0, 0));
    expect(read.requests).toBe(0);
  });

  it('stays under the bucket cap for the longest window', () => {
    const read = getThroughput(db, Date.parse(UNTIL), MAX_THROUGHPUT_WINDOW_HOURS);
    expect(read.buckets.length).toBeLessThanOrEqual(MAX_THROUGHPUT_BUCKETS);
  });

  it('reads the window through the time index, never the whole ledger', () => {
    const plan = db
      .prepare(`EXPLAIN QUERY PLAN ${WINDOW_SQL}`)
      .all('2026-12-01T10:00:00.000Z', '2026-12-01T11:00:00.000Z') as { detail: string }[];
    const details = plan.map((step) => step.detail);
    expect(details).toContainEqual(
      expect.stringMatching(
        /^SEARCH u USING INDEX idx_token_usage_occurred_at_id \(occurred_at>\? AND occurred_at<\?\)/,
      ),
    );
    expect(details.filter((detail) => detail.startsWith('SCAN'))).toEqual([]);
  });
});

describe('GET /api/throughput', () => {
  async function get(
    url: string,
    options: Pick<BuildServerOptions, 'ingestExclusions'> = {},
    headers = AUTH,
  ) {
    const app = buildServer({ token: TEST_TOKEN, schemaVersion: 7, db, ...options });
    try {
      return await app.inject({ method: 'GET', url, headers });
    } finally {
      await app.close();
    }
  }

  it('serves the schema and normalizes the offset of `until`', async () => {
    seedFixture(db);
    const response = await get(
      `/api/throughput?hours=1&until=${encodeURIComponent('2026-12-01T12:59:20+02:00')}`,
    );
    expect(response.statusCode).toBe(200);
    const body = response.json<ThroughputDto>();
    expect(Value.Check(ThroughputSchema, body)).toBe(true);
    expect(body.until).toBe('2026-12-01T11:00:00.000Z');
    expect(body.requests).toBe(8);
    expect(body).not.toHaveProperty('coverage');
  });

  it('defaults to the 24 hours up to now', async () => {
    const before = Date.now();
    const body = (await get('/api/throughput')).json<ThroughputDto>();
    expect(Date.parse(body.until)).toBeGreaterThan(before);
    expect(Date.parse(body.until) - Date.parse(body.from)).toBe(24 * 3_600_000);
  });

  it('attaches the ingest coverage when the server knows it', async () => {
    const body = (
      await get('/api/throughput', {
        ingestExclusions: () => ({ failing: 5, quarantined: 3, stale: 2 }),
      })
    ).json<ThroughputDto>();
    expect(body.coverage).toEqual({
      sessionsExcluded: 5,
      sessionsQuarantined: 3,
      sessionsStale: 2,
    });
  });

  it.each([
    'hours=0',
    'hours=169',
    'hours=1.5',
    'hours=all',
    'until=yesterday',
    'until=2026-12-01T10:00:00',
    'until=2026-02-30',
  ])('refuses ?%s with 400', async (query) => {
    const response = await get(`/api/throughput?${query}`);
    expect(response.statusCode).toBe(400);
  });

  it('answers 401 without a token', async () => {
    const response = await get('/api/throughput', {}, { authorization: '' });
    expect(response.statusCode).toBe(401);
  });
});
