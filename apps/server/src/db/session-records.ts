/**
 * Write path for the four per-record tables of migration 41 (2026-12-26):
 * `hook_runs`, `limit_refusals`, `usage_limit_snapshots` and `compactions`.
 * Each holds one row per transcript record (a snapshot: one per limit it
 * lists), keyed by the record's `uuid`, and all four are written the same way,
 * so a table is a list of columns here and the statements are built from it.
 *
 * IDEMPOTENT. A transcript line never changes once written: the upsert carries
 * a WHERE guard over every column, so an identical replay performs zero
 * UPDATEs, the proof the usage ledger, `api_errors` and `tool_calls` give.
 *
 * OWNERSHIP is the usage ledger's M-12 / DAT-15 rule, reused rather than
 * restated ({@link ownsBefore} in `token-usage.ts`). A CLI resume or fork
 * copies history lines verbatim into a new session file, so the same `uuid`
 * can arrive from two sessions; exactly one owns it - the earlier-starting
 * session, then the smaller id - whichever file is ingested first. A copy from
 * a session that does not own the record is skipped; a copy from one that does
 * takes the row over. Either way it is counted, and logged as a count only.
 *
 * SHORT WRITE LOCK. `hook_runs` is the largest table by row count and a live
 * session is re-read whole on every pass, so {@link withoutStoredRecords} lets
 * the projection leave out, before its transaction, every row already stored.
 */
import type { SqliteDatabase } from './connection';
import { ownsBefore } from './token-usage';

/** One hook run, shaped for storage by the normalizer. */
export interface HookRunRow {
  readonly uuid: string;
  /** Resolved: the main agent's id is the session id, never null. */
  readonly agentId: string;
  /** Canonical `YYYY-MM-DDTHH:mm:ss.sssZ`, as every instant below. */
  readonly recordedAt: string;
  /** After the label storage rule (`ingest/label.ts`), as every word below. */
  readonly event: string | null;
  /** The base name of the hook's script. */
  readonly label: string | null;
  readonly toolUseId: string | null;
  readonly isAsync: boolean;
  readonly outcome: 'success' | 'error' | 'cancelled' | null;
  readonly timedOut: boolean | null;
  readonly exitCode: number | null;
  readonly durationMs: number | null;
}

/** One request a usage limit refused. */
export interface LimitRefusalRow {
  readonly uuid: string;
  readonly agentId: string;
  readonly occurredAt: string;
  readonly window: string | null;
  readonly resetsAt: string | null;
  readonly overageStatus: string | null;
  readonly overageDisabledReason: string | null;
  readonly usingOverage: boolean | null;
}

/** One limit of one `/usage` snapshot. */
export interface UsageLimitSnapshotRow {
  readonly uuid: string;
  /** The limit's place in the snapshot's list. */
  readonly ordinal: number;
  readonly agentId: string;
  readonly recordedAt: string;
  readonly group: string | null;
  readonly kind: string;
  readonly percent: number;
  readonly resetsAt: string | null;
  readonly scopeModel: string | null;
}

/** One compaction boundary. */
export interface CompactionRow {
  readonly uuid: string;
  readonly agentId: string;
  readonly recordedAt: string;
  readonly trigger: string | null;
  readonly tokensBefore: number | null;
  readonly tokensAfter: number | null;
  readonly durationMs: number | null;
}

type Cell = string | number | null;

/** How one table's rows are laid out. `session_id` is the writer's own and not listed. */
export interface RecordTable<Row> {
  readonly table: string;
  /** The primary-key columns first, `keyLength` of them. */
  readonly columns: readonly string[];
  readonly keyLength: number;
  /** The row's values, in the order of `columns`. */
  readonly cells: (row: Row) => readonly Cell[];
}

export interface RecordInsertResult {
  /** Rows that did not exist before. */
  readonly inserted: number;
  /** Rows changed in place: a different value, or taken over from another session. */
  readonly corrected: number;
  /** Records another session also carries, skipped or taken over (see OWNERSHIP above). */
  readonly crossSessionCollisions: number;
}

/** A tri-state flag as SQLite stores it. */
export function flag(value: boolean | null): 0 | 1 | null {
  return value === null ? null : value ? 1 : 0;
}

export const HOOK_RUNS: RecordTable<HookRunRow> = {
  table: 'hook_runs',
  columns: [
    'uuid',
    'agent_id',
    'recorded_at',
    'event',
    'label',
    'tool_use_id',
    'is_async',
    'outcome',
    'timed_out',
    'exit_code',
    'duration_ms',
  ],
  keyLength: 1,
  cells: (row) => [
    row.uuid,
    row.agentId,
    row.recordedAt,
    row.event,
    row.label,
    row.toolUseId,
    flag(row.isAsync),
    row.outcome,
    flag(row.timedOut),
    row.exitCode,
    row.durationMs,
  ],
};

export const LIMIT_REFUSALS: RecordTable<LimitRefusalRow> = {
  table: 'limit_refusals',
  columns: [
    'uuid',
    'agent_id',
    'occurred_at',
    'limit_window',
    'resets_at',
    'overage_status',
    'overage_disabled_reason',
    'using_overage',
  ],
  keyLength: 1,
  cells: (row) => [
    row.uuid,
    row.agentId,
    row.occurredAt,
    row.window,
    row.resetsAt,
    row.overageStatus,
    row.overageDisabledReason,
    flag(row.usingOverage),
  ],
};

export const USAGE_LIMIT_SNAPSHOTS: RecordTable<UsageLimitSnapshotRow> = {
  table: 'usage_limit_snapshots',
  columns: [
    'uuid',
    'ordinal',
    'agent_id',
    'recorded_at',
    'limit_group',
    'limit_kind',
    'percent',
    'resets_at',
    'scope_model',
  ],
  keyLength: 2,
  cells: (row) => [
    row.uuid,
    row.ordinal,
    row.agentId,
    row.recordedAt,
    row.group,
    row.kind,
    row.percent,
    row.resetsAt,
    row.scopeModel,
  ],
};

export const COMPACTIONS: RecordTable<CompactionRow> = {
  table: 'compactions',
  columns: [
    'uuid',
    'agent_id',
    'recorded_at',
    'trigger_word',
    'tokens_before',
    'tokens_after',
    'duration_ms',
  ],
  keyLength: 1,
  cells: (row) => [
    row.uuid,
    row.agentId,
    row.recordedAt,
    row.trigger,
    row.tokensBefore,
    row.tokensAfter,
    row.durationMs,
  ],
};

/** The key cells as one string. A uuid holds no line break, so no two keys share a spelling. */
function keyOf(cells: readonly Cell[], keyLength: number): string {
  return cells.slice(0, keyLength).join('\n');
}

/**
 * The rows not already stored, value for value, under this session: the
 * counterpart of `withoutStoredUsage` in `token-usage.ts`, for the same reason
 * and with the same rule for what stays in. A row another session holds stays
 * in, because only the writer can settle who owns it.
 */
export function withoutStoredRecords<Row>(
  db: SqliteDatabase,
  { table, columns, keyLength, cells }: RecordTable<Row>,
  sessionId: string,
  rows: readonly Row[],
): readonly Row[] {
  if (rows.length === 0) {
    return rows;
  }
  const stored = new Map<string, readonly Cell[]>();
  const select = db
    .prepare(`SELECT ${columns.join(', ')} FROM ${table} WHERE session_id = ?`)
    .raw();
  for (const row of select.iterate(sessionId) as IterableIterator<Cell[]>) {
    stored.set(keyOf(row, keyLength), row);
  }
  return rows.filter((row) => {
    const incoming = cells(row);
    const known = stored.get(keyOf(incoming, keyLength));
    return known === undefined || incoming.some((value, index) => value !== known[index]);
  });
}

interface StoredOwner {
  readonly sessionId: string;
  /** `julianday(sessions.started_at)` of the stored owner; null when unknown. */
  readonly ownerStart: number | null;
}

/**
 * Upsert one session's records of one table. Runs inside the caller's
 * transaction when there is one (the projection's), and is its own otherwise.
 */
export function insertRecords<Row>(
  db: SqliteDatabase,
  { table, columns, keyLength, cells }: RecordTable<Row>,
  sessionId: string,
  rows: readonly Row[],
): RecordInsertResult {
  if (rows.length === 0) {
    return { inserted: 0, corrected: 0, crossSessionCollisions: 0 };
  }
  const key = columns.slice(0, keyLength);
  const values = [...columns.slice(keyLength), 'session_id'];
  const upsert = db.prepare(
    `INSERT INTO ${table} (${[...columns, 'session_id'].join(', ')})
     VALUES (${[...columns, 'session_id'].map(() => '?').join(', ')})
     ON CONFLICT (${key.join(', ')}) DO UPDATE SET
       ${values.map((column) => `${column} = excluded.${column}`).join(', ')}
     WHERE ${values.map((column) => `${table}.${column} IS NOT excluded.${column}`).join(' OR ')}`,
  );
  const storedOwner = db.prepare(
    `SELECT r.session_id AS sessionId, julianday(s.started_at) AS ownerStart
       FROM ${table} r
       LEFT JOIN sessions s ON s.id = r.session_id
      WHERE ${key.map((column) => `r.${column} = ?`).join(' AND ')}`,
  );
  const sessionStart = db.prepare(
    'SELECT julianday(started_at) AS start FROM sessions WHERE id = ?',
  );

  const result = db
    .transaction((): RecordInsertResult => {
      let inserted = 0;
      let corrected = 0;
      let crossSessionCollisions = 0;
      const start =
        (sessionStart.get(sessionId) as { start: number | null } | undefined)?.start ?? null;
      for (const row of rows) {
        const incoming = cells(row);
        const stored = storedOwner.get(...incoming.slice(0, keyLength)) as StoredOwner | undefined;
        if (stored !== undefined && stored.sessionId !== sessionId) {
          crossSessionCollisions += 1;
          if (
            !ownsBefore(
              { start, id: sessionId },
              { start: stored.ownerStart, id: stored.sessionId },
            )
          ) {
            continue;
          }
        }
        const { changes } = upsert.run(...incoming, sessionId);
        if (stored === undefined) inserted += changes;
        else corrected += changes;
      }
      return { inserted, corrected, crossSessionCollisions };
    })
    .immediate();

  if (result.crossSessionCollisions > 0) {
    // Counts only, never ids or values: the log must not become a payload channel.
    console.warn(
      `[session-records] ${String(result.crossSessionCollisions)} ${table} record(s) also carried ` +
        'by another session (resume/fork replay; each stored once under its owner)',
    );
  }
  return result;
}
