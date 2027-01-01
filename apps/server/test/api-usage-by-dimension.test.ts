/**
 * DIM-5, DIM-6 (2026-12-30) - GET /api/cost/by-dimension: the usage of a day window,
 * split by the label its messages were spent under.
 *
 * Seeded output rates: claude-sonnet-5 $10, claude-haiku-4-5-20251001 $5 per
 * Mtok. Every row below is output tokens unless it says otherwise, so each
 * figure is checkable by hand from those numbers.
 *
 * The base corpus, on the UTC days D1 = 2026-07-10 and D2 = 2026-07-11:
 * - s-alpha (proj-alpha, subscription login): the main agent and `helper`.
 *   - a-1: main, sonnet, D1, 1 Mtok output and 1 Mtok input, tidy-notes.
 *   - a-2: helper, sonnet, D2, 2 Mtok, tidy-notes.
 *   - a-3: main, sonnet, D2, 1 Mtok, a label row whose skill is NULL.
 *   - a-4: main, sonnet, D2, 1 Mtok, no label row at all.
 * - s-beta (proj-beta, API key): the main agent only.
 *   - b-1: haiku, D2, 1 Mtok, tidy-notes.
 *   - b-2: haiku, D2, 6 Mtok, water-plants.
 */
import type { FastifyInstance } from 'fastify';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  MAIN_AGENT_VALUE,
  MAX_DIMENSION_VALUES,
  USAGE_DIMENSIONS,
  UsageByDimensionSchema,
  type UsageByDimensionDto,
  type UsageDimension,
} from '@agenthropic/shared';
import { getCostSummary, getUsageByDimension } from '../src/api/queries';
import { datedInWindowSql } from '../src/api/read-models/shared';
import { usageByDimensionSql } from '../src/api/read-models/usage-dimensions';
import type { SqliteDatabase } from '../src/db/connection';
import { buildServer } from '../src/server';
import { createMigratedTempDb, TEST_TOKEN, type TempDb } from './helpers';

const AUTH = { authorization: `Bearer ${TEST_TOKEN}` };
const ROUTE = '/api/cost/by-dimension?dimension=skill';
const D1 = '2026-07-10';
const D2 = '2026-07-11';
const AT1 = `${D1}T01:00:00.000Z`;
const AT2 = `${D2}T23:59:59.999Z`;
const SONNET = 'claude-sonnet-5';
const HAIKU = 'claude-haiku-4-5-20251001';
const MTOK = 1_000_000;
const NOW = Date.parse('2026-07-11T12:00:00.000Z');

interface Usage {
  readonly session: string;
  readonly agent: string | null;
  readonly id: string;
  readonly model: string;
  readonly at: string | null;
  readonly mtok?: number;
  readonly bucket?: string;
}

function insertUsage(db: SqliteDatabase, usage: Usage): void {
  db.prepare(
    `INSERT INTO token_usage (session_id, agent_id, message_id, model, bucket, tokens, is_compaction_baseline, occurred_at)
     VALUES (?, ?, ?, ?, ?, ?, 0, ?)`,
  ).run(
    usage.session,
    usage.agent,
    usage.id,
    usage.model,
    usage.bucket ?? 'output',
    (usage.mtok ?? 1) * MTOK,
    usage.at,
  );
}

interface Labels {
  readonly agent_type?: string;
  readonly request_source?: string;
  readonly effort?: string;
  readonly mcp_server?: string;
  readonly mcp_tool?: string;
}

/** The labels of one message; what is left out is NULL, as the parser stores it. */
function labels(db: SqliteDatabase, messageId: string, given: Labels): void {
  db.prepare(
    `INSERT INTO usage_attribution (message_id, agent_type, request_source, effort, mcp_server, mcp_tool)
     VALUES (?, ?, ?, ?, ?, ?)`,
  ).run(
    messageId,
    given.agent_type ?? null,
    given.request_source ?? null,
    given.effort ?? null,
    given.mcp_server ?? null,
    given.mcp_tool ?? null,
  );
}

function label(db: SqliteDatabase, messageId: string, skill: string | null): void {
  db.prepare('INSERT INTO usage_attribution (message_id, skill, effort) VALUES (?, ?, ?)').run(
    messageId,
    skill,
    'high',
  );
}

function insertSession(
  db: SqliteDatabase,
  id: string,
  project: string,
  credential: string,
  agents: readonly string[],
): void {
  db.prepare(
    `INSERT INTO sessions (id, project_slug, started_at, last_activity_at, status, credential_kind)
     VALUES (?, ?, ?, ?, 'active', ?)`,
  ).run(id, project, AT1, AT2, credential);
  for (const [index, agent] of agents.entries()) {
    db.prepare(
      `INSERT INTO agents (id, session_id, type, status, parent_agent_id, first_seen_at, last_seen_at)
       VALUES (?, ?, ?, 'completed', ?, ?, ?)`,
    ).run(agent, id, index === 0 ? 'main' : 'subagent', index === 0 ? null : agents[0], AT1, AT2);
  }
}

function seed(db: SqliteDatabase): void {
  insertSession(db, 's-alpha', 'proj-alpha', 'subscription_login', ['m-alpha', 'helper']);
  const alpha = { session: 's-alpha', agent: 'm-alpha', model: SONNET };
  insertUsage(db, { ...alpha, id: 'a-1', at: AT1 });
  insertUsage(db, { ...alpha, id: 'a-1', at: AT1, bucket: 'input' });
  insertUsage(db, { ...alpha, id: 'a-2', at: AT2, agent: 'helper', mtok: 2 });
  insertUsage(db, { ...alpha, id: 'a-3', at: AT2 });
  insertUsage(db, { ...alpha, id: 'a-4', at: AT2 });
  label(db, 'a-1', 'tidy-notes');
  label(db, 'a-2', 'tidy-notes');
  label(db, 'a-3', null);

  insertSession(db, 's-beta', 'proj-beta', 'api_key', ['m-beta']);
  const beta = { session: 's-beta', agent: 'm-beta', model: HAIKU, at: AT2 };
  insertUsage(db, { ...beta, id: 'b-1' });
  insertUsage(db, { ...beta, id: 'b-2', mtok: 6 });
  label(db, 'b-1', 'tidy-notes');
  label(db, 'b-2', 'water-plants');
}

const NOTHING = {
  tokens: 0,
  costUsd: 0,
  unpricedTokens: 0,
  credentialTokens: { subscriptionLogin: 0, apiKey: 0, notRecorded: 0 },
  messages: 0,
  sessions: 0,
  agents: 0,
  lastAt: null,
  models: [],
};

const onModel = (model: string, mtok: number, messages: number) => ({
  model,
  tokens: mtok * MTOK,
  messages,
});

const paidBy = (subscriptionLogin: number, apiKey: number, notRecorded = 0) => ({
  subscriptionLogin: subscriptionLogin * MTOK,
  apiKey: apiKey * MTOK,
  notRecorded: notRecorded * MTOK,
});

describe('GET /api/cost/by-dimension (DIM-5, DIM-6)', () => {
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

  const get = async (query: string): Promise<UsageByDimensionDto> => {
    const url = `/api/cost/by-dimension?${query}`;
    const response = await app.inject({ method: 'GET', url, headers: AUTH });
    expect(response.statusCode).toBe(200);
    return response.json();
  };
  const read = (query = `&from=${D1}`) => get(`dimension=skill${query}`);

  /** The names, with the not-recorded line last, and their Mtok. */
  const split = (answer: UsageByDimensionDto) => [
    ...answer.values.map(({ value, tokens }) => [value, tokens / MTOK]),
    [null, answer.notRecorded.tokens / MTOK],
  ];

  it('refuses a request without the token', async () => {
    expect((await app.inject({ method: 'GET', url: ROUTE })).statusCode).toBe(401);
  });

  it('answers zeros on an empty ledger', async () => {
    expect(await read()).toEqual({
      dimension: 'skill',
      total: NOTHING,
      notRecorded: NOTHING,
      values: [],
      valueCount: 0,
      scope: {
        from: D1,
        to: null,
        project: null,
        undatedExcluded: { tokens: 0, costUsd: 0, unpricedTokens: 0 },
      },
    });
  });

  it('splits the window by skill, at the stored prices and by credential', async () => {
    seed(temp.db);
    expect(await read()).toEqual({
      dimension: 'skill',
      total: {
        tokens: 13 * MTOK,
        // Sonnet: 5 Mtok output at $10 and 1 Mtok input at its own rate. Haiku: 7 at $5.
        costUsd: expect.closeTo(sonnetInputUsd(temp.db) + 50 + 35, 9),
        unpricedTokens: 0,
        credentialTokens: paidBy(6, 7),
        messages: 6,
        sessions: 2,
        agents: 3,
        lastAt: AT2,
        models: [onModel(HAIKU, 7, 2), onModel(SONNET, 6, 4)],
      },
      notRecorded: {
        tokens: 2 * MTOK,
        costUsd: 20,
        unpricedTokens: 0,
        credentialTokens: paidBy(2, 0),
        messages: 2,
        sessions: 1,
        agents: 1,
        lastAt: AT2,
        models: [onModel(SONNET, 2, 2)],
      },
      values: [
        {
          value: 'water-plants',
          tokens: 6 * MTOK,
          costUsd: 30,
          unpricedTokens: 0,
          credentialTokens: paidBy(0, 6),
          messages: 1,
          sessions: 1,
          agents: 1,
          lastAt: AT2,
          models: [onModel(HAIKU, 6, 1)],
        },
        {
          value: 'tidy-notes',
          tokens: 5 * MTOK,
          costUsd: expect.closeTo(sonnetInputUsd(temp.db) + 30 + 5, 9),
          unpricedTokens: 0,
          credentialTokens: paidBy(4, 1),
          messages: 3,
          sessions: 2,
          agents: 3,
          lastAt: AT2,
          models: [onModel(SONNET, 4, 2), onModel(HAIKU, 1, 1)],
        },
      ],
      valueCount: 2,
      scope: {
        from: D1,
        to: null,
        project: null,
        undatedExcluded: { tokens: 0, costUsd: 0, unpricedTokens: 0 },
      },
    });
  });

  describe.each(USAGE_DIMENSIONS)('by %s', (dimension) => {
    it.each([
      ['every day', { from: D1 }],
      ['the first day', { from: D1, to: D1 }],
      ['up to the last day', { to: D2 }],
      ['one project', { from: D1, project: 'proj-alpha' }],
    ])("adds up to the ledger's own total over %s", async (_name, filter) => {
      seed(temp.db);
      // Usage of a session with no row of its own, and tokens nothing can price.
      insertUsage(temp.db, { session: 's-gone', agent: null, id: 'g-1', model: SONNET, at: AT1 });
      insertUsage(temp.db, {
        session: 's-alpha',
        agent: 'm-alpha',
        id: 'a-5',
        model: 'some-unknown-model',
        at: AT1,
      });
      label(temp.db, 'a-5', 'tidy-notes');
      // Every label at once, on a message of two buckets.
      const both = { session: 's-alpha', agent: 'helper', id: 'a-6', model: HAIKU, at: AT1 };
      insertUsage(temp.db, both);
      insertUsage(temp.db, { ...both, bucket: 'input', mtok: 3 });
      labels(temp.db, 'a-6', {
        agent_type: 'Gardener',
        request_source: 'agent:builtin',
        effort: 'low',
        mcp_server: 'garden',
        mcp_tool: 'water',
      });

      const query = new URLSearchParams({ dimension, ...filter }).toString();
      const answer = await get(query);
      const { totals } = getCostSummary(temp.db, 1, undefined, filter);
      expect(answer.dimension).toBe(dimension);
      expect(answer.total).toMatchObject({
        tokens: totals.tokens,
        unpricedTokens: totals.unpricedTokens,
      });
      expect(answer.total.costUsd).toBeCloseTo(totals.costUsd, 9);
      const parts = [...answer.values, answer.notRecorded];
      for (const field of ['tokens', 'costUsd', 'unpricedTokens', 'messages'] as const) {
        const sum = parts.reduce((added, part) => added + part[field], 0);
        expect(sum, field).toBeCloseTo(answer.total[field], 9);
      }
      for (const part of [answer.total, ...parts]) {
        for (const field of ['tokens', 'messages'] as const) {
          const sum = part.models.reduce((added, model) => added + model[field], 0);
          expect(sum, `models, ${field}`).toBe(part[field]);
        }
      }
      expect(answer.total.tokens).toBeGreaterThan(0);
      expect(answer.values.length).toBeGreaterThan(0);
    });
  });

  it('takes the agent type from the message, then from the agent, and names the main agent', async () => {
    insertSession(temp.db, 's-a', 'proj', 'not_recorded', ['m-a', 'typed', 'untyped']);
    temp.db.prepare(`UPDATE agents SET subagent_type = 'my-gardener' WHERE id = 'typed'`).run();
    const spend = (id: string, agent: string | null, mtok: number, session = 's-a') =>
      insertUsage(temp.db, { session, agent, id, model: SONNET, at: AT1, mtok });
    spend('labelled', 'untyped', 32);
    labels(temp.db, 'labelled', { agent_type: 'Explore', request_source: 'agent:builtin' });
    spend('custom', 'typed', 16);
    labels(temp.db, 'custom', { request_source: 'agent:custom' });
    spend('no-label-row', 'typed', 8);
    spend('main', 'm-a', 4);
    labels(temp.db, 'main', { request_source: 'sdk' });
    // Stored nowhere: an agent without a type, no agent, and a session without a row.
    spend('untyped', 'untyped', 2);
    spend('nobody', null, 1);
    spend('gone', 'm-a', 0.5, 's-gone');

    const answer = await get(`dimension=agent_type&from=${D1}`);
    expect(split(answer)).toEqual([
      ['Explore', 32],
      ['my-gardener', 24],
      [MAIN_AGENT_VALUE, 4],
      [null, 3.5],
    ]);
    expect(answer.values[1]).toMatchObject({ messages: 2, agents: 1 });
  });

  it('names an MCP tool with its server, and keeps a half-recorded one honest', async () => {
    insertSession(temp.db, 's-a', 'proj', 'not_recorded', ['m-a']);
    const spend = (id: string, mtok: number, given: Labels) => {
      insertUsage(temp.db, { session: 's-a', agent: 'm-a', id, model: SONNET, at: AT1, mtok });
      labels(temp.db, id, given);
    };
    spend('1', 16, { mcp_server: 'garden', mcp_tool: 'list' });
    spend('2', 8, { mcp_server: 'kitchen', mcp_tool: 'list' });
    spend('3', 4, { mcp_tool: 'list' });
    spend('4', 2, { mcp_server: 'garden' });
    spend('5', 1, {});
    expect(split(await get(`dimension=mcp_tool&from=${D1}`))).toEqual([
      ['garden/list', 16],
      ['kitchen/list', 8],
      ['/list', 4],
      [null, 3],
    ]);
    expect(split(await get(`dimension=mcp_server&from=${D1}`))).toEqual([
      ['garden', 18],
      ['kitchen', 8],
      [null, 5],
    ]);
  });

  it('splits each effort level by model', async () => {
    insertSession(temp.db, 's-a', 'proj', 'not_recorded', ['m-a']);
    const spend = (id: string, model: string, mtok: number, effort?: string) => {
      insertUsage(temp.db, { session: 's-a', agent: 'm-a', id, model, at: AT1, mtok });
      if (effort !== undefined) labels(temp.db, id, { effort });
    };
    spend('1', SONNET, 1, 'high');
    spend('2', SONNET, 1, 'high');
    spend('3', HAIKU, 2, 'high');
    spend('4', HAIKU, 1, 'low');
    spend('5', SONNET, 1);
    const answer = await get(`dimension=effort&from=${D1}`);
    expect(answer.values.map(({ value, models }) => [value, models])).toEqual([
      // Equal tokens: by name.
      ['high', [onModel(HAIKU, 2, 1), onModel(SONNET, 2, 2)]],
      ['low', [onModel(HAIKU, 1, 1)]],
    ]);
    expect(answer.notRecorded.models).toEqual([onModel(SONNET, 1, 1)]);
  });

  it('counts a session without a row as not recorded, and no agent for it', async () => {
    seed(temp.db);
    insertUsage(temp.db, {
      session: 's-gone',
      agent: 'm-alpha',
      id: 'g-1',
      model: SONNET,
      at: AT1,
    });
    label(temp.db, 'g-1', 'read-tea-leaves');
    const answer = await read();
    expect(answer.values.find(({ value }) => value === 'read-tea-leaves')).toMatchObject({
      credentialTokens: paidBy(0, 0, 1),
      sessions: 1,
      agents: 0,
    });
  });

  it('keeps the newest instant of a name, whatever order its rows come in', async () => {
    insertSession(temp.db, 's-a', 'proj', 'not_recorded', ['m-a']);
    insertSession(temp.db, 's-b', 'proj', 'not_recorded', ['m-b']);
    insertUsage(temp.db, { session: 's-a', agent: 'm-a', id: '1', model: SONNET, at: AT2 });
    insertUsage(temp.db, { session: 's-b', agent: 'm-b', id: '2', model: SONNET, at: AT1 });
    expect((await read()).notRecorded.lastAt).toBe(AT2);
  });

  it('keeps the messages of the window days, both ends included', async () => {
    seed(temp.db);
    expect(split(await read(`&from=${D1}&to=${D1}`))).toEqual([
      ['tidy-notes', 2],
      [null, 0],
    ]);
    expect(split(await read(`&from=${D2}&to=${D2}`))).toEqual([
      ['water-plants', 6],
      ['tidy-notes', 3],
      [null, 2],
    ]);
  });

  it('keeps the sessions of one project, and echoes it', async () => {
    seed(temp.db);
    const answer = await read(`&from=${D1}&project=proj-beta`);
    expect(split(answer)).toEqual([
      ['water-plants', 6],
      ['tidy-notes', 1],
      [null, 0],
    ]);
    expect(answer.scope.project).toBe('proj-beta');
  });

  it('reads the last seven UTC days when no day is asked for, and says so', () => {
    seed(temp.db);
    const main = { session: 's-alpha', agent: 'm-alpha', model: SONNET };
    insertUsage(temp.db, { ...main, id: 'edge', at: '2026-07-05T00:00:00.000Z', mtok: 10 });
    insertUsage(temp.db, { ...main, id: 'old', at: '2026-07-04T23:59:59.999Z', mtok: 100 });
    const answer = getUsageByDimension(temp.db, 'skill', {}, NOW);
    expect(answer.scope).toMatchObject({ from: '2026-07-05', to: D2 });
    expect(answer.total.tokens).toBe(23 * MTOK);
  });

  it('excludes tomorrow by default but leaves an explicit start open-ended', () => {
    seed(temp.db);
    const main = { session: 's-alpha', agent: 'm-alpha', model: SONNET };
    const tomorrow = '2026-07-12T00:00:00.000Z';
    insertUsage(temp.db, { ...main, id: 'future', at: tomorrow, mtok: 100 });
    label(temp.db, 'future', 'future-only');

    const filter = { project: 'proj-alpha' };
    const recent = getUsageByDimension(temp.db, 'skill', filter, NOW);
    expect(recent.total).toMatchObject({ tokens: 6 * MTOK, lastAt: AT2 });
    expect(split(recent)).toEqual([
      ['tidy-notes', 4],
      [null, 2],
    ]);

    const open = getUsageByDimension(temp.db, 'skill', { ...filter, from: D1 }, NOW);
    expect(open.scope.to).toBeNull();
    expect(open.total).toMatchObject({ tokens: 106 * MTOK, lastAt: tomorrow });
    expect(split(open)).toContainEqual(['future-only', 100]);
  });

  it('uses the clock of the server for that default', async () => {
    const before = Date.now();
    const { from } = (await read('')).scope;
    const day = (at: number) => new Date(at - 6 * 86_400_000).toISOString().slice(0, 10);
    expect([day(before), day(Date.now())]).toContain(from);
  });

  it('leaves undated usage out and reports it, inside the project', async () => {
    seed(temp.db);
    insertUsage(temp.db, { session: 's-beta', agent: 'm-beta', id: 'u', model: HAIKU, at: null });
    const none = { tokens: 0, costUsd: 0, unpricedTokens: 0 };
    const answer = await read();
    expect(answer.total.tokens).toBe(13 * MTOK);
    expect(answer.scope.undatedExcluded).toEqual({ ...none, tokens: MTOK, unpricedTokens: MTOK });
    const alpha = await read(`&from=${D1}&project=proj-alpha`);
    expect(alpha.scope.undatedExcluded).toEqual(none);
  });

  it('counts tokens without a price as unpriced, never as $0 spend', async () => {
    insertSession(temp.db, 's-a', 'proj', 'api_key', ['m-a']);
    insertUsage(temp.db, { session: 's-a', agent: 'm-a', id: '1', model: 'mystery', at: AT1 });
    label(temp.db, '1', 'tidy-notes');
    expect((await read()).values[0]).toMatchObject({
      tokens: MTOK,
      costUsd: 0,
      unpricedTokens: MTOK,
    });
  });

  it('lists a bounded number of names and says how many there are', async () => {
    insertSession(temp.db, 's-a', 'proj', 'not_recorded', ['m-a']);
    for (let index = 0; index <= MAX_DIMENSION_VALUES; index += 1) {
      const id = `m-${String(index).padStart(2, '0')}`;
      insertUsage(temp.db, { session: 's-a', agent: 'm-a', id, model: SONNET, at: AT1 });
      label(temp.db, id, `skill-${String(index).padStart(2, '0')}`);
    }
    const answer = await read();
    expect(answer.values).toHaveLength(MAX_DIMENSION_VALUES);
    // Equal tokens: by name, so the cut falls on the last one.
    expect(answer.values.at(0)?.value).toBe('skill-00');
    expect(answer.values.at(-1)?.value).toBe(`skill-${MAX_DIMENSION_VALUES - 1}`);
    expect(answer.valueCount).toBe(MAX_DIMENSION_VALUES + 1);
    expect(answer.total.tokens).toBe((MAX_DIMENSION_VALUES + 1) * MTOK);
  });

  it('shows a changed label on the next request', async () => {
    seed(temp.db);
    await read();
    temp.db
      .prepare(`UPDATE usage_attribution SET skill = 'renamed' WHERE message_id = 'b-2'`)
      .run();
    expect(split(await read())[0]).toEqual(['renamed', 6]);
  });

  it.each([
    ['/api/cost/by-dimension', 'no dimension'],
    ['/api/cost/by-dimension?dimension=colour', 'an unknown dimension'],
    ['/api/cost/by-dimension?dimension=skill%20FROM%20x', 'SQL in place of a dimension'],
    [`${ROUTE}&from=2026-7-1`, 'a malformed day'],
    [`${ROUTE}&from=2026-02-30`, 'a day the calendar does not have'],
    [`${ROUTE}&from=${D2}&to=${D1}`, 'a window that ends before it starts'],
    [`${ROUTE}&project=`, 'an empty project'],
    [`${ROUTE}&project=${'p'.repeat(5000)}`, 'a project past the length bound'],
  ])('refuses %s with a 400 (%s)', async (url) => {
    expect((await app.inject({ method: 'GET', url, headers: AUTH })).statusCode).toBe(400);
  });

  it('binds the project instead of reading it as SQL', async () => {
    seed(temp.db);
    const answer = await read(`&from=${D1}&project=${encodeURIComponent("' OR 1=1 --")}`);
    expect(answer.total.tokens).toBe(0);
  });

  it('accepts exactly the dimensions the contract names', () => {
    // A union of one literal is that literal; of several, an `anyOf`.
    const { dimension } = UsageByDimensionSchema.properties;
    const literals = 'anyOf' in dimension ? dimension.anyOf : [dimension];
    expect((literals as { const: string }[]).map((literal) => literal.const)).toEqual([
      ...USAGE_DIMENSIONS,
    ]);
  });

  it.each(
    USAGE_DIMENSIONS.flatMap((dimension): [UsageDimension, boolean][] => [
      [dimension, false],
      [dimension, true],
    ]),
  )('walks the window, not the labels or a session (%s, project: %s)', (dimension, scoped) => {
    const dated = datedInWindowSql({ from: D1 });
    const plan = temp.db
      .prepare<unknown[], { detail: string }>(
        `EXPLAIN QUERY PLAN ${usageByDimensionSql(dimension, dated.sql, scoped)}`,
      )
      .all(...dated.params, ...(scoped ? ['proj-alpha'] : []))
      .map(({ detail }) => detail);
    expect(plan).toContainEqual(
      expect.stringMatching(/^SEARCH tu USING INDEX idx_token_usage_occurred_at_id \(occurred_at>/),
    );
    expect(plan).toContainEqual(
      expect.stringMatching(/^SEARCH ua USING PRIMARY KEY \(message_id=\?\)/),
    );
  });
});

/** The seeded price of the one input Mtok of `a-1`, in dollars. */
function sonnetInputUsd(db: SqliteDatabase): number {
  const row = db
    .prepare(
      `SELECT usd_per_mtok AS usd FROM model_pricing
       WHERE model = ? AND bucket = 'input' AND effective_from <= ?
       ORDER BY effective_from DESC LIMIT 1`,
    )
    .get(SONNET, AT1) as { usd: number };
  return row.usd;
}
