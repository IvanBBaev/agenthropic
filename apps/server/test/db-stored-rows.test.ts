/**
 * The two pre-reads that keep the projection's write lock short
 * (`withoutStoredUsage`, `withoutStoredToolCalls`) and the check that decides
 * whether `projectSession` may use them. The rule under test: leaving a row out
 * must never change what a pass stores or reports.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { DedupedUsage, PricingEntry } from '@agenthropic/core';
import { getFixture } from '@agenthropic/test-fixtures';
import { openDatabase, type SqliteDatabase } from '../src/db/connection';
import * as toolCalls from '../src/db/tool-calls';
import * as tokenUsage from '../src/db/token-usage';
import { ingestSession, loadPricing } from '../src/index';
import { createMigratedTempDb, insertSession, type TempDb } from './helpers';

const SESSION = 'sess-stored';
let temp: TempDb;

beforeEach(() => {
  temp = createMigratedTempDb();
  insertSession(temp.db, SESSION);
});

afterEach(() => {
  vi.restoreAllMocks();
  temp.cleanup();
});

function columns(table: string): string[] {
  return temp.db.prepare('SELECT name FROM pragma_table_info(?)').pluck().all(table) as string[];
}

function usage(overrides: Partial<DedupedUsage> = {}): DedupedUsage {
  return {
    messageId: 'msg-1',
    model: 'claude-opus-4-6',
    timestamp: '2026-07-11T10:00:00.000Z',
    agentId: null,
    usage: { input: 1, output: 2, cacheRead: 3, cacheWrite5m: 4, cacheWrite1h: 5 },
    gitBranch: 'main',
    ...overrides,
  };
}

function call(overrides: Partial<toolCalls.ToolCallRow> = {}): toolCalls.ToolCallRow {
  return {
    toolUseId: 'toolu_1',
    agentId: SESSION,
    toolName: 'Bash',
    calledAt: '2026-07-11T10:00:00.000Z',
    resultRecorded: true,
    isError: false,
    detailRecorded: true,
    interrupted: false,
    timedOutAfterMs: null,
    resultAt: '2026-07-11T10:00:02.000Z',
    ...overrides,
  };
}

describe('withoutStoredUsage', () => {
  it('leaves out what is stored and keeps what is new', () => {
    tokenUsage.insertTokenUsageRows(temp.db, SESSION, [
      usage(),
      usage({ messageId: 'msg-only-stored' }),
    ]);
    const fresh = usage({ messageId: 'msg-2' });
    expect(tokenUsage.withoutStoredUsage(temp.db, SESSION, [usage(), fresh])).toEqual([fresh]);
  });

  it.each<[string, Partial<DedupedUsage>]>([
    ['tokens', { usage: { ...usage().usage, output: 9 } }],
    ['agent_id', { agentId: 'deadbeef' }],
    ['model', { model: 'claude-sonnet-4-6' }],
    ['occurred_at', { timestamp: '2026-07-11T10:00:01.000Z' }],
    ['git_branch', { gitBranch: 'other' }],
  ])('keeps an entry that differs only in %s', (_column, overrides) => {
    tokenUsage.insertTokenUsageRows(temp.db, SESSION, [usage()]);
    const changed = usage(overrides);
    expect(tokenUsage.withoutStoredUsage(temp.db, SESSION, [changed])).toEqual([changed]);
  });

  it('leaves out a stored long prompt', () => {
    const long = usage({
      model: 'claude-haiku-5-5',
      usage: { ...usage().usage, input: 5_000_000 },
    });
    tokenUsage.insertTokenUsageRows(temp.db, SESSION, [long]);
    expect(temp.db.prepare('SELECT MIN(long_prompt) FROM token_usage').pluck().get()).toBe(1);
    expect(tokenUsage.withoutStoredUsage(temp.db, SESSION, [long])).toEqual([]);
  });

  it('keeps an entry whose stored long-prompt flag differs', () => {
    tokenUsage.insertTokenUsageRows(temp.db, SESSION, [usage()]);
    temp.db.prepare('UPDATE token_usage SET long_prompt = 1 - long_prompt').run();
    expect(tokenUsage.withoutStoredUsage(temp.db, SESSION, [usage()])).toEqual([usage()]);
  });

  it('keeps an entry with a bucket row missing', () => {
    tokenUsage.insertTokenUsageRows(temp.db, SESSION, [usage()]);
    temp.db.prepare("DELETE FROM token_usage WHERE bucket = 'output'").run();
    expect(tokenUsage.withoutStoredUsage(temp.db, SESSION, [usage()])).toEqual([usage()]);
  });

  it('keeps a message another session owns, so its collision is still counted', () => {
    insertSession(temp.db, 'sess-owner');
    tokenUsage.insertTokenUsageRows(temp.db, 'sess-owner', [usage()]);
    expect(tokenUsage.withoutStoredUsage(temp.db, SESSION, [usage()])).toEqual([usage()]);
  });

  it('filters nothing when a message id repeats', () => {
    tokenUsage.insertTokenUsageRows(temp.db, SESSION, [usage()]);
    const copies = [usage(), usage()];
    expect(tokenUsage.withoutStoredUsage(temp.db, SESSION, copies)).toBe(copies);
  });

  it('accounts for every column of the table', () => {
    // A new column belongs in the comparison, or here with a reason: the first
    // four identify the row, the last is never written by the usage writer.
    expect(columns('token_usage').sort()).toEqual(
      [
        ...['id', 'session_id', 'message_id', 'bucket', 'is_compaction_baseline'],
        ...['tokens', 'agent_id', 'model', 'occurred_at', 'git_branch', 'long_prompt'],
      ].sort(),
    );
  });
});

describe('withoutStoredToolCalls', () => {
  it('leaves out what is stored and keeps what is new', () => {
    toolCalls.insertToolCalls(temp.db, SESSION, [call(), call({ toolUseId: 'toolu_stored' })]);
    const fresh = call({ toolUseId: 'toolu_2' });
    expect(toolCalls.withoutStoredToolCalls(temp.db, SESSION, [call(), fresh])).toEqual([fresh]);
  });

  it.each<[string, Partial<toolCalls.ToolCallRow>]>([
    ['agent_id', { agentId: 'deadbeef' }],
    ['tool_name', { toolName: 'Read' }],
    ['called_at', { calledAt: '2026-07-11T10:00:01.000Z' }],
    ['result_recorded', { resultRecorded: false }],
    ['is_error', { isError: true }],
    ['detail_recorded', { detailRecorded: false }],
    ['interrupted', { interrupted: true }],
    ['timed_out_after_ms', { timedOutAfterMs: 5 }],
    ['result_at', { resultAt: null }],
  ])('keeps a call that differs only in %s', (_column, overrides) => {
    toolCalls.insertToolCalls(temp.db, SESSION, [call()]);
    const changed = call(overrides);
    expect(toolCalls.withoutStoredToolCalls(temp.db, SESSION, [changed])).toEqual([changed]);
  });

  it('filters nothing when a call id repeats', () => {
    toolCalls.insertToolCalls(temp.db, SESSION, [call()]);
    const copies = [call(), call()];
    expect(toolCalls.withoutStoredToolCalls(temp.db, SESSION, copies)).toBe(copies);
  });

  it('accounts for every column of the table', () => {
    expect(columns('tool_calls').sort()).toEqual(
      [
        ...['tool_use_id', 'session_id', 'agent_id', 'tool_name', 'called_at'],
        ...['result_recorded', 'is_error', 'detail_recorded', 'interrupted', 'timed_out_after_ms'],
        'result_at',
      ].sort(),
    );
  });
});

describe('projectSession and the pre-read', () => {
  const pricing: PricingEntry[] = ['synthetic-model-a', 'synthetic-model-b'].flatMap((model) =>
    (['input', 'output', 'cache_read', 'cache_write_5m', 'cache_write_1h'] as const).map(
      (bucket) => ({ model, bucket, usdPerMtok: 1, effectiveFrom: '2020-01-01' }),
    ),
  );

  function ingest(): ReturnType<typeof ingestSession> {
    return ingestSession(getFixture('nested-workflow'), {
      db: temp.db,
      pricing: [...loadPricing(temp.db), ...pricing],
      instance: 'local',
      hostId: 'test-host',
      projectSlug: 'test-slug',
      now: () => '2026-07-11T00:00:00.000Z',
    });
  }

  it('hands the usage writer nothing on an unchanged second pass', () => {
    const first = ingest();
    expect(first.usageRowsInserted).toBeGreaterThan(0);
    const write = vi.spyOn(tokenUsage, 'insertTokenUsageRows');
    expect(ingest()).toMatchObject({ ok: true, usageRowsInserted: 0 });
    expect(write.mock.calls[0]?.[2]).toEqual([]);
  });

  it('writes everything when another connection commits after the pre-read', () => {
    const first = ingest();
    const other: SqliteDatabase = openDatabase(temp.path);
    const read = toolCalls.withoutStoredToolCalls;
    // The last pre-read: a retention run deletes the usage just found stored.
    vi.spyOn(toolCalls, 'withoutStoredToolCalls').mockImplementationOnce((...args) => {
      const result = read(...args);
      other.prepare('DELETE FROM token_usage').run();
      return result;
    });
    const second = ingest();
    other.close();
    expect(second.usageRowsInserted).toBe(first.usageRowsInserted);
    expect(temp.db.prepare('SELECT COUNT(*) FROM token_usage').pluck().get()).toBe(
      first.usageRowsInserted,
    );
  });
});
