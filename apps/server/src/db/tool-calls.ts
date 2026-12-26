/**
 * Write path for `tool_calls` (migration 35, 2026-12-23): one row per tool
 * call, keyed by the `tool_use` block's own `id`.
 *
 * IDEMPOTENT. A re-read of an unchanged session writes nothing: the upsert's
 * DO UPDATE carries a WHERE guard listing every column, so an identical replay
 * performs zero UPDATEs (`{ inserted: 0, updated: 0 }`), the proof the usage
 * ledger and `api_errors` give. What DOES change between two passes of a live
 * session is a call's outcome: the call is written before its result, so the
 * row is inserted unanswered and updated in place once a later pass reads the
 * answer. That is `updated`, and it is the reason the table keeps one row per
 * call instead of counters (see the migration).
 *
 * OWNERSHIP is the usage ledger's M-12 / DAT-15 rule, reused rather than
 * restated ({@link ownsBefore} in `token-usage.ts`), exactly as `api_errors`
 * reuses it. A CLI resume or fork copies history lines verbatim into a new
 * session file, so the same call id can arrive from two sessions; exactly one
 * owns it - the earlier-starting session, then the smaller id - whichever file
 * is ingested first. A copy from a session that does not own the call is
 * skipped; a copy from one that does takes the row over. Either way it is
 * counted, and logged as a count only.
 */
import type { SqliteDatabase } from './connection';
import { ownsBefore } from './token-usage';

/** One tool call, shaped for storage by the normalizer. */
export interface ToolCallRow {
  readonly toolUseId: string;
  /** Resolved: the main agent's id is the session id, never null. */
  readonly agentId: string;
  /** After the tool-name storage rule (`ingest/tool-name.ts`); null when it failed it. */
  readonly toolName: string | null;
  /** Canonical `YYYY-MM-DDTHH:mm:ss.sssZ`, or null. */
  readonly calledAt: string | null;
  readonly resultRecorded: boolean;
  readonly isError: boolean | null;
  readonly detailRecorded: boolean;
  readonly interrupted: boolean | null;
  readonly timedOutAfterMs: number | null;
  /**
   * When the result was recorded (migration 41), canonical; null when there is
   * no result or its record had no readable instant. A call started in the
   * background is answered at once, so this is not when its work ended.
   */
  readonly resultAt: string | null;
}

export interface ToolCallInsertResult {
  /** Rows that did not exist before. */
  readonly inserted: number;
  /** Rows changed in place: an outcome that arrived, or a row taken over from another session. */
  readonly updated: number;
  /** Calls another session also carries, skipped or taken over (see OWNERSHIP above). */
  readonly crossSessionCollisions: number;
}

const UPSERT_SQL = `
  INSERT INTO tool_calls
    (tool_use_id, session_id, agent_id, tool_name, called_at, result_recorded, is_error,
     detail_recorded, interrupted, timed_out_after_ms, result_at)
  VALUES (@toolUseId, @sessionId, @agentId, @toolName, @calledAt, @resultRecorded, @isError,
          @detailRecorded, @interrupted, @timedOutAfterMs, @resultAt)
  ON CONFLICT (tool_use_id) DO UPDATE SET
    session_id         = excluded.session_id,
    agent_id           = excluded.agent_id,
    tool_name          = excluded.tool_name,
    called_at          = excluded.called_at,
    result_recorded    = excluded.result_recorded,
    is_error           = excluded.is_error,
    detail_recorded    = excluded.detail_recorded,
    interrupted        = excluded.interrupted,
    timed_out_after_ms = excluded.timed_out_after_ms,
    result_at          = excluded.result_at
  WHERE tool_calls.session_id         IS NOT excluded.session_id
     OR tool_calls.agent_id           IS NOT excluded.agent_id
     OR tool_calls.tool_name          IS NOT excluded.tool_name
     OR tool_calls.called_at          IS NOT excluded.called_at
     OR tool_calls.result_recorded    IS NOT excluded.result_recorded
     OR tool_calls.is_error           IS NOT excluded.is_error
     OR tool_calls.detail_recorded    IS NOT excluded.detail_recorded
     OR tool_calls.interrupted        IS NOT excluded.interrupted
     OR tool_calls.timed_out_after_ms IS NOT excluded.timed_out_after_ms
     OR tool_calls.result_at          IS NOT excluded.result_at
`;

interface StoredOwner {
  readonly sessionId: string;
  /** `julianday(sessions.started_at)` of the stored owner; null when unknown. */
  readonly ownerStart: number | null;
}

/** A tri-state flag as SQLite stores it. */
function flag(value: boolean | null): 0 | 1 | null {
  return value === null ? null : value ? 1 : 0;
}

/** One stored row, in the column order {@link withoutStoredToolCalls} selects. */
type StoredToolCall = [toolUseId: string, ...values: (string | number | null)[]];

/**
 * The calls not already stored, value for value, under this session: the tool
 * call counterpart of `withoutStoredUsage` in `token-usage.ts`, for the same
 * reason and with the same rule for what stays in.
 */
export function withoutStoredToolCalls(
  db: SqliteDatabase,
  sessionId: string,
  rows: readonly ToolCallRow[],
): readonly ToolCallRow[] {
  const byId = new Map(rows.map((row) => [row.toolUseId, row]));
  if (byId.size !== rows.length) {
    return rows; // Copies of one call must reach the writer in order.
  }
  const stored = db
    .prepare(
      `SELECT tool_use_id, agent_id, tool_name, called_at, result_recorded, is_error,
              detail_recorded, interrupted, timed_out_after_ms, result_at
         FROM tool_calls WHERE session_id = ?`,
    )
    .raw()
    .iterate(sessionId) as IterableIterator<StoredToolCall>;
  for (const [toolUseId, ...values] of stored) {
    const row = byId.get(toolUseId);
    if (row === undefined) {
      continue;
    }
    const incoming = [
      row.agentId,
      row.toolName,
      row.calledAt,
      flag(row.resultRecorded),
      flag(row.isError),
      flag(row.detailRecorded),
      flag(row.interrupted),
      row.timedOutAfterMs,
      row.resultAt,
    ];
    if (incoming.every((value, index) => value === values[index])) {
      byId.delete(toolUseId);
    }
  }
  return [...byId.values()];
}

/**
 * Upsert one session's tool calls. Runs inside the caller's transaction when
 * there is one (the projection's), and is its own otherwise.
 */
export function insertToolCalls(
  db: SqliteDatabase,
  sessionId: string,
  rows: readonly ToolCallRow[],
): ToolCallInsertResult {
  const upsert = db.prepare(UPSERT_SQL);
  const storedOwner = db.prepare(
    `SELECT c.session_id AS sessionId, julianday(s.started_at) AS ownerStart
       FROM tool_calls c
       LEFT JOIN sessions s ON s.id = c.session_id
      WHERE c.tool_use_id = ?`,
  );
  const sessionStart = db.prepare(
    'SELECT julianday(started_at) AS start FROM sessions WHERE id = ?',
  );

  const result = db
    .transaction((): ToolCallInsertResult => {
      let inserted = 0;
      let updated = 0;
      let crossSessionCollisions = 0;
      const start =
        (sessionStart.get(sessionId) as { start: number | null } | undefined)?.start ?? null;
      for (const row of rows) {
        const stored = storedOwner.get(row.toolUseId) as StoredOwner | undefined;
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
        const info = upsert.run({
          toolUseId: row.toolUseId,
          sessionId,
          agentId: row.agentId,
          toolName: row.toolName,
          calledAt: row.calledAt,
          resultRecorded: row.resultRecorded ? 1 : 0,
          isError: flag(row.isError),
          detailRecorded: row.detailRecorded ? 1 : 0,
          interrupted: flag(row.interrupted),
          timedOutAfterMs: row.timedOutAfterMs,
          resultAt: row.resultAt,
        });
        if (stored === undefined) inserted += info.changes;
        else updated += info.changes;
      }
      return { inserted, updated, crossSessionCollisions };
    })
    .immediate();

  if (result.crossSessionCollisions > 0) {
    // Counts only, never ids or names: the log must not become a payload channel.
    console.warn(
      `[tool-calls] ${String(result.crossSessionCollisions)} tool call(s) also carried ` +
        'by another session (resume/fork replay; each stored once under its owner)',
    );
  }
  return result;
}
