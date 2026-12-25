/**
 * The ledger delete counter: moves whenever a session, agent, usage or spawn
 * edge row is deleted, by any connection.
 *
 * WHY IT EXISTS. Incremental read caches (delegation savings, the global DAG,
 * session throughput) key each session's cached figure on
 * `sessions.ingest_seq`, which migration 22's triggers bump on every INSERT
 * and every value-changing UPDATE of a session's rows - but deliberately NOT
 * on DELETE (see that migration's note). A retention prune that removes usage
 * rows would therefore leave such a cache serving dollars for rows that no
 * longer exist. Those caches flush when this counter moves.
 *
 * It lives in the database (migration 39's triggers), not in process memory,
 * because the ingest worker and an operator's `sqlite3` shell write through
 * connections of their own. `PRAGMA data_version` would see those too, but it
 * also moves on every ingest commit, which would flush every session each tick.
 */
import type { SqliteDatabase } from './connection';

/**
 * The current count. Read through `prepare`, the only surface the global DAG
 * reader uses (its scoping test wraps the connection in a prepare-only spy).
 */
export function ledgerDeletes(db: SqliteDatabase): number {
  const row = db.prepare('SELECT deletes FROM ingest_clock WHERE id = 1').get() as {
    deletes: number;
  };
  return row.deletes;
}
