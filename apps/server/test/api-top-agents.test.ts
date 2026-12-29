/**
 * UX-7 (2026-12-24) - GET /api/cost/top-agents: the agents that burned the
 * most tokens inside the cost page's scope.
 *
 * Seeded output rates: claude-fable-5 $50, claude-sonnet-5 $10,
 * claude-haiku-4-5-20251001 $5, claude-opus-4-8 $25 per Mtok. Every row below
 * is output tokens, so each figure is checkable by hand from those numbers.
 *
 * The base corpus, on the UTC days D1 = 2026-07-10 and D2 = 2026-07-11:
 * - s-alpha (proj-alpha): m-alpha 3 Mtok on fable at D1; a-alpha 1 Mtok on
 *   sonnet at D1 and 4 Mtok on haiku in the last millisecond of D2.
 * - s-beta (proj-beta): m-beta 2 Mtok on opus at D2; idle-beta, no usage.
 */
import type { FastifyInstance } from 'fastify';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { TopAgentsDto } from '@agenthropic/shared';
import type { SqliteDatabase } from '../src/db/connection';
import { buildServer } from '../src/server';
import { createMigratedTempDb, TEST_TOKEN, type TempDb } from './helpers';

const AUTH = { authorization: `Bearer ${TEST_TOKEN}` };
const URL = '/api/cost/top-agents';
const D1 = '2026-07-10';
const D2 = '2026-07-11';
const AT1 = `${D1}T01:00:00.000Z`;
const AT2 = `${D2}T23:59:59.999Z`;
const FABLE = 'claude-fable-5';
const SONNET = 'claude-sonnet-5';
const HAIKU = 'claude-haiku-4-5-20251001';
const OPUS = 'claude-opus-4-8';
const MTOK = 1_000_000;
const NO_UNDATED = { tokens: 0, costUsd: 0, unpricedTokens: 0 };

function insertSession(db: SqliteDatabase, id: string, project: string): void {
  db.prepare(
    `INSERT INTO sessions (id, project_slug, started_at, last_activity_at, status)
     VALUES (?, ?, ?, ?, 'active')`,
  ).run(id, project, AT1, AT2);
}

function insertAgent(db: SqliteDatabase, id: string, sessionId: string): void {
  db.prepare(
    `INSERT INTO agents (id, session_id, type, subagent_type, status, parent_agent_id, first_seen_at, last_seen_at)
     VALUES (?, ?, 'main', NULL, 'completed', NULL, ?, ?)`,
  ).run(id, sessionId, AT1, AT2);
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
  insertAgent(db, 'm-alpha', 's-alpha');
  insertAgent(db, 'a-alpha', 's-alpha');
  insertUsage(db, 's-alpha', 'm-alpha', 'alpha-main', FABLE, AT1, 3 * MTOK);
  insertUsage(db, 's-alpha', 'a-alpha', 'alpha-sub-1', SONNET, AT1);
  insertUsage(db, 's-alpha', 'a-alpha', 'alpha-sub-2', HAIKU, AT2, 4 * MTOK);

  insertSession(db, 's-beta', 'proj-beta');
  insertAgent(db, 'm-beta', 's-beta');
  insertAgent(db, 'idle-beta', 's-beta');
  insertUsage(db, 's-beta', 'm-beta', 'beta-main', OPUS, AT2, 2 * MTOK);
}

/** One line per listed agent: id, tokens, dollars. */
const figures = (body: TopAgentsDto) =>
  body.entries.map((entry) => [entry.id, entry.totalTokens, entry.costUsd]);

describe('GET /api/cost/top-agents', () => {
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

  const get = async (query = ''): Promise<TopAgentsDto> => {
    const response = await app.inject({ method: 'GET', url: `${URL}${query}`, headers: AUTH });
    expect(response.statusCode).toBe(200);
    return response.json<TopAgentsDto>();
  };

  it('requires auth', async () => {
    const response = await app.inject({ method: 'GET', url: URL });
    expect(response.statusCode).toBe(401);
  });

  it('answers an empty corpus with an empty ranking', async () => {
    expect(await get()).toEqual({
      entries: [],
      rankedCount: 0,
      zeroUsageCount: 0,
      scope: { from: null, to: null, project: null, undatedExcluded: NO_UNDATED },
    });
  });

  it('without a scope ranks every agent by tokens, heaviest first', async () => {
    seed(temp.db);
    const body = await get();
    expect(figures(body)).toEqual([
      ['a-alpha', 5 * MTOK, 30],
      ['m-alpha', 3 * MTOK, 150],
      ['m-beta', 2 * MTOK, 50],
    ]);
    // Heaviest model first, as the DAG lists them.
    expect(body.entries[0]).toMatchObject({
      sessionId: 's-alpha',
      models: [HAIKU, SONNET],
      unpricedTokens: 0,
    });
    expect(body.rankedCount).toBe(3);
    expect(body.zeroUsageCount).toBe(1);
  });

  it('serves the status source and the ending of a listed agent (ST-1)', async () => {
    seed(temp.db);
    temp.db
      .prepare(
        `UPDATE agents SET status_source = 'sidecar', status_at = ?, ended_as = 'killed'
         WHERE id = 'a-alpha'`,
      )
      .run(AT2);
    const [killed, unwritten] = (await get()).entries;
    expect(killed).toMatchObject({ statusSource: 'sidecar', statusAt: AT2, endedAs: 'killed' });
    expect(unwritten).toMatchObject({ statusSource: null, statusAt: null, endedAs: null });
  });

  it("carries how each agent's session was paid for", async () => {
    seed(temp.db);
    temp.db.exec(`UPDATE sessions SET credential_kind = 'api_key' WHERE id = 's-alpha'`);
    const kinds = async () =>
      (await get()).entries.map((entry) => [entry.id, entry.credentialKind]);
    expect(await kinds()).toEqual([
      ['a-alpha', 'api_key'],
      ['m-alpha', 'api_key'],
      ['m-beta', 'not_recorded'],
    ]);
    // An agent whose session has no row: nothing says how it was paid for.
    temp.db.pragma('foreign_keys = OFF');
    temp.db.exec(`DELETE FROM sessions WHERE id = 's-alpha'`);
    expect(await kinds()).toEqual([
      ['a-alpha', 'not_recorded'],
      ['m-alpha', 'not_recorded'],
      ['m-beta', 'not_recorded'],
    ]);
  });

  it('counts only the usage inside the window, both days inclusive', async () => {
    seed(temp.db);
    const first = await get(`?to=${D1}`);
    expect(figures(first)).toEqual([
      ['m-alpha', 3 * MTOK, 150],
      ['a-alpha', MTOK, 10],
    ]);
    expect(first.entries[1]?.models).toEqual([SONNET]);
    // m-beta ran, but not in this window.
    expect(first.zeroUsageCount).toBe(2);
    expect(first.scope).toEqual({
      from: null,
      to: D1,
      project: null,
      undatedExcluded: NO_UNDATED,
    });

    expect(figures(await get(`?from=${D2}&to=${D2}`))).toEqual([
      ['a-alpha', 4 * MTOK, 20],
      ['m-beta', 2 * MTOK, 50],
    ]);
  });

  it('ranks one project, and counts only its agents', async () => {
    seed(temp.db);
    const body = await get('?project=proj-beta');
    expect(figures(body)).toEqual([['m-beta', 2 * MTOK, 50]]);
    expect(body.rankedCount).toBe(1);
    expect(body.zeroUsageCount).toBe(1);
    expect(body.scope.project).toBe('proj-beta');
  });

  it('applies a window and a project together', async () => {
    seed(temp.db);
    expect(figures(await get(`?from=${D2}&project=proj-alpha`))).toEqual([
      ['a-alpha', 4 * MTOK, 20],
    ]);
  });

  it('answers a project nobody worked in with an empty ranking', async () => {
    seed(temp.db);
    const body = await get('?project=nowhere');
    expect(body).toMatchObject({ entries: [], rankedCount: 0, zeroUsageCount: 0 });
  });

  it('cuts the list at topN and still reports how many were ranked', async () => {
    seed(temp.db);
    const body = await get('?topN=1');
    expect(figures(body)).toEqual([['a-alpha', 5 * MTOK, 30]]);
    expect(body.rankedCount).toBe(3);
  });

  it('breaks a tie in tokens by cost, even across the cut', async () => {
    insertSession(temp.db, 's-tie', 'proj-tie');
    // Inserted cheapest first and named so that no id order hides the cost rule.
    for (const [id, model] of [
      ['a-cheap', HAIKU],
      ['b-middle', SONNET],
      ['c-dear', FABLE],
    ] as const) {
      insertAgent(temp.db, id, 's-tie');
      insertUsage(temp.db, 's-tie', id, `use-${id}`, model, AT1);
    }
    expect(figures(await get('?topN=1'))).toEqual([['c-dear', MTOK, 50]]);
    expect((await get()).entries.map((entry) => entry.id)).toEqual([
      'c-dear',
      'b-middle',
      'a-cheap',
    ]);
  });

  it('breaks a tie in tokens and cost by agent id in byte order', async () => {
    insertSession(temp.db, 's-tie', 'proj-tie');
    for (const id of ['b', 'a', 'B']) {
      insertAgent(temp.db, id, 's-tie');
      insertUsage(temp.db, 's-tie', id, `use-${id}`, SONNET, AT1);
    }
    expect((await get()).entries.map((entry) => entry.id)).toEqual(['B', 'a', 'b']);
  });

  it('counts undated usage without a window, and reports it as left out of one', async () => {
    seed(temp.db);
    insertUsage(temp.db, 's-beta', 'idle-beta', 'undated', SONNET, null, 7 * MTOK);

    const all = await get();
    // No date, no dated price: the tokens rank and are named unpriced.
    expect(all.entries[0]).toMatchObject({
      id: 'idle-beta',
      totalTokens: 7 * MTOK,
      costUsd: 0,
      unpricedTokens: 7 * MTOK,
    });
    expect(all.scope.undatedExcluded).toEqual(NO_UNDATED);

    const windowed = await get(`?from=${D1}`);
    expect(windowed.entries.map((entry) => entry.id)).not.toContain('idle-beta');
    expect(windowed.scope.undatedExcluded).toEqual({
      tokens: 7 * MTOK,
      costUsd: 0,
      unpricedTokens: 7 * MTOK,
    });
    // The undated usage belongs to the other project.
    expect((await get(`?from=${D1}&project=proj-alpha`)).scope.undatedExcluded).toEqual(NO_UNDATED);
  });

  it('gives an agent only the usage of its own session', async () => {
    seed(temp.db);
    // The same agent id on another session's row is that session's
    // unattributed usage, never this agent's.
    insertUsage(temp.db, 's-beta', 'm-alpha', 'foreign', FABLE, AT1, 9 * MTOK);
    insertUsage(temp.db, 's-beta', 'm-alpha', 'foreign-undated', FABLE, null, 9 * MTOK);
    const body = await get(`?from=${D1}`);
    expect(body.rankedCount).toBe(3);
    expect(body.entries.find((entry) => entry.id === 'm-alpha')?.totalTokens).toBe(3 * MTOK);
    expect(body.scope.undatedExcluded).toEqual(NO_UNDATED);
  });

  it.each(['topN=0', 'topN=101', 'topN=1.5', 'topN=many'])('refuses %s', async (query) => {
    const response = await app.inject({ method: 'GET', url: `${URL}?${query}`, headers: AUTH });
    expect(response.statusCode).toBe(400);
  });

  it.each(['from=yesterday', `from=${D2}&to=${D1}`, 'to=2026-02-30'])(
    'refuses the window %s',
    async (query) => {
      const response = await app.inject({ method: 'GET', url: `${URL}?${query}`, headers: AUTH });
      expect(response.statusCode).toBe(400);
    },
  );
});
