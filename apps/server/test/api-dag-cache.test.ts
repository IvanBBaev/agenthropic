/**
 * Row-1 performance - the per-session agent-usage cache behind
 * `getGlobalDag`, tested on a real migrated temp-file database. A session's
 * cached rollup is served only while its `ingest_seq` stamp and the global key
 * (pricing, ledger delete counter) prove it cannot have moved. Work is
 * proven by COUNTING re-priced sessions through the probe seam, never by timing.
 *
 * Seeded output rates (WP-C1): claude-fable-5 $50, claude-sonnet-5 $10 per Mtok.
 */
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { getGlobalDag, type GlobalDagProbe } from '../src/api/queries';
import { openDatabase, type SqliteDatabase } from '../src/db/connection';
import { deleteExpiredWindow } from '../src/db/retention-queries';
import { createMigratedTempDb, type TempDb } from './helpers';

const AT = '2026-07-10T01:00:00.000Z';

/** Main on fable (1 Mtok, $50) and one subagent on sonnet (1 Mtok, $10). */
function seedSession(db: SqliteDatabase, sessionId: string, at: string = AT): void {
  db.prepare(
    `INSERT INTO sessions (id, project_slug, started_at, last_activity_at, status)
     VALUES (?, 'proj', ?, ?, 'active')`,
  ).run(sessionId, at, at);
  const insertAgent = db.prepare(
    `INSERT INTO agents (id, session_id, type, subagent_type, status, parent_agent_id, first_seen_at, last_seen_at)
     VALUES (?, ?, ?, NULL, 'completed', ?, ?, ?)`,
  );
  insertAgent.run(`${sessionId}-main`, sessionId, 'main', null, at, at);
  insertAgent.run(`${sessionId}-sub`, sessionId, 'subagent', `${sessionId}-main`, at, at);
  const insertUsage = db.prepare(
    `INSERT INTO token_usage (session_id, agent_id, message_id, model, bucket, tokens, is_compaction_baseline, occurred_at)
     VALUES (?, ?, ?, ?, 'output', 1000000, 0, ?)`,
  );
  insertUsage.run(sessionId, `${sessionId}-main`, `${sessionId}-m`, 'claude-fable-5', at);
  insertUsage.run(sessionId, `${sessionId}-sub`, `${sessionId}-s`, 'claude-sonnet-5', at);
}

function makeProbe(): { probe: GlobalDagProbe; priced: string[] } {
  const priced: string[] = [];
  return { probe: { onSessionPriced: (id) => priced.push(id) }, priced };
}

describe('global DAG - per-session agent usage cache', () => {
  let temp: TempDb;

  beforeEach(() => {
    temp = createMigratedTempDb();
    seedSession(temp.db, 's-a');
    seedSession(temp.db, 's-b');
  });

  afterEach(() => {
    temp.cleanup();
  });

  const read = (probe?: GlobalDagProbe, limit = 100) => getGlobalDag(temp.db, limit, {}, probe);
  const cost = (dag: ReturnType<typeof read>, id: string) =>
    dag.nodes.find((node) => node.id === id)?.costUsd;
  const sortedPriced = (priced: string[]) => [...priced].sort();

  it('prices each selected session once, then serves an unchanged read from cache', () => {
    const { probe, priced } = makeProbe();
    const first = read(probe);
    expect(sortedPriced(priced)).toEqual(['s-a', 's-b']);
    expect(cost(first, 's-a-main')).toBeCloseTo(50, 9);
    expect(cost(first, 's-a-sub')).toBeCloseTo(10, 9);
    const second = read(probe);
    expect(priced).toHaveLength(2);
    expect(second).toEqual(first);
  });

  it('reprices ONLY the session whose rows changed', () => {
    const { probe, priced } = makeProbe();
    read(probe);
    temp.db.prepare(`UPDATE token_usage SET tokens = 2000000 WHERE message_id = 's-b-s'`).run();
    const after = read(probe);
    expect(priced.slice(2)).toEqual(['s-b']);
    expect(cost(after, 's-b-sub')).toBeCloseTo(20, 9);
    expect(cost(after, 's-a-sub')).toBeCloseTo(10, 9);
  });

  it('does not reprice on an idempotent rewrite', () => {
    const { probe, priced } = makeProbe();
    read(probe);
    temp.db.prepare(`UPDATE token_usage SET tokens = tokens WHERE session_id = 's-a'`).run();
    read(probe);
    expect(priced).toHaveLength(2);
  });

  it('prices a new session and reports zero for an agent with no usage', () => {
    const { probe, priced } = makeProbe();
    read(probe);
    seedSession(temp.db, 's-c');
    temp.db
      .prepare(
        `INSERT INTO agents (id, session_id, type, subagent_type, status, parent_agent_id, first_seen_at, last_seen_at)
         VALUES ('s-a-idle', 's-a', 'subagent', NULL, 'completed', 's-a-main', ?, ?)`,
      )
      .run(AT, AT);
    const after = read(probe);
    expect(sortedPriced(priced.slice(2))).toEqual(['s-a', 's-c']);
    const idle = after.nodes.find((node) => node.id === 's-a-idle');
    expect(idle?.totalTokens).toBe(0);
    expect(idle?.costUsd).toBe(0);
  });

  it('flushes everything on a retention DELETE', () => {
    const { probe, priced } = makeProbe();
    temp.db
      .prepare(`UPDATE token_usage SET occurred_at = ? WHERE session_id = 's-b'`)
      .run('2025-07-10T01:00:00.000Z');
    read(probe);
    priced.length = 0;
    const maxId = (temp.db.prepare('SELECT MAX(id) AS m FROM token_usage').get() as { m: number })
      .m;
    expect(deleteExpiredWindow(temp.db, 'token_usage', '2026-01-01T00:00:00.000Z', maxId)).toBe(2);
    const after = read(probe);
    expect(sortedPriced(priced)).toEqual(['s-a', 's-b']);
    expect(cost(after, 's-b-sub')).toBe(0);
  });

  it('reworks only the written session when a FOREIGN connection inserts', () => {
    const { probe, priced } = makeProbe();
    read(probe);
    priced.length = 0;
    const other = openDatabase(temp.path);
    try {
      other
        .prepare(
          `INSERT INTO token_usage (session_id, agent_id, message_id, model, bucket, tokens, is_compaction_baseline, occurred_at)
           VALUES ('s-b', 's-b-sub', 's-b-foreign', 'claude-sonnet-5', 'output', 1000000, 0, ?)`,
        )
        .run(AT);
    } finally {
      other.close();
    }
    read(probe);
    expect(priced).toEqual(['s-b']);
  });

  it('flushes everything on a FOREIGN connection DELETE', () => {
    const { probe, priced } = makeProbe();
    read(probe);
    const other = openDatabase(temp.path);
    try {
      other.prepare(`DELETE FROM token_usage WHERE message_id = 's-a-s'`).run();
    } finally {
      other.close();
    }
    const after = read(probe);
    expect(priced).toHaveLength(4);
    expect(cost(after, 's-a-sub')).toBe(0);
  });

  it('flushes everything when the pricing table changes', () => {
    const { probe, priced } = makeProbe();
    read(probe);
    temp.db
      .prepare(
        `UPDATE model_pricing SET usd_per_mtok = usd_per_mtok * 2 WHERE model = 'claude-sonnet-5'`,
      )
      .run();
    const after = read(probe);
    expect(priced).toHaveLength(4);
    expect(cost(after, 's-a-sub')).toBeCloseTo(20, 9);
  });

  it('never trusts a session whose sessions row is missing (no stamp)', () => {
    const { probe, priced } = makeProbe();
    temp.db.pragma('foreign_keys = OFF');
    temp.db.prepare(`DELETE FROM sessions WHERE id = 's-b'`).run();
    temp.db.pragma('foreign_keys = ON');
    read(probe);
    read(probe);
    expect(sortedPriced(priced)).toEqual(['s-a', 's-b', 's-b']);
  });

  describe('labels beside the cached rollup (migration 32)', () => {
    const node = (dag: ReturnType<typeof read>, id: string) =>
      dag.nodes.find((candidate) => candidate.id === id);

    it('serves the cached model list unchanged, and re-reads it with the rollup', () => {
      const { probe, priced } = makeProbe();
      expect(node(read(probe), 's-b-sub')?.models).toEqual(['claude-sonnet-5']);
      expect(node(read(probe), 's-b-sub')?.models).toEqual(['claude-sonnet-5']);
      expect(priced).toHaveLength(2);

      // A new usage row stamps the session, so the list moves with the totals.
      temp.db
        .prepare(
          `INSERT INTO token_usage (session_id, agent_id, message_id, model, bucket, tokens, is_compaction_baseline, occurred_at)
           VALUES ('s-b', 's-b-sub', 's-b-s2', 'claude-fable-5', 'output', 3000000, 0, ?)`,
        )
        .run(AT);
      const after = read(probe);
      expect(priced.slice(2)).toEqual(['s-b']);
      expect(node(after, 's-b-sub')?.models).toEqual(['claude-fable-5', 'claude-sonnet-5']);
      expect(node(after, 's-a-sub')?.models).toEqual(['claude-sonnet-5']);
    });

    it('never serves a stale description: it is read with the row, not cached', () => {
      const { probe, priced } = makeProbe();
      expect(node(read(probe), 's-a-sub')?.description).toBeNull();
      // Migration 32 keeps `description` out of the ingest_seq stamp, so this
      // write re-prices nothing - and must still be visible on the next read.
      temp.db.prepare(`UPDATE agents SET description = 'named later' WHERE id = 's-a-sub'`).run();
      expect(node(read(probe), 's-a-sub')?.description).toBe('named later');
      expect(priced).toHaveLength(2);
    });

    it('hands each read its own model arrays, so a caller cannot edit the cache', () => {
      const first = read();
      node(first, 's-a-sub')?.models.push('tampered');
      expect(node(read(), 's-a-sub')?.models).toEqual(['claude-sonnet-5']);
    });
  });

  it('keeps only the current selection in the cache', () => {
    const { probe, priced } = makeProbe();
    read(probe);
    // A one-node cap selects one session; the other falls out of the cache and
    // is priced again when a wider read selects it.
    read(probe, 1);
    priced.length = 0;
    read(probe);
    expect(priced).toHaveLength(1);
  });
});
