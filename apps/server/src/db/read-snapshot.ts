/**
 * Run several reads against ONE state of the database.
 *
 * Ingest commits from a worker thread through its own connection, so a commit
 * can land between two statements of one request: a list and its total, or a
 * session's sums and its agents, would then describe different moments. A
 * deferred transaction pins the WAL snapshot at the first read and holds no
 * lock a writer waits for.
 *
 * `read` must only read. A write inside it would have to upgrade the snapshot,
 * which SQLite refuses with SQLITE_BUSY_SNAPSHOT once another connection has
 * committed.
 */
import type { SqliteDatabase } from './connection';

export function readSnapshot<T>(db: SqliteDatabase, read: () => T): T {
  return db.transaction(read).deferred();
}
