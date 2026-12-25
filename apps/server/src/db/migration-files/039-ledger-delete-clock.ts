import type { Migration } from '../migrations';

export const migration: Migration = {
  id: 39,
  name: 'ledger-delete-clock',
  up(db) {
    // WHY. The incremental read caches (delegation savings, the global DAG,
    // session throughput) keep one entry per session, valid while the
    // session's `ingest_seq` stands still. A DELETE moves no `ingest_seq`
    // (migration 22), so those caches also had to be flushed whenever rows
    // could have been removed. The signal for that was `PRAGMA data_version`,
    // which moves on EVERY commit of another connection. Since ingest writes
    // through a connection of its own, that would flush every session on every
    // ingest tick and re-price the whole corpus on the next read.
    //
    // WHAT. `ingest_clock.deletes` counts the deleted rows of the four tables
    // those caches read. It moves for a delete made by any connection, this
    // process or a `sqlite3` shell, and for nothing else; a rolled-back delete
    // rolls it back too. The value itself means nothing beyond "it moved".
    //
    // WHY NOT STAMP THE SESSION INSTEAD. A stamp would make /api/changes report
    // every session a retention prune touched as new activity, which migration
    // 22 deliberately avoids.
    db.exec(`
      ALTER TABLE ingest_clock ADD COLUMN deletes INTEGER NOT NULL DEFAULT 0
        CHECK (deletes >= 0);

      CREATE TRIGGER sessions_delete_clock
      AFTER DELETE ON sessions
      BEGIN
        UPDATE ingest_clock SET deletes = deletes + 1;
      END;

      CREATE TRIGGER agents_delete_clock
      AFTER DELETE ON agents
      BEGIN
        UPDATE ingest_clock SET deletes = deletes + 1;
      END;

      CREATE TRIGGER token_usage_delete_clock
      AFTER DELETE ON token_usage
      BEGIN
        UPDATE ingest_clock SET deletes = deletes + 1;
      END;

      CREATE TRIGGER orchestration_edges_delete_clock
      AFTER DELETE ON orchestration_edges
      BEGIN
        UPDATE ingest_clock SET deletes = deletes + 1;
      END;
    `);
  },
};
