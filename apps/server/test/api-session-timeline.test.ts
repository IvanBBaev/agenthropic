/**
 * `GET /api/sessions/:id/timeline` (SES-5): the calls of one session by time.
 * Pins the paging (no call repeated, none dropped, an instant never split),
 * what counts as a mark, the lane order and what the response admits to not
 * placing. The 409 for a rejected session is pinned in
 * `api-session-rejected.test.ts`.
 */
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { Value } from '@sinclair/typebox/value';
import { SessionTimelineResponseSchema, type SessionTimelineDto } from '@agenthropic/shared';
import { getSessionTimeline } from '../src/api/queries';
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
    UPDATE sessions SET partial_reason = 'main-transcript-oversize', partial_skipped_bytes = 999
     WHERE id = 's2';
    INSERT INTO agents (id, session_id, type, subagent_type, status, parent_agent_id,
                        first_seen_at, last_seen_at, description) VALUES
      ('s1', 's1', 'main', NULL, 'working', NULL, NULL, NULL, NULL),
      ('ag1', 's1', 'subagent', 'Explore', 'working', 's1', NULL, NULL, 'Map the code'),
      ('ag2', 's1', 'subagent', 'general-purpose', 'completed', 's1', NULL, NULL, NULL);
    INSERT INTO tool_calls (tool_use_id, session_id, agent_id, tool_name, called_at, result_at,
                            result_recorded, is_error, detail_recorded) VALUES
      ('b1', 's1', 'ag2', 'Grep', '${at(1)}', '${at(2)}', 1, 0, 0),
      ('m1', 's1', 's1', 'Bash', '${at(3)}', '${at(4)}', 1, 1, 0),
      ('a1', 's1', 'ag1', NULL, '${at(5)}', NULL, 1, NULL, 0),
      ('m2', 's1', 's1', 'Read', '${at(5)}', '${at(6)}', 1, 0, 0),
      ('m3', 's1', 's1', 'AskUserQuestion', '${at(9)}', NULL, 0, NULL, 0),
      ('b2', 's1', 'ag2', 'AskUserQuestion', '${at(9)}', NULL, 0, NULL, 0),
      ('u1', 's1', 's1', 'Bash', NULL, NULL, 0, NULL, 0),
      ('x1', 's2', 's2', 'Bash', '${at(3)}', NULL, 0, NULL, 0);
    INSERT INTO compactions (uuid, session_id, agent_id, recorded_at) VALUES
      ('c1', 's1', 's1', '${at(4)}'),
      ('c2', 's2', 's2', '${at(4)}');
    INSERT INTO limit_refusals (uuid, session_id, agent_id, occurred_at) VALUES
      ('l0', 's1', 'ghost', '${at(0)}'),
      ('l1', 's1', 'ag1', '${at(7)}');
  `);
}

/** Every call of a page as `<agent>:<tool>@<minute>`. */
function callsOf(page: Pick<SessionTimelineDto, 'lanes'> | undefined): string[] {
  return (page?.lanes ?? []).flatMap((lane) =>
    lane.calls.map((call) => `${lane.agentId}:${call.tool}@${Number(call.calledAt.slice(14, 16))}`),
  );
}

beforeEach(() => {
  temp = createMigratedTempDb();
  seed();
});

afterEach(() => {
  temp.cleanup();
});

describe('getSessionTimeline', () => {
  it('is undefined for a session with no row', () => {
    expect(getSessionTimeline(temp.db, 'nope')).toBeUndefined();
  });

  it('serves an empty page for a session with no call', () => {
    expect(getSessionTimeline(temp.db, 'empty')).toEqual({
      sessionId: 'empty',
      window: { from: null, before: null },
      lanes: [],
      marks: [],
      coverage: { partial: null, sessionCalls: 0, undatedCalls: 0, calls: 0, marks: 0 },
    });
  });

  it('puts the main agent first, then agents by first call or mark, and keeps missing facts null', () => {
    const page = getSessionTimeline(temp.db, 's1');
    expect(page?.window).toEqual({ from: null, before: null });
    expect(page?.lanes.map((lane) => lane.agentId)).toEqual(['s1', 'ghost', 'ag2', 'ag1']);
    expect(page?.lanes[0]?.calls[0]).toEqual({
      tool: 'Bash',
      calledAt: at(3),
      resultAt: at(4),
      resultRecorded: true,
      isError: true,
    });
    // An agent with only a mark has a lane, and no agent row means no label.
    expect(page?.lanes[1]).toEqual({
      agentId: 'ghost',
      agentType: null,
      subagentType: null,
      agentDescription: null,
      calls: [],
    });
    expect(page?.lanes[3]).toEqual({
      agentId: 'ag1',
      agentType: 'subagent',
      subagentType: 'Explore',
      agentDescription: 'Map the code',
      calls: [{ tool: null, calledAt: at(5), resultAt: null, resultRecorded: true, isError: null }],
    });
    expect(page?.coverage).toEqual({
      partial: null,
      sessionCalls: 7,
      undatedCalls: 1,
      calls: 6,
      marks: 4,
    });
  });

  it('marks compactions, limit hits and the open question of a working agent only', () => {
    // ag2 asked as well, but it has completed: nobody is waiting for that answer.
    expect(getSessionTimeline(temp.db, 's1')?.marks).toEqual([
      { kind: 'limit', agentId: 'ghost', at: at(0) },
      { kind: 'compaction', agentId: 's1', at: at(4) },
      { kind: 'limit', agentId: 'ag1', at: at(7) },
      { kind: 'question', agentId: 's1', at: at(9) },
    ]);
  });

  it('keeps the newest marks when there are more than it lists, and says how many there are', () => {
    const page = getSessionTimeline(temp.db, 's1', null, 100, 2);
    expect(page?.marks.map((mark) => mark.at)).toEqual([at(7), at(9)]);
    expect(page?.coverage.marks).toBe(4);
  });

  it('pages back by time without splitting an instant, repeating a call or dropping one', () => {
    const pages = [];
    let before: string | null = null;
    do {
      const page: ReturnType<typeof getSessionTimeline> = getSessionTimeline(
        temp.db,
        's1',
        before,
        3,
      );
      pages.push(page);
      before = page?.window.from ?? null;
    } while (before !== null);

    // The third newest call shares its instant with the fourth: both are served.
    expect(pages.map((page) => page?.window)).toEqual([
      { from: at(5), before: null },
      { from: null, before: at(5) },
    ]);
    expect(pages.map((page) => page?.coverage.calls)).toEqual([4, 2]);
    expect(pages.flatMap(callsOf).sort()).toEqual(
      callsOf(getSessionTimeline(temp.db, 's1')).sort(),
    );
    expect(pages.map((page) => page?.marks.length)).toEqual([2, 2]);
  });

  it('has no older page when the page is exactly full', () => {
    expect(getSessionTimeline(temp.db, 's1', at(5), 2)?.window).toEqual({
      from: null,
      before: at(5),
    });
  });
});

describe('GET /api/sessions/:id/timeline', () => {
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
    const response = await get('/api/sessions/s1/timeline', { headers: {} });
    expect(response.statusCode).toBe(401);
    expect(response.body).not.toContain('Bash');
  });

  it('serves the newest page, with no ingest note when the server has no ingest seam', async () => {
    const response = await get('/api/sessions/s1/timeline');
    expect(response.statusCode).toBe(200);
    const body = response.json<SessionTimelineDto>();
    expect(Value.Check(SessionTimelineResponseSchema, body)).toBe(true);
    expect(body).toEqual(getSessionTimeline(temp.db, 's1'));
  });

  it('serves no call id', async () => {
    const response = await get('/api/sessions/s1/timeline');
    for (const id of ['"b1"', '"m1"', '"c1"', '"l1"']) expect(response.body).not.toContain(id);
  });

  it('reads `before` in any zone and serves it back in the stored form', async () => {
    const response = await get(
      `/api/sessions/s1/timeline?before=${encodeURIComponent('2026-12-20T12:05:00+02:00')}`,
    );
    expect(response.statusCode).toBe(200);
    const body = response.json<SessionTimelineDto>();
    expect(body.window).toEqual({ from: null, before: at(5) });
    expect(callsOf(body)).toEqual(['s1:Bash@3', 'ag2:Grep@1']);
  });

  it.each(['yesterday', '2026-12-20T10:00:00', '2026-02-31T10:00:00Z'])(
    'answers 400 for `before=%s`',
    async (before) => {
      const response = await get(`/api/sessions/s1/timeline?before=${before}`);
      expect(response.statusCode).toBe(400);
      expect(response.json<{ error: string }>().error).toContain('before');
    },
  );

  it('says why the session was read only in part', async () => {
    const response = await get('/api/sessions/s2/timeline');
    expect(response.json<SessionTimelineDto>().coverage.partial).toMatchObject({
      reason: 'main-transcript-oversize',
    });
  });

  it.each([false, true])('reports a failed latest read as %s', async (rejected) => {
    const response = await get('/api/sessions/s1/timeline', { rejected });
    expect(response.statusCode).toBe(200);
    expect(response.json<SessionTimelineDto>().coverage.latestIngestFailed).toBe(rejected);
  });

  it('answers 404 for an unknown session', async () => {
    const response = await get('/api/sessions/nope/timeline');
    expect(response.statusCode).toBe(404);
    expect(response.json()).toEqual({ error: 'Session not found.' });
  });
});
