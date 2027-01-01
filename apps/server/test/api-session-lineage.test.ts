/**
 * `GET /api/sessions/:id/lineage` (LAT-5): where a session came from. Pins that
 * a session naming itself is no link, that two sessions naming each other end,
 * that a source outside the database is named and not offered as known, and that
 * both directions use an index. The 409 for a rejected session is pinned in
 * `api-session-rejected.test.ts`.
 */
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { Value } from '@sinclair/typebox/value';
import { SessionLineageResponseSchema, type SessionLineageDto } from '@agenthropic/shared';
import { getSessionLineage } from '../src/api/queries';
import { DERIVED_SESSIONS_SQL, SESSION_SOURCES_SQL } from '../src/api/read-models/session-lineage';
import { buildServer } from '../src/server';
import { createMigratedTempDb, TEST_TOKEN, type TempDb } from './helpers';

const AUTH = { authorization: `Bearer ${TEST_TOKEN}` };
const at = (hour: number) => `2026-12-20T${String(hour).padStart(2, '0')}:00:00.000Z`;

let temp: TempDb;

function read(session: string, maxLinks?: number) {
  const lineage = getSessionLineage(temp.db, session, maxLinks);
  if (lineage === undefined) throw new Error('no such session');
  return lineage;
}

beforeEach(() => {
  temp = createMigratedTempDb();
  temp.db.exec(`
    INSERT INTO sessions (id, project_slug, started_at, last_activity_at, status) VALUES
      ('parent', 'proj-a', '${at(1)}', '${at(9)}', 'completed'),
      ('child-1', 'proj-a', '${at(2)}', '${at(9)}', 'completed'),
      ('child-2', 'proj-a', '${at(3)}', '${at(9)}', 'completed'),
      ('loop-a', 'proj-a', '${at(4)}', '${at(9)}', 'completed'),
      ('loop-b', 'proj-a', '${at(5)}', '${at(9)}', 'completed'),
      ('old', 'proj-a', '${at(6)}', '${at(9)}', 'completed');
    UPDATE sessions SET partial_reason = 'main-transcript-oversize', partial_skipped_bytes = 999
     WHERE id = 'child-2';
    INSERT INTO session_durations (session_id) SELECT id FROM sessions WHERE id <> 'old';
    INSERT INTO session_lineage (session_id, relation, source_session_id, source_started_at) VALUES
      ('parent', 'resume', 'parent', NULL),
      ('parent', 'compact', 'parent', NULL),
      ('parent', 'other', 'parent', NULL),
      ('child-1', 'subprocess', 'parent', '${at(1)}'),
      ('child-1', 'other', 'lost', NULL),
      ('child-2', 'subprocess', 'parent', NULL),
      ('gone', 'other', 'parent', NULL),
      ('loop-a', 'subprocess', 'loop-b', '${at(5)}'),
      ('loop-b', 'subprocess', 'loop-a', '${at(4)}');
  `);
});

afterEach(() => {
  temp.cleanup();
});

describe('getSessionLineage', () => {
  it('is undefined for a session with no row, even when another session names it', () => {
    expect(getSessionLineage(temp.db, 'nope')).toBeUndefined();
    expect(getSessionLineage(temp.db, 'lost')).toBeUndefined();
  });

  it('says that a session was resumed and compacted, and does not link it to itself', () => {
    expect(read('parent')).toMatchObject({ resumed: true, compacted: true, sources: [] });
    const { derived } = read('parent');
    expect(derived.map(({ sessionId }) => sessionId)).not.toContain('parent');
  });

  it('lists the sessions that name it, newest first, one that is not stored last', () => {
    const { derived, coverage } = read('parent');
    expect(derived).toEqual([
      { sessionId: 'child-2', relation: 'subprocess', startedAt: at(3), known: true },
      { sessionId: 'child-1', relation: 'subprocess', startedAt: at(2), known: true },
      { sessionId: 'gone', relation: 'other', startedAt: null, known: false },
    ]);
    expect(coverage).toEqual({ partial: null, recorded: true, sources: 0, derived: 3 });
  });

  it.each([
    ['2026-12-20T03:00:00+02:00', at(2), 'child-2'],
    ['2026-12-20T02:00:00Z', '2026-12-20T02:00:00.500Z', 'child-2'],
    ['2026-12-20T01:00:00-01:00', at(2), 'child-1'],
  ] as const)('compares %s and %s by instant then id before cutting the list', (a, b, first) => {
    const update = temp.db.prepare('UPDATE sessions SET started_at = ? WHERE id = ?');
    update.run(a, 'child-1');
    update.run(b, 'child-2');

    const { derived, coverage } = read('parent', 1);
    expect(derived).toEqual([
      {
        sessionId: first,
        relation: 'subprocess',
        startedAt: first === 'child-1' ? a : b,
        known: true,
      },
    ]);
    expect(coverage.derived).toBe(3);
  });

  it('names its sources with the start the record gives, and one the database lacks', () => {
    expect(read('child-1')).toMatchObject({
      resumed: false,
      compacted: false,
      sources: [
        { sessionId: 'parent', relation: 'subprocess', startedAt: at(1), known: true },
        { sessionId: 'lost', relation: 'other', startedAt: null, known: false },
      ],
      derived: [],
    });
  });

  it('takes one step when two sessions name each other', () => {
    for (const [session, other] of [
      ['loop-a', 'loop-b'],
      ['loop-b', 'loop-a'],
    ] as const) {
      const { sources, derived } = read(session);
      expect(sources.map(({ sessionId }) => sessionId)).toEqual([other]);
      expect(derived.map(({ sessionId }) => sessionId)).toEqual([other]);
    }
  });

  it('makes no link of a resume or a compaction that names another session', () => {
    temp.db.exec(`INSERT INTO session_lineage (session_id, relation, source_session_id)
                  VALUES ('old', 'resume', 'loop-a'), ('old', 'compact', 'loop-a')`);
    expect(read('old')).toMatchObject({ resumed: true, compacted: true, sources: [] });
    expect(read('loop-a').derived.map(({ sessionId }) => sessionId)).toEqual(['loop-b']);
  });

  it('counts the links that a cut list leaves out', () => {
    const { derived, coverage } = read('parent', 1);
    expect(derived.map(({ sessionId }) => sessionId)).toEqual(['child-2']);
    expect(coverage.derived).toBe(3);
    const child = read('child-1', 1);
    expect(child.sources.map(({ sessionId }) => sessionId)).toEqual(['parent']);
    expect(child.coverage.sources).toBe(2);
  });

  it('says when a session was read in part, or before its sources were recorded', () => {
    expect(read('child-2').coverage.partial).toEqual({
      reason: 'main-transcript-oversize',
      skippedBytes: 999,
    });
    expect(read('old')).toEqual({
      sessionId: 'old',
      resumed: false,
      compacted: false,
      sources: [],
      derived: [],
      coverage: { partial: null, recorded: false, sources: 0, derived: 0 },
    });
  });

  it('reads both directions through an index', () => {
    const plan = (sql: string) =>
      temp.db
        .prepare<unknown[], { detail: string }>(`EXPLAIN QUERY PLAN ${sql}`)
        .all('parent')
        .map(({ detail }) => detail);
    const forward = plan(SESSION_SOURCES_SQL);
    expect(forward).toContainEqual(
      expect.stringMatching(/^SEARCH l USING PRIMARY KEY \(session_id=\?\)/),
    );
    const reverse = plan(DERIVED_SESSIONS_SQL);
    expect(reverse).toContainEqual(
      expect.stringMatching(
        /^SEARCH l USING (COVERING )?INDEX idx_session_lineage_source \(source_session_id=\?\)/,
      ),
    );
    for (const detail of [...forward, ...reverse]) expect(detail).not.toMatch(/^SCAN/);
  });
});

describe('GET /api/sessions/:id/lineage', () => {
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
    const response = await get('/api/sessions/parent/lineage', { headers: {} });
    expect(response.statusCode).toBe(401);
    expect(response.body).not.toContain('child-1');
  });

  it('serves the read model, with no ingest note when the server has no ingest seam', async () => {
    for (const session of ['parent', 'child-1']) {
      const response = await get(`/api/sessions/${session}/lineage`);
      expect(response.statusCode).toBe(200);
      const body = response.json<SessionLineageDto>();
      expect(Value.Check(SessionLineageResponseSchema, body)).toBe(true);
      expect(body).toEqual(read(session));
    }
  });

  it.each([false, true])('reports a failed latest read as %s', async (rejected) => {
    const response = await get('/api/sessions/parent/lineage', { rejected });
    expect(response.statusCode).toBe(200);
    expect(response.json<SessionLineageDto>().coverage.latestIngestFailed).toBe(rejected);
  });

  it('answers 404 for an unknown session', async () => {
    const response = await get('/api/sessions/nope/lineage');
    expect(response.statusCode).toBe(404);
    expect(response.json()).toEqual({ error: 'Session not found.' });
  });
});
