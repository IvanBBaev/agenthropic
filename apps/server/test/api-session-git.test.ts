/**
 * `GET /api/sessions/:id/git` (DIM-2): the pull requests linked to a session
 * and the git operations recorded in it. Pins that the two are counted apart,
 * that a cut list still says how many there are, and what is not served. The
 * 409 for a rejected session is pinned in `api-session-rejected.test.ts`.
 */
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { Value } from '@sinclair/typebox/value';
import { SessionGitResponseSchema, type SessionGitDto } from '@agenthropic/shared';
import { getSessionGit } from '../src/api/queries';
import { buildServer } from '../src/server';
import { createMigratedTempDb, TEST_TOKEN, type TempDb } from './helpers';

const AUTH = { authorization: `Bearer ${TEST_TOKEN}` };
/** 10:MM on the test day, in the stored form. */
const at = (minute: number) => `2026-12-20T10:${String(minute).padStart(2, '0')}:00.000Z`;

let temp: TempDb;

beforeEach(() => {
  temp = createMigratedTempDb();
  temp.db.exec(`
    INSERT INTO sessions (id, project_slug, started_at, last_activity_at, status) VALUES
      ('s1', 'proj-a', '${at(0)}', '${at(59)}', 'working'),
      ('s2', 'proj-b', '${at(0)}', '${at(59)}', 'working'),
      ('empty', 'proj-b', '${at(0)}', '${at(59)}', 'working');
    UPDATE sessions SET partial_reason = 'main-transcript-oversize', partial_skipped_bytes = 999
     WHERE id = 's2';
    INSERT INTO agents (id, session_id, type, subagent_type, status, parent_agent_id,
                        first_seen_at, last_seen_at, description) VALUES
      ('s1', 's1', 'main', NULL, 'working', NULL, NULL, NULL, NULL),
      ('ag1', 's1', 'subagent', 'Explore', 'working', 's1', NULL, NULL, 'Map the code');
    INSERT INTO session_pull_requests (session_id, repository, number, linked_at) VALUES
      ('s1', 'example-org/gadgets', 7, '${at(3)}'),
      ('s1', 'example-org/gadgets', 9, NULL),
      ('s1', 'example-org/widgets', 8, '${at(9)}'),
      ('s2', 'example-org/gadgets', 1, '${at(3)}');
    INSERT INTO git_operations (uuid, kind, session_id, agent_id, occurred_at, action, branch,
                                pull_request_number, pull_request_repository) VALUES
      ('op-1', 'commit', 's1', 's1', '${at(1)}', 'committed', 'feat/gadgets', NULL, NULL),
      ('op-1', 'push', 's1', 's1', '${at(1)}', NULL, 'feat/gadgets', NULL, NULL),
      ('op-2', 'pr', 's1', 's1', '${at(2)}', 'created', NULL, 7, 'example-org/gadgets'),
      ('op-3', 'pr', 's1', 's1', '${at(4)}', 'commented', NULL, 12, NULL),
      ('op-4', 'branch', 's1', 'ag1', '${at(5)}', 'rebased', 'origin/main', NULL, NULL),
      ('op-5', 'commit', 's1', 'ghost', '${at(6)}', NULL, NULL, NULL, NULL),
      ('op-6', 'push', 's2', 's2', '${at(6)}', NULL, 'main', NULL, NULL);
  `);
});

afterEach(() => {
  temp.cleanup();
});

describe('getSessionGit', () => {
  it('is undefined for a session with no row', () => {
    expect(getSessionGit(temp.db, 'nope')).toBeUndefined();
  });

  it('serves two empty lists for a session with neither', () => {
    expect(getSessionGit(temp.db, 'empty')).toEqual({
      sessionId: 'empty',
      pullRequests: [],
      operations: [],
      coverage: {
        partial: null,
        pullRequests: 0,
        operations: { branch: 0, commit: 0, push: 0, pr: 0 },
      },
    });
  });

  it('lists the linked pull requests of this session only, the last linked first', () => {
    expect(getSessionGit(temp.db, 's1')?.pullRequests).toEqual([
      { repository: 'example-org/widgets', number: 8, linkedAt: at(9) },
      { repository: 'example-org/gadgets', number: 7, linkedAt: at(3) },
      { repository: 'example-org/gadgets', number: 9, linkedAt: null },
    ]);
  });

  it('lists the operations newest first, with the agent that ran each', () => {
    const operations = getSessionGit(temp.db, 's1')?.operations ?? [];
    expect(operations.map(({ kind, action }) => [kind, action])).toEqual([
      ['commit', null],
      ['branch', 'rebased'],
      ['pr', 'commented'],
      ['pr', 'created'],
      ['commit', 'committed'],
      ['push', null],
    ]);
    // No agent row means no label, and it is still listed.
    expect(operations[0]).toEqual({
      kind: 'commit',
      action: null,
      occurredAt: at(6),
      branch: null,
      pullRequest: null,
      agentId: 'ghost',
      agentType: null,
      subagentType: null,
      agentDescription: null,
    });
    expect(operations[1]).toMatchObject({
      branch: 'origin/main',
      agentId: 'ag1',
      agentType: 'subagent',
      subagentType: 'Explore',
      agentDescription: 'Map the code',
    });
    expect(operations[2]?.pullRequest).toEqual({ number: 12, repository: null });
    expect(operations[3]?.pullRequest).toEqual({ number: 7, repository: 'example-org/gadgets' });
  });

  it('counts linked pull requests and pull request operations apart', () => {
    expect(getSessionGit(temp.db, 's1')?.coverage).toEqual({
      partial: null,
      pullRequests: 3,
      operations: { branch: 1, commit: 2, push: 1, pr: 2 },
    });
  });

  it('cuts each list at its cap and still says how many there are', () => {
    const git = getSessionGit(temp.db, 's1', 2, 1);
    expect(git?.operations.map((operation) => operation.occurredAt)).toEqual([at(6), at(5)]);
    expect(git?.pullRequests.map((pull) => pull.number)).toEqual([8]);
    expect(git?.coverage).toEqual(getSessionGit(temp.db, 's1')?.coverage);
  });
});

describe('GET /api/sessions/:id/git', () => {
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
    const response = await get('/api/sessions/s1/git', { headers: {} });
    expect(response.statusCode).toBe(401);
    expect(response.body).not.toContain('gadgets');
  });

  it('serves the read model, with no ingest note when the server has no ingest seam', async () => {
    const response = await get('/api/sessions/s1/git');
    expect(response.statusCode).toBe(200);
    const body = response.json<SessionGitDto>();
    expect(Value.Check(SessionGitResponseSchema, body)).toBe(true);
    expect(body).toEqual(getSessionGit(temp.db, 's1'));
  });

  it('serves no record id and no address', async () => {
    const response = await get('/api/sessions/s1/git');
    expect(response.body).not.toContain('op-');
    expect(response.body).not.toContain('http');
  });

  it('says why the session was read only in part', async () => {
    const response = await get('/api/sessions/s2/git');
    expect(response.json<SessionGitDto>().coverage.partial).toMatchObject({
      reason: 'main-transcript-oversize',
    });
  });

  it.each([false, true])('reports a failed latest read as %s', async (rejected) => {
    const response = await get('/api/sessions/s1/git', { rejected });
    expect(response.statusCode).toBe(200);
    expect(response.json<SessionGitDto>().coverage.latestIngestFailed).toBe(rejected);
  });

  it('answers 404 for an unknown session', async () => {
    const response = await get('/api/sessions/nope/git');
    expect(response.statusCode).toBe(404);
    expect(response.json()).toEqual({ error: 'Session not found.' });
  });
});
