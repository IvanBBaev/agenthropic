/**
 * Cost by git branch (2026-12-19): the `branches` facet of `/api/cost/summary`.
 *
 * `api-cost-summary-equivalence.test.ts` proves the facet equals an independent
 * derivation from the ledger in every state that suite builds; this file pins
 * what the facet MEANS, in figures small enough to check by hand: which rows a
 * branch gathers, how the scope narrows it, how a slice reports its
 * population, how a day with two rates is priced, and when the breakdown is
 * withheld instead of served.
 *
 * Seeded rates (migration 20): claude-fable-5 input $10 / output $50,
 * claude-sonnet-5 input $2 / output $10 per Mtok.
 *
 *   session  project   row  branch   day         tokens     cost
 *   a1       proj-a    d1   main     2026-07-10  1,000,000  $10
 *   a1       proj-a    d2   feat/x   2026-07-10    500,000  $5    (d1's group)
 *   a1       proj-a    d3   feat/x   2026-07-11  1,000,000  $10
 *   a1       proj-a    d4   (none)   (none)            300  unpriced
 *   a2       proj-a    d5   feat/x   2026-07-12    100,000  $5
 *   b1       proj-b    d6   main     2026-07-11    200,000  $10
 *   b1       proj-b    d7   main     2026-07-11        400  unpriced (unknown model)
 *   n1       (null)    d8   (none)   2026-07-10  1,000,000  $2
 *   ghost    (no row)  d9   HEAD     2026-07-12    500,000  $1
 */
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import type { PricingEntry } from '@agenthropic/core';
import {
  DEFAULT_COST_TOP_BRANCHES,
  type BranchBreakdownDto,
  type CostSummaryDto,
} from '@agenthropic/shared';
import { getCostSummary, type CostSummaryFilter, type CostSummaryProbe } from '../src/api/queries';
import { runCorpusIngest } from '../src/corpus/ingest-corpus';
import type { SqliteDatabase } from '../src/db/connection';
import { buildServer } from '../src/server';
import { createMigratedTempDb, TEST_TOKEN, type TempDb } from './helpers';

const AUTH = { authorization: `Bearer ${TEST_TOKEN}` };
const ZERO = { tokens: 0, costUsd: 0, unpricedTokens: 0 };

function seed(db: SqliteDatabase): void {
  db.exec(`
    INSERT INTO sessions (id, project_slug, started_at, last_activity_at, status) VALUES
      ('a1', 'proj-a', '2026-07-10T00:00:00Z', '2026-07-11T02:00:00Z', 'active'),
      ('a2', 'proj-a', '2026-07-12T00:00:00Z', '2026-07-12T23:59:59Z', 'active'),
      ('b1', 'proj-b', '2026-07-11T00:00:00Z', '2026-07-11T03:00:00Z', 'active'),
      ('n1', NULL, '2026-07-10T00:00:00Z', '2026-07-10T05:00:00Z', 'active');
    INSERT INTO token_usage
      (session_id, agent_id, message_id, model, bucket, tokens, is_compaction_baseline,
       occurred_at, git_branch) VALUES
      ('a1', NULL, 'd1', 'claude-fable-5', 'input', 1000000, 0, '2026-07-10T01:00:00Z', 'main'),
      ('a1', NULL, 'd2', 'claude-fable-5', 'input', 500000, 0, '2026-07-10T09:00:00Z', 'feat/x'),
      ('a1', NULL, 'd3', 'claude-sonnet-5', 'output', 1000000, 0, '2026-07-11T01:00:00Z', 'feat/x'),
      ('a1', NULL, 'd4', 'claude-fable-5', 'input', 300, 0, NULL, NULL),
      ('a2', NULL, 'd5', 'claude-fable-5', 'output', 100000, 0, '2026-07-12T23:59:59Z', 'feat/x'),
      ('b1', NULL, 'd6', 'claude-fable-5', 'output', 200000, 0, '2026-07-11T02:00:00Z', 'main'),
      ('b1', NULL, 'd7', 'unknown-model', 'input', 400, 0, '2026-07-11T03:00:00Z', 'main'),
      ('n1', NULL, 'd8', 'claude-sonnet-5', 'input', 1000000, 0, '2026-07-10T05:00:00Z', NULL),
      ('ghost', NULL, 'd9', 'claude-sonnet-5', 'input', 500000, 0, '2026-07-12T05:00:00Z', 'HEAD');
  `);
}

/** One row of the breakdown, as [project, branch, sessions, tokens, cost, unpriced]. */
type Line = [string | null, string | null, number, number, number, number];

function lines(breakdown: BranchBreakdownDto | null): Line[] {
  expect(breakdown).not.toBeNull();
  return (breakdown as BranchBreakdownDto).top.map((row) => [
    row.projectSlug,
    row.gitBranch,
    row.sessions,
    row.tokens,
    row.costUsd,
    row.unpricedTokens,
  ]);
}

function makeProbe(): { probe: CostSummaryProbe; scans: () => number } {
  let count = 0;
  return {
    probe: {
      onScan() {
        count += 1;
      },
    },
    scans: () => count,
  };
}

describe('cost summary by git branch', () => {
  let temp: TempDb;
  const read = (filter: CostSummaryFilter = {}, branchN = 50): CostSummaryDto =>
    getCostSummary(temp.db, 10, undefined, filter, branchN);

  beforeEach(() => {
    temp = createMigratedTempDb();
    seed(temp.db);
  });

  afterEach(() => {
    temp.cleanup();
  });

  describe('what a row gathers', () => {
    it('files each usage row under the branch of its own line, per project', () => {
      const { branches, totals } = read();

      expect(lines(branches)).toEqual([
        // d2 + d3 + d5: one branch, two sessions, three days.
        ['proj-a', 'feat/x', 2, 1_600_000, 20, 0],
        // d1 - the other half of a1's first day, on another branch.
        ['proj-a', 'main', 1, 1_000_000, 10, 0],
        // d6 + d7 - `main` again, and a different row: another project.
        ['proj-b', 'main', 1, 200_400, 10, 400],
        // d8 - no branch recorded, in a session with no project.
        [null, null, 1, 1_000_000, 2, 0],
        // d9 - a detached checkout, in a session that has no row at all.
        [null, 'HEAD', 1, 500_000, 1, 0],
        // d4 - no branch recorded, inside a project.
        ['proj-a', null, 1, 300, 0, 300],
      ]);
      expect(branches).toMatchObject({ count: 6, hasMore: false });
      // Every usage row is under one branch or under none: the rows add up.
      expect(lines(branches).reduce((sum, row) => sum + row[3], 0)).toBe(totals.tokens);
      expect(totals.tokens).toBe(4_300_700);
    });

    it('reports the usage with no branch recorded apart, over every project', () => {
      // d8 + d4.
      expect(read().branches?.withoutBranch).toEqual({
        tokens: 1_000_300,
        costUsd: 2,
        unpricedTokens: 300,
      });
    });

    it('counts a branch whose only row carries zero tokens', () => {
      temp.db
        .prepare(
          `INSERT INTO token_usage
             (session_id, agent_id, message_id, model, bucket, tokens, occurred_at, git_branch)
           VALUES ('a2', NULL, 'd-zero', 'claude-fable-5', 'input', 0, '2026-07-12T10:00:00Z', 'idle')`,
        )
        .run();

      const { branches } = read();
      expect(branches?.count).toBe(7);
      expect(lines(branches)).toContainEqual(['proj-a', 'idle', 1, 0, 0, 0]);
    });

    it('answers an empty ledger with an empty breakdown, not a withheld one', () => {
      temp.db.exec('DELETE FROM token_usage');
      expect(read().branches).toEqual({ top: [], count: 0, hasMore: false, withoutBranch: ZERO });
    });
  });

  describe('order', () => {
    it('breaks equal cost by project and then branch, the missing one of either last', () => {
      temp.db.exec('DELETE FROM token_usage');
      temp.db.exec(`
        INSERT INTO sessions (id, project_slug, started_at, last_activity_at, status) VALUES
          ('s1', 'p2', '2026-07-10T00:00:00Z', '2026-07-10T00:00:00Z', 'active'),
          ('s2', 'p1', '2026-07-10T00:00:00Z', '2026-07-10T00:00:00Z', 'active');
      `);
      const insert = temp.db.prepare(
        `INSERT INTO token_usage
           (session_id, agent_id, message_id, model, bucket, tokens, occurred_at, git_branch)
         VALUES (?, NULL, ?, 'unknown-model', 'input', 7, '2026-07-10T00:00:00Z', ?)`,
      );
      // Nine unpriced rows, so nine rows at $0. The rows reach the ranking in
      // the table's storage order - by SESSION id, then branch - so the
      // sessions are named against their projects on purpose: `s1` is in
      // `p2` and `s2` in `p1`. The projects then arrive in descending order
      // and the branches in ascending order, and the comparator is asked both
      // ways round instead of only the way one arrival order happens to ask.
      const written: Array<[string, string | null]> = [
        ['n1', 'y'],
        ['s1', null],
        ['s2', 'y'],
        ['n1', null],
        ['s1', 'x'],
        ['s2', null],
        ['n1', 'x'],
        ['s2', 'x'],
        ['s1', 'y'],
      ];
      written.forEach(([session, branch], index) => {
        insert.run(session, `tie-${String(index)}`, branch);
      });

      expect(lines(read().branches).map(([project, branch]) => [project, branch])).toEqual([
        ['p1', 'x'],
        ['p1', 'y'],
        ['p1', null],
        ['p2', 'x'],
        ['p2', 'y'],
        ['p2', null],
        [null, 'x'],
        [null, 'y'],
        [null, null],
      ]);
    });
  });

  describe('scope', () => {
    it('narrows by the day window, and leaves undated usage out of it', () => {
      const oneDay = read({ from: '2026-07-11', to: '2026-07-11' });
      expect(lines(oneDay.branches)).toEqual([
        ['proj-a', 'feat/x', 1, 1_000_000, 10, 0],
        ['proj-b', 'main', 1, 200_400, 10, 400],
      ]);
      expect(oneDay.branches?.withoutBranch).toEqual(ZERO);

      // A window open on one side still has no place for usage with no day:
      // d4 is in `scope.undatedExcluded`, never in a branch row.
      const fromOnly = read({ from: '2026-07-12' });
      expect(lines(fromOnly.branches)).toEqual([
        ['proj-a', 'feat/x', 1, 100_000, 5, 0],
        [null, 'HEAD', 1, 500_000, 1, 0],
      ]);
      const toOnly = read({ to: '2026-07-10' });
      expect(lines(toOnly.branches)).toEqual([
        ['proj-a', 'main', 1, 1_000_000, 10, 0],
        ['proj-a', 'feat/x', 1, 500_000, 5, 0],
        [null, null, 1, 1_000_000, 2, 0],
      ]);
      expect(toOnly.scope.undatedExcluded.tokens).toBe(300);
    });

    it('narrows by the project, unlike the per-project list', () => {
      const projectA = read({ project: 'proj-a' });
      expect(lines(projectA.branches)).toEqual([
        ['proj-a', 'feat/x', 2, 1_600_000, 20, 0],
        ['proj-a', 'main', 1, 1_000_000, 10, 0],
        ['proj-a', null, 1, 300, 0, 300],
      ]);
      expect(projectA.branches?.withoutBranch).toEqual({
        tokens: 300,
        costUsd: 0,
        unpricedTokens: 300,
      });
      expect(projectA.perProject.map((row) => row.projectSlug)).toContain('proj-b');
    });

    it('applies both at once, and adds up to the scoped total in every scope', () => {
      expect(
        lines(read({ project: 'proj-a', from: '2026-07-10', to: '2026-07-10' }).branches),
      ).toEqual([
        ['proj-a', 'main', 1, 1_000_000, 10, 0],
        ['proj-a', 'feat/x', 1, 500_000, 5, 0],
      ]);
      expect(read({ project: 'nobody' }).branches).toEqual({
        top: [],
        count: 0,
        hasMore: false,
        withoutBranch: ZERO,
      });

      const scopes: CostSummaryFilter[] = [
        {},
        { from: '2026-07-11' },
        { to: '2026-07-11' },
        { from: '2026-07-10', to: '2026-07-11' },
        { project: 'proj-a' },
        { project: 'proj-b', from: '2026-07-11' },
        { project: 'proj-a', to: '2026-07-09' },
      ];
      for (const scope of scopes) {
        const summary = read(scope);
        const label = JSON.stringify(scope);
        expect(
          lines(summary.branches).reduce((sum, row) => sum + row[3], 0),
          label,
        ).toBe(summary.totals.tokens);
        expect(
          lines(summary.branches).reduce((sum, row) => sum + row[5], 0),
          label,
        ).toBe(summary.totals.unpricedTokens);
      }
    });
  });

  describe('the slice', () => {
    it('returns the costliest rows and states the population they were cut from', () => {
      const { branches } = read({}, 2);
      expect(lines(branches)).toEqual([
        ['proj-a', 'feat/x', 2, 1_600_000, 20, 0],
        ['proj-a', 'main', 1, 1_000_000, 10, 0],
      ]);
      expect(branches).toMatchObject({ count: 6, hasMore: true });
      // The unrecorded part is the population's, whatever the slice shows.
      expect(branches?.withoutBranch.tokens).toBe(1_000_300);
    });

    it('defaults to the shared default length', () => {
      expect(getCostSummary(temp.db, 10).branches?.top).toHaveLength(6);
      const insert = temp.db.prepare(
        `INSERT INTO token_usage
           (session_id, agent_id, message_id, model, bucket, tokens, occurred_at, git_branch)
         VALUES ('a2', NULL, ?, 'claude-fable-5', 'input', 10, '2026-07-12T10:00:00Z', ?)`,
      );
      for (let i = 0; i < DEFAULT_COST_TOP_BRANCHES; i += 1) {
        insert.run(`many-${String(i)}`, `many/${String(i)}`);
      }
      const { branches } = getCostSummary(temp.db, 10);
      expect(branches?.top).toHaveLength(DEFAULT_COST_TOP_BRANCHES);
      expect(branches).toMatchObject({ count: 6 + DEFAULT_COST_TOP_BRANCHES, hasMore: true });
    });

    it('keys the cached summary by the slice length too', () => {
      const { probe, scans } = makeProbe();
      const two = getCostSummary(temp.db, 10, probe, {}, 2);
      expect(getCostSummary(temp.db, 10, probe, {}, 2)).toBe(two);
      expect(scans()).toBe(1);

      const three = getCostSummary(temp.db, 10, probe, {}, 3);
      expect(scans()).toBe(2);
      expect(three.branches?.top).toHaveLength(3);
      expect(two.branches?.top).toHaveLength(2);
    });
  });

  /**
   * A price that takes effect mid-day puts two rate rows in one group of the
   * cost rollup. `mid-model` input: $5 per Mtok from midnight, $9 from noon.
   */
  describe('a day that spans two rates', () => {
    beforeEach(() => {
      temp.db.exec(`
        INSERT INTO model_pricing (model, bucket, usd_per_mtok, effective_from) VALUES
          ('mid-model', 'input', 5, '2026-05-01T00:00:00.000Z'),
          ('mid-model', 'input', 9, '2026-05-01T12:00:00.000Z');
        INSERT INTO sessions (id, project_slug, started_at, last_activity_at, status) VALUES
          ('m1', 'proj-mid', '2026-05-01T00:00:00Z', '2026-05-01T23:00:00Z', 'active'),
          ('m2', 'proj-mid', '2026-05-01T00:00:00Z', '2026-05-01T23:00:00Z', 'active');
      `);
    });

    const addMid = (
      session: string,
      id: string,
      tokens: number,
      at: string,
      branch: string | null,
    ) =>
      temp.db
        .prepare(
          `INSERT INTO token_usage
             (session_id, agent_id, message_id, model, bucket, tokens, occurred_at, git_branch)
           VALUES (?, NULL, ?, 'mid-model', 'input', ?, ?, ?)`,
        )
        .run(session, id, tokens, at, branch);
    const midLines = (): Line[] => lines(read({ project: 'proj-mid' }).branches);

    it('prices one branch across both rates from the rollup alone', () => {
      addMid('m1', 'e1', 3_000_000, '2026-05-01T06:00:00Z', 'main'); // $15
      addMid('m1', 'e2', 1_000_000, '2026-05-01T18:00:00Z', 'main'); // $9

      expect(midLines()).toEqual([['proj-mid', 'main', 1, 4_000_000, 24, 0]]);
    });

    it('splits several branches across both rates from the ledger', () => {
      addMid('m2', 'f1', 2_000_000, '2026-05-01T06:00:00Z', 'main'); // $10
      addMid('m2', 'f2', 1_000_000, '2026-05-01T18:00:00Z', 'main'); // $9
      addMid('m2', 'f3', 3_000_000, '2026-05-01T18:30:00Z', 'feat'); // $27
      addMid('m2', 'f4', 1_000_000, '2026-05-01T07:00:00Z', null); // $5

      expect(midLines()).toEqual([
        ['proj-mid', 'feat', 1, 3_000_000, 27, 0],
        ['proj-mid', 'main', 1, 3_000_000, 19, 0],
        ['proj-mid', null, 1, 1_000_000, 5, 0],
      ]);
      // $51 either way: the breakdown re-splits the day, it does not re-price it.
      expect(read({ project: 'proj-mid' }).totals.costUsd).toBe(51);
    });

    it('carries unpriced tokens through the split: usage before the first rate', () => {
      addMid('m2', 'g1', 700, '2026-04-30T23:00:00Z', 'main'); // before any rate
      addMid('m2', 'g2', 1_000_000, '2026-05-01T06:00:00Z', 'main'); // $5
      addMid('m2', 'g3', 1_000_000, '2026-05-01T18:00:00Z', 'feat'); // $9
      addMid('m2', 'g4', 2_000_000, '2026-05-01T03:00:00Z', 'feat'); // $10

      expect(midLines()).toEqual([
        ['proj-mid', 'feat', 1, 3_000_000, 19, 0],
        ['proj-mid', 'main', 1, 1_000_700, 5, 700],
      ]);
    });

    it('withholds the breakdown when the ledger does not reproduce the split', () => {
      addMid('m2', 'f1', 2_000_000, '2026-05-01T06:00:00Z', 'main');
      addMid('m2', 'f2', 1_000_000, '2026-05-01T18:00:00Z', 'main');
      addMid('m2', 'f3', 3_000_000, '2026-05-01T18:30:00Z', 'feat');
      const before = read();
      // One token moved between two branches of the group: its total still
      // equals the cost rollup's, so only the ledger can tell.
      temp.db.exec(`
        UPDATE token_usage_branch_rollup SET tokens = tokens - 1
         WHERE session_id = 'm2' AND git_branch = 'main';
        UPDATE token_usage_branch_rollup SET tokens = tokens + 1
         WHERE session_id = 'm2' AND git_branch = 'feat';
      `);

      const after = read();
      expect(after.branches).toBeNull();
      expect({ ...after, branches: before.branches }).toEqual(before);
    });
  });

  /**
   * The two rollups are separate projections of one ledger. When they do not
   * list the same usage the breakdown is withheld - null, never a partial
   * table - and every figure the cost rollup feeds is served as before.
   */
  describe('withheld when the two rollups disagree', () => {
    const expectWithheld = (before: CostSummaryDto): void => {
      const after = read();
      expect(after.branches).toBeNull();
      expect({ ...after, branches: before.branches }).toEqual(before);
    };

    it('on a group whose tokens differ', () => {
      const before = read();
      temp.db.exec(
        `UPDATE token_usage_branch_rollup SET tokens = tokens + 1 WHERE session_id = 'b1' AND model = 'unknown-model'`,
      );
      expectWithheld(before);
    });

    it('on a group the branch table does not have', () => {
      const before = read();
      temp.db.exec(`DELETE FROM token_usage_branch_rollup WHERE session_id = 'a2'`);
      expectWithheld(before);
    });

    it('on a group only the branch table has, wherever it sorts', () => {
      const before = read();
      const invent = temp.db.prepare(
        `INSERT INTO token_usage_branch_rollup
           (session_id, model, bucket, day, git_branch, tokens, row_count)
         VALUES (?, 'claude-fable-5', 'input', '2026-07-10', 'main', 5, 1)`,
      );
      // After every group of the cost rollup...
      invent.run('zzz-last');
      expectWithheld(before);
      temp.db.exec(`DELETE FROM token_usage_branch_rollup WHERE session_id = 'zzz-last'`);
      expect(read().branches).toEqual(before.branches);
      // ...and before all of them.
      invent.run('000-first');
      expectWithheld(before);
    });

    it('even when the disagreement is outside the scope asked for', () => {
      temp.db.exec(
        `UPDATE token_usage_branch_rollup SET tokens = tokens + 1 WHERE session_id = 'b1' AND model = 'unknown-model'`,
      );
      expect(read({ project: 'proj-a' }).branches).toBeNull();
    });

    it('when the cost rollup missed a ledger row the branch table recorded', () => {
      // The other direction of the same fact, and a state the equivalence
      // suite builds: the cost rollup is the torn one. Its figures do not
      // notice - they never did - and the breakdown now refuses to agree.
      const before = read();
      temp.db.exec('DROP TRIGGER token_usage_rollup_usage_insert');
      temp.db
        .prepare(
          `INSERT INTO token_usage
             (session_id, agent_id, message_id, model, bucket, tokens, occurred_at, git_branch)
           VALUES ('a1', NULL, 'missed', 'claude-fable-5', 'input', 250000, '2026-07-10T02:00:00Z', 'main')`,
        )
        .run();
      expectWithheld(before);
    });
  });

  describe('over HTTP', () => {
    let app: FastifyInstance;

    beforeEach(async () => {
      app = buildServer({ token: TEST_TOKEN, schemaVersion: 7, db: temp.db });
      await app.ready();
    });

    afterEach(async () => {
      await app.close();
    });

    const get = async (query: string): Promise<{ status: number; body: CostSummaryDto }> => {
      const response = await app.inject({
        method: 'GET',
        url: `/api/cost/summary${query}`,
        headers: AUTH,
      });
      return { status: response.statusCode, body: response.json() };
    };

    it('serves the breakdown, sized by branchN', async () => {
      const whole = await get('');
      expect(whole.status).toBe(200);
      expect(whole.body.branches).toEqual(read({}, DEFAULT_COST_TOP_BRANCHES).branches);

      const sliced = await get('?branchN=1&project=proj-a');
      expect(sliced.status).toBe(200);
      expect(sliced.body.branches).toEqual({
        top: [
          {
            projectSlug: 'proj-a',
            gitBranch: 'feat/x',
            sessions: 2,
            tokens: 1_600_000,
            costUsd: 20,
            unpricedTokens: 0,
            credentialTokens: { subscriptionLogin: 0, apiKey: 0, notRecorded: 1_600_000 },
          },
        ],
        count: 3,
        hasMore: true,
        withoutBranch: { tokens: 300, costUsd: 0, unpricedTokens: 300 },
      });
    });

    it('serves a withheld breakdown as null with the rest of the summary intact', async () => {
      temp.db.exec(`DELETE FROM token_usage_branch_rollup WHERE session_id = 'a2'`);
      const { status, body } = await get('');
      expect(status).toBe(200);
      expect(body.branches).toBeNull();
      expect(body.totals.tokens).toBe(4_300_700);
    });

    it('refuses a branchN outside 1..50 or that is not a whole number', async () => {
      for (const value of ['0', '51', '-1', '2.5', 'many', '']) {
        expect((await get(`?branchN=${value}`)).status, value).toBe(400);
      }
      expect((await get('?branchN=50')).status).toBe(200);
    });
  });
});

/**
 * The whole path, through the real corpus runner: a transcript whose lines
 * name two branches, read, stored and served - and the upgrade path, where the
 * rows were stored before the branch was read and the same bytes are read
 * again.
 */
describe('cost summary by git branch, from a transcript', () => {
  const SESSION = 'abcdabcd-0000-4000-8000-0000000000b1';
  const SLUG = '-tmp-branch-proj';
  const PRICING: PricingEntry[] = (
    ['input', 'output', 'cache_read', 'cache_write_5m', 'cache_write_1h'] as const
  ).map((bucket) => ({
    model: 'claude-fable-5',
    bucket,
    usdPerMtok: 1,
    effectiveFrom: '2020-01-01T00:00:00.000Z',
  }));
  let temp: TempDb;
  let dir: string;

  const line = (value: Record<string, unknown>): string => JSON.stringify(value);
  const assistant = (id: string, gitBranch: string, second: number, input: number): string =>
    line({
      type: 'assistant',
      sessionId: SESSION,
      gitBranch,
      timestamp: `2026-07-10T01:00:0${String(second)}.000Z`,
      message: {
        id,
        model: 'claude-fable-5',
        role: 'assistant',
        content: [],
        usage: { input_tokens: input, output_tokens: 0 },
      },
    });

  beforeEach(() => {
    temp = createMigratedTempDb();
    dir = mkdtempSync(join(tmpdir(), 'agenthropic-branch-e2e-'));
    mkdirSync(join(dir, SLUG), { recursive: true });
    writeFileSync(
      join(dir, SLUG, `${SESSION}.jsonl`),
      [
        line({
          type: 'user',
          sessionId: SESSION,
          gitBranch: 'main',
          timestamp: '2026-07-10T01:00:00.000Z',
          message: { role: 'user', content: 'go' },
        }),
        assistant('msg_1', 'main', 1, 1_000_000),
        assistant('msg_2', 'feat/cost-by-branch', 2, 500_000),
        assistant('msg_3', 'main', 3, 250_000),
      ].join('\n') + '\n',
    );
  });

  afterEach(() => {
    temp.cleanup();
    rmSync(dir, { recursive: true, force: true });
  });

  const ingest = (): number =>
    runCorpusIngest({ db: temp.db, pricing: PRICING, env: { CLAUDE_PROJECTS_DIR: dir } })
      .sessionsOk;
  const byBranch = (): Array<[string | null, number, number]> =>
    lines(getCostSummary(temp.db, 10).branches).map((row) => [row[1], row[3], row[4]]);

  it('attributes each message to the branch its line names', () => {
    expect(ingest()).toBe(1);
    // $10 per Mtok of input: the session changed branch and came back.
    expect(byBranch()).toEqual([
      ['main', 1_250_000, 12.5],
      ['feat/cost-by-branch', 500_000, 5],
    ]);
    expect(getCostSummary(temp.db, 10).branches?.withoutBranch).toEqual(ZERO);
  });

  it('fills the branches in when rows stored without one are read again', () => {
    ingest();
    const stamp = (): unknown => temp.db.prepare('SELECT ingest_seq FROM sessions').get();
    // The state an upgrade starts from: the usage is stored, the branch is not.
    temp.db.exec('UPDATE token_usage SET git_branch = NULL');
    expect(byBranch()).toEqual([[null, 1_750_000, 17.5]]);
    const before = stamp();

    expect(ingest()).toBe(1);

    expect(byBranch()).toEqual([
      ['main', 1_250_000, 12.5],
      ['feat/cost-by-branch', 500_000, 5],
    ]);
    // A branch appearing is not a change `/api/changes` reports: the re-read
    // of a whole corpus must not announce every session as changed.
    expect(stamp()).toEqual(before);
  });
});
