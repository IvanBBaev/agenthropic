/**
 * WP-U3 - /api/sessions list, detail and tree endpoints against a real
 * migrated temp-file database seeded by direct SQL. Every dollar asserted
 * here traces to seeded tokens x the WP-C1 seeded price rows
 * (claude-fable-5: input $10/Mtok, output $50/Mtok).
 */
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { buildServer } from '../src/server';
import type { SqliteDatabase } from '../src/db/connection';
import { AGENT_SPAWNS, mergeFacts } from '../src/db/identity-records';
import { MAX_ID_LENGTH } from '../src/limits';
import { createMigratedTempDb, TEST_TOKEN, type TempDb } from './helpers';

const AUTH = { authorization: `Bearer ${TEST_TOKEN}` };

function seed(db: SqliteDatabase): void {
  db.exec(`
    INSERT INTO sessions (id, project_slug, started_at, last_activity_at, status) VALUES
      ('session-a', 'proj-a', '2026-07-10T00:00:00Z', '2026-07-10T02:00:00Z', 'active'),
      ('session-b', 'proj-b', '2026-07-12T00:00:00Z', '2026-07-12T01:00:00Z', 'active');
    INSERT INTO agents (id, session_id, type, subagent_type, status, outcome_cause, parent_agent_id, first_seen_at, last_seen_at) VALUES
      ('a-main', 'session-a', 'main', NULL, 'working', NULL, NULL, '2026-07-10T00:00:00Z', '2026-07-10T02:00:00Z'),
      ('a-sub1', 'session-a', 'subagent', 'explorer', 'completed', 'user_interrupt', 'a-main', '2026-07-10T00:10:00Z', '2026-07-10T01:00:00Z'),
      ('a-sub2', 'session-a', 'subagent', NULL, NULL, 'concurrency_limit', 'a-main', '2026-07-10T00:20:00Z', '2026-07-10T00:30:00Z');
    INSERT INTO orchestration_edges (session_id, parent_agent_id, child_agent_id, source, instance, host_id, created_at) VALUES
      ('session-a', 'a-main', 'a-sub1', 'tool_use', 'default', 'host-1', '2026-07-10T00:10:00Z'),
      ('session-a', 'a-main', 'a-sub2', 'task_notification', 'default', 'host-1', '2026-07-10T00:20:00Z');
    INSERT INTO token_usage (session_id, agent_id, message_id, model, bucket, tokens, is_compaction_baseline, occurred_at) VALUES
      ('session-a', 'a-sub1', 'm1', 'claude-fable-5', 'input', 1000000, 0, '2026-07-10T01:00:00Z'),
      ('session-a', NULL, 'm2', 'claude-fable-5', 'output', 100000, 0, '2026-07-10T01:30:00Z'),
      ('session-a', 'a-sub1', 'm3', 'mystery-model', 'input', 500, 0, '2026-07-10T01:40:00Z'),
      ('session-a', 'a-sub1', 'm4', 'claude-fable-5', 'input', 250, 0, NULL),
      ('session-a', 'ghost-agent', 'm5', 'claude-fable-5', 'input', 111, 0, '2026-07-10T01:50:00Z');
  `);
}

describe('session endpoints (WP-U3)', () => {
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

  it('requires auth on every session route (401 without a token)', async () => {
    for (const url of [
      '/api/sessions',
      '/api/sessions/session-a',
      '/api/sessions/session-a/tree',
    ]) {
      const response = await app.inject({ method: 'GET', url });
      expect(response.statusCode).toBe(401);
      expect(response.json()).toEqual({ error: 'Unauthorized.' });
    }
  });

  it('says on the list, the detail and the tree how a session was paid for', async () => {
    temp.db.exec(`UPDATE sessions SET credential_kind = 'api_key' WHERE id = 'session-a'`);
    const read = async (url: string) =>
      (await app.inject({ method: 'GET', url, headers: AUTH })).json();
    const list = await read('/api/sessions');
    expect(
      list.sessions.map((s: { id: string; credentialKind: string }) => [s.id, s.credentialKind]),
    ).toEqual([
      ['session-b', 'not_recorded'],
      ['session-a', 'api_key'],
    ]);
    expect(await read('/api/sessions/session-a')).toMatchObject({ credentialKind: 'api_key' });
    expect(await read('/api/sessions/session-a/tree')).toMatchObject({ credentialKind: 'api_key' });
  });

  it('lists sessions recent-first with agent, token, cost and status rollups', async () => {
    const response = await app.inject({ method: 'GET', url: '/api/sessions', headers: AUTH });
    expect(response.statusCode).toBe(200);
    const body = response.json();
    expect(body.total).toBe(2);
    expect(body.limit).toBe(50); // schema default applied
    expect(body.offset).toBe(0);
    expect(body.sessions.map((s: { id: string }) => s.id)).toEqual(['session-b', 'session-a']);

    const [sessionB, sessionA] = body.sessions;
    // The empty session reports honest zeros, not absent fields.
    expect(sessionB).toMatchObject({
      projectSlug: 'proj-b',
      agentCount: 0,
      totalTokens: 0,
      totalCostUsd: 0,
      unpricedTokens: 0,
      statusCounts: { working: 0, waiting: 0, completed: 0, error: 0, unknown: 0 },
    });
    // m1 $10 + m2 $5 + m5 $0.00111; m3 (unknown model) and m4 (no timestamp)
    // stay unpriced - never silently $0-priced into the total silently.
    expect(sessionA.agentCount).toBe(3);
    expect(sessionA.totalTokens).toBe(1_100_861);
    expect(sessionA.totalCostUsd).toBeCloseTo(15.00111, 6);
    expect(sessionA.unpricedTokens).toBe(750);
    // The NULL-status agent lands in `unknown` - absence of status IS unknown.
    expect(sessionA.statusCounts).toEqual({
      working: 1,
      waiting: 0,
      completed: 1,
      error: 0,
      unknown: 1,
    });
    // D9: one bucket per persisted cause. a-main's NULL cause counts nowhere -
    // no outcome observed is not "succeeded" - so the buckets sum to 2 of 3.
    expect(sessionA.outcomeCauseCounts).toEqual({
      concurrency_limit: 1,
      user_interrupt: 1,
      permission_failed: 0,
      dispatch_unavailable: 0,
      terminated_early: 0,
      unclassified: 0,
    });
    // The agentless session reports all six buckets at zero, not an absent object.
    expect(sessionB.outcomeCauseCounts).toEqual({
      concurrency_limit: 0,
      user_interrupt: 0,
      permission_failed: 0,
      dispatch_unavailable: 0,
      terminated_early: 0,
      unclassified: 0,
    });
  });

  it('paginates with defaults, honors offset, and 400s above the caps', async () => {
    const page = await app.inject({
      method: 'GET',
      url: '/api/sessions?limit=1&offset=1',
      headers: AUTH,
    });
    const body = page.json();
    expect(body.sessions.map((s: { id: string }) => s.id)).toEqual(['session-a']);
    expect(body).toMatchObject({ total: 2, limit: 1, offset: 1 });

    const overLimit = await app.inject({
      method: 'GET',
      url: '/api/sessions?limit=1000',
      headers: AUTH,
    });
    expect(overLimit.statusCode).toBe(400);
    expect(overLimit.json().error).toContain('limit');

    const overOffset = await app.inject({
      method: 'GET',
      url: '/api/sessions?offset=2000000',
      headers: AUTH,
    });
    expect(overOffset.statusCode).toBe(400);

    const zeroLimit = await app.inject({
      method: 'GET',
      url: '/api/sessions?limit=0',
      headers: AUTH,
    });
    expect(zeroLimit.statusCode).toBe(400);
  });

  it('serves where a status comes from, and null for a row that holds none (ST-1)', async () => {
    temp.db.exec(`
      UPDATE sessions SET status_source = 'own_transcript', status_at = '2026-07-10T02:00:00Z'
        WHERE id = 'session-a';
      UPDATE agents SET status_source = 'parent_transcript', status_at = '2026-07-10T01:00:00Z',
        ended_as = 'killed' WHERE id = 'a-sub1';
      UPDATE agents SET status_source = 'watchdog' WHERE id = 'a-main';
    `);
    const get = async (url: string) =>
      (await app.inject({ method: 'GET', url, headers: AUTH })).json();

    const [sessionB, sessionA] = (await get('/api/sessions')).sessions;
    const stored = { statusSource: 'own_transcript', statusAt: '2026-07-10T02:00:00Z' };
    expect(sessionA).toMatchObject(stored);
    expect(sessionB).toMatchObject({ statusSource: null, statusAt: null });
    expect(await get('/api/sessions/session-a')).toMatchObject(stored);

    const tree = await get('/api/sessions/session-a/tree');
    const fields = new Map(
      tree.agents.map((agent: Record<string, unknown>) => [
        agent.id,
        [agent.status, agent.statusSource, agent.statusAt, agent.endedAs],
      ]),
    );
    expect(fields.get('a-sub1')).toEqual([
      'completed',
      'parent_transcript',
      '2026-07-10T01:00:00Z',
      'killed',
    ]);
    // A source without an instant keeps the instant null.
    expect(fields.get('a-main')).toEqual(['working', 'watchdog', null, null]);
    expect(fields.get('a-sub2')).toEqual([null, null, null, null]);
  });

  it('narrows the list by exact status and an id/project search, counting only matches (UX-12)', async () => {
    temp.db.exec(`
      INSERT INTO sessions (id, project_slug, started_at, last_activity_at, status) VALUES
        ('Session-C%', NULL, '2026-07-11T00:00:00Z', '2026-07-11T01:00:00Z', 'completed');
    `);
    const ids = async (query: string) => {
      const response = await app.inject({
        method: 'GET',
        url: `/api/sessions?${query}`,
        headers: AUTH,
      });
      expect(response.statusCode).toBe(200);
      const body = response.json();
      return { ids: body.sessions.map((s: { id: string }) => s.id), total: body.total };
    };

    expect(await ids('status=completed')).toEqual({ ids: ['Session-C%'], total: 1 });
    // Case-insensitive, and the project slug is searched as well as the id.
    expect(await ids('q=PROJ-A')).toEqual({ ids: ['session-a'], total: 1 });
    expect(await ids('q=session-')).toEqual({
      ids: ['session-b', 'Session-C%', 'session-a'],
      total: 3,
    });
    // `%` is matched literally, never as a LIKE wildcard.
    expect(await ids(`q=${encodeURIComponent('%')}`)).toEqual({ ids: ['Session-C%'], total: 1 });
    // The title is searched too - it is the name a reader remembers.
    temp.db.exec(`UPDATE sessions SET title = 'Fix 100% CPU in Watcher' WHERE id = 'session-a'`);
    expect(await ids('q=watcher')).toEqual({ ids: ['session-a'], total: 1 });
    expect(await ids(`q=${encodeURIComponent('100% cpu')}`)).toEqual({
      ids: ['session-a'],
      total: 1,
    });
    // So are the title the person set and the agent name. The generated title
    // still matches when another one is shown in its place.
    temp.db.exec(
      `UPDATE sessions SET custom_title = 'Hot loop', agent_name = 'Profiler' WHERE id = 'session-a'`,
    );
    for (const text of ['hot%20LOOP', 'profiler', 'watcher']) {
      expect(await ids(`q=${text}`)).toEqual({ ids: ['session-a'], total: 1 });
    }
    // Filters combine with AND, and pagination applies to the matching rows.
    expect(await ids('q=session&status=active&limit=1')).toEqual({ ids: ['session-b'], total: 2 });
    expect(await ids('q=proj-b&status=completed')).toEqual({ ids: [], total: 0 });

    for (const query of ['q=', 'status=', `q=${'x'.repeat(10_000)}`]) {
      const response = await app.inject({
        method: 'GET',
        url: `/api/sessions?${query}`,
        headers: AUTH,
      });
      expect(response.statusCode).toBe(400);
    }
  });

  it('narrows by exact project and by inclusive UTC days of the last activity (SES-1)', async () => {
    temp.db.exec(`
      INSERT INTO sessions (id, project_slug, started_at, last_activity_at, status) VALUES
        ('c-last-ms', 'proj-a-2', '2026-07-01T00:00:00Z', '2026-07-12T23:59:59.999Z', 'active'),
        ('d-next-day', 'proj-c', '2026-07-01T00:00:00Z', '2026-07-13T00:00:00Z', 'active'),
        ('e-offset', 'proj-c', NULL, '2026-07-12T23:30:00-01:00', 'active'),
        ('f-started-only', 'proj-c', '2026-07-11T05:00:00Z', NULL, 'active'),
        ('g-undated', NULL, NULL, NULL, 'active');
    `);
    const ids = async (query: string) => {
      const res = await app.inject({
        method: 'GET',
        url: `/api/sessions?${query}`,
        headers: AUTH,
      });
      expect(res.statusCode).toBe(200);
      const body = res.json();
      expect(body.total).toBe(body.sessions.length);
      return body.sessions.map((session: { id: string }) => session.id);
    };
    expect(await ids('project=proj-a')).toEqual(['session-a']);
    expect(await ids('project=PROJ-A')).toEqual([]);
    expect(await ids('from=2026-07-12&to=2026-07-12')).toEqual(['c-last-ms', 'session-b']);
    expect(await ids('from=2026-07-13')).toEqual(['e-offset', 'd-next-day']);
    expect(await ids('to=2026-07-11')).toEqual(['f-started-only', 'session-a']);
    expect(await ids('project=proj-c&to=2026-07-11&status=active')).toEqual(['f-started-only']);
  });

  it('orders by tokens, agents and duration, ties recent-first, across pages (SES-1)', async () => {
    temp.db.exec(`
      INSERT INTO sessions (id, project_slug, started_at, last_activity_at, status) VALUES
        ('c-long', 'p', '2026-07-01T00:00:00+02:00', '2026-07-01T00:00:00Z', 'active'),
        ('d-backwards', 'p', '2026-07-20T00:00:00Z', '2026-07-19T00:00:00Z', 'active'),
        ('e-undated', 'p', NULL, NULL, 'active');
      INSERT INTO token_usage (session_id, agent_id, message_id, model, bucket, tokens, is_compaction_baseline, occurred_at) VALUES
        ('c-long', NULL, 'x1', 'mystery-model', 'input', 2000000, 0, '2026-07-01T00:00:00Z');
      INSERT INTO agents (id, session_id, type, status) VALUES ('b-main', 'session-b', 'main', 'working');
    `);
    const ids = async (query: string) => {
      const res = await app.inject({
        method: 'GET',
        url: `/api/sessions?${query}`,
        headers: AUTH,
      });
      expect(res.statusCode).toBe(200);
      return res.json().sessions.map((session: { id: string }) => session.id);
    };
    const recent = ['d-backwards', 'session-b', 'session-a', 'c-long', 'e-undated'];
    expect(await ids('')).toEqual(recent);
    expect(await ids('sort=recent')).toEqual(recent);
    const byTokens = await ids('sort=tokens');
    expect(byTokens.slice(0, 2)).toEqual(['c-long', 'session-a']);
    expect(byTokens.at(-1)).toBe('e-undated');
    expect(await ids('sort=agents')).toEqual([
      'session-a',
      'session-b',
      'd-backwards',
      'c-long',
      'e-undated',
    ]);
    // c-long and session-a both ran two hours; an end before its start is no duration.
    expect(await ids('sort=duration')).toEqual([
      'session-a',
      'c-long',
      'session-b',
      'd-backwards',
      'e-undated',
    ]);
    expect(await ids('sort=agents&limit=2&offset=1')).toEqual(['session-b', 'd-backwards']);
  });

  it('refuses a day the calendar lacks, an inside-out window and an unknown order (SES-1)', async () => {
    const refusal = async (query: string) => {
      const res = await app.inject({
        method: 'GET',
        url: `/api/sessions?${query}`,
        headers: AUTH,
      });
      expect(res.statusCode).toBe(400);
      return res.json().error as string;
    };
    expect(await refusal('from=2026-02-30')).toBe(
      'The `from` parameter must be a UTC calendar day, YYYY-MM-DD.',
    );
    expect(await refusal('to=2026-13-01')).toBe(
      'The `to` parameter must be a UTC calendar day, YYYY-MM-DD.',
    );
    expect(await refusal('from=2026-07-02&to=2026-07-01')).toBe(
      'The `from` day must not be after the `to` day.',
    );
    await refusal('from=yesterday');
    await refusal('project=');
    await refusal(`project=${'p'.repeat(MAX_ID_LENGTH + 1)}`);
    await refusal('sort=cost');
    await refusal(`sort=${encodeURIComponent('s.id; DROP TABLE sessions')}`);
  });

  it('serves the stored title on the list and the detail, and null when none was recorded', async () => {
    temp.db.exec(`UPDATE sessions SET title = 'Add session titles' WHERE id = 'session-a'`);
    const list = await app.inject({ method: 'GET', url: '/api/sessions', headers: AUTH });
    expect(list.statusCode).toBe(200);
    const titles = Object.fromEntries(
      (list.json().sessions as Array<{ id: string; title: string | null }>).map((s) => [
        s.id,
        s.title,
      ]),
    );
    expect(titles).toEqual({ 'session-a': 'Add session titles', 'session-b': null });

    const detail = await app.inject({
      method: 'GET',
      url: '/api/sessions/session-a',
      headers: AUTH,
    });
    expect(detail.statusCode).toBe(200);
    expect(detail.json().title).toBe('Add session titles');
  });

  it('serves the title the person set and the agent name beside the generated title (DIM-1)', async () => {
    temp.db.exec(
      `UPDATE sessions SET title = 'Generated', custom_title = 'Mine', agent_name = 'sorter'
        WHERE id = 'session-a'`,
    );
    const get = async (url: string) =>
      (await app.inject({ method: 'GET', url, headers: AUTH })).json();
    const names = { title: 'Generated', customTitle: 'Mine', agentName: 'sorter' };
    const { sessions } = await get('/api/sessions');
    expect(sessions).toEqual([
      expect.objectContaining({ id: 'session-b', title: null, customTitle: null, agentName: null }),
      expect.objectContaining({ id: 'session-a', ...names }),
    ]);
    expect(await get('/api/sessions/session-a')).toMatchObject(names);
  });

  it('serves the session detail with edge count and per-model cost rollup', async () => {
    const response = await app.inject({
      method: 'GET',
      url: '/api/sessions/session-a',
      headers: AUTH,
    });
    expect(response.statusCode).toBe(200);
    const body = response.json();
    expect(body.id).toBe('session-a');
    expect(body.edgeCount).toBe(2);
    expect(body.models).toHaveLength(2);
    const [fable, mystery] = body.models; // ordered by cost DESC
    expect(fable.model).toBe('claude-fable-5');
    expect(fable.tokens).toBe(1_100_361);
    expect(fable.costUsd).toBeCloseTo(15.00111, 6);
    expect(fable.unpricedTokens).toBe(250); // m4: no timestamp, no dated rate
    // The unknown model is FULLY unpriced - $0 with every token surfaced.
    expect(mystery).toEqual({
      model: 'mystery-model',
      tokens: 500,
      costUsd: 0,
      unpricedTokens: 500,
    });
  });

  it('404s (uniform error shape) for an unknown session id', async () => {
    for (const url of ['/api/sessions/nope', '/api/sessions/nope/tree']) {
      const response = await app.inject({ method: 'GET', url, headers: AUTH });
      expect(response.statusCode).toBe(404);
      expect(response.json()).toEqual({ error: 'Session not found.' });
    }
  });

  it('serves the tree from persisted rows: agents, edges with verbatim source, unattributed usage', async () => {
    const response = await app.inject({
      method: 'GET',
      url: '/api/sessions/session-a/tree',
      headers: AUTH,
    });
    expect(response.statusCode).toBe(200);
    const body = response.json();
    expect(body.sessionId).toBe('session-a');
    expect(body.agentCount).toBe(3);
    expect(body.edgeCount).toBe(2);

    // first_seen_at order; parent linkage is the persisted data fact.
    expect(body.agents.map((a: { id: string }) => a.id)).toEqual(['a-main', 'a-sub1', 'a-sub2']);
    const [main, sub1, sub2] = body.agents;
    expect(main.parentAgentId).toBeNull();
    expect(sub1.parentAgentId).toBe('a-main');
    expect(sub2.parentAgentId).toBe('a-main');
    expect(sub2.status).toBeNull(); // served as stored, not coerced

    // WP-U13: outcome_cause was written by ingest and read by nothing. Three
    // agents carry three DIFFERENT values here on purpose - one NULL and two
    // distinct causes - so a reader that hard-coded a constant, or that mapped
    // every ended agent onto one bucket, fails instead of passing by accident.
    expect(main.outcomeCause).toBeNull();
    expect(sub1.outcomeCause).toBe('user_interrupt');
    expect(sub2.outcomeCause).toBe('concurrency_limit');

    // Per-agent rollup: m1 + m3 + m4 belong to a-sub1.
    expect(sub1.totalTokens).toBe(1_000_750);
    expect(sub1.costUsd).toBeCloseTo(10, 9);
    expect(sub1.unpricedTokens).toBe(750);
    expect(main.totalTokens).toBe(0);

    // Edge provenance is served verbatim - the inferred (task_notification)
    // edge stays distinguishable from the observed tool_use one.
    expect(
      body.edges.map((e: { childAgentId: string; source: string }) => [e.childAgentId, e.source]),
    ).toEqual([
      ['a-sub1', 'tool_use'],
      ['a-sub2', 'task_notification'],
    ]);

    // m2 (agent_id NULL) + m5 (agent_id pointing at no agent row) are shown
    // as unattributed - never dropped, never guessed onto an agent.
    expect(body.unattributed.totalTokens).toBe(100_111);
    expect(body.unattributed.costUsd).toBeCloseTo(5.00111, 6);
    expect(body.unattributed.unpricedTokens).toBe(0);
  });

  it('serves each agent description and the models its own usage names (migration 32)', async () => {
    temp.db.exec(`
      UPDATE agents SET description = 'Map the ingest pipeline' WHERE id = 'a-sub1';
      INSERT INTO token_usage (session_id, agent_id, message_id, model, bucket, tokens, is_compaction_baseline, occurred_at) VALUES
        ('session-a', 'a-sub1', 'm6', 'another-model', 'output', 500, 0, '2026-07-10T01:41:00Z'),
        ('session-a', 'a-sub1', 'm7', '<synthetic>', 'output', 0, 0, '2026-07-10T01:42:00Z'),
        ('session-b', 'a-sub1', 'm8', 'other-session-model', 'input', 9999999, 0, '2026-07-12T00:30:00Z'),
        ('session-a', 'a-sub2', 'm9', 'claude-fable-5', 'output', 10, 0, '2026-07-10T00:25:00Z');
    `);
    const response = await app.inject({
      method: 'GET',
      url: '/api/sessions/session-a/tree',
      headers: AUTH,
    });
    expect(response.statusCode).toBe(200);
    const [main, sub1, sub2] = response.json().agents;

    // Null and empty are said, never left out: the main agent has no sidecar
    // and no usage row of its own here.
    expect(main).toMatchObject({ description: null, models: [] });
    expect(sub1.description).toBe('Map the ingest pipeline');
    // Most tokens first (fable 1,000,250), then the 500-token tie by name.
    // `<synthetic>` used no tokens and is not a model the agent ran on; the
    // session-b row names this agent id from ANOTHER session and is that
    // session's unattributed usage, never this node's.
    expect(sub1.models).toEqual(['claude-fable-5', 'another-model', 'mystery-model']);
    expect(sub2).toMatchObject({ description: null, models: ['claude-fable-5'] });
    // The model list is a second read of the same rows and moves no total.
    expect(sub1.totalTokens).toBe(1_001_250);
  });

  it('serves how each subagent was started on the tree, and only there (DIM-3)', async () => {
    const get = async (url: string) =>
      (await app.inject({ method: 'GET', url, headers: AUTH })).json();
    const before = await get('/api/sessions/session-a/tree');
    expect(before.agents.map((agent: { spawn: unknown }) => agent.spawn)).toEqual([
      null,
      null,
      null,
    ]);
    const full = {
      askedBackground: true,
      ranBackground: false,
      askedModel: 'opus',
      askedEffort: 'high',
      askedIsolation: 'worktree',
      isFork: true,
      // Deeper than the edges put it: served as recorded, moves nothing.
      spawnDepth: 7,
      worktreePath: '/synthetic/wt',
      worktreeBranch: 'wt',
      worktreeRemoved: true,
    };
    const bare = {
      askedBackground: null,
      ranBackground: null,
      askedModel: null,
      askedEffort: null,
      askedIsolation: null,
      isFork: false,
      spawnDepth: null,
      worktreePath: null,
      worktreeBranch: null,
      worktreeRemoved: false,
    };
    mergeFacts(temp.db, AGENT_SPAWNS, 'session-a', [
      { agentId: 'a-sub1', ...full },
      { agentId: 'a-sub2', ...bare },
    ]);
    const after = await get('/api/sessions/session-a/tree');
    expect(after.agents.map((agent: { spawn: unknown }) => agent.spawn)).toEqual([
      null,
      full,
      bare,
    ]);
    // Everything but `spawn` is what it was: no node, edge, token or dollar moved.
    const plain = (tree: { agents: object[] }) => ({
      ...tree,
      agents: tree.agents.map((agent) => ({ ...agent, spawn: undefined })),
    });
    expect(plain(after)).toEqual(plain(before));
    for (const url of ['/api/dag/global', '/api/cost/top-agents', '/api/sessions/session-a']) {
      expect(JSON.stringify(await get(url))).not.toContain('synthetic/wt');
    }
  });

  it('returns the honest empty shape on a virgin database', async () => {
    const empty = createMigratedTempDb();
    const emptyApp = buildServer({ token: TEST_TOKEN, schemaVersion: 7, db: empty.db });
    try {
      const response = await emptyApp.inject({
        method: 'GET',
        url: '/api/sessions',
        headers: AUTH,
      });
      expect(response.statusCode).toBe(200);
      expect(response.json()).toEqual({
        sessions: [],
        total: 0,
        limit: 50,
        offset: 0,
        openCalls: [],
        promptCaches: [],
      });
    } finally {
      await emptyApp.close();
      empty.cleanup();
    }
  });

  it('without a db handle the API routes stay unregistered (404 as before)', async () => {
    const bare = buildServer({ token: TEST_TOKEN, schemaVersion: 7 });
    try {
      const response = await bare.inject({ method: 'GET', url: '/api/sessions', headers: AUTH });
      expect(response.statusCode).toBe(404);
    } finally {
      await bare.close();
    }
  });
});
