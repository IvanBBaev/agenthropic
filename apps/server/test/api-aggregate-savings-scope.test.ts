/**
 * R21 remainder (2026-12-24) - GET /api/cost/delegation-savings inside the
 * cost page's scope: a project, an inclusive window of UTC days, or both.
 *
 * Seeded output rates (WP-C1, migrations 7 and 20): claude-fable-5 $50,
 * claude-sonnet-5 $10, claude-haiku-4-5-20251001 $5, claude-opus-4-8 $25 per
 * Mtok. Every figure below is checkable by hand from those four numbers.
 *
 * The base corpus, all on two UTC days D1 = 2026-07-10 and D2 = 2026-07-11:
 * - s-alpha (proj-alpha): main on fable at D1; subagent a-alpha runs 1 Mtok
 *   on sonnet at D1 and again at D2. Each day: $10 actual, $50 hypothetical,
 *   $40 saved. On D2 the main agent has no usage, and the subagent still
 *   prices against fable: the top-tier model comes from the whole session.
 * - s-beta (proj-beta): main on fable and subagent a-beta 1 Mtok on haiku,
 *   both at D2: $5 actual, $50 hypothetical, $45 saved.
 * - s-solo (proj-alpha): a main agent only, at D1 - a measured zero.
 * All time: $25 actual, $150 hypothetical, $125 saved.
 */
import type { FastifyInstance } from 'fastify';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { AggregateDelegationSavingsDto } from '@agenthropic/shared';
import { getAggregateDelegationSavings, type DelegationSavingsProbe } from '../src/api/queries';
import { MAX_CACHED_SAVINGS_WINDOWS } from '../src/api/read-models/savings';
import type { SqliteDatabase } from '../src/db/connection';
import { loadPricing } from '../src/db/pricing';
import { buildServer } from '../src/server';
import { createMigratedTempDb, TEST_TOKEN, type TempDb } from './helpers';

const AUTH = { authorization: `Bearer ${TEST_TOKEN}` };
const URL = '/api/cost/delegation-savings';
const D1 = '2026-07-10';
const D2 = '2026-07-11';
const AT1 = `${D1}T01:00:00.000Z`;
const AT2 = `${D2}T23:59:59.999Z`;

function insertSession(db: SqliteDatabase, id: string, project: string): void {
  db.prepare(
    `INSERT INTO sessions (id, project_slug, started_at, last_activity_at, status)
     VALUES (?, ?, ?, ?, 'active')`,
  ).run(id, project, AT1, AT2);
}

function insertAgent(
  db: SqliteDatabase,
  id: string,
  sessionId: string,
  type: 'main' | 'subagent' | null,
  parent: string | null,
): void {
  db.prepare(
    `INSERT INTO agents (id, session_id, type, subagent_type, status, parent_agent_id, first_seen_at, last_seen_at)
     VALUES (?, ?, ?, NULL, 'completed', ?, ?, ?)`,
  ).run(id, sessionId, type, parent, AT1, AT2);
}

function insertUsage(
  db: SqliteDatabase,
  sessionId: string,
  agentId: string,
  messageId: string,
  model: string,
  occurredAt: string | null,
  tokens = 1_000_000,
): void {
  db.prepare(
    `INSERT INTO token_usage (session_id, agent_id, message_id, model, bucket, tokens, is_compaction_baseline, occurred_at)
     VALUES (?, ?, ?, ?, 'output', ?, 0, ?)`,
  ).run(sessionId, agentId, messageId, model, tokens, occurredAt);
}

function seed(db: SqliteDatabase): void {
  insertSession(db, 's-alpha', 'proj-alpha');
  insertAgent(db, 'm-alpha', 's-alpha', 'main', null);
  insertAgent(db, 'a-alpha', 's-alpha', 'subagent', 'm-alpha');
  insertUsage(db, 's-alpha', 'm-alpha', 'alpha-main', 'claude-fable-5', AT1);
  insertUsage(db, 's-alpha', 'a-alpha', 'alpha-sub-1', 'claude-sonnet-5', AT1);
  insertUsage(db, 's-alpha', 'a-alpha', 'alpha-sub-2', 'claude-sonnet-5', AT2);

  insertSession(db, 's-beta', 'proj-beta');
  insertAgent(db, 'm-beta', 's-beta', 'main', null);
  insertAgent(db, 'a-beta', 's-beta', 'subagent', 'm-beta');
  insertUsage(db, 's-beta', 'm-beta', 'beta-main', 'claude-fable-5', AT2);
  insertUsage(db, 's-beta', 'a-beta', 'beta-sub', 'claude-haiku-4-5-20251001', AT2);

  insertSession(db, 's-solo', 'proj-alpha');
  insertAgent(db, 'm-solo', 's-solo', 'main', null);
  insertUsage(db, 's-solo', 'm-solo', 'solo-main', 'claude-fable-5', AT1);
}

const NO_UNDATED = { tokens: 0, costUsd: 0, unpricedTokens: 0 };

describe('/api/cost/delegation-savings inside a scope (HTTP)', () => {
  let temp: TempDb;
  let app: FastifyInstance;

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

  const get = async (query = ''): Promise<AggregateDelegationSavingsDto> => {
    const response = await app.inject({ method: 'GET', url: `${URL}${query}`, headers: AUTH });
    expect(response.statusCode).toBe(200);
    return response.json<AggregateDelegationSavingsDto>();
  };

  it('still requires auth with scope parameters', async () => {
    const response = await app.inject({ method: 'GET', url: `${URL}?project=proj-alpha` });
    expect(response.statusCode).toBe(401);
  });

  it('without scope parameters answers the whole corpus, all time, and echoes an empty scope', async () => {
    expect(await get()).toEqual({
      actualUsd: 25,
      hypotheticalUsd: 150,
      savingsUsd: 125,
      isEstimate: true,
      basis: 'stored-usage-rows',
      sessionsTotal: 3,
      sessionsWithSubagents: 2,
      sessionsPriced: 2,
      skippedSessionCount: 0,
      skippedSessions: [],
      subagentsPriced: 2,
      subagentsSkipped: 0,
      untypedAgents: 0,
      hypotheticalModels: ['claude-fable-5'],
      scope: { from: null, to: null, project: null, undatedExcluded: NO_UNDATED },
    });
  });

  it('serializes the unscoped figures first and adds the scope only at the end', async () => {
    const response = await app.inject({ method: 'GET', url: URL, headers: AUTH });
    const direct = getAggregateDelegationSavings(temp.db, loadPricing(temp.db));
    const figures: Partial<AggregateDelegationSavingsDto> = { ...direct };
    delete figures.scope;
    const prefix = JSON.stringify(figures).slice(0, -1);
    expect(response.body.startsWith(`${prefix},"scope":`)).toBe(true);
  });

  it('limits the estimate to one project', async () => {
    const body = await get('?project=proj-alpha');
    expect(body.actualUsd).toBeCloseTo(20, 9);
    expect(body.hypotheticalUsd).toBeCloseTo(100, 9);
    expect(body.savingsUsd).toBeCloseTo(80, 9);
    // s-alpha and s-solo are the project's sessions; only s-alpha delegated.
    expect(body.sessionsTotal).toBe(2);
    expect(body.sessionsWithSubagents).toBe(1);
    expect(body.sessionsPriced).toBe(1);
    expect(body.scope).toEqual({
      from: null,
      to: null,
      project: 'proj-alpha',
      undatedExcluded: NO_UNDATED,
    });
  });

  it('answers zeros, not an error, for a project no session carries', async () => {
    const body = await get('?project=proj-nowhere');
    expect(body.savingsUsd).toBe(0);
    expect(body.sessionsTotal).toBe(0);
    expect(body.sessionsWithSubagents).toBe(0);
  });

  it('counts only the usage dated inside a one-day window', async () => {
    const body = await get(`?from=${D1}&to=${D1}`);
    expect(body.actualUsd).toBeCloseTo(10, 9);
    expect(body.hypotheticalUsd).toBeCloseTo(50, 9);
    expect(body.savingsUsd).toBeCloseTo(40, 9);
    // Sessions with usage on D1: s-alpha and s-solo. s-beta has none.
    expect(body.sessionsTotal).toBe(2);
    expect(body.sessionsWithSubagents).toBe(1);
    expect(body.scope).toEqual({ from: D1, to: D1, project: null, undatedExcluded: NO_UNDATED });
  });

  it('includes the last instant of the `to` day and prices against the whole-session model', async () => {
    // s-alpha's D2 message is at 23:59:59.999 and its main agent has no D2
    // usage at all: the subagent is still compared against fable.
    const body = await get(`?from=${D2}&to=${D2}&project=proj-alpha`);
    expect(body.actualUsd).toBeCloseTo(10, 9);
    expect(body.hypotheticalUsd).toBeCloseTo(50, 9);
    expect(body.hypotheticalModels).toEqual(['claude-fable-5']);
    expect(body.sessionsTotal).toBe(1);
  });

  it('takes either bound alone, leaving the other side open', async () => {
    const fromD2 = await get(`?from=${D2}`);
    expect(fromD2.actualUsd).toBeCloseTo(15, 9);
    expect(fromD2.hypotheticalUsd).toBeCloseTo(100, 9);
    expect(fromD2.savingsUsd).toBeCloseTo(85, 9);
    expect(fromD2.sessionsWithSubagents).toBe(2);
    expect(fromD2.scope.to).toBeNull();
    const toD1 = await get(`?to=${D1}`);
    expect(toD1.actualUsd).toBeCloseTo(10, 9);
    expect(toD1.scope.from).toBeNull();
  });

  it('applies the project and the window together', async () => {
    const empty = await get(`?from=${D1}&to=${D1}&project=proj-beta`);
    expect(empty.savingsUsd).toBe(0);
    expect(empty.sessionsTotal).toBe(0);
    expect(empty.sessionsWithSubagents).toBe(0);
    const beta = await get(`?from=${D2}&to=${D2}&project=proj-beta`);
    expect(beta.actualUsd).toBeCloseTo(5, 9);
    expect(beta.savingsUsd).toBeCloseTo(45, 9);
    expect(beta.scope).toEqual({
      from: D2,
      to: D2,
      project: 'proj-beta',
      undatedExcluded: NO_UNDATED,
    });
  });

  it('sums to the all-time figures over disjoint windows that cover every day', async () => {
    const all = await get();
    const first = await get(`?to=${D1}`);
    const rest = await get(`?from=${D2}`);
    expect(first.actualUsd + rest.actualUsd).toBeCloseTo(all.actualUsd, 9);
    expect(first.hypotheticalUsd + rest.hypotheticalUsd).toBeCloseTo(all.hypotheticalUsd, 9);
    // Every subagent here is cheaper than its top-tier alternative on every
    // day, so the per-subagent floors add up too.
    expect(first.savingsUsd + rest.savingsUsd).toBeCloseTo(all.savingsUsd, 9);
  });

  it('counts a session as delegating in a window only when subagent usage falls in it', async () => {
    // Main usage on D1, subagent usage on D2 only.
    insertSession(temp.db, 's-late', 'proj-alpha');
    insertAgent(temp.db, 'm-late', 's-late', 'main', null);
    insertAgent(temp.db, 'a-late', 's-late', 'subagent', 'm-late');
    insertUsage(temp.db, 's-late', 'm-late', 'late-main', 'claude-fable-5', AT1);
    insertUsage(temp.db, 's-late', 'a-late', 'late-sub', 'claude-sonnet-5', AT2);
    // And a second subagent of s-alpha that only works on D2.
    insertAgent(temp.db, 'a-alpha-2', 's-alpha', 'subagent', 'm-alpha');
    insertUsage(temp.db, 's-alpha', 'a-alpha-2', 'alpha2-sub', 'claude-sonnet-5', AT2);

    const d1 = await get(`?from=${D1}&to=${D1}`);
    // s-late has usage on D1, so it is in the window's sessions - but not
    // among the delegating ones, and neither is a-alpha-2 among the subagents.
    expect(d1.sessionsTotal).toBe(3);
    expect(d1.sessionsWithSubagents).toBe(1);
    expect(d1.sessionsPriced).toBe(1);
    expect(d1.subagentsPriced).toBe(1);
    expect(d1.actualUsd).toBeCloseTo(10, 9);

    const d2 = await get(`?from=${D2}&to=${D2}`);
    expect(d2.sessionsWithSubagents).toBe(3);
    expect(d2.subagentsPriced).toBe(4);
  });

  it('leaves undated subagent usage out of a window and reports it in the scope', async () => {
    insertSession(temp.db, 's-undated', 'proj-alpha');
    insertAgent(temp.db, 'm-undated', 's-undated', 'main', null);
    insertAgent(temp.db, 'a-undated', 's-undated', 'subagent', 'm-undated');
    insertUsage(temp.db, 's-undated', 'm-undated', 'undated-main', 'claude-fable-5', AT1);
    insertUsage(temp.db, 's-undated', 'a-undated', 'undated-dated', 'claude-sonnet-5', AT2);
    insertUsage(temp.db, 's-undated', 'a-undated', 'undated-sub', 'claude-sonnet-5', null, 500_000);
    // Undated MAIN usage is not subagent usage: the estimate never prices it.
    insertUsage(temp.db, 's-undated', 'm-undated', 'undated-main-2', 'claude-fable-5', null, 7);

    // All time, the session is excluded whole and named, as it always was.
    const all = await get();
    expect(all.skippedSessions.map((skip) => skip.reason)).toEqual(['undated-usage']);
    expect(all.scope.undatedExcluded).toEqual(NO_UNDATED);

    const d2 = await get(`?from=${D2}&to=${D2}`);
    expect(d2.skippedSessionCount).toBe(0);
    // s-alpha's D2 message, s-beta, and s-undated's dated message.
    expect(d2.actualUsd).toBeCloseTo(25, 9);
    expect(d2.sessionsPriced).toBe(3);
    expect(d2.scope.undatedExcluded).toEqual({
      tokens: 500_000,
      costUsd: 0,
      unpricedTokens: 500_000,
    });
    // A window with no dated usage of that session still reports its undated
    // usage: it belongs to no day, so it is outside every window.
    const d1 = await get(`?from=${D1}&to=${D1}&project=proj-alpha`);
    expect(d1.scope.undatedExcluded.tokens).toBe(500_000);
    // Inside another project's scope it is not reported at all.
    const beta = await get(`?from=${D2}&project=proj-beta`);
    expect(beta.scope.undatedExcluded).toEqual(NO_UNDATED);
  });

  it('keeps an unpriceable message outside the window from poisoning the window', async () => {
    insertSession(temp.db, 's-bad', 'proj-alpha');
    insertAgent(temp.db, 'm-bad', 's-bad', 'main', null);
    insertAgent(temp.db, 'a-bad', 's-bad', 'subagent', 'm-bad');
    insertUsage(temp.db, 's-bad', 'm-bad', 'bad-main', 'claude-fable-5', AT1);
    insertUsage(temp.db, 's-bad', 'a-bad', 'bad-sub-1', 'no-such-model', AT1);
    insertUsage(temp.db, 's-bad', 'a-bad', 'bad-sub-2', 'claude-sonnet-5', AT2);

    const d1 = await get(`?from=${D1}&to=${D1}`);
    expect(d1.skippedSessionCount).toBe(1);
    expect(d1.skippedSessions[0]).toMatchObject({ sessionId: 's-bad', reason: 'unpriceable' });
    expect(d1.sessionsWithSubagents).toBe(2);

    const d2 = await get(`?from=${D2}&to=${D2}`);
    expect(d2.skippedSessionCount).toBe(0);
    expect(d2.sessionsPriced).toBe(3);
    expect(d2.actualUsd).toBeCloseTo(25, 9);
  });

  it('counts as skipped only the parentless subagents with usage inside the window', async () => {
    // Neither has an ancestor to take a top-tier model from, so neither can be
    // estimated; the second one did nothing on D1.
    insertAgent(temp.db, 'a-orphan-1', 's-alpha', 'subagent', null);
    insertAgent(temp.db, 'a-orphan-2', 's-alpha', 'subagent', null);
    insertUsage(temp.db, 's-alpha', 'a-orphan-1', 'orphan-1', 'claude-sonnet-5', AT1);
    insertUsage(temp.db, 's-alpha', 'a-orphan-2', 'orphan-2', 'claude-sonnet-5', AT2);

    expect((await get()).subagentsSkipped).toBe(2);
    const body = await get(`?from=${D1}&to=${D1}`);
    expect(body.subagentsSkipped).toBe(1);
    expect(body.subagentsPriced).toBe(1);
    expect(body.savingsUsd).toBeCloseTo(40, 9);
  });

  it('honours the routing override inside a scope', async () => {
    const body = await get(`?from=${D1}&to=${D1}&topTierModel=claude-opus-4-8`);
    expect(body.actualUsd).toBeCloseTo(10, 9);
    expect(body.hypotheticalUsd).toBeCloseTo(25, 9);
    expect(body.savingsUsd).toBeCloseTo(15, 9);
    expect(body.hypotheticalModels).toEqual(['claude-opus-4-8']);
  });

  it('counts untyped agents over the sessions the scope counts', async () => {
    insertAgent(temp.db, 'x-untyped', 's-beta', null, 'm-beta');
    expect((await get()).untypedAgents).toBe(1);
    expect((await get('?project=proj-beta')).untypedAgents).toBe(1);
    expect((await get('?project=proj-alpha')).untypedAgents).toBe(0);
    expect((await get(`?from=${D1}&to=${D1}`)).untypedAgents).toBe(0);
    expect((await get(`?from=${D2}`)).untypedAgents).toBe(1);
  });

  it.each([
    ['?from=2026-02-30', 'The `from` parameter must be a UTC calendar day, YYYY-MM-DD.'],
    ['?to=2026-13-01', 'The `to` parameter must be a UTC calendar day, YYYY-MM-DD.'],
    [`?from=${D2}&to=${D1}`, 'The `from` day must not be after the `to` day.'],
  ])('refuses %s with the cost summary sentence', async (query, error) => {
    const response = await app.inject({ method: 'GET', url: `${URL}${query}`, headers: AUTH });
    expect(response.statusCode).toBe(400);
    expect(response.json()).toEqual({ error });
  });

  it.each(['?from=2026-7-10', '?to=yesterday', '?project='])(
    'refuses the malformed %s with the uniform 400 shape',
    async (query) => {
      const response = await app.inject({ method: 'GET', url: `${URL}${query}`, headers: AUTH });
      expect(response.statusCode).toBe(400);
      expect(Object.keys(response.json())).toEqual(['error']);
    },
  );
});

describe('aggregate delegation savings - the cache inside a scope', () => {
  let temp: TempDb;

  beforeEach(() => {
    temp = createMigratedTempDb();
    seed(temp.db);
  });

  afterEach(() => {
    temp.cleanup();
  });

  const priced: string[] = [];
  const probe: DelegationSavingsProbe = {
    onSessionPriced(sessionId) {
      priced.push(sessionId);
    },
  };
  beforeEach(() => {
    priced.length = 0;
  });

  const read = (scope: { from?: string; to?: string; project?: string } = {}) =>
    getAggregateDelegationSavings(temp.db, loadPricing(temp.db), { scope }, probe);

  it('serves a project read from the unscoped outcomes and evicts no other session', () => {
    const all = read();
    expect(priced).toEqual(['s-alpha', 's-beta']);
    read({ project: 'proj-alpha' });
    expect(priced).toEqual(['s-alpha', 's-beta']);
    expect(read()).toEqual(all);
    expect(priced).toEqual(['s-alpha', 's-beta']);
  });

  it('reprices only the changed session, also through a project read', () => {
    read();
    temp.db.prepare(`UPDATE token_usage SET tokens = 2000000 WHERE message_id = 'beta-sub'`).run();
    const alpha = read({ project: 'proj-alpha' });
    expect(alpha.actualUsd).toBeCloseTo(20, 9);
    expect(priced).toEqual(['s-alpha', 's-beta']);
    const after = read();
    expect(priced).toEqual(['s-alpha', 's-beta', 's-beta']);
    expect(after.actualUsd).toBeCloseTo(30, 9);
  });

  it('keeps a map per day window, each served from cache on a repeat read', () => {
    read();
    const d1 = read({ from: D1, to: D1 });
    expect(priced).toEqual(['s-alpha', 's-beta', 's-alpha']);
    expect(read({ from: D1, to: D1 })).toEqual(d1);
    read();
    expect(priced).toEqual(['s-alpha', 's-beta', 's-alpha']);
    // Another window is another answer, never the first window's.
    const d2 = read({ from: D2, to: D2 });
    expect(d2.actualUsd).toBeCloseTo(15, 9);
    expect(d1.actualUsd).toBeCloseTo(10, 9);
  });

  it('reprices a windowed session when its rows change', () => {
    read({ from: D2, to: D2 });
    temp.db
      .prepare(`UPDATE token_usage SET tokens = 2000000 WHERE message_id = 'alpha-sub-2'`)
      .run();
    priced.length = 0;
    const after = read({ from: D2, to: D2 });
    expect(priced).toEqual(['s-alpha']);
    expect(after.actualUsd).toBeCloseTo(25, 9);
  });

  it('a windowed project read leaves the other project in the window map', () => {
    read({ from: D2 });
    read({ from: D2, project: 'proj-alpha' });
    read({ from: D2 });
    expect(priced).toEqual(['s-alpha', 's-beta']);
  });

  it('flushes every window when the pricing changes', () => {
    read();
    read({ from: D1, to: D1 });
    priced.length = 0;
    const pricing = loadPricing(temp.db).map((entry) => ({
      ...entry,
      usdPerMtok: entry.usdPerMtok * 2,
    }));
    getAggregateDelegationSavings(temp.db, pricing, { scope: { from: D1, to: D1 } }, probe);
    expect(priced).toEqual(['s-alpha']);
  });

  /** The `index`-th of a run of consecutive UTC days in `month` of 2026. */
  const dayOf = (month: string, index: number): string =>
    `2026-${month}-${String(index + 1).padStart(2, '0')}`;
  const WINDOWS = MAX_CACHED_SAVINGS_WINDOWS + 1;

  it(`keeps the all-time map and at most ${String(MAX_CACHED_SAVINGS_WINDOWS)} windows, oldest out first`, () => {
    read();
    // A window lists s-alpha only through a row dated in it, so give s-alpha
    // one message on each day for the windows to price.
    for (let index = 0; index < WINDOWS; index += 1) {
      const day = dayOf('08', index);
      insertUsage(
        temp.db,
        's-alpha',
        'a-alpha',
        `aug-${day}`,
        'claude-sonnet-5',
        `${day}T00:00:00.000Z`,
      );
    }
    read(); // the inserts moved s-alpha's stamp
    for (let index = 0; index < WINDOWS; index += 1) {
      read({ from: dayOf('08', index), to: dayOf('08', index) });
    }
    priced.length = 0;
    read();
    expect(priced).toEqual([]);
    read({ from: dayOf('08', WINDOWS - 1), to: dayOf('08', WINDOWS - 1) });
    expect(priced).toEqual([]);
    read({ from: dayOf('08', 0), to: dayOf('08', 0) });
    expect(priced).toEqual(['s-alpha']);
  });

  it('bounds the window maps also when no all-time read came first', () => {
    for (let index = 0; index < WINDOWS; index += 1) {
      const day = dayOf('09', index);
      insertUsage(
        temp.db,
        's-beta',
        'a-beta',
        `sep-${day}`,
        'claude-haiku-4-5-20251001',
        `${day}T00:00:00.000Z`,
      );
    }
    for (let index = 0; index < WINDOWS; index += 1) {
      read({ from: dayOf('09', index), to: dayOf('09', index) });
    }
    priced.length = 0;
    read({ from: dayOf('09', 1), to: dayOf('09', 1) });
    expect(priced).toEqual([]);
    read({ from: dayOf('09', 0), to: dayOf('09', 0) });
    expect(priced).toEqual(['s-beta']);
  });
});
