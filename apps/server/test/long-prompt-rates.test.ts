/**
 * Migration 38: the long-prompt rate card of `claude-haiku-5-5`.
 *
 * A request whose whole prompt is over 100,000 tokens is charged at a second
 * set of rates, output included. This file follows that fact from the write
 * path (`token_usage.long_prompt`) through both rollups (`long_tokens`) to the
 * dollars, and through the `pricing` command that records the second rate.
 *
 * The message used throughout, with rates in USD per Mtok:
 *
 *   bucket           tokens   base            long
 *   input            20,000   0.10  $0.002    0.50   $0.010
 *   output           40,000   0.50  $0.020    2.50   $0.100
 *   cache_read       60,000   0.01  $0.0006   0.05   $0.003
 *   cache_write_5m   16,000   0.125 $0.002    0.625  $0.010
 *   cache_write_1h    4,000   0.20  $0.0008   1.00   $0.004
 *                             total $0.0254   total  $0.127
 *
 * Its prompt is exactly 100,000 tokens, which is still the base tier; one more
 * cache-read token puts it over.
 */
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { DedupedUsage } from '@agenthropic/core';
import { getCostSummary } from '../src/api/queries';
import { openDatabase, type SqliteDatabase } from '../src/db/connection';
import { migrations, runMigrations } from '../src/db/migrations';
import { upsertPricingRate } from '../src/db/pricing';
import {
  findUnpricedUsage,
  listPricing,
  listPricingAudit,
  runPricingCli,
  setPricingRates,
} from '../src/db/pricing-admin';
import { insertTokenUsageRows } from '../src/db/token-usage';
import { createMigratedTempDb, insertSession, type TempDb, TIERED_MODEL } from './helpers';

const FLOOR = '2026-01-01T00:00:00.000Z';
const BASE_USD = 0.0254;
const LONG_USD = 0.127;
const OVER_TOKENS = 140_001;

function message(id: string, extraCacheRead = 0, overrides: Partial<DedupedUsage> = {}) {
  return {
    messageId: id,
    model: TIERED_MODEL,
    timestamp: '2026-12-01T10:00:00.000Z',
    agentId: null,
    usage: {
      input: 20_000,
      output: 40_000,
      cacheRead: 60_000 + extraCacheRead,
      cacheWrite5m: 16_000,
      cacheWrite1h: 4_000,
    },
    ...overrides,
  } satisfies DedupedUsage;
}

let temp: TempDb;
let db: SqliteDatabase;

beforeEach(() => {
  temp = createMigratedTempDb();
  db = temp.db;
  insertSession(db, 'sess-a');
});

afterEach(() => {
  temp.cleanup();
});

const flags = (id: string): unknown[] =>
  db.prepare('SELECT DISTINCT long_prompt FROM token_usage WHERE message_id = ?').pluck().all(id);

const longSum = (table: string): unknown =>
  db.prepare(`SELECT COALESCE(SUM(long_tokens), 0) FROM ${table}`).pluck().get();

/** Both rollups carry exactly the flagged tokens of the ledger, group by group. */
function expectRollupsMatchLedger(): void {
  for (const [table, key] of [
    ['token_usage_rollup', 'session_id, model, bucket, day'],
    ['token_usage_branch_rollup', 'session_id, git_branch, model, bucket, day'],
  ] as const) {
    const stored = db
      .prepare(
        `SELECT ${key}, SUM(tokens) AS tokens, SUM(long_tokens) AS long_tokens
           FROM ${table} GROUP BY ${key} ORDER BY ${key}`,
      )
      .all();
    const scanned = db
      .prepare(
        `SELECT ${key}, SUM(tokens) AS tokens, SUM(tokens * long_prompt) AS long_tokens
           FROM (SELECT session_id, COALESCE(git_branch, '') AS git_branch, model, bucket, tokens,
                        long_prompt, COALESCE(substr(occurred_at, 1, 10), 'unknown') AS day
                   FROM token_usage)
          GROUP BY ${key} ORDER BY ${key}`,
      )
      .all();
    expect(stored, table).toEqual(scanned);
  }
}

describe('migration 38 (long-prompt-rates)', () => {
  const longRates = (target: SqliteDatabase): unknown[] =>
    target
      .prepare(
        `SELECT model, bucket, usd_per_mtok_long FROM model_pricing
          WHERE usd_per_mtok_long IS NOT NULL ORDER BY bucket`,
      )
      .raw()
      .all();

  it('records the published long rates for claude-haiku-5-5 and for no other model', () => {
    expect(longRates(db)).toEqual([
      [TIERED_MODEL, 'cache_read', 0.05],
      [TIERED_MODEL, 'cache_write_1h', 1],
      [TIERED_MODEL, 'cache_write_5m', 0.625],
      [TIERED_MODEL, 'input', 0.5],
      [TIERED_MODEL, 'output', 2.5],
    ]);
  });

  it('upgrades a populated schema-37 database: usage keeps its cost, an own base rate gets no long one', () => {
    const dir = mkdtempSync(join(tmpdir(), 'agenthropic-mig38-'));
    const old = openDatabase(join(dir, 'v37.db'));
    try {
      runMigrations(
        old,
        migrations.filter((m) => m.id <= 37),
      );
      insertSession(old, 'sess-a');
      old
        .prepare(
          `INSERT INTO token_usage
             (session_id, agent_id, message_id, model, bucket, tokens, occurred_at)
           VALUES ('sess-a', NULL, 'm1', ?, 'output', 1000, '2026-12-01T10:00:00.000Z')`,
        )
        .run(TIERED_MODEL);
      old
        .prepare("UPDATE model_pricing SET usd_per_mtok = 9 WHERE model = ? AND bucket = 'input'")
        .run(TIERED_MODEL);
      expect(
        runMigrations(
          old,
          migrations.filter((m) => m.id <= 38),
        ).appliedIds,
      ).toEqual([38]);
      expect(old.prepare('SELECT tokens, long_tokens FROM token_usage_rollup').all()).toEqual([
        { tokens: 1000, long_tokens: 0 },
      ]);
      expect(longRates(old).map((row) => (row as unknown[])[1])).toEqual([
        'cache_read',
        'cache_write_1h',
        'cache_write_5m',
        'output',
      ]);
    } finally {
      old.close();
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

describe('the write path', () => {
  it('flags every bucket of a message over the limit and none of one at it', () => {
    insertTokenUsageRows(db, 'sess-a', [message('at'), message('over', 1)]);
    expect(flags('at')).toEqual([0]);
    expect(flags('over')).toEqual([1]);
    expect(longSum('token_usage_rollup')).toBe(OVER_TOKENS);
    expectRollupsMatchLedger();
  });

  it('never flags a model with a single tier', () => {
    insertTokenUsageRows(db, 'sess-a', [message('m', 900_000, { model: 'claude-sonnet-5-5' })]);
    expect(flags('m')).toEqual([0]);
  });

  it('settles the flag with the model: a fuller read moves it, a staler one does not', () => {
    const partial = message('m');
    insertTokenUsageRows(db, 'sess-a', [
      { ...partial, usage: { ...partial.usage, output: 1, cacheRead: 0 } },
    ]);
    expect(flags('m')).toEqual([0]);
    insertTokenUsageRows(db, 'sess-a', [message('m', 1)]);
    expect(flags('m')).toEqual([1]);
    insertTokenUsageRows(db, 'sess-a', [
      { ...partial, usage: { ...partial.usage, output: 1, cacheRead: 0 } },
    ]);
    expect(flags('m')).toEqual([1]);
    expectRollupsMatchLedger();
  });
});

describe('the rollups', () => {
  beforeEach(() => {
    insertTokenUsageRows(db, 'sess-a', [
      message('at'),
      message('over', 1),
      message('later', 1, { timestamp: '2026-12-02T10:00:00.000Z', gitBranch: 'main' }),
    ]);
  });

  it('follow the ledger through a tier change, a move to another day and a delete', () => {
    expectRollupsMatchLedger();
    for (const sql of [
      "UPDATE token_usage SET long_prompt = 0 WHERE message_id = 'over'",
      "UPDATE token_usage SET long_prompt = 1 WHERE message_id = 'at'",
      "UPDATE token_usage SET occurred_at = '2026-12-05T00:00:00.000Z' WHERE message_id = 'later'",
      "UPDATE token_usage SET occurred_at = NULL WHERE message_id = 'over' AND bucket = 'input'",
      "UPDATE token_usage SET git_branch = 'feat/x' WHERE message_id = 'at'",
      "DELETE FROM token_usage WHERE message_id = 'later'",
    ]) {
      db.exec(sql);
      expectRollupsMatchLedger();
    }
  });

  it('follow the ledger when a dated rate appears, moves and goes away', () => {
    upsertPricingRate(db, {
      model: TIERED_MODEL,
      bucket: 'output',
      usdPerMtok: 1,
      usdPerMtokLong: 3,
      effectiveFrom: '2026-12-02T00:00:00.000Z',
    });
    expectRollupsMatchLedger();
    db.exec(
      `UPDATE model_pricing SET effective_from = '2026-12-01T00:00:00.000Z'
        WHERE effective_from = '2026-12-02T00:00:00.000Z'`,
    );
    expectRollupsMatchLedger();
    db.exec("DELETE FROM model_pricing WHERE effective_from = '2026-12-01T00:00:00.000Z'");
    expectRollupsMatchLedger();
  });

  it('stamps the session as changed when only the tier of a row changes', () => {
    const seq = (): unknown =>
      db.prepare("SELECT ingest_seq FROM sessions WHERE id = 'sess-a'").pluck().get();
    const before = seq();
    db.exec("UPDATE token_usage SET long_prompt = 0 WHERE message_id = 'over'");
    expect(seq()).not.toBe(before);
  });
});

describe('the dollars', () => {
  it('charges each request at its own tier, in the total and per branch', () => {
    insertTokenUsageRows(db, 'sess-a', [
      message('at', 0, { gitBranch: 'main' }),
      message('over', 1, { gitBranch: 'main' }),
    ]);
    const summary = getCostSummary(db, 5);
    expect(summary.totals.costUsd).toBeCloseTo(BASE_USD + LONG_USD, 6);
    expect(summary.totals.unpricedTokens).toBe(0);
    expect(summary.branches?.top[0]?.costUsd).toBeCloseTo(BASE_USD + LONG_USD, 6);
  });

  it('reports long tokens as unpriced, never at the base rate, when no long rate is recorded', () => {
    insertTokenUsageRows(db, 'sess-a', [message('at'), message('over', 1)]);
    db.exec('UPDATE model_pricing SET usd_per_mtok_long = NULL');
    const summary = getCostSummary(db, 5);
    expect(summary.totals.costUsd).toBeCloseTo(BASE_USD, 9);
    expect(summary.totals.unpricedTokens).toBe(OVER_TOKENS);
    const [unpriced] = findUnpricedUsage(db);
    expect(unpriced?.model).toBe(TIERED_MODEL);
    expect(findUnpricedUsage(db)).toHaveLength(1);
  });

  it('withholds the branches when the two rollups disagree on long tokens alone', () => {
    insertTokenUsageRows(db, 'sess-a', [message('over', 1)]);
    const before = getCostSummary(db, 5);
    expect(before.branches).not.toBeNull();
    db.exec("UPDATE token_usage_branch_rollup SET long_tokens = 0 WHERE bucket = 'input'");
    const after = getCostSummary(db, 5);
    expect(after.branches).toBeNull();
    expect({ ...after, branches: before.branches }).toEqual(before);
  });
});

describe('recording a long rate', () => {
  const at = { model: TIERED_MODEL, effectiveFrom: FLOOR };

  it('refuses a tiered base rate without its long one, and a long one without its base', () => {
    expect(() => setPricingRates(db, { ...at, rates: { input: 0.2 } })).toThrow(
      /input also needs its long-prompt rate/,
    );
    expect(() =>
      setPricingRates(db, { ...at, rates: { input: 0.2 }, longRates: { input: 1, output: 3 } }),
    ).toThrow(/long-prompt rate for output needs the base rate beside it/);
    expect(listPricingAudit(db)).toEqual([]);
  });

  it('refuses a long rate for a model with a single tier', () => {
    expect(() =>
      setPricingRates(db, {
        model: 'claude-sonnet-5-5',
        effectiveFrom: FLOOR,
        rates: { input: 2 },
        longRates: { input: 4 },
      }),
    ).toThrow(/has one rate for every prompt length/);
  });

  it('writes and audits a change of the long rate alone, and nothing when neither changed', () => {
    const rates = { input: 0.1 };
    expect(setPricingRates(db, { ...at, rates, longRates: { input: 0.5 } }).written).toEqual([]);
    expect(setPricingRates(db, { ...at, rates, longRates: { input: 0.6 } }).written).toEqual([
      {
        bucket: 'input',
        usdPerMtok: 0.1,
        previousUsdPerMtok: 0.1,
        usdPerMtokLong: 0.6,
        previousUsdPerMtokLong: 0.5,
      },
    ]);
    expect(listPricing(db, TIERED_MODEL)[0]?.longRates.input).toBe(0.6);
    expect(listPricingAudit(db)[0]).toMatchObject({
      usdPerMtokLong: 0.6,
      previousUsdPerMtokLong: 0.5,
    });
  });

  it.each([Number.NaN, -1, Number.POSITIVE_INFINITY])('never stores the long rate %s', (rate) => {
    expect(() =>
      upsertPricingRate(db, {
        model: TIERED_MODEL,
        bucket: 'input',
        usdPerMtok: 1,
        usdPerMtokLong: rate,
        effectiveFrom: FLOOR,
      }),
    ).toThrow(/usd_per_mtok_long .* is not a finite, non-negative number/);
  });

  it('drops the old long rate when a base rate is written without one', () => {
    upsertPricingRate(db, {
      model: TIERED_MODEL,
      bucket: 'input',
      usdPerMtok: 1,
      effectiveFrom: FLOOR,
    });
    expect(listPricing(db, TIERED_MODEL)[0]?.longRates.input).toBeUndefined();
  });

  it('is reachable from the command line, and shown by list and audit', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'agenthropic-long-cli-'));
    const dbPath = join(dir, 'agenthropic.db');
    const file = openDatabase(dbPath);
    runMigrations(file);
    file.close();
    const options = { dbPath, isServerRunning: () => Promise.resolve(false) };
    const set = ['set', TIERED_MODEL, '--effective-from', '2026-12-10', '--input', '0.2'];
    try {
      await expect(runPricingCli(set, options)).rejects.toThrow(/also needs its long-prompt rate/);
      await expect(runPricingCli([...set, '--input-long', '1e3'], options)).rejects.toThrow(
        /--input-long "1e3" is not a plain decimal/,
      );
      const written = await runPricingCli([...set, '--input-long', '0.9'], options);
      expect(written.join('\n')).toContain('(long prompts: (none) -> 0.9)');
      const listed = await runPricingCli(['list', '--model', TIERED_MODEL], options);
      expect(listed.filter((line) => line.includes('long prompts'))).toHaveLength(2);
      expect((await runPricingCli(['audit'], options)).join('\n')).toContain(
        '(long prompts: (none) -> 0.9)',
      );
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('shows a long rate that a set removes', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'agenthropic-long-removed-'));
    const dbPath = join(dir, 'agenthropic.db');
    const file = openDatabase(dbPath);
    runMigrations(file);
    // `set` refuses a long rate on a model with one rate card, so a stray one
    // can only have been stored below it. Setting the base rate clears it.
    upsertPricingRate(file, {
      model: 'claude-sonnet-5',
      bucket: 'input',
      usdPerMtok: 2,
      usdPerMtokLong: 4,
      effectiveFrom: '2026-12-10',
    });
    file.close();
    const options = { dbPath, isServerRunning: () => Promise.resolve(false) };
    const set = ['set', 'claude-sonnet-5', '--effective-from', '2026-12-10', '--input', '3'];
    try {
      const written = await runPricingCli(set, options);
      expect(written.join('\n')).toContain('input: 2 -> 3 (long prompts: 4 -> (none))');
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
