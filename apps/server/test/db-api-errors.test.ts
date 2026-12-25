/**
 * Migration 34 and the `api_errors` write path (2026-12-22): the table, its
 * storage CHECKs, the idempotent upsert keyed by record uuid, the usage
 * ledger's ownership rule for a record two sessions carry, and the ingest
 * wiring end to end on the synthetic `flat-tool-use` fixture.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { PricingEntry } from '@agenthropic/core';
import { getFixture } from '@agenthropic/test-fixtures';
import { insertApiErrors, type ApiErrorRow } from '../src/db/api-errors';
import { currentSchemaVersion } from '../src/db/migrations';
import { ingestSession, loadPricing } from '../src/index';
import { createMigratedTempDb, type TempDb } from './helpers';

const BUCKETS = ['input', 'output', 'cache_read', 'cache_write_5m', 'cache_write_1h'] as const;
const SYNTHETIC_PRICING: readonly PricingEntry[] = ['synthetic-model-a'].flatMap(
  (model): PricingEntry[] =>
    BUCKETS.map((bucket) => ({ model, bucket, usdPerMtok: 1, effectiveFrom: '2020-01-01' })),
);

function row(overrides: Partial<ApiErrorRow> = {}): ApiErrorRow {
  return {
    uuid: 'err-1',
    agentId: 'sess-a',
    occurredAt: '2026-12-20T10:00:00.000Z',
    status: 529,
    connectionCode: null,
    networkDown: false,
    source: 'request_retry',
    retryAttempt: 1,
    maxRetries: 10,
    retryInMs: 1000,
    ...overrides,
  };
}

let temp: TempDb;

beforeEach(() => {
  temp = createMigratedTempDb();
});

afterEach(() => {
  temp.cleanup();
  vi.restoreAllMocks();
});

function session(id: string, startedAt: string | null): void {
  temp.db
    .prepare(
      `INSERT INTO sessions (id, project_slug, started_at, last_activity_at, status)
       VALUES (?, 'proj', ?, ?, 'working')`,
    )
    .run(id, startedAt, startedAt);
}

function stored(): Array<Record<string, unknown>> {
  return temp.db.prepare('SELECT * FROM api_errors ORDER BY uuid').all() as Array<
    Record<string, unknown>
  >;
}

describe('migration 34 (api-errors)', () => {
  it('creates the table and its two time-range indexes', () => {
    expect(currentSchemaVersion(temp.db)).toBe(39);
    const indexes = temp.db
      .prepare(
        "SELECT name FROM sqlite_master WHERE type = 'index' AND tbl_name = 'api_errors' ORDER BY name",
      )
      .pluck()
      .all();
    expect(indexes).toEqual(['idx_api_errors_occurred_at', 'idx_api_errors_session']);
  });

  it('holds every column to its storage rule', () => {
    const insert = (columns: Record<string, unknown>) =>
      temp.db
        .prepare(
          `INSERT INTO api_errors (uuid, session_id, agent_id, occurred_at, status,
             connection_code, network_down, source, retry_attempt, max_retries, retry_in_ms)
           VALUES (@uuid, 's', 'a', @occurredAt, @status, @connectionCode, @networkDown,
             @source, @retryAttempt, @maxRetries, @retryInMs)`,
        )
        .run({
          uuid: 'u',
          occurredAt: '2026-12-20T10:00:00.000Z',
          status: null,
          connectionCode: null,
          networkDown: null,
          source: null,
          retryAttempt: null,
          maxRetries: null,
          retryInMs: null,
          ...columns,
        });
    for (const bad of [
      { occurredAt: '2026-12-20T10:00:00Z' },
      { occurredAt: '2026-12-20' },
      { status: 99 },
      { status: 600 },
      { connectionCode: '' },
      { connectionCode: 'x'.repeat(121) },
      { networkDown: 2 },
      { source: '' },
      { source: 'x'.repeat(121) },
      { retryAttempt: -1 },
      { maxRetries: -1 },
      { retryInMs: -1 },
    ]) {
      expect(() => insert(bad), JSON.stringify(bad)).toThrow(/CHECK/);
    }
    insert({ status: 100, connectionCode: 'x'.repeat(120), networkDown: 1, retryInMs: 0 });
    expect(() => insert({})).toThrow(/UNIQUE|PRIMARY/);
  });
});

describe('insertApiErrors', () => {
  it('inserts, then a replay of the same rows performs no update at all', () => {
    session('sess-a', '2026-12-20T09:00:00.000Z');
    const rows = [row(), row({ uuid: 'err-2', networkDown: true, status: null })];
    expect(insertApiErrors(temp.db, 'sess-a', rows)).toEqual({
      inserted: 2,
      corrected: 0,
      crossSessionCollisions: 0,
    });
    expect(insertApiErrors(temp.db, 'sess-a', rows)).toEqual({
      inserted: 0,
      corrected: 0,
      crossSessionCollisions: 0,
    });
    expect(stored().map((r) => [r['uuid'], r['network_down'], r['status']])).toEqual([
      ['err-1', 0, 529],
      ['err-2', 1, null],
    ]);
  });

  it('stores an unrecorded flag as NULL, not as false', () => {
    insertApiErrors(temp.db, 'sess-a', [row({ networkDown: null })]);
    expect(stored()[0]?.['network_down']).toBeNull();
  });

  it('corrects a row in place when a later read of the same session differs', () => {
    insertApiErrors(temp.db, 'sess-a', [row()]);
    expect(insertApiErrors(temp.db, 'sess-a', [row({ agentId: 'agent-x' })])).toEqual({
      inserted: 0,
      corrected: 1,
      crossSessionCollisions: 0,
    });
    expect(stored()[0]?.['agent_id']).toBe('agent-x');
  });

  it('keeps a record another session copied under the session that owns it, in either order', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    session('early', '2026-12-20T08:00:00.000Z');
    session('late', '2026-12-20T09:00:00.000Z');

    // The earlier session first: the later copy is skipped.
    insertApiErrors(temp.db, 'early', [row({ agentId: 'early' })]);
    expect(insertApiErrors(temp.db, 'late', [row({ agentId: 'late' })])).toEqual({
      inserted: 0,
      corrected: 0,
      crossSessionCollisions: 1,
    });
    expect(stored()[0]?.['session_id']).toBe('early');

    // The later session first: the earlier copy takes the row over.
    temp.db.exec('DELETE FROM api_errors');
    insertApiErrors(temp.db, 'late', [row({ agentId: 'late' })]);
    expect(insertApiErrors(temp.db, 'early', [row({ agentId: 'early' })])).toEqual({
      inserted: 0,
      corrected: 1,
      crossSessionCollisions: 1,
    });
    expect(stored().map((r) => [r['session_id'], r['agent_id']])).toEqual([['early', 'early']]);

    // Counts only - no uuid, no session id in the log line.
    expect(warn).toHaveBeenCalledTimes(2);
    expect(String(warn.mock.calls[0]?.[0])).not.toMatch(/err-1|early|late/);
  });

  it('decides ownership by id when neither session has a row to read a start from', () => {
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    insertApiErrors(temp.db, 'sess-b', [row()]);
    insertApiErrors(temp.db, 'sess-a', [row()]);
    expect(stored()[0]?.['session_id']).toBe('sess-a');
  });
});

describe('ingest writes api_errors where it writes usage', () => {
  function ingest() {
    return ingestSession(getFixture('flat-tool-use'), {
      db: temp.db,
      pricing: [...loadPricing(temp.db), ...SYNTHETIC_PRICING],
      instance: 'local',
      hostId: 'test-host',
      projectSlug: 'test-slug',
      now: () => '2026-07-11T00:00:00.000Z',
    });
  }

  it('stores the two synthetic records, attributed to the main agent, and nothing on replay', () => {
    expect(ingest().ok).toBe(true);
    const rows = stored();
    expect(rows).toEqual([
      {
        uuid: 'aaaaaaaa-0000-4000-8000-0000000000e1',
        session_id: '11111111-2222-4333-8444-555555555555',
        agent_id: '11111111-2222-4333-8444-555555555555',
        occurred_at: '2026-01-15T10:00:02.000Z',
        status: 529,
        connection_code: null,
        network_down: 0,
        source: 'request_retry',
        retry_attempt: 1,
        max_retries: 10,
        retry_in_ms: 1100,
      },
      {
        uuid: 'aaaaaaaa-0000-4000-8000-0000000000e2',
        session_id: '11111111-2222-4333-8444-555555555555',
        agent_id: '11111111-2222-4333-8444-555555555555',
        occurred_at: '2026-01-15T10:00:03.000Z',
        status: null,
        connection_code: 'ECONNRESET',
        network_down: 0,
        source: 'connection_retry',
        retry_attempt: 2,
        max_retries: 10,
        retry_in_ms: 2300,
      },
    ]);
    // No message text from the record reaches the table.
    expect(JSON.stringify(rows)).not.toMatch(/Synthetic/);

    expect(ingest().ok).toBe(true);
    expect(stored()).toEqual(rows);
  });

  it('stores both words through the label rule: masked, one line, bounded', () => {
    const fixture = getFixture('flat-tool-use');
    const main = fixture.files[0]!;
    const lines = main.lines.map((line) =>
      line.includes('"connection_retry"')
        ? line
            .replace('"ECONNRESET"', JSON.stringify(`E\nRESET sk-ant-${'a'.repeat(40)}`))
            .replace('"connection_retry"', JSON.stringify('y'.repeat(300)))
        : line,
    );
    const outcome = ingestSession(
      { files: [{ ...main, lines }, ...fixture.files.slice(1)] },
      {
        db: temp.db,
        pricing: [...loadPricing(temp.db), ...SYNTHETIC_PRICING],
        instance: 'local',
        hostId: 'test-host',
      },
    );
    expect(outcome.ok).toBe(true);
    const connection = stored()[1]!;
    expect(String(connection['connection_code'])).toMatch(/^E RESET /);
    expect(String(connection['connection_code'])).not.toContain('a'.repeat(40));
    expect(String(connection['source'])).toHaveLength(120);
  });
});
