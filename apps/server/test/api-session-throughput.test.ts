/**
 * `GET /api/sessions/:id/throughput` (2026-12-22) over a hand-checkable
 * ledger. Every expected figure below is summed by hand from the rows seeded
 * in `seedFixture`, so a reader can check the read model without running it.
 */
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { Value } from '@sinclair/typebox/value';
import { MAX_THROUGHPUT_BUCKETS, SessionThroughputSchema } from '@agenthropic/shared';
import { getSessionThroughput, type ThroughputProbe } from '../src/api/queries';
import { THROUGHPUT_CACHE_SESSIONS, bucketWidthMs } from '../src/api/read-models/throughput';
import { openDatabase, type SqliteDatabase } from '../src/db/connection';
import { buildServer } from '../src/server';
import { createMigratedTempDb, TEST_TOKEN, type TempDb } from './helpers';

const AUTH = { authorization: `Bearer ${TEST_TOKEN}` };
const MINUTE = 60_000;
const DAY = 86_400_000;

function insertSession(db: SqliteDatabase, id: string): void {
  db.prepare(
    `INSERT INTO sessions (id, project_slug, started_at, last_activity_at, status)
     VALUES (?, 'proj', '2026-12-01T10:00:00.000Z', '2026-12-01T10:02:00.000Z', 'active')`,
  ).run(id);
}

function insertAgent(
  db: SqliteDatabase,
  id: string,
  sessionId: string,
  type: string,
  subagentType: string | null,
  description: string | null,
): void {
  db.prepare(
    `INSERT INTO agents (id, session_id, type, subagent_type, description, status, first_seen_at, last_seen_at)
     VALUES (?, ?, ?, ?, ?, 'completed', '2026-12-01T10:00:00.000Z', '2026-12-01T10:02:00.000Z')`,
  ).run(id, sessionId, type, subagentType, description);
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
 * Session S: main agent `S`, subagents `a1` (explorer, "Scan repo") and `b1`
 * (general-purpose, no description).
 *
 *   10:00:10 S     input 100, cache_write_5m 200, output 50, cache_read 10000
 *   10:00:30 a1    input 300, output 20, cache_read 5000, cache_write_1h 0
 *   10:01:00 ghost output 3          (names no agent of S -> unattributed)
 *   10:01:05 b1    input 50, output 500
 *   10:01:59 null  input 7           (no agent -> unattributed)
 *   10:02:00 S     output 10
 *   10:05:00 b1    output 0          (no tokens: must not extend the series)
 *   untimed  a1    input 1000
 *   untimed  null  output 4
 */
function seedFixture(db: SqliteDatabase): void {
  insertSession(db, 'S');
  insertAgent(db, 'S', 'S', 'main', null, null);
  insertAgent(db, 'a1', 'S', 'subagent', 'explorer', 'Scan repo');
  insertAgent(db, 'b1', 'S', 'subagent', 'general-purpose', null);
  insertMessage(db, 'S', 'S', '2026-12-01T10:00:10.000Z', {
    input: 100,
    cache_write_5m: 200,
    output: 50,
    cache_read: 10000,
  });
  insertMessage(db, 'S', 'a1', '2026-12-01T10:00:30.000Z', {
    input: 300,
    output: 20,
    cache_read: 5000,
    cache_write_1h: 0,
  });
  insertMessage(db, 'S', 'ghost', '2026-12-01T10:01:00.000Z', { output: 3 });
  insertMessage(db, 'S', 'b1', '2026-12-01T10:01:05.000Z', { input: 50, output: 500 });
  insertMessage(db, 'S', null, '2026-12-01T10:01:59.000Z', { input: 7 });
  insertMessage(db, 'S', 'S', '2026-12-01T10:02:00.000Z', { output: 10 });
  insertMessage(db, 'S', 'b1', '2026-12-01T10:05:00.000Z', { output: 0 });
  insertMessage(db, 'S', 'a1', null, { input: 1000 });
  insertMessage(db, 'S', null, null, { output: 4 });
}

const tokens = (input: number, cacheWrite: number, output: number, cacheRead: number) => ({
  input,
  cacheWrite,
  output,
  cacheRead,
});

/** The read for a session the test seeded, which must exist. */
function must(db: SqliteDatabase, id: string, probe?: ThroughputProbe) {
  const throughput = getSessionThroughput(db, id, probe);
  if (throughput === undefined) throw new Error(`no throughput for ${id}`);
  return throughput;
}

function makeProbe(): { probe: ThroughputProbe; scanned: string[] } {
  const scanned: string[] = [];
  return { probe: { onSessionScanned: (id) => scanned.push(id) }, scanned };
}

describe('session throughput read model', () => {
  let temp: TempDb;

  beforeEach(() => {
    temp = createMigratedTempDb();
    seedFixture(temp.db);
  });

  afterEach(() => {
    temp.cleanup();
  });

  it('serves the hand-summed series, peaks, concurrency and untimed rows', () => {
    const throughput = getSessionThroughput(temp.db, 'S');
    expect(Value.Check(SessionThroughputSchema, throughput)).toBe(true);
    expect(throughput).toEqual({
      sessionId: 'S',
      bucketSeconds: 60,
      agents: [
        {
          agentId: 'S',
          type: 'main',
          subagentType: null,
          description: null,
          tokens: tokens(100, 200, 60, 10000),
        },
        {
          agentId: 'a1',
          type: 'subagent',
          subagentType: 'explorer',
          description: 'Scan repo',
          tokens: tokens(300, 0, 20, 5000),
        },
        {
          agentId: 'b1',
          type: 'subagent',
          subagentType: 'general-purpose',
          description: null,
          tokens: tokens(50, 0, 500, 0),
        },
        {
          agentId: null,
          type: null,
          subagentType: null,
          description: null,
          tokens: tokens(7, 0, 3, 0),
        },
      ],
      buckets: [
        {
          at: '2026-12-01T10:00:00.000Z',
          agents: 2,
          cells: [
            { agent: 0, ...tokens(100, 200, 50, 10000) },
            { agent: 1, ...tokens(300, 0, 20, 5000) },
          ],
        },
        {
          at: '2026-12-01T10:01:00.000Z',
          // b1 only: the unattributed series is not an agent.
          agents: 1,
          cells: [
            { agent: 2, ...tokens(50, 0, 500, 0) },
            { agent: 3, ...tokens(7, 0, 3, 0) },
          ],
        },
        {
          at: '2026-12-01T10:02:00.000Z',
          agents: 1,
          cells: [{ agent: 0, ...tokens(0, 0, 10, 0) }],
        },
      ],
      peakMinute: {
        // 10:00 = 100 + 200 + 300; 10:01 = 50 + 7.
        freshInput: { at: '2026-12-01T10:00:00.000Z', tokens: 600 },
        // 10:01 = 3 + 500.
        output: { at: '2026-12-01T10:01:00.000Z', tokens: 503 },
        cacheRead: { at: '2026-12-01T10:00:00.000Z', tokens: 15000 },
      },
      peakConcurrency: { at: '2026-12-01T10:00:00.000Z', agents: 2 },
      timed: tokens(457, 200, 583, 15000),
      untimed: { rows: 2, tokens: tokens(1000, 0, 4, 0) },
      partial: null,
      usageRecordsDropped: 0,
    });
  });

  it('keeps the sum invariant: the cells add up to `timed` and to each series', () => {
    const throughput = must(temp.db, 'S');
    const cells = throughput.buckets.flatMap((bucket) => bucket.cells);
    const sum = (pick: (cell: (typeof cells)[number]) => number) =>
      cells.reduce((acc, cell) => acc + pick(cell), 0);
    expect(sum((cell) => cell.input)).toBe(throughput.timed.input);
    expect(sum((cell) => cell.output)).toBe(throughput.timed.output);
    expect(sum((cell) => cell.cacheRead)).toBe(throughput.timed.cacheRead);
    expect(sum((cell) => cell.cacheWrite)).toBe(throughput.timed.cacheWrite);
    throughput.agents.forEach((agent, index) => {
      const own = cells.filter((cell) => cell.agent === index);
      expect(own.reduce((acc, cell) => acc + cell.output, 0)).toBe(agent.tokens.output);
    });
  });

  it('is undefined for a session with no sessions row', () => {
    expect(getSessionThroughput(temp.db, 'nope')).toBeUndefined();
  });

  it('serves a known session with no timed usage as empty, with the untimed rows counted', () => {
    insertSession(temp.db, 'U');
    insertMessage(temp.db, 'U', null, null, { input: 5 });
    const throughput = getSessionThroughput(temp.db, 'U');
    expect(throughput).toMatchObject({
      bucketSeconds: 60,
      buckets: [],
      agents: [],
      peakMinute: { freshInput: null, output: null, cacheRead: null },
      peakConcurrency: null,
      timed: tokens(0, 0, 0, 0),
      untimed: { rows: 1, tokens: tokens(5, 0, 0, 0) },
    });
  });

  it('reports no concurrency peak when only unattributed usage is timed', () => {
    insertSession(temp.db, 'N');
    insertMessage(temp.db, 'N', null, '2026-12-01T10:00:00.000Z', { cache_read: 9 });
    const throughput = must(temp.db, 'N');
    expect(throughput.peakConcurrency).toBeNull();
    expect(throughput.peakMinute).toEqual({
      freshInput: null,
      output: null,
      cacheRead: { at: '2026-12-01T10:00:00.000Z', tokens: 9 },
    });
    expect(throughput.buckets).toEqual([
      { at: '2026-12-01T10:00:00.000Z', agents: 0, cells: [{ agent: 0, ...tokens(0, 0, 0, 9) }] },
    ]);
  });

  it('keeps the earliest minute on a tie and takes a later, strictly higher one', () => {
    insertSession(temp.db, 'T');
    insertAgent(temp.db, 'x', 'T', 'subagent', null, null);
    insertAgent(temp.db, 'y', 'T', 'subagent', null, null);
    insertMessage(temp.db, 'T', 'x', '2026-12-01T10:00:00.000Z', { output: 5 });
    insertMessage(temp.db, 'T', 'x', '2026-12-01T10:01:00.000Z', { output: 5 });
    insertMessage(temp.db, 'T', 'x', '2026-12-01T10:02:00.000Z', { output: 1 });
    insertMessage(temp.db, 'T', 'y', '2026-12-01T10:02:00.000Z', { output: 1 });
    insertMessage(temp.db, 'T', 'x', '2026-12-01T10:03:00.000Z', { output: 1 });
    insertMessage(temp.db, 'T', 'y', '2026-12-01T10:03:00.000Z', { output: 1 });
    const throughput = must(temp.db, 'T');
    expect(throughput.peakMinute.output).toEqual({ at: '2026-12-01T10:00:00.000Z', tokens: 5 });
    expect(throughput.peakConcurrency).toEqual({ at: '2026-12-01T10:02:00.000Z', agents: 2 });
  });

  it('widens the buckets for a long session and sums several minutes into one cell', () => {
    insertSession(temp.db, 'L');
    insertAgent(temp.db, 'L', 'L', 'main', null, null);
    // 00:00 to 23:59 the next day: 2,880 minutes, so 10-minute buckets (288).
    insertMessage(temp.db, 'L', 'L', '2026-12-01T00:00:00.000Z', { output: 1 });
    insertMessage(temp.db, 'L', 'L', '2026-12-01T00:05:00.000Z', { output: 2 });
    insertMessage(temp.db, 'L', 'L', '2026-12-02T23:59:00.000Z', { output: 4 });
    const throughput = must(temp.db, 'L');
    expect(throughput.bucketSeconds).toBe(600);
    expect(throughput.buckets).toHaveLength(288);
    expect(throughput.buckets[0]).toEqual({
      at: '2026-12-01T00:00:00.000Z',
      agents: 1,
      cells: [{ agent: 0, ...tokens(0, 0, 3, 0) }],
    });
    expect(throughput.buckets[1]).toEqual({
      at: '2026-12-01T00:10:00.000Z',
      agents: 0,
      cells: [],
    });
    expect(throughput.buckets.at(-1)?.at).toBe('2026-12-02T23:50:00.000Z');
    // The peak is still a minute, not a bucket.
    expect(throughput.peakMinute.output).toEqual({ at: '2026-12-02T23:59:00.000Z', tokens: 4 });
  });

  it('serves the honesty pair of a partial read', () => {
    temp.db
      .prepare(
        `UPDATE sessions SET partial_reason = 'main-transcript-oversize', partial_skipped_bytes = 42,
           usage_records_dropped = 3 WHERE id = 'S'`,
      )
      .run();
    expect(getSessionThroughput(temp.db, 'S')).toMatchObject({
      partial: { reason: 'main-transcript-oversize', skippedBytes: 42 },
      usageRecordsDropped: 3,
    });
  });
});

describe('the bucket width rule', () => {
  it('stays at one minute up to MAX_THROUGHPUT_BUCKETS minutes, then doubles', () => {
    const first = Date.parse('2026-12-01T10:00:00.000Z');
    expect(bucketWidthMs(first, first)).toBe(MINUTE);
    expect(bucketWidthMs(first, first + (MAX_THROUGHPUT_BUCKETS - 1) * MINUTE)).toBe(MINUTE);
    expect(bucketWidthMs(first, first + MAX_THROUGHPUT_BUCKETS * MINUTE)).toBe(2 * MINUTE);
  });

  it('ends the ladder at one day and goes to whole days past it', () => {
    expect(bucketWidthMs(0, 300 * DAY)).toBe(DAY);
    // 400 days / (358 days) -> 2 days, which fits: 201 buckets.
    expect(bucketWidthMs(0, 400 * DAY)).toBe(2 * DAY);
    const span = 9000 * 365 * DAY;
    const width = bucketWidthMs(0, span);
    expect(Math.floor(span / width) + 1).toBeLessThanOrEqual(MAX_THROUGHPUT_BUCKETS);
    expect(width % DAY).toBe(0);
  });
});

describe('session throughput cache', () => {
  let temp: TempDb;

  beforeEach(() => {
    temp = createMigratedTempDb();
    seedFixture(temp.db);
  });

  afterEach(() => {
    temp.cleanup();
  });

  it('groups a session once and serves an unchanged read from cache', () => {
    const { probe, scanned } = makeProbe();
    const first = getSessionThroughput(temp.db, 'S', probe);
    const second = getSessionThroughput(temp.db, 'S', probe);
    expect(scanned).toEqual(['S']);
    expect(second).toEqual(first);
  });

  it('regroups when a usage row of the session is written', () => {
    const { probe, scanned } = makeProbe();
    getSessionThroughput(temp.db, 'S', probe);
    insertMessage(temp.db, 'S', 'b1', '2026-12-01T10:03:00.000Z', { output: 1 });
    const after = must(temp.db, 'S', probe);
    expect(scanned).toEqual(['S', 'S']);
    expect(after.buckets).toHaveLength(4);
  });

  it('reads the agent labels fresh: a description change needs no regroup', () => {
    const { probe, scanned } = makeProbe();
    getSessionThroughput(temp.db, 'S', probe);
    temp.db.prepare(`UPDATE agents SET description = 'Renamed' WHERE id = 'b1'`).run();
    const after = must(temp.db, 'S', probe);
    expect(after.agents[2]?.description).toBe('Renamed');
    expect(scanned).toEqual(['S']);
  });

  it('flushes on a delete through this handle', () => {
    const { probe, scanned } = makeProbe();
    getSessionThroughput(temp.db, 'S', probe);
    temp.db.prepare(`DELETE FROM token_usage WHERE occurred_at IS NULL`).run();
    getSessionThroughput(temp.db, 'S', probe);
    expect(scanned).toEqual(['S', 'S']);
  });

  it('keeps an untouched session cached when another connection writes', () => {
    const { probe, scanned } = makeProbe();
    insertSession(temp.db, 'T');
    getSessionThroughput(temp.db, 'S', probe);
    const other = openDatabase(temp.path);
    try {
      insertMessage(other, 'T', 'T', '2026-12-01T10:03:00.000Z', { output: 1 });
    } finally {
      other.close();
    }
    getSessionThroughput(temp.db, 'S', probe);
    expect(scanned).toEqual(['S']);
  });

  it('flushes when another connection deletes', () => {
    const { probe, scanned } = makeProbe();
    getSessionThroughput(temp.db, 'S', probe);
    const other = openDatabase(temp.path);
    try {
      other.prepare(`DELETE FROM token_usage WHERE occurred_at IS NULL`).run();
    } finally {
      other.close();
    }
    const after = must(temp.db, 'S', probe);
    expect(scanned).toEqual(['S', 'S']);
    expect(after.untimed.rows).toBe(0);
  });

  it(`keeps at most ${String(THROUGHPUT_CACHE_SESSIONS)} sessions, dropping the oldest scan`, () => {
    const { probe, scanned } = makeProbe();
    getSessionThroughput(temp.db, 'S', probe);
    for (let index = 0; index < THROUGHPUT_CACHE_SESSIONS; index += 1) {
      insertSession(temp.db, `E${String(index)}`);
    }
    // Inserting deletes nothing, so the cache is still the one S was scanned into.
    scanned.length = 0;
    for (let index = 0; index < THROUGHPUT_CACHE_SESSIONS; index += 1) {
      getSessionThroughput(temp.db, `E${String(index)}`, probe);
    }
    getSessionThroughput(temp.db, 'E7', probe);
    getSessionThroughput(temp.db, 'S', probe);
    expect(scanned).toEqual([
      ...Array.from({ length: THROUGHPUT_CACHE_SESSIONS }, (_, index) => `E${String(index)}`),
      'S',
    ]);
  });
});

describe('GET /api/sessions/:id/throughput', () => {
  let temp: TempDb;

  beforeEach(() => {
    temp = createMigratedTempDb();
    seedFixture(temp.db);
  });

  afterEach(() => {
    temp.cleanup();
  });

  it('serves the schema-valid series behind the Bearer gate', async () => {
    const app = buildServer({ token: TEST_TOKEN, schemaVersion: 0, db: temp.db });
    try {
      const anonymous = await app.inject({ method: 'GET', url: '/api/sessions/S/throughput' });
      expect(anonymous.statusCode).toBe(401);
      expect(anonymous.body).not.toContain('Scan repo');

      const response = await app.inject({
        method: 'GET',
        url: '/api/sessions/S/throughput',
        headers: AUTH,
      });
      expect(response.statusCode).toBe(200);
      const body = response.json();
      expect(Value.Check(SessionThroughputSchema, body)).toBe(true);
      expect(body).toEqual(getSessionThroughput(temp.db, 'S'));
    } finally {
      await app.close();
    }
  });

  it('answers 404 for an unknown session', async () => {
    const app = buildServer({ token: TEST_TOKEN, schemaVersion: 0, db: temp.db });
    try {
      const missing = await app.inject({
        method: 'GET',
        url: '/api/sessions/nope/throughput',
        headers: AUTH,
      });
      expect(missing.statusCode).toBe(404);
      expect(missing.json()).toEqual({ error: 'Session not found.' });
    } finally {
      await app.close();
    }
  });
});
