/**
 * `GET /api/sessions/:id/workflows` (DIM-4): the workflow runs of one session.
 * Pins the three orders (runs, phases, agents), the sums per phase, and that
 * an agent without a row in this session is listed as such. The 409 for a
 * rejected session is pinned in `api-session-rejected.test.ts`.
 */
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { Value } from '@sinclair/typebox/value';
import { SessionWorkflowsResponseSchema, type SessionWorkflowsDto } from '@agenthropic/shared';
import { getSessionWorkflows } from '../src/api/queries';
import { buildServer } from '../src/server';
import { createMigratedTempDb, TEST_TOKEN, type TempDb } from './helpers';

const AUTH = { authorization: `Bearer ${TEST_TOKEN}` };
/** 10:MM on the test day, in the stored form. */
const at = (minute: number) => `2026-12-20T10:${String(minute).padStart(2, '0')}:00.000Z`;

let temp: TempDb;

function seed(): void {
  temp.db.exec(`
    INSERT INTO sessions (id, project_slug, started_at, last_activity_at, status) VALUES
      ('s1', 'proj-a', '${at(0)}', '${at(59)}', 'working'),
      ('s2', 'proj-b', '${at(0)}', '${at(59)}', 'working'),
      ('empty', 'proj-b', '${at(0)}', '${at(59)}', 'working');
    INSERT INTO agents (id, session_id, type, subagent_type, status, parent_agent_id,
                        first_seen_at, last_seen_at, description) VALUES
      ('s1', 's1', 'main', NULL, 'working', NULL, '${at(0)}', '${at(59)}', NULL),
      ('r1', 's1', 'subagent', 'Explore', 'completed', 's1', '${at(10)}', '${at(20)}', 'Read it'),
      ('r2', 's1', 'subagent', NULL, 'completed', 's1', '${at(11)}', '${at(15)}', NULL),
      ('f1', 's1', 'subagent', NULL, 'completed', 's1', '${at(21)}', '${at(30)}', NULL),
      ('n1', 's1', NULL, NULL, 'completed', 's1', NULL, NULL, NULL),
      ('e1', 's1', 'subagent', NULL, 'completed', 's1', '${at(5)}', '${at(6)}', NULL),
      ('other', 's2', 'subagent', 'Explore', 'completed', NULL, '${at(1)}', '${at(2)}', 'Elsewhere');
    INSERT INTO workflow_runs (session_id, run_id, journal_recorded) VALUES
      ('s1', 'wf_a_late', 1),
      ('s1', 'wf_b_early', 0),
      ('s1', 'wf_c_bare', 1),
      ('s2', 'wf_a_late', 1);
    INSERT INTO workflow_run_agents
      (session_id, run_id, agent_id, position, phase, label, result_recorded) VALUES
      ('s1', 'wf_a_late', 'n1', NULL, NULL, NULL, NULL),
      ('s1', 'wf_a_late', 'other', 0, NULL, 'no transcript', 0),
      ('s1', 'wf_a_late', 'f1', 3, 'Fix', 'fix:one', 0),
      ('s1', 'wf_a_late', 'r2', 2, 'Review', 'review:two', 1),
      ('s1', 'wf_a_late', 'r1', 1, 'Review', 'review:one', 1),
      ('s1', 'wf_b_early', 'e1', NULL, NULL, NULL, NULL),
      ('s2', 'wf_a_late', 'other', 1, 'Elsewhere', NULL, 1);
    INSERT INTO model_pricing (model, bucket, usd_per_mtok, effective_from)
      VALUES ('m-x', 'input', 3, '2026-01-01');
    INSERT INTO token_usage (session_id, agent_id, message_id, model, bucket, tokens, occurred_at)
      VALUES
      ('s1', 'r1', 'u1', 'm-x', 'input', 1000000, '${at(12)}'),
      ('s1', 'r2', 'u2', 'm-x', 'input', 1000000, '${at(12)}'),
      ('s1', 'r2', 'u3', 'm-unknown', 'input', 50, '${at(13)}'),
      ('s1', 's1', 'u4', 'm-x', 'input', 7, '${at(13)}'),
      ('s1', NULL, 'u5', 'm-x', 'input', 8, '${at(13)}'),
      ('s2', 'other', 'u6', 'm-x', 'input', 9, '${at(13)}');
  `);
}

beforeEach(() => {
  temp = createMigratedTempDb();
  seed();
});

afterEach(() => {
  temp.cleanup();
});

describe('getSessionWorkflows', () => {
  it('is undefined for a session with no row', () => {
    expect(getSessionWorkflows(temp.db, 'nope')).toBeUndefined();
  });

  it('serves no run for a session that ran no workflow', () => {
    expect(getSessionWorkflows(temp.db, 'empty')).toEqual({
      sessionId: 'empty',
      credentialKind: 'not_recorded',
      runs: [],
      coverage: {},
    });
  });

  it('says how the session was paid for', () => {
    temp.db.exec(`UPDATE sessions SET credential_kind = 'subscription_login' WHERE id = 's1'`);
    expect(getSessionWorkflows(temp.db, 's1')?.credentialKind).toBe('subscription_login');
  });

  it('orders runs by the first activity of their agents, and one with no agent last', () => {
    const runs = getSessionWorkflows(temp.db, 's1')?.runs ?? [];
    expect(runs.map((run) => [run.runId, run.journalRecorded])).toEqual([
      ['wf_b_early', false],
      ['wf_a_late', true],
      ['wf_c_bare', true],
    ]);
    expect(runs[2]?.phases).toEqual([]);
  });

  it('orders phases by their first agent, and the agents with no phase last', () => {
    const run = getSessionWorkflows(temp.db, 's1')?.runs[1];
    expect(run?.phases.map((group) => [group.phase, group.agents.map((a) => a.agentId)])).toEqual([
      ['Review', ['r1', 'r2']],
      ['Fix', ['f1']],
      // `other` has the lowest position of all; it still has no phase.
      [null, ['other', 'n1']],
    ]);
  });

  it('sums what the agents of a phase used in this session', () => {
    const run = getSessionWorkflows(temp.db, 's1')?.runs[1];
    expect(run?.phases.map((group) => group.usage)).toEqual([
      { tokens: 2000050, costUsd: 6, unpricedTokens: 50 },
      { tokens: 0, costUsd: 0, unpricedTokens: 0 },
      { tokens: 0, costUsd: 0, unpricedTokens: 0 },
    ]);
  });

  it('serves the stored facts of an agent', () => {
    expect(getSessionWorkflows(temp.db, 's1')?.runs[1]?.phases[0]?.agents[0]).toEqual({
      agentId: 'r1',
      inTree: true,
      label: 'review:one',
      resultRecorded: true,
      agentType: 'subagent',
      subagentType: 'Explore',
      agentDescription: 'Read it',
      firstSeenAt: at(10),
      lastSeenAt: at(20),
    });
  });

  it('says nothing about an agent this session does not have', () => {
    const last = getSessionWorkflows(temp.db, 's1')?.runs[1]?.phases[2]?.agents ?? [];
    expect(last[0]).toEqual({
      agentId: 'other',
      inTree: false,
      label: 'no transcript',
      resultRecorded: false,
      agentType: null,
      subagentType: null,
      agentDescription: null,
      firstSeenAt: null,
      lastSeenAt: null,
    });
    // A row whose type was never settled is still a row.
    expect(last[1]).toMatchObject({
      agentId: 'n1',
      inTree: true,
      agentType: null,
      resultRecorded: null,
    });
  });
});

describe('GET /api/sessions/:id/workflows', () => {
  async function get(
    url: string,
    options: { readonly rejected?: boolean; readonly headers?: Record<string, string> } = {},
  ) {
    const app = buildServer({
      token: TEST_TOKEN,
      schemaVersion: 7,
      db: temp.db,
      ...(options.rejected === undefined
        ? {}
        : {
            ingestRejection: () =>
              options.rejected === true
                ? { code: 'ingest-failing' as const, reason: 'synthetic' }
                : undefined,
          }),
    });
    try {
      return await app.inject({ method: 'GET', url, headers: options.headers ?? AUTH });
    } finally {
      await app.close();
    }
  }

  it('is behind the auth gate', async () => {
    const response = await get('/api/sessions/s1/workflows', { headers: {} });
    expect(response.statusCode).toBe(401);
    expect(response.body).not.toContain('wf_a_late');
  });

  it('serves the runs, with no ingest note when the server has no ingest seam', async () => {
    const response = await get('/api/sessions/s1/workflows');
    expect(response.statusCode).toBe(200);
    const body = response.json<SessionWorkflowsDto>();
    expect(Value.Check(SessionWorkflowsResponseSchema, body)).toBe(true);
    expect(body).toEqual(getSessionWorkflows(temp.db, 's1'));
  });

  it.each([false, true])('reports a failed latest read as %s', async (rejected) => {
    const response = await get('/api/sessions/s1/workflows', { rejected });
    expect(response.statusCode).toBe(200);
    expect(response.json<SessionWorkflowsDto>().coverage.latestIngestFailed).toBe(rejected);
  });

  it('answers 404 for an unknown session', async () => {
    const response = await get('/api/sessions/nope/workflows');
    expect(response.statusCode).toBe(404);
    expect(response.json()).toEqual({ error: 'Session not found.' });
  });
});
