/**
 * The token split and the cache-hit ratio of `/api/cost/summary` (2026-12-26).
 *
 * `api-cost-summary-equivalence.test.ts` proves the split equals a scan of the
 * ledger over the transcript fixtures. This file pins what the figures mean, in
 * numbers small enough to check by hand:
 *
 *   session  project  day         model            in  out  read  5m  1h
 *   a1       proj-a   2026-07-10  claude-fable-5   10   20   300  40  50
 *   a1       proj-a   2026-07-11  claude-sonnet-5   -    7     -   -   -
 *   a1       proj-a   (none)      claude-fable-5    -    -   100   -   -
 *   b1       proj-b   2026-07-10  unknown-model     5    -     -   -   -
 */
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { CostSummaryDto } from '@agenthropic/shared';
import { cacheHitRatio } from '../src/api/read-models/token-split';
import { getCostSummary, type CostSummaryFilter } from '../src/api/queries';
import type { SqliteDatabase } from '../src/db/connection';
import { buildServer } from '../src/server';
import { createMigratedTempDb, TEST_TOKEN, type TempDb } from './helpers';

const NONE = { input: 0, output: 0, cacheRead: 0, cacheWrite5m: 0, cacheWrite1h: 0 };

function seed(db: SqliteDatabase): void {
  db.exec(`
    INSERT INTO sessions (id, project_slug, started_at, last_activity_at, status) VALUES
      ('a1', 'proj-a', '2026-07-10T00:00:00Z', '2026-07-11T02:00:00Z', 'active'),
      ('b1', 'proj-b', '2026-07-10T00:00:00Z', '2026-07-10T03:00:00Z', 'active');
    INSERT INTO token_usage (session_id, agent_id, message_id, model, bucket, tokens, is_compaction_baseline, occurred_at) VALUES
      ('a1', NULL, 'm1', 'claude-fable-5', 'input', 10, 0, '2026-07-10T01:00:00Z'),
      ('a1', NULL, 'm1', 'claude-fable-5', 'output', 20, 0, '2026-07-10T01:00:00Z'),
      ('a1', NULL, 'm1', 'claude-fable-5', 'cache_read', 300, 0, '2026-07-10T01:00:00Z'),
      ('a1', NULL, 'm1', 'claude-fable-5', 'cache_write_5m', 40, 0, '2026-07-10T01:00:00Z'),
      ('a1', NULL, 'm1', 'claude-fable-5', 'cache_write_1h', 50, 0, '2026-07-10T01:00:00Z'),
      ('a1', NULL, 'm2', 'claude-sonnet-5', 'output', 7, 0, '2026-07-11T01:00:00Z'),
      ('a1', NULL, 'm3', 'claude-fable-5', 'cache_read', 100, 0, NULL),
      ('b1', NULL, 'm4', 'unknown-model', 'input', 5, 0, '2026-07-10T02:00:00Z');
  `);
}

const sumOf = ({ tokenSplit }: Pick<CostSummaryDto['perModel'][number], 'tokenSplit'>): number =>
  Object.values(tokenSplit).reduce((sum, tokens) => sum + tokens, 0);

describe('cost summary token split', () => {
  let temp: TempDb;
  const read = (filter: CostSummaryFilter = {}): CostSummaryDto =>
    getCostSummary(temp.db, 10, undefined, filter);

  beforeEach(() => {
    temp = createMigratedTempDb();
    seed(temp.db);
  });

  afterEach(() => {
    temp.cleanup();
  });

  it('splits the tokens of every model into the stored buckets', () => {
    const byModel = new Map(read().perModel.map((row) => [row.model, row]));
    expect(byModel.get('claude-fable-5')).toMatchObject({
      tokens: 520,
      tokenSplit: { input: 10, output: 20, cacheRead: 400, cacheWrite5m: 40, cacheWrite1h: 50 },
      cacheHitRatio: 400 / 500,
    });
    // Tokens with no known price are still tokens: the split covers them.
    expect(byModel.get('unknown-model')).toMatchObject({
      unpricedTokens: 5,
      tokenSplit: { ...NONE, input: 5 },
      cacheHitRatio: 0,
    });
  });

  it('gives a day without prompt tokens no ratio, not a ratio of 0', () => {
    expect(read().perDay).toMatchObject([
      { day: '2026-07-11', tokenSplit: { ...NONE, output: 7 }, cacheHitRatio: null },
      {
        day: '2026-07-10',
        tokenSplit: { input: 15, output: 20, cacheRead: 300, cacheWrite5m: 40, cacheWrite1h: 50 },
        cacheHitRatio: 300 / 405,
      },
      { day: 'unknown', tokenSplit: { ...NONE, cacheRead: 100 }, cacheHitRatio: 1 },
    ]);
  });

  it('splits per project inside the window, whatever the project filter', () => {
    const scope = { from: '2026-07-10', to: '2026-07-10' };
    const { perProject } = read(scope);
    expect(perProject).toMatchObject([
      {
        projectSlug: 'proj-a',
        tokenSplit: { input: 10, output: 20, cacheRead: 300, cacheWrite5m: 40, cacheWrite1h: 50 },
        cacheHitRatio: 300 / 400,
      },
      { projectSlug: 'proj-b', tokenSplit: { ...NONE, input: 5 }, cacheHitRatio: 0 },
    ]);
    const narrowed = read({ ...scope, project: 'proj-b' });
    expect(narrowed.perProject).toEqual(perProject);
    expect(narrowed.perModel).toMatchObject([{ tokenSplit: { ...NONE, input: 5 } }]);
    expect(narrowed.perDay).toMatchObject([{ tokenSplit: { ...NONE, input: 5 } }]);
  });

  it.each<[string, CostSummaryFilter]>([
    ['the whole corpus', {}],
    ['a window', { from: '2026-07-10', to: '2026-07-10' }],
    ['a project', { project: 'proj-a' }],
  ])('adds up to the tokens of every row in %s', (_name, filter) => {
    const { totals, perModel, perDay, perProject } = read(filter);
    for (const row of [...perModel, ...perDay, ...perProject]) {
      expect(sumOf(row)).toBe(row.tokens);
    }
    for (const rows of [perModel, perDay]) {
      expect(rows.reduce((sum, row) => sum + sumOf(row), 0)).toBe(totals.tokens);
    }
  });

  it('serves the split and a null ratio over HTTP, and only on those rows', async () => {
    const app = buildServer({ token: TEST_TOKEN, schemaVersion: 7, db: temp.db });
    try {
      const response = await app.inject({
        method: 'GET',
        url: '/api/cost/summary?from=2026-07-11',
        headers: { authorization: `Bearer ${TEST_TOKEN}` },
      });
      expect(response.statusCode).toBe(200);
      const body = response.json<CostSummaryDto>();
      for (const [row] of [body.perModel, body.perDay, body.perProject]) {
        expect(row).toMatchObject({ tokenSplit: { ...NONE, output: 7 }, cacheHitRatio: null });
      }
      expect(body.totals).not.toHaveProperty('tokenSplit');
      expect(body.topSessions[0]).not.toHaveProperty('tokenSplit');
    } finally {
      await app.close();
    }
  });
});

describe('cacheHitRatio', () => {
  it('counts both cache writes in the denominator and output in neither part', () => {
    expect(
      cacheHitRatio({ input: 1, output: 999, cacheRead: 5, cacheWrite5m: 2, cacheWrite1h: 2 }),
    ).toBe(0.5);
  });

  it('is null without prompt tokens', () => {
    expect(cacheHitRatio(NONE)).toBeNull();
    expect(cacheHitRatio({ ...NONE, output: 12 })).toBeNull();
  });

  // Only a damaged ledger holds a negative count. The schema refuses a ratio
  // outside 0..1, and a refusal there would lose the whole summary.
  it.each([
    ['a negative denominator', { ...NONE, input: -10, cacheRead: 5 }],
    ['a negative numerator', { ...NONE, input: 10, cacheRead: -5 }],
    ['a part larger than its whole', { ...NONE, input: -10, cacheRead: 100 }],
  ])('is null for %s', (_name, split) => {
    expect(cacheHitRatio(split)).toBeNull();
  });
});
