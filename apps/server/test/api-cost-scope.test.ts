/**
 * The scope of `/api/cost/summary` (2026-12-19): an optional window of UTC
 * calendar days (`from`, `to`, both inclusive) and an optional project.
 *
 * `api-cost-summary-equivalence.test.ts` proves a scoped answer equals the
 * ledger's; this file pins what the scope MEANS, in figures small enough to
 * check by hand, and what the route refuses.
 *
 * Seeded rates (migration 20): claude-fable-5 input $10 / output $50,
 * claude-sonnet-5 input $2 / output $10 per Mtok.
 *
 *   session  project   row  day         tokens     cost
 *   a1       proj-a    c1   2026-07-10  1,000,000  $10
 *   a1       proj-a    c2   2026-07-11  1,000,000  $10
 *   a1       proj-a    c3   (none)            300  unpriced
 *   a2       proj-a    c4   2026-07-12    100,000  $5
 *   b1       proj-b    c5   2026-07-11    200,000  $10
 *   b1       proj-b    c6   2026-07-11        400  unpriced (unknown model)
 *   b1       proj-b    c7   (none)            500  unpriced
 *   n1       (null)    c8   2026-07-10  1,000,000  $2
 *   ghost    (no row)  c9   2026-07-12    500,000  $1
 */
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import type { CostSummaryDto } from '@agenthropic/shared';
import {
  getCostSummary,
  isUtcDay,
  type CostSummaryFilter,
  type CostSummaryProbe,
} from '../src/api/queries';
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
    INSERT INTO token_usage (session_id, agent_id, message_id, model, bucket, tokens, is_compaction_baseline, occurred_at) VALUES
      ('a1', NULL, 'c1', 'claude-fable-5', 'input', 1000000, 0, '2026-07-10T01:00:00Z'),
      ('a1', NULL, 'c2', 'claude-sonnet-5', 'output', 1000000, 0, '2026-07-11T01:00:00Z'),
      ('a1', NULL, 'c3', 'claude-fable-5', 'input', 300, 0, NULL),
      ('a2', NULL, 'c4', 'claude-fable-5', 'output', 100000, 0, '2026-07-12T23:59:59Z'),
      ('b1', NULL, 'c5', 'claude-fable-5', 'output', 200000, 0, '2026-07-11T02:00:00Z'),
      ('b1', NULL, 'c6', 'unknown-model', 'input', 400, 0, '2026-07-11T03:00:00Z'),
      ('b1', NULL, 'c7', 'claude-fable-5', 'input', 500, 0, NULL),
      ('n1', NULL, 'c8', 'claude-sonnet-5', 'input', 1000000, 0, '2026-07-10T05:00:00Z'),
      ('ghost', NULL, 'c9', 'claude-sonnet-5', 'input', 500000, 0, '2026-07-12T05:00:00Z');
  `);
}

/** The lower-bound facts: a1 is partial, b1 dropped records, a2 skipped lines. */
function seedHonesty(db: SqliteDatabase): void {
  db.exec(`
    UPDATE sessions SET partial_reason = 'main-transcript-oversize', partial_skipped_bytes = 123
     WHERE id = 'a1';
    UPDATE sessions SET usage_records_dropped = 4 WHERE id = 'b1';
    UPDATE sessions SET format_census = '{"malformedLines":2}' WHERE id = 'a2';
  `);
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

describe('cost summary scope', () => {
  let temp: TempDb;
  const scoped = (filter: CostSummaryFilter, topN = 10): CostSummaryDto =>
    getCostSummary(temp.db, topN, undefined, filter);

  beforeEach(() => {
    temp = createMigratedTempDb();
    seed(temp.db);
  });

  afterEach(() => {
    temp.cleanup();
  });

  it('reports the whole corpus, and says so, when nothing is asked for', () => {
    const summary = getCostSummary(temp.db, 10);
    expect(summary.scope).toEqual({ from: null, to: null, project: null, undatedExcluded: ZERO });
    expect(summary.totals.tokens).toBe(3_801_200);
    expect(summary.totals.costUsd).toBeCloseTo(38, 9);
    expect(summary.totals.unpricedTokens).toBe(1200);
    expect(summary.sessionCount).toBe(5);
    // An explicit empty filter is the same read, not a different one.
    expect(scoped({})).toEqual(summary);
  });

  it('breaks usage down per project, costliest first, counting sessions', () => {
    const { perProject } = getCostSummary(temp.db, 10);
    expect(perProject.map((row) => row.projectSlug)).toEqual(['proj-a', 'proj-b', null]);
    const [a, b, none] = perProject;
    expect(a).toMatchObject({ sessions: 2, tokens: 2_100_300, unpricedTokens: 300 });
    expect(a?.costUsd).toBeCloseTo(25, 9);
    expect(b).toMatchObject({ sessions: 1, tokens: 200_900, unpricedTokens: 900 });
    expect(b?.costUsd).toBeCloseTo(10, 9);
    // A session with no slug and a usage-only session with no `sessions` row
    // are the same thing to a reader: usage that belongs to no project.
    expect(none).toMatchObject({ sessions: 2, tokens: 1_500_000, unpricedTokens: 0 });
    expect(none?.costUsd).toBeCloseTo(3, 9);
  });

  it('orders equal-cost projects by slug and puts the no-project group after them', () => {
    // 2026-07-11: proj-a and proj-b both spent exactly $10.
    const day = scoped({ from: '2026-07-11', to: '2026-07-11' });
    expect(day.perProject.map((row) => row.projectSlug)).toEqual(['proj-a', 'proj-b']);
    // Give the no-project group the same $10 on that day: it still goes last.
    temp.db
      .prepare(
        `INSERT INTO token_usage (session_id, agent_id, message_id, model, bucket, tokens, is_compaction_baseline, occurred_at)
         VALUES ('n1', NULL, 'c10', 'claude-fable-5', 'input', 1000000, 0, '2026-07-11T09:00:00Z')`,
      )
      .run();
    expect(
      scoped({ from: '2026-07-11', to: '2026-07-11' }).perProject.map((row) => row.projectSlug),
    ).toEqual(['proj-a', 'proj-b', null]);
  });

  it('ranks the no-project group by cost like any other when it is not a tie', () => {
    // 2026-07-10: the no-project group spent $2, proj-a $10 - and up to that
    // day nothing else. Make the residue the costliest and it leads the list.
    temp.db
      .prepare(
        `INSERT INTO token_usage (session_id, agent_id, message_id, model, bucket, tokens, is_compaction_baseline, occurred_at)
         VALUES ('n1', NULL, 'c11', 'claude-fable-5', 'output', 1000000, 0, '2026-07-10T09:00:00Z')`,
      )
      .run();
    expect(scoped({ to: '2026-07-10' }).perProject.map((row) => row.projectSlug)).toEqual([
      null,
      'proj-a',
    ]);
  });

  it('keeps only the days inside the window, both ends included', () => {
    const day = scoped({ from: '2026-07-11', to: '2026-07-11' });
    expect(day.scope).toMatchObject({ from: '2026-07-11', to: '2026-07-11', project: null });
    // c2 ($10) + c5 ($10) + c6 (400 unpriced).
    expect(day.totals.tokens).toBe(1_200_400);
    expect(day.totals.costUsd).toBeCloseTo(20, 9);
    expect(day.totals.unpricedTokens).toBe(400);
    expect(day.perDay.map((row) => row.day)).toEqual(['2026-07-11']);
    expect(day.perModel.map((row) => row.model).sort()).toEqual([
      'claude-fable-5',
      'claude-sonnet-5',
      'unknown-model',
    ]);
    expect(day.sessionCount).toBe(2);
    expect(day.topSessions.map((row) => row.sessionId)).toEqual(['a1', 'b1']);
    // a1 spent $20 all time; inside the window its row is the window's $10.
    expect(day.topSessions[0]?.costUsd).toBeCloseTo(10, 9);

    // The first and the last day of the corpus are both inside [first, last].
    const all = scoped({ from: '2026-07-10', to: '2026-07-12' });
    expect(all.totals.costUsd).toBeCloseTo(38, 9);
    expect(all.totals.tokens).toBe(3_800_400);
    expect(all.perDay.map((row) => row.day)).toEqual(['2026-07-12', '2026-07-11', '2026-07-10']);
  });

  it('leaves a side open when only one bound is given', () => {
    const since = scoped({ from: '2026-07-12' });
    expect(since.scope).toMatchObject({ from: '2026-07-12', to: null });
    // c4 ($5) + c9 ($1).
    expect(since.totals.tokens).toBe(600_000);
    expect(since.totals.costUsd).toBeCloseTo(6, 9);
    expect(since.perProject.map((row) => [row.projectSlug, row.sessions])).toEqual([
      ['proj-a', 1],
      [null, 1],
    ]);

    const until = scoped({ to: '2026-07-10' });
    expect(until.scope).toMatchObject({ from: null, to: '2026-07-10' });
    // c1 ($10) + c8 ($2).
    expect(until.totals.costUsd).toBeCloseTo(12, 9);
    expect(until.perDay.map((row) => row.day)).toEqual(['2026-07-10']);
  });

  it('sets undated usage aside under any window instead of losing or including it', () => {
    // 'unknown' sorts after every date as text, so a bare `from` would admit
    // it and a bare `to` would drop it silently. Neither: it is reported.
    for (const filter of [
      { from: '2026-07-10' },
      { to: '2026-07-12' },
      { from: '2026-07-10', to: '2026-07-12' },
      { from: '2030-01-01' },
    ]) {
      const summary = scoped(filter);
      expect(summary.perDay.some((row) => row.day === 'unknown')).toBe(false);
      // c3 (300) + c7 (500), both unpriced.
      expect(summary.scope.undatedExcluded).toEqual({
        tokens: 800,
        costUsd: 0,
        unpricedTokens: 800,
      });
    }
    // With no window there is nothing to set aside: the undated day is a row.
    const whole = getCostSummary(temp.db, 10);
    expect(whole.scope.undatedExcluded).toEqual(ZERO);
    expect(whole.perDay.find((row) => row.day === 'unknown')?.tokens).toBe(800);
  });

  it('carries the dollars of undated usage that a rate could still price', () => {
    // Undated usage is unpriced by rule today (no timestamp, no dated rate),
    // so the cost of the excluded part is a true zero and not a dropped field.
    const summary = scoped({ from: '2026-07-11' });
    expect(summary.scope.undatedExcluded.costUsd).toBe(0);
    expect(summary.scope.undatedExcluded.unpricedTokens).toBe(summary.scope.undatedExcluded.tokens);
  });

  it('narrows every figure but the per-project list to one project', () => {
    const whole = getCostSummary(temp.db, 10);
    const a = scoped({ project: 'proj-a' });
    expect(a.scope).toEqual({ from: null, to: null, project: 'proj-a', undatedExcluded: ZERO });
    expect(a.totals.tokens).toBe(2_100_300);
    expect(a.totals.costUsd).toBeCloseTo(25, 9);
    expect(a.totals.unpricedTokens).toBe(300);
    expect(a.perDay.map((row) => row.day)).toEqual([
      '2026-07-12',
      '2026-07-11',
      '2026-07-10',
      'unknown',
    ]);
    expect(a.sessionCount).toBe(2);
    expect(a.topSessions.map((row) => row.sessionId)).toEqual(['a1', 'a2']);
    expect(a.topSessions.every((row) => row.projectSlug === 'proj-a')).toBe(true);
    // The list a reader picks from keeps naming the other projects.
    expect(a.perProject).toEqual(whole.perProject);
  });

  it('applies the window and the project together', () => {
    const summary = scoped({ project: 'proj-b', from: '2026-07-11', to: '2026-07-11' });
    // c5 ($10) + c6 (400 unpriced).
    expect(summary.totals).toEqual({ tokens: 200_400, costUsd: 10, unpricedTokens: 400 });
    expect(summary.sessionCount).toBe(1);
    // Only proj-b's undated usage (c7) is "outside this window" for proj-b;
    // proj-a's c3 was never in this scope to begin with.
    expect(summary.scope.undatedExcluded).toEqual({
      tokens: 500,
      costUsd: 0,
      unpricedTokens: 500,
    });
    // The per-project list is the window's, not the project's.
    expect(summary.perProject.map((row) => row.projectSlug)).toEqual(['proj-a', 'proj-b']);
  });

  it('answers a project nobody has with zeros, not with an error', () => {
    const summary = scoped({ project: 'no-such-project' });
    expect(summary.scope.project).toBe('no-such-project');
    expect(summary.totals).toEqual(ZERO);
    expect(summary.perModel).toEqual([]);
    expect(summary.perDay).toEqual([]);
    expect(summary.topSessions).toEqual([]);
    expect(summary.sessionCount).toBe(0);
    expect(summary.hasMore).toBe(false);
    expect(summary.perProject).toHaveLength(3);
  });

  it('matches the project slug exactly - no prefix, no pattern, no case folding', () => {
    for (const project of ['proj', 'proj-%', 'PROJ-A', 'proj-a ', '%']) {
      expect(scoped({ project }).totals, project).toEqual(ZERO);
    }
  });

  it('counts the population in scope, and says when the slice is shorter', () => {
    const summary = scoped({ from: '2026-07-10', to: '2026-07-12' }, 2);
    expect(summary.sessionCount).toBe(5);
    expect(summary.topSessions).toHaveLength(2);
    expect(summary.hasMore).toBe(true);
    const one = scoped({ from: '2026-07-12', to: '2026-07-12' }, 2);
    expect(one.sessionCount).toBe(2);
    expect(one.hasMore).toBe(false);
  });

  it('counts the lower-bound caveats for the project and never for the window', () => {
    seedHonesty(temp.db);
    const facts = (summary: CostSummaryDto) => [
      summary.partialSessions,
      summary.usageRecordsDropped,
      summary.sessionsWithMalformedLines,
      summary.malformedLinesSkipped,
    ];
    expect(facts(getCostSummary(temp.db, 10))).toEqual([1, 4, 1, 2]);
    expect(facts(scoped({ project: 'proj-a' }))).toEqual([1, 0, 1, 2]);
    expect(facts(scoped({ project: 'proj-b' }))).toEqual([0, 4, 0, 0]);
    expect(facts(scoped({ project: 'no-such-project' }))).toEqual([0, 0, 0, 0]);
    // 2026-07-12 holds no usage of a1 or b1 at all. Their caveats still
    // count: what a partial session is missing cannot be dated out of a window.
    expect(facts(scoped({ from: '2026-07-12', to: '2026-07-12' }))).toEqual([1, 4, 1, 2]);
    expect(facts(scoped({ project: 'proj-b', from: '2026-07-12' }))).toEqual([0, 4, 0, 0]);
  });

  it('caches per scope: the same scope is a hit, another one is a scan', () => {
    const { probe, scans } = makeProbe();
    const whole = getCostSummary(temp.db, 10, probe);
    expect(scans()).toBe(1);
    // An equal filter built separately is the same scope.
    const first = getCostSummary(temp.db, 10, probe, { from: '2026-07-11', project: 'proj-a' });
    expect(scans()).toBe(2);
    const again = getCostSummary(temp.db, 10, probe, { project: 'proj-a', from: '2026-07-11' });
    expect(scans()).toBe(2);
    expect(again).toBe(first);
    // A scoped answer is never served for the whole corpus, or the reverse.
    expect(first.totals.costUsd).not.toBe(whole.totals.costUsd);
    expect(getCostSummary(temp.db, 10, probe).totals.costUsd).toBeCloseTo(38, 9);
    expect(scans()).toBe(3);
    // `from` and `to` holding the same day in swapped positions are different
    // scopes, and so are a project and a day that happen to be spelled alike.
    getCostSummary(temp.db, 10, probe, { from: '2026-07-11' });
    getCostSummary(temp.db, 10, probe, { to: '2026-07-11' });
    getCostSummary(temp.db, 10, probe, { project: '2026-07-11' });
    expect(scans()).toBe(6);
  });
});

describe('isUtcDay', () => {
  it('accepts days the calendar has', () => {
    for (const day of ['2026-07-11', '2024-02-29', '1970-01-01', '9999-12-31']) {
      expect(isUtcDay(day), day).toBe(true);
    }
  });

  it('refuses days it does not have, and anything that is not a day', () => {
    for (const day of [
      '2026-02-30',
      '2026-02-29',
      '2026-13-01',
      '2026-00-10',
      '2026-07-00',
      '2026-07-32',
      '2026-7-1',
      '20260711',
      '2026-07-11T00:00:00Z',
      'unknown',
      '',
    ]) {
      expect(isUtcDay(day), day).toBe(false);
    }
  });
});

describe('/api/cost/summary scope parameters', () => {
  let temp: TempDb;
  let app: FastifyInstance;
  const get = (query: string) =>
    app.inject({ method: 'GET', url: `/api/cost/summary${query}`, headers: AUTH });

  beforeEach(async () => {
    temp = createMigratedTempDb();
    seed(temp.db);
    app = buildServer({ token: TEST_TOKEN, schemaVersion: 7, db: temp.db });
    await app.ready();
  });

  afterEach(async () => {
    await app.close();
    temp.cleanup();
  });

  it('serves the scope it applied, beside the figures', async () => {
    const response = await get('?from=2026-07-11&to=2026-07-11&project=proj-b');
    expect(response.statusCode).toBe(200);
    const body = response.json() as CostSummaryDto;
    expect(body.scope).toEqual({
      from: '2026-07-11',
      to: '2026-07-11',
      project: 'proj-b',
      undatedExcluded: { tokens: 500, costUsd: 0, unpricedTokens: 500 },
    });
    expect(body.totals).toEqual({ tokens: 200_400, costUsd: 10, unpricedTokens: 400 });
    expect(body.perProject.map((row) => row.projectSlug)).toEqual(['proj-a', 'proj-b']);
  });

  it('serves the whole corpus with a null scope when no parameter is sent', async () => {
    const body = (await get('')).json() as CostSummaryDto;
    expect(body.scope).toEqual({ from: null, to: null, project: null, undatedExcluded: ZERO });
    expect(body.totals.costUsd).toBeCloseTo(38, 9);
    expect(body.perProject).toHaveLength(3);
  });

  it('still requires auth with scope parameters', async () => {
    const response = await app.inject({
      method: 'GET',
      url: '/api/cost/summary?project=proj-a',
    });
    expect(response.statusCode).toBe(401);
  });

  it('refuses a day the calendar does not have, naming the parameter', async () => {
    for (const [query, name] of [
      ['?from=2026-02-30', 'from'],
      ['?to=2026-13-01', 'to'],
      ['?from=2026-07-10&to=2026-06-31', 'to'],
    ] as const) {
      const response = await get(query);
      expect(response.statusCode, query).toBe(400);
      expect(response.json().error, query).toBe(
        `The \`${name}\` parameter must be a UTC calendar day, YYYY-MM-DD.`,
      );
    }
  });

  it('refuses a day that is not spelled YYYY-MM-DD', async () => {
    for (const query of [
      '?from=2026-7-1',
      '?to=20260711',
      '?from=2026-07-11T00:00:00Z',
      '?from=today',
      '?to=',
    ]) {
      const response = await get(query);
      expect(response.statusCode, query).toBe(400);
    }
  });

  it('refuses a window that is inside out rather than answering it as empty', async () => {
    const response = await get('?from=2026-07-12&to=2026-07-10');
    expect(response.statusCode).toBe(400);
    expect(response.json().error).toBe('The `from` day must not be after the `to` day.');
    // A one-day window is not inside out.
    expect((await get('?from=2026-07-11&to=2026-07-11')).statusCode).toBe(200);
  });

  it('refuses an empty or oversized project', async () => {
    expect((await get('?project=')).statusCode).toBe(400);
    expect((await get(`?project=${'p'.repeat(5000)}`)).statusCode).toBe(400);
  });

  it('treats a project as data: SQL in it selects nothing and breaks nothing', async () => {
    const response = await get(`?project=${encodeURIComponent("proj-a' OR '1'='1")}`);
    expect(response.statusCode).toBe(200);
    const body = response.json() as CostSummaryDto;
    expect(body.totals).toEqual(ZERO);
    expect(body.partialSessions).toBe(0);
    // The table is still there and still whole.
    expect((await get('')).json().totals.tokens).toBe(3_801_200);
  });
});
