/**
 * Migration 39: `ingest_clock.deletes` moves by one per deleted ledger row, on
 * whichever connection the delete ran, and on nothing else. The read caches
 * hang on it, because a DELETE stamps no `ingest_seq`.
 */
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { openDatabase } from '../src/db/connection';
import { ledgerDeletes } from '../src/db/ledger-deletes';
import { createMigratedTempDb, insertAgent, insertSession, type TempDb } from './helpers';

describe('migration 39 (ledger-delete-clock)', () => {
  let temp: TempDb;

  beforeEach(() => {
    temp = createMigratedTempDb();
    insertSession(temp.db, 's-1');
    insertAgent(temp.db, 'a-main', 's-1');
    insertAgent(temp.db, 'a-sub', 's-1', 'a-main');
    temp.db.exec(`
      INSERT INTO token_usage (session_id, agent_id, message_id, model, bucket, tokens, is_compaction_baseline, occurred_at)
      VALUES ('s-1', 'a-sub', 'm-1', 'claude-sonnet-5', 'output', 5, 0, '2026-07-11T00:00:00.000Z');
      INSERT INTO orchestration_edges (session_id, parent_agent_id, child_agent_id, source, instance, host_id)
      VALUES ('s-1', 'a-main', 'a-sub', 'tool_use', 'local', 'host');
    `);
  });

  afterEach(() => {
    temp.cleanup();
  });

  it('starts at zero and ignores inserts and updates', () => {
    temp.db.exec(`UPDATE token_usage SET tokens = 6; UPDATE agents SET status = 'completed'`);
    expect(ledgerDeletes(temp.db)).toBe(0);
  });

  it('counts a delete on each ledger table, from another connection too', () => {
    const other = openDatabase(temp.path);
    try {
      const counts = [
        'DELETE FROM orchestration_edges',
        'DELETE FROM token_usage',
        `DELETE FROM agents WHERE id = 'a-sub'`,
        `DELETE FROM agents WHERE id = 'a-main'`,
        'DELETE FROM sessions',
      ].map((sql) => {
        other.exec(sql);
        return ledgerDeletes(temp.db);
      });
      expect(counts).toEqual([1, 2, 3, 4, 5]);
    } finally {
      other.close();
    }
  });

  it('takes the count back when the delete is rolled back', () => {
    temp.db.exec('BEGIN; DELETE FROM token_usage; ROLLBACK');
    expect(ledgerDeletes(temp.db)).toBe(0);
  });
});
