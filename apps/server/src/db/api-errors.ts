/**
 * Write path for `api_errors` (migration 34, 2026-12-22): one row per failed
 * API attempt Claude Code recorded, keyed by the record's `uuid`.
 *
 * IDEMPOTENT. A transcript line never changes once written, so a re-read of
 * an unchanged session writes nothing: the upsert's DO UPDATE carries a WHERE
 * guard listing every column, and an identical replay performs zero UPDATEs
 * (`{ inserted: 0, corrected: 0 }`), the same proof the usage ledger gives.
 *
 * OWNERSHIP is the usage ledger's M-12 / DAT-15 rule, reused rather than
 * restated ({@link ownsBefore} in `token-usage.ts`). A CLI resume or fork
 * copies history lines verbatim into a new session file, so the same `uuid`
 * can arrive from two sessions; exactly one owns it - the earlier-starting
 * session, then the smaller id - whichever file is ingested first. A copy from
 * a session that does not own the record is skipped; a copy from one that does
 * takes the row over. Either way it is counted, and logged as a count only.
 * The two tables decide independently: what they share is the rule, so a
 * replayed session's errors and its tokens land on the same owner.
 */
import type { SqliteDatabase } from './connection';
import { ownsBefore } from './token-usage';

/** One failed API attempt, shaped for storage by the normalizer. */
export interface ApiErrorRow {
  readonly uuid: string;
  /** Resolved: the main agent's id is the session id, never null. */
  readonly agentId: string;
  /** Canonical `YYYY-MM-DDTHH:mm:ss.sssZ`. */
  readonly occurredAt: string;
  readonly status: number | null;
  /** After the label storage rule (`ingest/label.ts`). */
  readonly connectionCode: string | null;
  readonly networkDown: boolean | null;
  /** After the label storage rule (`ingest/label.ts`). */
  readonly source: string | null;
  readonly retryAttempt: number | null;
  readonly maxRetries: number | null;
  readonly retryInMs: number | null;
}

export interface ApiErrorInsertResult {
  /** Rows that did not exist before. */
  readonly inserted: number;
  /** Rows changed in place: a different attribution, or taken over from another session. */
  readonly corrected: number;
  /** Records another session also carries, skipped or taken over (see OWNERSHIP above). */
  readonly crossSessionCollisions: number;
}

const UPSERT_SQL = `
  INSERT INTO api_errors
    (uuid, session_id, agent_id, occurred_at, status, connection_code, network_down,
     source, retry_attempt, max_retries, retry_in_ms)
  VALUES (@uuid, @sessionId, @agentId, @occurredAt, @status, @connectionCode, @networkDown,
          @source, @retryAttempt, @maxRetries, @retryInMs)
  ON CONFLICT (uuid) DO UPDATE SET
    session_id      = excluded.session_id,
    agent_id        = excluded.agent_id,
    occurred_at     = excluded.occurred_at,
    status          = excluded.status,
    connection_code = excluded.connection_code,
    network_down    = excluded.network_down,
    source          = excluded.source,
    retry_attempt   = excluded.retry_attempt,
    max_retries     = excluded.max_retries,
    retry_in_ms     = excluded.retry_in_ms
  WHERE api_errors.session_id      IS NOT excluded.session_id
     OR api_errors.agent_id        IS NOT excluded.agent_id
     OR api_errors.occurred_at     IS NOT excluded.occurred_at
     OR api_errors.status          IS NOT excluded.status
     OR api_errors.connection_code IS NOT excluded.connection_code
     OR api_errors.network_down    IS NOT excluded.network_down
     OR api_errors.source          IS NOT excluded.source
     OR api_errors.retry_attempt   IS NOT excluded.retry_attempt
     OR api_errors.max_retries     IS NOT excluded.max_retries
     OR api_errors.retry_in_ms     IS NOT excluded.retry_in_ms
`;

interface StoredOwner {
  readonly sessionId: string;
  /** `julianday(sessions.started_at)` of the stored owner; null when unknown. */
  readonly ownerStart: number | null;
}

/**
 * Upsert one session's API errors. Runs inside the caller's transaction when
 * there is one (the projection's), and is its own otherwise.
 */
export function insertApiErrors(
  db: SqliteDatabase,
  sessionId: string,
  rows: readonly ApiErrorRow[],
): ApiErrorInsertResult {
  const upsert = db.prepare(UPSERT_SQL);
  const storedOwner = db.prepare(
    `SELECT e.session_id AS sessionId, julianday(s.started_at) AS ownerStart
       FROM api_errors e
       LEFT JOIN sessions s ON s.id = e.session_id
      WHERE e.uuid = ?`,
  );
  const sessionStart = db.prepare(
    'SELECT julianday(started_at) AS start FROM sessions WHERE id = ?',
  );

  const result = db
    .transaction((): ApiErrorInsertResult => {
      let inserted = 0;
      let corrected = 0;
      let crossSessionCollisions = 0;
      const start =
        (sessionStart.get(sessionId) as { start: number | null } | undefined)?.start ?? null;
      for (const row of rows) {
        const stored = storedOwner.get(row.uuid) as StoredOwner | undefined;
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
          uuid: row.uuid,
          sessionId,
          agentId: row.agentId,
          occurredAt: row.occurredAt,
          status: row.status,
          connectionCode: row.connectionCode,
          networkDown: row.networkDown === null ? null : row.networkDown ? 1 : 0,
          source: row.source,
          retryAttempt: row.retryAttempt,
          maxRetries: row.maxRetries,
          retryInMs: row.retryInMs,
        });
        if (stored === undefined) inserted += info.changes;
        else corrected += info.changes;
      }
      return { inserted, corrected, crossSessionCollisions };
    })
    .immediate();

  if (result.crossSessionCollisions > 0) {
    // Counts only, never ids or values: the log must not become a payload channel.
    console.warn(
      `[api-errors] ${String(result.crossSessionCollisions)} api_error record(s) also carried ` +
        'by another session (resume/fork replay; each stored once under its owner)',
    );
  }
  return result;
}
