/**
 * `GET /api/sessions/:id/tools` (2026-12-23): the tool profile of one
 * session. Pins what each counter counts (and what it refuses to count), the
 * three levels adding up, the display order, the coverage notes, the auth
 * gate and the 404 for an unknown session. The 409 for a rejected one is
 * pinned with its siblings in `api-session-rejected.test.ts`.
 *
 *   call  agent          tool   result  is_error  detail  interrupted  timeout
 *   m1    s1 (main)      Bash   yes     0         yes     0            -
 *   m2    s1             Bash   yes     1         yes     1            -
 *   m3    s1             Bash   yes     -         no      -            -
 *   m4    s1             Read   no      -         no      -            -
 *   a1    ag2            Bash   yes     0         yes     -            120000
 *   a2    ag2            (null) yes     1         no      -            -
 *   b1    ag1            Grep   yes     0         no      -            -
 *   g1    ghost (no row) Bash   no      -         no      -            -
 *   x1    other session  Bash   yes     1         yes     1            -
 */
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { Value } from '@sinclair/typebox/value';
import { SessionToolsResponseSchema, type SessionToolsDto } from '@agenthropic/shared';
import { getSessionTools } from '../src/api/queries';
import { buildServer } from '../src/server';
import { createMigratedTempDb, TEST_TOKEN, type TempDb } from './helpers';

const AUTH = { authorization: `Bearer ${TEST_TOKEN}` };

function seed(temp: TempDb): void {
  temp.db.exec(`
    INSERT INTO sessions (id, project_slug, started_at, last_activity_at, status) VALUES
      ('s1', 'proj-a', '2026-12-19T00:00:00.000Z', '2026-12-20T11:00:00.000Z', 'working'),
      ('s2', 'proj-b', '2026-12-20T00:00:00.000Z', '2026-12-21T06:00:00.000Z', 'working'),
      ('empty', 'proj-b', '2026-12-20T00:00:00.000Z', '2026-12-21T06:00:00.000Z', 'working');
    UPDATE sessions SET partial_reason = 'main-transcript-oversize', partial_skipped_bytes = 999
     WHERE id = 's2';
    INSERT INTO agents (id, session_id, type, subagent_type, status, parent_agent_id,
                        first_seen_at, last_seen_at, description) VALUES
      ('s1', 's1', 'main', NULL, 'working', NULL, NULL, NULL, NULL),
      ('ag1', 's1', 'subagent', 'Explore', 'working', 's1', NULL, NULL, 'Map the code'),
      ('ag2', 's1', 'subagent', 'general-purpose', 'working', 's1', NULL, NULL, NULL);
    INSERT INTO tool_calls (tool_use_id, session_id, agent_id, tool_name, called_at,
                            result_recorded, is_error, detail_recorded, interrupted,
                            timed_out_after_ms) VALUES
      ('m1', 's1', 's1', 'Bash', '2026-12-20T10:00:00.000Z', 1, 0, 1, 0, NULL),
      ('m2', 's1', 's1', 'Bash', '2026-12-20T10:01:00.000Z', 1, 1, 1, 1, NULL),
      ('m3', 's1', 's1', 'Bash', NULL, 1, NULL, 0, NULL, NULL),
      ('m4', 's1', 's1', 'Read', '2026-12-20T10:03:00.000Z', 0, NULL, 0, NULL, NULL),
      ('a1', 's1', 'ag2', 'Bash', '2026-12-20T10:05:00.000Z', 1, 0, 1, NULL, 120000),
      ('a2', 's1', 'ag2', NULL, '2026-12-20T10:06:00.000Z', 1, 1, 0, NULL, NULL),
      ('b1', 's1', 'ag1', 'Grep', '2026-12-20T10:08:00.000Z', 1, 0, 0, NULL, NULL),
      ('g1', 's1', 'ghost', 'Bash', NULL, 0, NULL, 0, NULL, NULL),
      ('x1', 's2', 's2', 'Bash', '2026-12-20T10:00:00.000Z', 1, 1, 1, 1, NULL);
  `);
}

const ZERO = {
  calls: 0,
  noResult: 0,
  errors: 0,
  errorFlagMissing: 0,
  interrupted: 0,
  interruptFlagRecorded: 0,
  timedOut: 0,
  detailMissing: 0,
};

let temp: TempDb;

beforeEach(() => {
  temp = createMigratedTempDb();
});

afterEach(() => {
  temp.cleanup();
});

describe('getSessionTools', () => {
  it('is undefined for a session with no row, whatever its calls', () => {
    seed(temp);
    temp.db.exec(`
      INSERT INTO tool_calls (tool_use_id, session_id, agent_id, tool_name, called_at,
                              result_recorded, is_error, detail_recorded, interrupted,
                              timed_out_after_ms)
      VALUES ('o1', 'orphan', 'orphan', 'Bash', NULL, 0, NULL, 0, NULL, NULL);
    `);
    expect(getSessionTools(temp.db, 'orphan')).toBeUndefined();
    expect(getSessionTools(temp.db, 'nope')).toBeUndefined();
  });

  it('reports an empty profile, honestly, for a known session with no call', () => {
    seed(temp);
    expect(getSessionTools(temp.db, 'empty')).toEqual({
      sessionId: 'empty',
      totals: ZERO,
      toolCount: 0,
      agents: [],
      coverage: { partial: null, unnamedCalls: 0 },
    });
  });

  it('counts each flag where it was recorded and nowhere else', () => {
    seed(temp);
    const profile = getSessionTools(temp.db, 's1')!;
    expect(Value.Check(SessionToolsResponseSchema, profile)).toBe(true);

    // Main agent first; then agents by first call (ag2 at 10:05 before ag1 at
    // 10:08); the agent with no readable instant last.
    expect(profile.agents.map((agent) => agent.agentId)).toEqual(['s1', 'ag2', 'ag1', 'ghost']);

    const main = profile.agents[0]!;
    expect(main).toMatchObject({
      agentType: 'main',
      subagentType: null,
      agentDescription: null,
    });
    expect(main.tools).toEqual([
      {
        tool: 'Bash',
        calls: 3,
        noResult: 0,
        errors: 1,
        // m3 answered with no is_error: neither an error nor a success.
        errorFlagMissing: 1,
        interrupted: 1,
        interruptFlagRecorded: 2,
        timedOut: 0,
        detailMissing: 1,
      },
      // m4 has no result: counted there and nowhere else.
      { ...ZERO, tool: 'Read', calls: 1, noResult: 1 },
    ]);
    expect(main.totals).toEqual({
      calls: 4,
      noResult: 1,
      errors: 1,
      errorFlagMissing: 1,
      interrupted: 1,
      interruptFlagRecorded: 2,
      timedOut: 0,
      detailMissing: 1,
    });

    const ag2 = profile.agents[1]!;
    expect(ag2).toMatchObject({ agentType: 'subagent', subagentType: 'general-purpose' });
    // Most calls first would tie at one; the named tool sorts before the unnamed group.
    expect(ag2.tools).toEqual([
      { ...ZERO, tool: 'Bash', calls: 1, timedOut: 1 },
      { ...ZERO, tool: null, calls: 1, errors: 1, detailMissing: 1 },
    ]);
    expect(profile.agents[2]).toMatchObject({
      agentId: 'ag1',
      subagentType: 'Explore',
      agentDescription: 'Map the code',
    });

    // An agent with no row keeps its counts; only its labels are unknown.
    expect(profile.agents[3]).toEqual({
      agentId: 'ghost',
      agentType: null,
      subagentType: null,
      agentDescription: null,
      totals: { ...ZERO, calls: 1, noResult: 1 },
      tools: [{ ...ZERO, tool: 'Bash', calls: 1, noResult: 1 }],
    });

    // The three levels add up, and the other session's call is in none of them.
    expect(profile.totals).toEqual({
      calls: 8,
      noResult: 2,
      errors: 2,
      errorFlagMissing: 1,
      interrupted: 1,
      interruptFlagRecorded: 2,
      timedOut: 1,
      detailMissing: 3,
    });
    expect(profile.toolCount).toBe(3);
    expect(profile.coverage).toEqual({ partial: null, unnamedCalls: 1 });
  });

  it('keeps calls without borrowing an agent label from another session', () => {
    seed(temp);
    const owner = getSessionTools(temp.db, 's1')!;
    temp.db.exec(`
      INSERT INTO tool_calls (tool_use_id, session_id, agent_id, tool_name, called_at,
                              result_recorded, is_error, detail_recorded, interrupted,
                              timed_out_after_ms)
      VALUES ('x2', 's2', 'ag1', 'Read', NULL, 0, NULL, 0, NULL, NULL);
    `);
    const other = getSessionTools(temp.db, 's2')!;
    expect(other.agents[1]).toEqual({
      agentId: 'ag1',
      agentType: null,
      subagentType: null,
      agentDescription: null,
      totals: { ...ZERO, calls: 1, noResult: 1 },
      tools: [{ ...ZERO, tool: 'Read', calls: 1, noResult: 1 }],
    });
    expect(other.totals).toMatchObject({ calls: 2, noResult: 1, errors: 1 });
    expect(getSessionTools(temp.db, 's1')).toEqual(owner);
  });

  it('orders tools by calls first, then by name', () => {
    seed(temp);
    temp.db.exec(`
      INSERT INTO tool_calls (tool_use_id, session_id, agent_id, tool_name, called_at,
                              result_recorded, is_error, detail_recorded, interrupted,
                              timed_out_after_ms) VALUES
        ('b2', 's1', 'ag1', 'Edit', NULL, 0, NULL, 0, NULL, NULL),
        ('b3', 's1', 'ag1', 'Edit', NULL, 0, NULL, 0, NULL, NULL),
        ('b4', 's1', 'ag1', 'Agent', NULL, 0, NULL, 0, NULL, NULL);
    `);
    const ag1 = getSessionTools(temp.db, 's1')!.agents.find((agent) => agent.agentId === 'ag1')!;
    expect(ag1.tools.map((tool) => [tool.tool, tool.calls])).toEqual([
      ['Edit', 2],
      ['Agent', 1],
      ['Grep', 1],
    ]);
  });

  it('carries the partial read of the session as a coverage note', () => {
    seed(temp);
    expect(getSessionTools(temp.db, 's2')!.coverage).toEqual({
      partial: { reason: 'main-transcript-oversize', skippedBytes: 999 },
      unnamedCalls: 0,
    });
  });
});

describe('GET /api/sessions/:id/tools', () => {
  function server(options: { rejected?: boolean } = {}) {
    return buildServer({
      token: TEST_TOKEN,
      schemaVersion: 0,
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
  }

  it('is behind the auth gate', async () => {
    seed(temp);
    const app = server();
    try {
      const response = await app.inject({ method: 'GET', url: '/api/sessions/s1/tools' });
      expect(response.statusCode).toBe(401);
      expect(response.body).not.toContain('Bash');
    } finally {
      await app.close();
    }
  });

  it('serves the profile, with no ingest note when the server has no ingest seam', async () => {
    seed(temp);
    const app = server();
    try {
      const response = await app.inject({
        method: 'GET',
        url: '/api/sessions/s1/tools',
        headers: AUTH,
      });
      expect(response.statusCode).toBe(200);
      const body = response.json<SessionToolsDto>();
      expect(Value.Check(SessionToolsResponseSchema, body)).toBe(true);
      expect(body).toEqual(getSessionTools(temp.db, 's1'));
      expect('latestIngestFailed' in body.coverage).toBe(false);
    } finally {
      await app.close();
    }
  });

  it("says whether ingest's latest read of the session failed", async () => {
    seed(temp);
    for (const rejected of [false, true]) {
      const app = server({ rejected });
      try {
        const response = await app.inject({
          method: 'GET',
          url: '/api/sessions/s1/tools',
          headers: AUTH,
        });
        // A rejection replaces a 404, never a 200: the rows are still true as of their pass.
        expect(response.statusCode).toBe(200);
        expect(response.json<SessionToolsDto>().coverage.latestIngestFailed).toBe(rejected);
      } finally {
        await app.close();
      }
    }
  });

  it('answers 404 for an unknown session and 414 for an id past the bound', async () => {
    const app = server();
    try {
      const unknown = await app.inject({
        method: 'GET',
        url: '/api/sessions/nope/tools',
        headers: AUTH,
      });
      expect(unknown.statusCode).toBe(404);
      expect(unknown.json()).toEqual({ error: 'Session not found.' });

      const tooLong = await app.inject({
        method: 'GET',
        url: `/api/sessions/${'x'.repeat(300)}/tools`,
        headers: AUTH,
      });
      expect(tooLong.statusCode).toBe(414);
    } finally {
      await app.close();
    }
  });
});
