/**
 * WP-U4 - /api/dag/global: the persisted cross-session DAG, capped and
 * counted so the client can bound its D3 render and SAY it truncated.
 */
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { buildServer } from '../src/server';
import type { SqliteDatabase } from '../src/db/connection';
import { createMigratedTempDb, TEST_TOKEN, type TempDb } from './helpers';

const AUTH = { authorization: `Bearer ${TEST_TOKEN}` };

function seed(db: SqliteDatabase): void {
  db.exec(`
    INSERT INTO sessions (id, project_slug, started_at, last_activity_at, status) VALUES
      ('s1', 'proj-x', '2026-07-10T00:00:00Z', '2026-07-10T03:00:00Z', 'active'),
      ('s2', 'proj-y', '2026-07-12T00:00:00Z', '2026-07-12T01:00:00Z', 'active');
    INSERT INTO agents (id, session_id, type, subagent_type, status, outcome_cause, parent_agent_id, first_seen_at, last_seen_at) VALUES
      ('g-main', 's1', 'main', NULL, 'working', NULL, NULL, '2026-07-10T00:00:00Z', '2026-07-10T03:00:00Z'),
      ('g-sub1', 's1', 'subagent', 'explorer', 'completed', 'permission_failed', 'g-main', '2026-07-10T00:10:00Z', '2026-07-10T02:00:00Z'),
      ('h-main', 's2', 'main', NULL, 'completed', NULL, NULL, '2026-07-12T00:00:00Z', '2026-07-12T01:00:00Z'),
      ('h-sub1', 's2', 'subagent', 'planner', 'completed', 'terminated_early', 'h-main', '2026-07-12T00:10:00Z', '2026-07-12T00:30:00Z');
    INSERT INTO orchestration_edges (session_id, parent_agent_id, child_agent_id, source, instance, host_id, created_at) VALUES
      ('s1', 'g-main', 'g-sub1', 'tool_use', 'default', 'host-1', '2026-07-10T00:10:00Z'),
      ('s2', 'h-main', 'h-sub1', 'queue_operation', 'default', 'host-1', '2026-07-12T00:10:00Z');
    INSERT INTO token_usage (session_id, agent_id, message_id, model, bucket, tokens, is_compaction_baseline, occurred_at) VALUES
      ('s1', 'g-sub1', 'd1', 'claude-fable-5', 'input', 1000000, 0, '2026-07-10T01:00:00Z');
  `);
}

describe('/api/dag/global (WP-U4)', () => {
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

  it('serves the status source and the ending of each node (ST-1)', async () => {
    temp.db.exec(`
      UPDATE agents SET status_source = 'sidecar', status_at = '2026-07-10T02:00:00Z',
        ended_as = 'killed' WHERE id = 'g-sub1';
    `);
    const response = await app.inject({ method: 'GET', url: '/api/dag/global', headers: AUTH });
    const { nodes } = response.json();
    expect(nodes[3]).toMatchObject({
      id: 'g-sub1',
      status: 'completed',
      statusSource: 'sidecar',
      statusAt: '2026-07-10T02:00:00Z',
      endedAs: 'killed',
    });
    expect(nodes[2]).toMatchObject({ statusSource: null, statusAt: null, endedAs: null });
  });

  it('requires auth (401 without a token)', async () => {
    const response = await app.inject({ method: 'GET', url: '/api/dag/global' });
    expect(response.statusCode).toBe(401);
    expect(response.json()).toEqual({ error: 'Unauthorized.' });
  });

  it('serves all persisted nodes and edges recent-first with full counts', async () => {
    const response = await app.inject({ method: 'GET', url: '/api/dag/global', headers: AUTH });
    expect(response.statusCode).toBe(200);
    const body = response.json();

    expect(body.nodes.map((n: { id: string }) => n.id)).toEqual([
      'h-main',
      'h-sub1',
      'g-main',
      'g-sub1',
    ]);
    // Node fields carry what D3 needs: session, parent, status, cost rollup.
    const gSub1 = body.nodes[3];
    expect(gSub1).toMatchObject({
      sessionId: 's1',
      type: 'subagent',
      subagentType: 'explorer',
      status: 'completed',
      outcomeCause: 'permission_failed',
      parentAgentId: 'g-main',
      totalTokens: 1_000_000,
      unpricedTokens: 0,
    });
    expect(gSub1.costUsd).toBeCloseTo(10, 9);

    // WP-U13: the cause travels per node, across sessions, and is NOT a
    // function of `status` - both subagents are 'completed' yet carry
    // different causes, and both mains carry none. A reader that derived the
    // cause from the status, or that read one agent's cause and reused it,
    // cannot produce this list.
    expect(
      body.nodes.map((n: { id: string; outcomeCause: string | null }) => [n.id, n.outcomeCause]),
    ).toEqual([
      ['h-main', null],
      ['h-sub1', 'terminated_early'],
      ['g-main', null],
      ['g-sub1', 'permission_failed'],
    ]);

    // Edge provenance stays verbatim and distinguishable per edge.
    expect(body.edges.map((e: { source: string }) => e.source)).toEqual([
      'tool_use',
      'queue_operation',
    ]);
    expect(body.counts).toEqual({
      totalSessions: 2,
      totalAgents: 4,
      totalEdges: 2,
      edgesAcrossScope: 0,
      returnedAgents: 4,
      returnedEdges: 2,
      truncated: false,
    });
  });

  it('serves each node description and the models its own usage names (migration 32)', async () => {
    temp.db.exec(`
      UPDATE agents SET description = 'Plan the rollout' WHERE id = 'h-sub1';
      INSERT INTO token_usage (session_id, agent_id, message_id, model, bucket, tokens, is_compaction_baseline, occurred_at) VALUES
        ('s1', 'g-sub1', 'd2', 'claude-sonnet-5', 'output', 2000000, 0, '2026-07-10T01:10:00Z'),
        ('s2', 'g-sub1', 'd3', 'other-session-model', 'input', 5, 0, '2026-07-12T00:20:00Z');
    `);
    const response = await app.inject({ method: 'GET', url: '/api/dag/global', headers: AUTH });
    expect(response.statusCode).toBe(200);
    const nodes = response.json().nodes as Array<{
      id: string;
      description: string | null;
      models: string[];
    }>;
    expect(nodes.map((n) => [n.id, n.description, n.models])).toEqual([
      ['h-main', null, []],
      ['h-sub1', 'Plan the rollout', []],
      ['g-main', null, []],
      // Most tokens first; the s2 row naming g-sub1 belongs to s2's
      // unattributed usage and names no model here.
      ['g-sub1', null, ['claude-sonnet-5', 'claude-fable-5']],
    ]);
  });

  it('names each session of the returned nodes once, in node order, with its titles and how it was paid for', async () => {
    const sessions = async (url: string): Promise<unknown> =>
      (await app.inject({ method: 'GET', url, headers: AUTH })).json().sessions;
    expect(await sessions('/api/dag/global')).toEqual([
      { id: 's2', title: null, customTitle: null, credentialKind: 'not_recorded' },
      { id: 's1', title: null, customTitle: null, credentialKind: 'not_recorded' },
    ]);

    // A title recorded after the first read shows on the next one.
    temp.db.exec(
      `UPDATE sessions SET title = 'Fix the flaky login test', custom_title = 'Login',
         credential_kind = 'api_key' WHERE id = 's1'`,
    );
    expect(await sessions('/api/dag/global')).toEqual([
      { id: 's2', title: null, customTitle: null, credentialKind: 'not_recorded' },
      {
        id: 's1',
        title: 'Fix the flaky login test',
        customTitle: 'Login',
        credentialKind: 'api_key',
      },
    ]);
    // Only the sessions of the nodes the cap kept.
    expect(await sessions('/api/dag/global?limit=2')).toEqual([
      { id: 's2', title: null, customTitle: null, credentialKind: 'not_recorded' },
    ]);
  });

  it('says payment is not recorded for a node whose session has no row', async () => {
    temp.db.pragma('foreign_keys = OFF');
    temp.db.exec(`
      UPDATE sessions SET credential_kind = 'api_key';
      DELETE FROM sessions WHERE id = 's2';
    `);
    const response = await app.inject({ method: 'GET', url: '/api/dag/global', headers: AUTH });
    expect(
      response
        .json()
        .sessions.map((s: { id: string; credentialKind: string }) => [s.id, s.credentialKind]),
    ).toEqual([
      ['s2', 'not_recorded'],
      ['s1', 'api_key'],
    ]);
  });

  it('caps nodes at ?limit, keeps only edges with both endpoints, and flags truncation', async () => {
    const response = await app.inject({
      method: 'GET',
      url: '/api/dag/global?limit=2',
      headers: AUTH,
    });
    const body = response.json();
    // The two most recent agents are both from s2, so only the s2 edge has
    // both endpoints in the returned set - no dangling references for D3.
    expect(body.nodes.map((n: { id: string }) => n.id)).toEqual(['h-main', 'h-sub1']);
    expect(body.edges.map((e: { source: string }) => e.source)).toEqual(['queue_operation']);
    expect(body.counts).toEqual({
      totalSessions: 2,
      totalAgents: 4,
      totalEdges: 2,
      edgesAcrossScope: 0,
      returnedAgents: 2,
      returnedEdges: 1,
      truncated: true,
    });
  });

  it('counts a dangling edge in totalEdges but never returns it, without claiming truncation (API-4)', async () => {
    // `orchestration_edges` carries no FK, so an edge can name an agent id
    // with no stored row (ingest keeps the spawn relation when a cycle forces
    // a parent to be nulled). Such an edge is counted - `totalEdges` takes
    // every edge on an agent in the scope - but can never be returned, because no
    // node set contains its endpoint. `truncated` is about the NODE cap and
    // must stay false: the client reads the edge gap from the two edge counts
    // (SA-Z4), not from the flag.
    temp.db
      .prepare(
        `INSERT INTO orchestration_edges (session_id, parent_agent_id, child_agent_id, source, instance, host_id, created_at)
         VALUES ('s2', 'h-main', 'ghost', 'tool_use', 'default', 'host-1', '2026-07-12T00:20:00Z')`,
      )
      .run();
    const response = await app.inject({
      method: 'GET',
      url: '/api/dag/global?limit=100',
      headers: AUTH,
    });
    expect(response.statusCode).toBe(200);
    const body = response.json();
    expect(body.nodes).toHaveLength(4);
    expect(body.edges.map((e: { childAgentId: string }) => e.childAgentId)).toEqual([
      'g-sub1',
      'h-sub1',
    ]);
    expect(body.counts).toEqual({
      totalSessions: 2,
      totalAgents: 4,
      totalEdges: 3,
      edgesAcrossScope: 0,
      returnedAgents: 4,
      returnedEdges: 2,
      truncated: false,
    });
  });

  it('rejects a limit above the cap (400)', async () => {
    const response = await app.inject({
      method: 'GET',
      url: '/api/dag/global?limit=9999',
      headers: AUTH,
    });
    expect(response.statusCode).toBe(400);
    expect(response.json().error).toContain('limit');
  });

  it('returns the honest empty shape on a virgin database', async () => {
    const empty = createMigratedTempDb();
    const emptyApp = buildServer({ token: TEST_TOKEN, schemaVersion: 7, db: empty.db });
    try {
      const response = await emptyApp.inject({
        method: 'GET',
        url: '/api/dag/global',
        headers: AUTH,
      });
      expect(response.statusCode).toBe(200);
      expect(response.json()).toEqual({
        sessions: [],
        nodes: [],
        edges: [],
        counts: {
          totalSessions: 0,
          totalAgents: 0,
          totalEdges: 0,
          edgesAcrossScope: 0,
          returnedAgents: 0,
          returnedEdges: 0,
          truncated: false,
        },
        scope: {
          range: 'recent',
          from: null,
          to: null,
          project: null,
          status: null,
          session: null,
          q: null,
          recordedAgents: 0,
        },
      });
    } finally {
      await emptyApp.close();
      empty.cleanup();
    }
  });
});
