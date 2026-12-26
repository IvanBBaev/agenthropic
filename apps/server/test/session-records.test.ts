/**
 * DP-2 - the per-record tables of migration 41: their writer
 * (`src/db/session-records.ts`), and what one ingest of the `session-records`
 * fixture stores end to end.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ParsedSession, PricingEntry, SessionSubstrate } from '@agenthropic/core';
import {
  getFixture,
  SESSION_RECORDS_AGENT_ID,
  SESSION_RECORDS_SESSION_ID,
} from '@agenthropic/test-fixtures';
import type { SessionPartialDto } from '@agenthropic/shared';
import { openDatabase } from '../src/db/connection';
import * as records from '../src/db/session-records';
import { insertToolCalls } from '../src/db/tool-calls';
import { applyHookLiveness } from '../src/hooks/liveness-status';
import { ingestSession } from '../src/ingest/ingest-session';
import { normalizeSession } from '../src/ingest/normalize-session';
import { runWatchdogSweep } from '../src/ingest/watchdog';
import { createMigratedTempDb, type TempDb } from './helpers';

const { COMPACTIONS, HOOK_RUNS, LIMIT_REFUSALS, USAGE_LIMIT_SNAPSHOTS } = records;
const TABLES = [HOOK_RUNS, LIMIT_REFUSALS, USAGE_LIMIT_SNAPSHOTS, COMPACTIONS].map((t) => t.table);
const AT = '2026-12-26T10:00:00.000Z';

let temp: TempDb;

beforeEach(() => {
  temp = createMigratedTempDb();
});

afterEach(() => {
  vi.restoreAllMocks();
  temp.cleanup();
});

function session(id: string, startedAt: string | null): void {
  temp.db
    .prepare("INSERT INTO sessions (id, started_at, status) VALUES (?, ?, 'working')")
    .run(id, startedAt);
}

function all(table: string): Array<Record<string, unknown>> {
  return temp.db.prepare(`SELECT * FROM ${table} ORDER BY 1, 2`).all() as Array<
    Record<string, unknown>
  >;
}

function run(overrides: Partial<records.HookRunRow> = {}): records.HookRunRow {
  return {
    uuid: 'u-1',
    agentId: 'sess-a',
    recordedAt: AT,
    event: 'PreToolUse',
    label: 'guard.mjs',
    toolUseId: 'toolu_1',
    isAsync: false,
    outcome: 'success',
    timedOut: null,
    exitCode: 0,
    durationMs: 12,
    ...overrides,
  };
}

function limit(overrides: Partial<records.UsageLimitSnapshotRow> = {}) {
  return {
    uuid: 'u-1',
    ordinal: 0,
    agentId: 'sess-a',
    recordedAt: AT,
    group: 'session',
    kind: 'session',
    percent: 41.5,
    resetsAt: AT,
    scopeModel: null,
    ...overrides,
  };
}

describe('insertRecords', () => {
  const NOTHING = { inserted: 0, corrected: 0, crossSessionCollisions: 0 };

  it('inserts once and writes nothing on an identical replay', () => {
    session('sess-a', AT);
    const rows = [run(), run({ uuid: 'u-2', durationMs: null })];
    expect(records.insertRecords(temp.db, HOOK_RUNS, 'sess-a', rows)).toEqual({
      ...NOTHING,
      inserted: 2,
    });
    const before = all('hook_runs');
    expect(records.insertRecords(temp.db, HOOK_RUNS, 'sess-a', rows)).toEqual(NOTHING);
    expect(all('hook_runs')).toEqual(before);
  });

  it('corrects a row whose reading changed', () => {
    session('sess-a', AT);
    records.insertRecords(temp.db, HOOK_RUNS, 'sess-a', [run()]);
    expect(
      records.insertRecords(temp.db, HOOK_RUNS, 'sess-a', [run({ label: 'other.mjs' })]),
    ).toEqual({ ...NOTHING, corrected: 1 });
    expect(all('hook_runs')).toMatchObject([{ label: 'other.mjs' }]);
  });

  it('keeps each limit of one snapshot apart', () => {
    session('sess-a', AT);
    const rows = [limit(), limit({ ordinal: 1, percent: 7 })];
    records.insertRecords(temp.db, USAGE_LIMIT_SNAPSHOTS, 'sess-a', rows);
    expect(all('usage_limit_snapshots')).toMatchObject([
      { ordinal: 0, percent: 41.5 },
      { ordinal: 1, percent: 7 },
    ]);
  });

  it.each([
    ['the earlier session first', ['early', 'late']],
    ['the later session first', ['late', 'early']],
  ])('gives a copied record to the session that started first: %s', (_name, order) => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    session('early', '2026-12-01T00:00:00.000Z');
    session('late', '2026-12-02T00:00:00.000Z');
    const results = order.map((id) =>
      records.insertRecords(temp.db, HOOK_RUNS, id, [run({ agentId: id })]),
    );
    expect(all('hook_runs')).toMatchObject([{ session_id: 'early', agent_id: 'early' }]);
    expect(results[1]?.crossSessionCollisions).toBe(1);
    expect(warn).toHaveBeenCalledTimes(1);
    expect(warn.mock.calls[0]?.[0]).not.toContain('u-1');
  });

  it('settles ownership by id when the writing session is not stored', () => {
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    records.insertRecords(temp.db, HOOK_RUNS, 'b', [run({ agentId: 'b' })]);
    records.insertRecords(temp.db, HOOK_RUNS, 'a', [run({ agentId: 'a' })]);
    expect(all('hook_runs')).toMatchObject([{ session_id: 'a' }]);
  });
});

describe('withoutStoredRecords', () => {
  const left = (rows: readonly records.HookRunRow[]): readonly records.HookRunRow[] =>
    records.withoutStoredRecords(temp.db, HOOK_RUNS, 'sess-a', rows);

  it('leaves out what is stored and keeps what is new', () => {
    records.insertRecords(temp.db, HOOK_RUNS, 'sess-a', [run()]);
    const fresh = run({ uuid: 'u-2' });
    expect(left([run(), fresh])).toEqual([fresh]);
    expect(left([])).toEqual([]);
  });

  it.each<Partial<records.HookRunRow>>([
    { agentId: 'deadbeef' },
    { recordedAt: '2026-12-26T10:00:01.000Z' },
    { event: null },
    { label: null },
    { toolUseId: null },
    { isAsync: true },
    { outcome: 'error' },
    { timedOut: false },
    { exitCode: 1 },
    { durationMs: 13 },
  ])('keeps a row that differs only in %o', (overrides) => {
    records.insertRecords(temp.db, HOOK_RUNS, 'sess-a', [run()]);
    expect(left([run(overrides)])).toEqual([run(overrides)]);
  });

  it('tells the limits of one snapshot apart', () => {
    records.insertRecords(temp.db, USAGE_LIMIT_SNAPSHOTS, 'sess-a', [limit()]);
    const second = limit({ ordinal: 1 });
    expect(
      records.withoutStoredRecords(temp.db, USAGE_LIMIT_SNAPSHOTS, 'sess-a', [limit(), second]),
    ).toEqual([second]);
  });

  it('keeps a record another session holds, so its owner is still settled', () => {
    records.insertRecords(temp.db, HOOK_RUNS, 'sess-b', [run()]);
    expect(left([run()])).toEqual([run()]);
  });
});

describe('normalizeSession', () => {
  it('leaves out a limit whose kind has nothing visible, and masks a word shaped like a credential', () => {
    const secret = `sk-ant-${'a'.repeat(40)}`;
    const limitOf = (kind: string) => ({
      group: null,
      kind,
      percent: 1,
      resetsAt: null,
      scopeModel: null,
    });
    const parsed: ParsedSession = {
      sessionId: 'sess-a',
      agents: [],
      edges: [],
      usage: [],
      usageSnapshots: [
        {
          uuid: 'u-1',
          agentId: null,
          recordedAt: AT,
          limits: [limitOf('\u200B'), limitOf('week')],
        },
      ],
      hookRuns: [{ ...run({ label: secret }), agentId: null }],
    };
    const normalized = normalizeSession(parsed, {
      projectSlug: null,
      instance: 'local',
      hostId: 'h',
    });
    expect(normalized.usageLimitSnapshots).toMatchObject([
      { ordinal: 1, kind: 'week', agentId: 'sess-a' },
    ]);
    expect(normalized.hookRuns[0]?.label).not.toContain('a'.repeat(40));
    expect(normalized.session.credentialKind).toBeNull();
  });
});

describe('one ingest of the session-records fixture', () => {
  const pricing: PricingEntry[] = ['synthetic-model-a', 'synthetic-model-b'].flatMap((model) =>
    (['input', 'output', 'cache_read', 'cache_write_5m', 'cache_write_1h'] as const).map(
      (bucket) => ({ model, bucket, usdPerMtok: 1, effectiveFrom: '2020-01-01' }),
    ),
  );
  const MAIN = SESSION_RECORDS_SESSION_ID;
  const CHILD = SESSION_RECORDS_AGENT_ID;

  function ingest(
    substrate: SessionSubstrate = getFixture('session-records'),
    partial: SessionPartialDto | null = null,
  ): void {
    const result = ingestSession(substrate, {
      db: temp.db,
      pricing,
      instance: 'local',
      hostId: 'test-host',
      projectSlug: 'test-slug',
      now: () => AT,
      partial,
    });
    expect(result.ok).toBe(true);
  }

  const MAIN_FILE = `${MAIN}.jsonl`;
  const OVERSIZE: SessionPartialDto = { reason: 'main-transcript-oversize', skippedBytes: 1 };

  /** The fixture with its child turned into an inline fork: a copy of the main lines, then its own. */
  function forked(copied: (line: string) => boolean = () => true): SessionSubstrate {
    const files = getFixture('session-records').files;
    const history = files.find((file) => file.relativePath === MAIN_FILE)!.lines.filter(copied);
    return {
      files: files.map((file) => {
        if (file.relativePath === MAIN_FILE) return file;
        return file.relativePath.endsWith('.meta.json')
          ? { ...file, lines: [JSON.stringify({ ...JSON.parse(file.lines[0]!), isFork: true })] }
          : { ...file, lines: [...history, ...file.lines] };
      }),
    };
  }

  /** What the corpus reader hands over when the main transcript is over the read cap. */
  function withoutMain(substrate: SessionSubstrate): SessionSubstrate {
    return { files: substrate.files.filter((file) => file.relativePath !== MAIN_FILE) };
  }

  const credentialKind = (): unknown =>
    temp.db.prepare('SELECT credential_kind FROM sessions').pluck().get();

  /** `[agent, result recorded, result instant]` of the `Bash` call. */
  const bashCall = (): unknown =>
    temp.db
      .prepare(
        "SELECT agent_id, result_recorded, result_at FROM tool_calls WHERE tool_name = 'Bash'",
      )
      .raw()
      .get();

  /** Every row of every table but the hook evidence itself. */
  function everything(): Record<string, unknown[]> {
    const names = temp.db
      .prepare("SELECT name FROM sqlite_master WHERE type = 'table' ORDER BY name")
      .pluck()
      .all() as string[];
    return Object.fromEntries(names.map((name) => [name, all(name)]));
  }

  it('fills every table', () => {
    ingest();
    const byTime = (table: string, at = 'recorded_at'): unknown[] =>
      temp.db.prepare(`SELECT * FROM ${table} ORDER BY ${at}`).all();
    expect(byTime('hook_runs')).toMatchObject([
      { agent_id: MAIN, event: 'PreToolUse', label: 'guard.mjs', is_async: 0, outcome: 'success' },
      { agent_id: MAIN, event: 'PostToolUse', label: null, is_async: 1, duration_ms: null },
      { agent_id: CHILD, event: 'Stop', label: 'slow-check.sh', outcome: 'cancelled' },
    ]);
    expect(byTime('hook_runs')[2]).toMatchObject({ timed_out: 1, duration_ms: 60000 });
    expect(byTime('limit_refusals', 'occurred_at')).toMatchObject(
      [1, 2].map(() => ({ limit_window: 'five_hour', resets_at: '2026-01-22T13:00:00.000Z' })),
    );
    expect(byTime('usage_limit_snapshots')).toMatchObject([
      { ordinal: 0, percent: 100, scope_model: null },
      { ordinal: 1, percent: 41.5, scope_model: 'Synthetic Model' },
    ]);
    expect(byTime('compactions')).toMatchObject([
      { agent_id: MAIN, trigger_word: 'manual', tokens_before: 150000, tokens_after: 18000 },
      { agent_id: CHILD, trigger_word: 'auto', tokens_before: 167000, tokens_after: 21000 },
    ]);
    expect(temp.db.prepare('SELECT credential_kind FROM sessions').pluck().all()).toEqual([
      'subscription_login',
    ]);
    const answered = 'SELECT COUNT(*) FROM tool_calls WHERE result_recorded = 1';
    expect(temp.db.prepare(answered).pluck().get()).toBeGreaterThan(0);
    expect(temp.db.prepare(`${answered} AND result_at IS NULL`).pluck().get()).toBe(0);
  });

  it('stores no command line, hook output or message text anywhere', () => {
    ingest();
    expect(JSON.stringify(everything())).not.toContain('private');
  });

  it('changes nothing on a second pass, and offers the writer no row it has', () => {
    ingest();
    const before = everything();
    const write = vi.spyOn(records, 'insertRecords');
    ingest();
    expect(everything()).toEqual(before);
    const offered = write.mock.calls.map(([, table, , rows]) => [table.table, rows.length]);
    expect(offered).toContainEqual(['hook_runs', 0]);
    expect(offered).toContainEqual(['compactions', 0]);
  });

  it('writes every row again when another connection commits after the pre-read', () => {
    ingest();
    const before = everything();
    const other = openDatabase(temp.path);
    const read = records.withoutStoredRecords;
    vi.spyOn(records, 'withoutStoredRecords').mockImplementation((...args) => {
      const result = read(...args);
      for (const table of TABLES) other.prepare(`DELETE FROM ${table}`).run();
      return result;
    });
    ingest();
    other.close();
    expect(everything()).toEqual(before);
  });

  it('keeps what the main transcript gave when a partial pass could not read it', () => {
    ingest();
    const before = TABLES.map(all);
    const calls = all('tool_calls');
    ingest(withoutMain(getFixture('session-records')), OVERSIZE);
    expect(temp.db.prepare('SELECT partial_reason FROM sessions').pluck().get()).toBe(
      OVERSIZE.reason,
    );
    expect(TABLES.map(all)).toEqual(before);
    expect(all('tool_calls')).toEqual(calls);
    expect(credentialKind()).toBe('subscription_login');
  });

  it('fills the tables from the child alone when the first pass is partial, then completes them', () => {
    ingest(withoutMain(getFixture('session-records')), OVERSIZE);
    expect(all('hook_runs')).toMatchObject([{ agent_id: CHILD, event: 'Stop' }]);
    expect(all('limit_refusals')).toMatchObject([{ agent_id: CHILD }]);
    expect(all('usage_limit_snapshots')).toEqual([]);
    expect(all('compactions')).toMatchObject([{ agent_id: CHILD, trigger_word: 'auto' }]);
    expect(credentialKind()).toBe('not_recorded');
    ingest();
    expect(TABLES.map((table) => all(table).length)).toEqual([3, 2, 2, 2]);
    expect(credentialKind()).toBe('subscription_login');
  });

  it("stores a fork's copy of its parent's records once, under the parent", () => {
    ingest();
    const before = TABLES.map(all);
    const call = bashCall();
    expect(call).toEqual([MAIN, 1, expect.any(String)]);
    ingest(forked());
    expect(TABLES.map(all)).toEqual(before);
    expect(bashCall()).toEqual(call);
  });

  it('reads a fork copy as the fork own while the parent transcript is unread, and a whole pass gives it back', () => {
    ingest(forked());
    const whole = TABLES.map(all);
    const call = bashCall();
    // This copy stops before the result of the Bash call.
    const cut = forked((line) => !line.includes('tool_result'));
    ingest(withoutMain(cut), OVERSIZE);
    expect(new Set(all('hook_runs').map((row) => row['agent_id']))).toEqual(new Set([CHILD]));
    expect(TABLES.map((table) => all(table).length)).toEqual(whole.map((rows) => rows.length));
    expect(bashCall()).toEqual([CHILD, 0, null]);
    expect(credentialKind()).toBe('subscription_login');
    ingest(forked());
    expect(TABLES.map(all)).toEqual(whole);
    expect(bashCall()).toEqual(call);
  });

  it('changes nothing on a second pass when the hooks came first and the watchdog ran between', () => {
    const hookAt = '2026-01-22T09:00:00.000Z';
    applyHookLiveness(temp.db, 'SessionStart', { session_id: MAIN }, hookAt);
    for (const event of ['SubagentStart', 'SubagentStop']) {
      applyHookLiveness(temp.db, event, { session_id: MAIN, agent_id: CHILD }, hookAt);
    }
    ingest();
    const first = TABLES.map(all);
    expect(runWatchdogSweep(temp.db, Date.parse(AT), 60_000).length).toBeGreaterThan(0);
    const swept = everything();
    ingest();
    expect(everything()).toEqual(swept);
    expect(TABLES.map(all)).toEqual(first);
    expect(first.every((rows) => rows.length > 0)).toBe(true);
  });
});

describe('tool_calls.result_at', () => {
  it('is filled in by the pass that first reads the result', () => {
    session('sess-a', AT);
    const call = {
      toolUseId: 'toolu_1',
      agentId: 'sess-a',
      toolName: 'Bash',
      calledAt: AT,
      resultRecorded: false,
      isError: null,
      detailRecorded: false,
      interrupted: null,
      timedOutAfterMs: null,
      resultAt: null,
    };
    insertToolCalls(temp.db, 'sess-a', [call]);
    const resultAt = '2026-12-26T10:00:05.000Z';
    expect(
      insertToolCalls(temp.db, 'sess-a', [{ ...call, resultRecorded: true, resultAt }]).updated,
    ).toBe(1);
    expect(all('tool_calls')).toMatchObject([{ called_at: AT, result_at: resultAt }]);
  });
});
