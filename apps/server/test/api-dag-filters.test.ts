/**
 * DAG-2 - what `/api/dag/global` can be limited to, what it answers when
 * nothing is asked, and what becomes of an agent whose parent is left out.
 */
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import type { GlobalDagDto } from '@agenthropic/shared';
import { buildServer } from '../src/server';
import { DEFAULT_DAG_RANGE_DAYS, MAX_ID_LENGTH } from '../src/limits';
import { createMigratedTempDb, TEST_TOKEN, type TempDb } from './helpers';

const AUTH = { authorization: `Bearer ${TEST_TOKEN}` };

/**
 * Three sessions. `old` ended in March; `new` runs a chain of three agents
 * (root, middle, leaf) in July; `lone` has no sessions row, and its one agent
 * has no date.
 */
const SEED = `
  INSERT INTO sessions (id, project_slug, started_at, last_activity_at, status) VALUES
    ('old', 'proj-a', '2026-03-01T00:00:00Z', '2026-03-02T00:00:00Z', 'completed'),
    ('new', 'proj-b', '2026-07-01T00:00:00Z', '2026-07-20T10:00:00Z', 'working');
  INSERT INTO agents (id, session_id, type, subagent_type, description, status, parent_agent_id, first_seen_at, last_seen_at) VALUES
    ('old-main', 'old', 'main', NULL, NULL, 'completed', NULL, '2026-03-01T00:00:00Z', '2026-03-02T00:00:00Z'),
    ('old-sub', 'old', 'subagent', 'Explore', 'Map the 100% case', 'completed', 'old-main', '2026-03-01T01:00:00Z', '2026-03-01T23:59:59.999Z'),
    ('new-main', 'new', 'main', NULL, NULL, 'working', NULL, '2026-07-01T00:00:00Z', '2026-07-20T10:00:00Z'),
    ('new-mid', 'new', 'subagent', 'planner', 'Plan the work', 'completed', 'new-main', '2026-07-01T01:00:00Z', '2026-07-10T00:00:00Z'),
    ('new-leaf', 'new', 'subagent', 'Explore', 'Read the tests', 'error', 'new-mid', '2026-07-01T02:00:00Z', NULL),
    ('undated', 'lone', 'main', NULL, NULL, 'unknown', NULL, NULL, NULL);
  INSERT INTO orchestration_edges (session_id, parent_agent_id, child_agent_id, source, instance, host_id, created_at) VALUES
    ('old', 'old-main', 'old-sub', 'tool_use', 'default', 'h', '2026-03-01T01:00:00Z'),
    ('new', 'new-main', 'new-mid', 'tool_use', 'default', 'h', '2026-07-01T01:00:00Z'),
    ('new', 'new-mid', 'new-leaf', 'tool_use', 'default', 'h', '2026-07-01T02:00:00Z'),
    ('new', 'new-main', 'ghost', 'tool_use', 'default', 'h', '2026-07-01T03:00:00Z');
`;

describe('/api/dag/global filters (DAG-2)', () => {
  let temp: TempDb;
  let app: FastifyInstance;

  beforeEach(async () => {
    temp = createMigratedTempDb();
    // `lone` has no sessions row, which the schema's own key would refuse.
    temp.db.pragma('foreign_keys = OFF');
    temp.db.exec(SEED);
    app = buildServer({ token: TEST_TOKEN, schemaVersion: 7, db: temp.db });
    await app.ready();
  });

  afterEach(async () => {
    await app.close();
    temp.cleanup();
  });

  const get = (query: string) =>
    app.inject({ method: 'GET', url: `/api/dag/global${query}`, headers: AUTH });
  const read = async (query: string): Promise<GlobalDagDto> => {
    const response = await get(query);
    expect(response.statusCode).toBe(200);
    return response.json();
  };
  const ids = async (query: string) => (await read(query)).nodes.map((node) => node.id);

  describe('the default range', () => {
    it('is the last 30 days with activity, and says so', async () => {
      expect(DEFAULT_DAG_RANGE_DAYS).toBe(90);
      const dag = await read('');
      expect(dag.nodes.map((node) => node.id)).toEqual(['new-main', 'new-mid', 'new-leaf']);
      expect(dag.scope).toEqual({
        range: 'recent',
        from: '2026-04-22',
        to: '2026-07-20',
        project: null,
        status: null,
        session: null,
        q: null,
        recordedAgents: 6,
      });
      expect(dag.counts).toMatchObject({ totalAgents: 3, totalSessions: 1, truncated: false });
      expect(await read('?range=recent')).toEqual(dag);
    });

    it('takes the first of its days and not the day before it', async () => {
      const move = temp.db.prepare("UPDATE agents SET last_seen_at = ? WHERE id = 'old-main'");
      move.run('2026-04-22T00:00:00Z');
      expect(await ids('')).toContain('old-main');
      move.run('2026-04-21T23:59:59.999Z');
      expect(await ids('')).not.toContain('old-main');
    });

    it('ends on the newest day of what the other filters select', async () => {
      const dag = await read('?project=proj-a');
      expect(dag.nodes.map((node) => node.id)).toEqual(['old-main', 'old-sub']);
      expect(dag.scope).toMatchObject({ from: '2025-12-03', to: '2026-03-02' });
    });

    it('is no window at all when no selected agent has a date', async () => {
      const dag = await read('?session=lone');
      expect(dag.nodes.map((node) => node.id)).toEqual(['undated']);
      expect(dag.scope).toMatchObject({ range: 'recent', from: null, to: null });
    });
  });

  it('range=all serves the whole store, with the totals of its tables', async () => {
    const dag = await read('?range=all');
    expect(dag.nodes).toHaveLength(6);
    expect(dag.scope).toMatchObject({ range: 'all', from: null, to: null, recordedAgents: 6 });
    // `lone` has no sessions row; the ghost edge is counted and not returned.
    expect(dag.counts).toEqual({
      totalSessions: 2,
      totalAgents: 6,
      totalEdges: 4,
      edgesAcrossScope: 0,
      returnedAgents: 6,
      returnedEdges: 3,
      truncated: false,
    });
  });

  it('from and to are inclusive UTC days of the last activity, either one alone', async () => {
    expect(await ids('?from=2026-07-10')).toEqual(['new-main', 'new-mid']);
    expect(await ids('?to=2026-03-01')).toEqual(['old-sub']);
    expect(await ids('?from=2026-03-02&to=2026-07-01')).toEqual(['new-leaf', 'old-main']);
    const { scope } = await read('?from=2026-07-10');
    expect(scope).toMatchObject({ range: 'custom', from: '2026-07-10', to: null });
  });

  it('project and session match exactly, status one status', async () => {
    expect(await ids('?project=proj&range=all')).toEqual([]);
    expect(await ids('?project=proj-b&range=all')).toEqual(['new-main', 'new-mid', 'new-leaf']);
    expect(await ids('?session=old')).toEqual(['old-main', 'old-sub']);
    expect(await ids('?session=ol')).toEqual([]);
    expect(await ids('?status=error')).toEqual(['new-leaf']);
    expect(await ids('?status=unknown')).toEqual(['undated']);
  });

  it('searches the description, the type and the id, and takes the text literally', async () => {
    expect(await ids('?q=PLAN&range=all')).toEqual(['new-mid']);
    expect(await ids('?q=explore&range=all')).toEqual(['new-leaf', 'old-sub']);
    expect(await ids('?q=OLD-m&range=all')).toEqual(['old-main']);
    expect(await ids(`?q=${encodeURIComponent('%')}&range=all`)).toEqual(['old-sub']);
    expect(await ids('?q=_&range=all')).toEqual([]);
    expect(await ids(`?q=${encodeURIComponent("' OR 1=1 --")}&range=all`)).toEqual([]);
  });

  it('combines the filters, echoes them, and keeps the node cap on top', async () => {
    const dag = await read(
      '?project=proj-b&session=new&status=completed&q=plan&from=2026-07-01&to=2026-07-31',
    );
    expect(dag.nodes.map((node) => node.id)).toEqual(['new-mid']);
    expect(dag.scope).toEqual({
      range: 'custom',
      from: '2026-07-01',
      to: '2026-07-31',
      project: 'proj-b',
      status: 'completed',
      session: 'new',
      q: 'plan',
      recordedAgents: 6,
    });
    const capped = await read('?project=proj-b&limit=2');
    expect(capped.counts).toMatchObject({ totalAgents: 3, returnedAgents: 2, truncated: true });
  });

  it('answers an empty graph, not an error, when nothing matches', async () => {
    const dag = await read('?project=no-such');
    expect(dag).toMatchObject({ nodes: [], edges: [], sessions: [] });
    expect(dag.counts).toEqual({
      totalSessions: 0,
      totalAgents: 0,
      totalEdges: 0,
      edgesAcrossScope: 0,
      returnedAgents: 0,
      returnedEdges: 0,
      truncated: false,
    });
    expect(dag.scope.recordedAgents).toBe(6);
  });

  describe('an agent whose parent is filtered out', () => {
    it('is served without that edge, still naming the parent the store holds', async () => {
      const dag = await read('?status=error');
      expect(dag.nodes).toHaveLength(1);
      expect(dag.nodes[0]).toMatchObject({ id: 'new-leaf', parentAgentId: 'new-mid' });
      expect(dag.edges).toEqual([]);
      expect(dag.counts).toMatchObject({ totalEdges: 0, edgesAcrossScope: 1, returnedEdges: 0 });
    });

    it('is not attached to a grandparent that does match', async () => {
      // `new-mid` falls out; `new-main` and `new-leaf` stay.
      temp.db.exec("UPDATE agents SET last_seen_at = '2026-01-01T00:00:00Z' WHERE id = 'new-mid'");
      const dag = await read('?session=new');
      expect(dag.nodes.map((node) => [node.id, node.parentAgentId])).toEqual([
        ['new-main', null],
        ['new-leaf', 'new-mid'],
      ]);
      expect(dag.edges).toEqual([]);
      // Both edges of `new-mid` cross the scope. The ghost edge does not: its
      // other end is recorded nowhere, inside the scope or outside.
      expect(dag.counts).toMatchObject({ totalEdges: 1, edgesAcrossScope: 2, returnedEdges: 0 });
    });
  });

  it.each([
    ['?from=2026-02-30', 'The `from` parameter must be a UTC calendar day, YYYY-MM-DD.'],
    ['?to=2026-13-01', 'The `to` parameter must be a UTC calendar day, YYYY-MM-DD.'],
    ['?from=2026-07-02&to=2026-07-01', 'The `from` day must not be after the `to` day.'],
    ['?range=all&from=2026-07-01', 'The `range` parameter cannot be combined with `from` or `to`.'],
    [
      '?range=recent&to=2026-07-01',
      'The `range` parameter cannot be combined with `from` or `to`.',
    ],
  ])('refuses %s', async (query, error) => {
    const response = await get(query);
    expect(response.statusCode).toBe(400);
    expect(response.json()).toEqual({ error });
  });

  it.each([
    'from=yesterday',
    'status=running',
    'range=week',
    'project=',
    'session=',
    'q=',
    `q=${'x'.repeat(MAX_ID_LENGTH + 1)}`,
    `session=${'x'.repeat(MAX_ID_LENGTH + 1)}`,
  ])('refuses a value outside the schema: %s', async (query) => {
    const response = await get(`?${query}`);
    expect(response.statusCode).toBe(400);
    expect(response.json().error).toContain(query.split('=')[0]);
  });
});
