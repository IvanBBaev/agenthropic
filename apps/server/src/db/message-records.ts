/**
 * Write path for the tables that say something about ONE usage-bearing message
 * beside its tokens (2026-12-30): `usage_attribution` (migration 43) and
 * `usage_message_facts` (migration 44).
 *
 * It never writes `token_usage`. The ledger decides which session owns a
 * message, and a row is stored only for a message the ledger holds under the
 * session being written. A copy the ownership rule skipped (see
 * `db/token-usage.ts`) therefore brings nothing, and a message taken over has
 * lost its old row to the table's trigger before the new owner's is written.
 *
 * Rows are MERGED: a value read this time replaces the stored one, and a value
 * nobody read this time takes nothing back. A row without any value is not
 * stored. An identical replay performs zero UPDATEs.
 */
import type { SqliteDatabase } from './connection';

type Cell = string | number | null;

/** The layout of one table keyed by `message_id`. */
export interface MessageTable<Row> {
  readonly table: string;
  /** Every column but the key. */
  readonly columns: readonly string[];
  /** The row's values, in the order of `columns`. */
  readonly cells: (row: Row) => readonly Cell[];
}

/**
 * Whether the session owns the message. The `+` keeps SQLite off the session
 * index: with it, the lookup goes through the unique (message_id, bucket) index
 * and reads at most the few rows of one message. Without it, SQLite picks the
 * session index and walks all rows of the session for every message, which
 * makes a session's cost quadratic in its size.
 */
const OWNED =
  'EXISTS (SELECT 1 FROM token_usage WHERE message_id = @id AND +session_id = @sessionId)';

/**
 * The rows whose write would change something: those with a value that is not
 * stored, for a message this session owns. A caller can read this before it
 * takes the write lock and hold the lock only for what is new. A message
 * another session owns stays in even when its values are the same: if the
 * ledger writer takes it over, the stored row goes with the old owner.
 */
export function withoutStoredMessageRows<Row extends { readonly messageId: string }>(
  db: SqliteDatabase,
  { table, columns, cells }: MessageTable<Row>,
  sessionId: string,
  rows: readonly Row[],
): readonly Row[] {
  const stored = db
    .prepare(`SELECT ${columns.join(', ')} FROM ${table} WHERE message_id = @id AND ${OWNED}`)
    .raw();
  return rows.filter((row) => {
    const incoming = cells(row);
    if (incoming.every((value) => value === null)) {
      return false;
    }
    const known = stored.get({ id: row.messageId, sessionId }) as Cell[] | undefined;
    return (
      known === undefined || incoming.some((value, at) => value !== null && value !== known[at])
    );
  });
}

/**
 * Merge one session's rows and return how many messages had none before. Call
 * it after `insertTokenUsageRows`, in the same transaction.
 */
export function writeMessageRows<Row extends { readonly messageId: string }>(
  db: SqliteDatabase,
  { table, columns, cells }: MessageTable<Row>,
  sessionId: string,
  rows: readonly Row[],
): number {
  const upsert = db.prepare(
    `INSERT INTO ${table} (message_id, ${columns.join(', ')})
     SELECT @id, ${columns.map((column) => `@${column}`).join(', ')}
      WHERE ${OWNED}
     ON CONFLICT (message_id) DO UPDATE SET
       ${columns.map((c) => `${c} = COALESCE(excluded.${c}, ${c})`).join(', ')}
     WHERE ${columns.map((c) => `COALESCE(excluded.${c}, ${table}.${c}) IS NOT ${table}.${c}`).join(' OR ')}`,
  );
  const known = db.prepare(`SELECT 1 FROM ${table} WHERE message_id = ?`);
  let inserted = 0;
  for (const row of rows) {
    const values = cells(row);
    if (values.every((value) => value === null)) {
      continue;
    }
    const isNew = known.get(row.messageId) === undefined;
    const { changes } = upsert.run({
      id: row.messageId,
      sessionId,
      ...Object.fromEntries(columns.map((column, at) => [column, values[at]])),
    });
    inserted += isNew ? changes : 0;
  }
  return inserted;
}
