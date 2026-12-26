/**
 * CST-5 (2026-12-26) - GET /api/cost/delegation-leakage: subagent usage that
 * ran on the same model as the subagent's parent.
 *
 * Seeded output rates: claude-fable-5 $50, claude-sonnet-5 $10,
 * claude-haiku-4-5-20251001 $5 per Mtok. Every row below is output tokens, so
 * each figure is checkable by hand from those numbers.
 *
 * The base corpus, on the UTC days D1 = 2026-07-10 and D2 = 2026-07-11:
 * - s-alpha (proj-alpha): the main agent on fable, 5 Mtok at D1.
 *   - same (Explore): 1 Mtok on fable at D1, 2 Mtok on sonnet at D2.
 *   - other (no type): 3 Mtok on sonnet at D1.
 *   - nested (Plan), a child of `other`: 1 Mtok on sonnet at D2.
 * - s-beta (proj-beta): the main agent on haiku, 1 Mtok at D2.
 *   - cheap (Explore): 4 Mtok on haiku at D2.
 */
import type { FastifyInstance } from 'fastify';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { MAX_LEAKAGE_AGENT_TYPES, type DelegationLeakageDto } from '@agenthropic/shared';
import { getDelegationLeakage } from '../src/api/queries';
import type { SqliteDatabase } from '../src/db/connection';
import { loadPricing } from '../src/db/pricing';
import { buildServer } from '../src/server';
import { createMigratedTempDb, TEST_TOKEN, type TempDb } from './helpers';

const AUTH = { authorization: `Bearer ${TEST_TOKEN}` };
const URL = '/api/cost/delegation-leakage';
const D1 = '2026-07-10';
const D2 = '2026-07-11';
const AT1 = `${D1}T01:00:00.000Z`;
const AT2 = `${D2}T23:59:59.999Z`;
const FABLE = 'claude-fable-5';
const SONNET = 'claude-sonnet-5';
const HAIKU = 'claude-haiku-4-5-20251001';
const MTOK = 1_000_000;

function insertSession(db: SqliteDatabase, id: string, project: string): void {
  db.prepare(
    `INSERT INTO sessions (id, project_slug, started_at, last_activity_at, status)
     VALUES (?, ?, ?, ?, 'active')`,
  ).run(id, project, AT1, AT2);
}

/** A main agent when `parent` is absent; a subagent otherwise. */
function insertAgent(
  db: SqliteDatabase,
  sessionId: string,
  id: string,
  parent?: string | null,
  agentType: string | null = null,
): void {
  db.prepare(
    `INSERT INTO agents (id, session_id, type, subagent_type, status, parent_agent_id, first_seen_at, last_seen_at)
     VALUES (?, ?, ?, ?, 'completed', ?, ?, ?)`,
  ).run(id, sessionId, parent === undefined ? 'main' : 'subagent', agentType, parent, AT1, AT2);
}

function insertUsage(
  db: SqliteDatabase,
  sessionId: string,
  agentId: string,
  messageId: string,
  model: string,
  occurredAt: string | null,
  tokens = MTOK,
): void {
  db.prepare(
    `INSERT INTO token_usage (session_id, agent_id, message_id, model, bucket, tokens, is_compaction_baseline, occurred_at)
     VALUES (?, ?, ?, ?, 'output', ?, 0, ?)`,
  ).run(sessionId, agentId, messageId, model, tokens, occurredAt);
}

function seed(db: SqliteDatabase): void {
  insertSession(db, 's-alpha', 'proj-alpha');
  insertAgent(db, 's-alpha', 'm-alpha');
  insertAgent(db, 's-alpha', 'same', 'm-alpha', 'Explore');
  insertAgent(db, 's-alpha', 'other', 'm-alpha');
  insertAgent(db, 's-alpha', 'nested', 'other', 'Plan');
  insertUsage(db, 's-alpha', 'm-alpha', 'alpha-main', FABLE, AT1, 5 * MTOK);
  insertUsage(db, 's-alpha', 'same', 'same-1', FABLE, AT1);
  insertUsage(db, 's-alpha', 'same', 'same-2', SONNET, AT2, 2 * MTOK);
  insertUsage(db, 's-alpha', 'other', 'other-1', SONNET, AT1, 3 * MTOK);
  insertUsage(db, 's-alpha', 'nested', 'nested-1', SONNET, AT2);

  insertSession(db, 's-beta', 'proj-beta');
  insertAgent(db, 's-beta', 'm-beta');
  insertAgent(db, 's-beta', 'cheap', 'm-beta', 'Explore');
  insertUsage(db, 's-beta', 'm-beta', 'beta-main', HAIKU, AT2);
  insertUsage(db, 's-beta', 'cheap', 'cheap-1', HAIKU, AT2, 4 * MTOK);
}

const figures = (agents: number, mtok: number, costUsd: number, unpricedMtok = 0) => ({
  agents,
  tokens: mtok * MTOK,
  costUsd,
  unpricedTokens: unpricedMtok * MTOK,
});

const ALL_ZERO = {
  ...figures(0, 0, 0),
  subagentTokens: 0,
  unresolvedTokens: 0,
  unresolvedAgents: 0,
  isEstimate: true,
  basis: 'stored-usage-rows',
  byModel: [],
  byAgentType: [],
  agentTypeCount: 0,
};

const scopeOf = (scope: { from?: string; to?: string; project?: string } = {}, undated = 0) => ({
  from: scope.from ?? null,
  to: scope.to ?? null,
  project: scope.project ?? null,
  undatedExcluded: { tokens: undated, costUsd: 0, unpricedTokens: undated },
});

describe('GET /api/cost/delegation-leakage (CST-5)', () => {
  let temp: TempDb;
  let app: FastifyInstance;

  beforeEach(async () => {
    temp = createMigratedTempDb();
    app = buildServer({ token: TEST_TOKEN, schemaVersion: 7, db: temp.db });
    await app.ready();
  });

  afterEach(async () => {
    await app.close();
    temp.cleanup();
  });

  const read = async (query = ''): Promise<DelegationLeakageDto> => {
    const response = await app.inject({ method: 'GET', url: `${URL}${query}`, headers: AUTH });
    expect(response.statusCode).toBe(200);
    return response.json();
  };

  it('refuses a request without the token', async () => {
    expect((await app.inject({ method: 'GET', url: URL })).statusCode).toBe(401);
  });

  it('answers zeros on an empty ledger', async () => {
    expect(await read()).toEqual({ ...ALL_ZERO, scope: scopeOf() });
  });

  it('counts per message, against the nearest ancestor, at the stored prices', async () => {
    seed(temp.db);
    expect(await read()).toEqual({
      ...ALL_ZERO,
      // same-1 ($50), nested-1 against `other`, not the main agent ($10), and
      // cheap-1 ($20). Not same-2 or other-1: their parent ran on fable.
      ...figures(3, 6, 80),
      subagentTokens: 11 * MTOK,
      byModel: [
        { model: HAIKU, ...figures(1, 4, 20) },
        { model: FABLE, ...figures(1, 1, 50) },
        { model: SONNET, ...figures(1, 1, 10) },
      ],
      byAgentType: [
        { agentType: 'Explore', ...figures(2, 5, 70) },
        { agentType: 'Plan', ...figures(1, 1, 10) },
      ],
      agentTypeCount: 2,
      scope: scopeOf(),
    });
  });

  it('keeps the usage of a day window, and the parent model of the whole session', async () => {
    seed(temp.db);
    const day1 = await read(`?from=${D1}&to=${D1}`);
    expect(day1).toMatchObject({ ...figures(1, 1, 50), subagentTokens: 4 * MTOK });
    expect(day1.scope).toEqual(scopeOf({ from: D1, to: D1 }));
    // `other` has no usage on D2, and nested-1 is still compared with it.
    const day2 = await read(`?from=${D2}`);
    expect(day2).toMatchObject({ ...figures(2, 5, 30), subagentTokens: 7 * MTOK });
    expect(await read(`?to=${D1}`)).toMatchObject({ ...figures(1, 1, 50) });
  });

  it('keeps the sessions of one project', async () => {
    seed(temp.db);
    const beta = await read('?project=proj-beta');
    expect(beta).toMatchObject({ ...figures(1, 4, 20), subagentTokens: 4 * MTOK });
    expect(beta.scope).toEqual(scopeOf({ project: 'proj-beta' }));
    expect(await read('?project=nobody')).toEqual({
      ...ALL_ZERO,
      scope: scopeOf({ project: 'nobody' }),
    });
    expect(await read(`?project=proj-alpha&from=${D2}`)).toMatchObject(figures(1, 1, 10));
  });

  it('never guesses the model of a parent that has none', async () => {
    insertSession(temp.db, 's-orphan', 'proj');
    insertAgent(temp.db, 's-orphan', 'orphan', null, 'Explore');
    insertAgent(temp.db, 's-orphan', 'idle', null, 'Explore');
    insertUsage(temp.db, 's-orphan', 'orphan', 'orphan-1', FABLE, AT1);
    insertUsage(temp.db, 's-orphan', 'orphan', 'orphan-2', FABLE, AT1, 0);
    expect(await read()).toEqual({
      ...ALL_ZERO,
      subagentTokens: MTOK,
      unresolvedTokens: MTOK,
      unresolvedAgents: 1,
      scope: scopeOf(),
    });
  });

  it('ignores <synthetic> rows of the parent and usage of another session', async () => {
    seed(temp.db);
    insertUsage(temp.db, 's-beta', 'm-beta', 'beta-synthetic', '<synthetic>', AT2, 9 * MTOK);
    // Names an agent of s-alpha: unattributed usage of s-beta, no subagent's.
    insertUsage(temp.db, 's-beta', 'same', 'stray', HAIKU, AT2, 9 * MTOK);
    expect(await read('?project=proj-beta')).toMatchObject({
      ...figures(1, 4, 20),
      subagentTokens: 4 * MTOK,
    });
  });

  it('reports tokens no price covers instead of a $0', async () => {
    insertSession(temp.db, 's-new', 'proj');
    insertAgent(temp.db, 's-new', 'm-new');
    insertAgent(temp.db, 's-new', 'sub-new', 'm-new');
    insertUsage(temp.db, 's-new', 'm-new', 'new-main', 'model-nobody-priced', AT1);
    insertUsage(temp.db, 's-new', 'sub-new', 'new-sub', 'model-nobody-priced', AT1, 2 * MTOK);
    const answer = await read();
    expect(answer).toMatchObject(figures(1, 2, 0, 2));
    expect(answer.byAgentType).toEqual([{ agentType: null, ...figures(1, 2, 0, 2) }]);
  });

  it('counts undated usage unpriced over all time, and outside every window', async () => {
    seed(temp.db);
    insertUsage(temp.db, 's-beta', 'cheap', 'cheap-undated', HAIKU, null, MTOK);
    expect(await read('?project=proj-beta')).toMatchObject({
      ...figures(1, 5, 20, 1),
      subagentTokens: 5 * MTOK,
      scope: scopeOf({ project: 'proj-beta' }),
    });
    expect(await read(`?project=proj-beta&from=${D2}`)).toMatchObject({
      ...figures(1, 4, 20),
      subagentTokens: 4 * MTOK,
      scope: scopeOf({ project: 'proj-beta', from: D2 }, MTOK),
    });
  });

  it('lists at most MAX_LEAKAGE_AGENT_TYPES types and says how many there are', async () => {
    insertSession(temp.db, 's-types', 'proj');
    insertAgent(temp.db, 's-types', 'm-types');
    insertUsage(temp.db, 's-types', 'm-types', 'types-main', SONNET, AT1);
    const count = MAX_LEAKAGE_AGENT_TYPES + 2;
    for (let index = 0; index < count; index += 1) {
      const name = String(index).padStart(2, '0');
      // The first one inserted is stored without a type.
      insertAgent(temp.db, 's-types', `t-${name}`, 'm-types', index === 0 ? null : `type-${name}`);
      insertUsage(temp.db, 's-types', `t-${name}`, `use-${name}`, SONNET, AT1);
    }
    const answer = await read();
    expect(answer.agentTypeCount).toBe(count);
    expect(answer.agents).toBe(count);
    // Equal tokens: by name, the missing one first.
    expect(answer.byAgentType.map((row) => row.agentType)).toEqual([
      null,
      ...Array.from({ length: MAX_LEAKAGE_AGENT_TYPES - 1 }, (_, index) => {
        return `type-${String(index + 1).padStart(2, '0')}`;
      }),
    ]);
  });

  it.each([
    ['?from=2026-7-1', 'a malformed day'],
    ['?from=2026-02-30', 'a day the calendar does not have'],
    [`?from=${D2}&to=${D1}`, 'a window that ends before it starts'],
    ['?project=', 'an empty project'],
    [`?project=${'p'.repeat(5000)}`, 'a project past the length bound'],
  ])('refuses %s with a 400 (%s)', async (query) => {
    const response = await app.inject({ method: 'GET', url: `${URL}${query}`, headers: AUTH });
    expect(response.statusCode).toBe(400);
  });

  it('binds the project instead of reading it as SQL', async () => {
    seed(temp.db);
    const answer = await read(`?project=${encodeURIComponent("' OR 1=1 --")}`);
    expect(answer.subagentTokens).toBe(0);
  });

  it('reads a session again only when its rows changed or a price did', () => {
    seed(temp.db);
    const reads: string[] = [];
    const probe = { onSessionRead: (sessionId: string) => reads.push(sessionId) };
    const pricing = loadPricing(temp.db);
    const first = getDelegationLeakage(temp.db, pricing, {}, probe);
    expect(getDelegationLeakage(temp.db, pricing, {}, probe)).toEqual(first);
    expect(reads.splice(0)).toEqual(['s-alpha', 's-beta']);

    insertUsage(temp.db, 's-beta', 'cheap', 'cheap-2', HAIKU, AT2);
    expect(getDelegationLeakage(temp.db, pricing, {}, probe).tokens).toBe(7 * MTOK);
    expect(reads.splice(0)).toEqual(['s-beta']);

    expect(getDelegationLeakage(temp.db, [], undefined, probe)).toMatchObject({
      costUsd: 0,
      unpricedTokens: 7 * MTOK,
    });
    expect(reads).toEqual(['s-alpha', 's-beta']);
  });
});
