/**
 * Migration 35 and the `tool_calls` write path (2026-12-23): the table, its
 * storage CHECKs, the idempotent upsert keyed by call id, an outcome that
 * arrives on a later pass, the usage ledger's ownership rule for a call two
 * sessions carry, and the ingest wiring end to end on synthetic fixtures.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { PricingEntry } from '@agenthropic/core';
import { getFixture } from '@agenthropic/test-fixtures';
import { currentSchemaVersion } from '../src/db/migrations';
import { insertToolCalls, type ToolCallRow } from '../src/db/tool-calls';
import { ingestSession, loadPricing } from '../src/index';
import { createMigratedTempDb, type TempDb } from './helpers';

const BUCKETS = ['input', 'output', 'cache_read', 'cache_write_5m', 'cache_write_1h'] as const;
const SYNTHETIC_PRICING: readonly PricingEntry[] = [
  'synthetic-model-a',
  'synthetic-model-b',
].flatMap((model): PricingEntry[] =>
  BUCKETS.map((bucket) => ({ model, bucket, usdPerMtok: 1, effectiveFrom: '2020-01-01' })),
);

function row(overrides: Partial<ToolCallRow> = {}): ToolCallRow {
  return {
    toolUseId: 'toolu_1',
    agentId: 'sess-a',
    toolName: 'Bash',
    calledAt: '2026-12-20T10:00:00.000Z',
    resultRecorded: true,
    isError: false,
    detailRecorded: true,
    interrupted: false,
    timedOutAfterMs: null,
    resultAt: null,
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
  return temp.db.prepare('SELECT * FROM tool_calls ORDER BY tool_use_id').all() as Array<
    Record<string, unknown>
  >;
}

describe('migration 35 (tool-calls)', () => {
  it('creates the table and its per-session index', () => {
    expect(currentSchemaVersion(temp.db)).toBe(43);
    const indexes = temp.db
      .prepare(
        "SELECT name FROM sqlite_master WHERE type = 'index' AND tbl_name = 'tool_calls' ORDER BY name",
      )
      .pluck()
      .all();
    expect(indexes).toEqual(['idx_tool_calls_session']);
  });

  it('holds every column to its storage rule', () => {
    const insert = (columns: Record<string, unknown>) =>
      temp.db
        .prepare(
          `INSERT INTO tool_calls (tool_use_id, session_id, agent_id, tool_name, called_at,
             result_recorded, is_error, detail_recorded, interrupted, timed_out_after_ms)
           VALUES (@id, 's', 'a', @name, @at, @result, @error, @detail, @interrupted, @timeout)`,
        )
        .run({
          id: 'toolu_x',
          name: 'mcp__server-1__do.thing:v2',
          at: '2026-12-20T10:00:00.000Z',
          result: 1,
          error: 0,
          detail: 1,
          interrupted: 0,
          timeout: 0,
          ...columns,
        });
    expect(() => insert({})).not.toThrow();
    temp.db.exec('DELETE FROM tool_calls');
    expect(() =>
      insert({ name: null, at: null, error: null, interrupted: null, timeout: null }),
    ).not.toThrow();
    temp.db.exec('DELETE FROM tool_calls');
    expect(() =>
      insert({ result: 0, error: null, detail: 0, interrupted: null, timeout: null }),
    ).not.toThrow();
    temp.db.exec('DELETE FROM tool_calls');

    for (const bad of [
      { id: '' },
      { id: 'x'.repeat(129) },
      { name: '' },
      { name: 'x'.repeat(129) },
      { name: 'has space' },
      { name: 'semi;colon' },
      { name: 'new\nline' },
      { at: '2026-12-20 10:00:00' },
      { result: 2 },
      { result: null },
      { error: 2 },
      { detail: 2 },
      { interrupted: -1 },
      { timeout: -1 },
      // No result recorded: no outcome may be claimed.
      { result: 0, error: 0, detail: 0, interrupted: null, timeout: null },
      { result: 0, error: null, detail: 1, interrupted: null, timeout: null },
      // No detail recorded: neither detail flag may be claimed.
      { detail: 0, interrupted: 0, timeout: null },
      { detail: 0, interrupted: null, timeout: 5 },
    ]) {
      expect(() => insert(bad), JSON.stringify(bad)).toThrow(/CHECK|NOT NULL/);
    }
  });
});

describe('insertToolCalls', () => {
  it('inserts once and writes nothing on an identical replay', () => {
    session('sess-a', '2026-12-20T09:00:00.000Z');
    const rows = [
      row(),
      row({
        toolUseId: 'toolu_2',
        toolName: null,
        calledAt: null,
        resultRecorded: false,
        isError: null,
        detailRecorded: false,
        interrupted: null,
      }),
      row({ toolUseId: 'toolu_3', isError: true, interrupted: true, timedOutAfterMs: 120000 }),
    ];
    expect(insertToolCalls(temp.db, 'sess-a', rows)).toEqual({
      inserted: 3,
      updated: 0,
      crossSessionCollisions: 0,
    });
    const first = stored();
    expect(first).toEqual([
      {
        tool_use_id: 'toolu_1',
        session_id: 'sess-a',
        agent_id: 'sess-a',
        tool_name: 'Bash',
        called_at: '2026-12-20T10:00:00.000Z',
        result_recorded: 1,
        is_error: 0,
        detail_recorded: 1,
        interrupted: 0,
        timed_out_after_ms: null,
        result_at: null,
      },
      {
        tool_use_id: 'toolu_2',
        session_id: 'sess-a',
        agent_id: 'sess-a',
        tool_name: null,
        called_at: null,
        result_recorded: 0,
        is_error: null,
        detail_recorded: 0,
        interrupted: null,
        timed_out_after_ms: null,
        result_at: null,
      },
      {
        tool_use_id: 'toolu_3',
        session_id: 'sess-a',
        agent_id: 'sess-a',
        tool_name: 'Bash',
        called_at: '2026-12-20T10:00:00.000Z',
        result_recorded: 1,
        is_error: 1,
        detail_recorded: 1,
        interrupted: 1,
        timed_out_after_ms: 120000,
        result_at: null,
      },
    ]);
    expect(insertToolCalls(temp.db, 'sess-a', rows)).toEqual({
      inserted: 0,
      updated: 0,
      crossSessionCollisions: 0,
    });
    expect(stored()).toEqual(first);
  });

  it('updates a call in place when its result arrives on a later pass', () => {
    session('sess-a', '2026-12-20T09:00:00.000Z');
    const open = row({
      resultRecorded: false,
      isError: null,
      detailRecorded: false,
      interrupted: null,
    });
    insertToolCalls(temp.db, 'sess-a', [open]);
    expect(stored()[0]?.['result_recorded']).toBe(0);
    expect(insertToolCalls(temp.db, 'sess-a', [row({ isError: true })])).toEqual({
      inserted: 0,
      updated: 1,
      crossSessionCollisions: 0,
    });
    expect(stored()).toHaveLength(1);
    expect(stored()[0]).toMatchObject({ result_recorded: 1, is_error: 1, detail_recorded: 1 });
  });

  it('keeps a call another session copied under the session that owns it, in either order', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    session('early', '2026-12-20T08:00:00.000Z');
    session('late', '2026-12-20T09:00:00.000Z');

    insertToolCalls(temp.db, 'early', [row({ agentId: 'early' })]);
    expect(insertToolCalls(temp.db, 'late', [row({ agentId: 'late' })])).toEqual({
      inserted: 0,
      updated: 0,
      crossSessionCollisions: 1,
    });
    expect(stored()[0]?.['session_id']).toBe('early');

    temp.db.exec('DELETE FROM tool_calls');
    insertToolCalls(temp.db, 'late', [row({ agentId: 'late' })]);
    expect(insertToolCalls(temp.db, 'early', [row({ agentId: 'early' })])).toEqual({
      inserted: 0,
      updated: 1,
      crossSessionCollisions: 1,
    });
    expect(stored().map((r) => [r['session_id'], r['agent_id']])).toEqual([['early', 'early']]);

    // Counts only - no call id, no session id, no tool name in the log line.
    expect(warn).toHaveBeenCalledTimes(2);
    expect(String(warn.mock.calls[0]?.[0])).not.toMatch(/toolu_1|early|late|Bash/);
  });

  it('decides ownership by id when neither session has a row to read a start from', () => {
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    insertToolCalls(temp.db, 'sess-b', [row()]);
    insertToolCalls(temp.db, 'sess-a', [row()]);
    expect(stored()[0]?.['session_id']).toBe('sess-a');
  });
});

describe('ingest writes tool_calls where it writes usage', () => {
  function ingest(name: Parameters<typeof getFixture>[0]) {
    return ingestSession(getFixture(name), {
      db: temp.db,
      pricing: [...loadPricing(temp.db), ...SYNTHETIC_PRICING],
      instance: 'local',
      hostId: 'test-host',
      projectSlug: 'test-slug',
      now: () => '2026-07-11T00:00:00.000Z',
    });
  }

  it('stores each call under its transcript owner, unanswered ones as such, and nothing on replay', () => {
    expect(ingest('crashed-no-stop').ok).toBe(true);
    const rows = stored();
    expect(
      rows.map((r) => [r['tool_use_id'], r['agent_id'], r['tool_name'], r['result_recorded']]),
    ).toEqual([
      ['toolu_01SynthCrashListing0001', 'c7a5bd01', 'Bash', 1],
      ['toolu_01SynthCrashPending0002', 'c7a5bd01', 'Bash', 0],
      ['toolu_01SynthCrashSpawn0001', 'c7a5bed0-1111-4222-8333-444444444444', 'Agent', 0],
    ]);
    // No input, output or prose from the transcript reaches the table.
    expect(JSON.stringify(rows)).not.toMatch(/Synthetic|synthetic|ls |widgets/);

    expect(ingest('crashed-no-stop').ok).toBe(true);
    expect(stored()).toEqual(rows);
  });

  it('stores a name that fails the tool-name rule as NULL, and still counts the call', () => {
    const fixture = getFixture('crashed-no-stop');
    const files = fixture.files.map((file) => ({
      ...file,
      lines: file.lines.map((line) =>
        line.replace('"name":"Agent"', JSON.stringify({ name: 'Agent\u202e evil' }).slice(1, -1)),
      ),
    }));
    const outcome = ingestSession(
      { files },
      {
        db: temp.db,
        pricing: [...loadPricing(temp.db), ...SYNTHETIC_PRICING],
        instance: 'local',
        hostId: 'test-host',
      },
    );
    expect(outcome.ok).toBe(true);
    expect(stored().map((r) => r['tool_name'])).toEqual(['Bash', 'Bash', null]);
  });
});
