/**
 * Where the time of one session went (LAT-1): `GET /api/sessions/:id/durations`
 * over `session_durations`, `usage_message_facts`, `hook_runs` and
 * `compactions`.
 *
 * Nothing here is derived but the retries, which are the difference of two
 * recorded totals. No sum of the parts and no rest is computed: the parts
 * overlap and run side by side.
 *
 * Read-only, uncached: every statement reads one session through an index.
 */
import type { SessionDurationsDto } from '@agenthropic/shared';
import type { SqliteDatabase } from '../../db/connection';
import { toHonesty } from './sessions';

type TimedSum = SessionDurationsDto['hooks'];

/**
 * A message has one row per token bucket in `token_usage`, so the facts are
 * driven by the distinct message ids and never joined to those rows.
 */
export const THINKING_SQL = `
  SELECT SUM(thinking_ms) AS ms, COUNT(thinking_ms) AS timed, COUNT(*) AS recorded
    FROM usage_message_facts
   WHERE message_id IN (SELECT message_id FROM token_usage WHERE session_id = ?)`;

const timedSumSql = (table: 'hook_runs' | 'compactions'): string => `
  SELECT SUM(duration_ms) AS ms, COUNT(duration_ms) AS timed, COUNT(*) AS recorded
    FROM ${table}
   WHERE session_id = ?`;

interface SessionRow {
  readonly partial_reason: string | null;
  readonly partial_skipped_bytes: number | null;
  readonly readForDurations: 0 | 1;
  readonly wallMs: number | null;
  readonly modelMs: number | null;
  readonly withoutRetriesMs: number | null;
  readonly toolsMs: number | null;
}

/**
 * The recorded durations of the session, or undefined when no session row
 * exists (the route turns that into its 404 / 409).
 */
export function getSessionDurations(
  db: SqliteDatabase,
  sessionId: string,
):
  | (Omit<SessionDurationsDto, 'coverage'> & {
      readonly coverage: Omit<SessionDurationsDto['coverage'], 'latestIngestFailed'>;
    })
  | undefined {
  const session = db
    .prepare(
      `SELECT s.partial_reason, s.partial_skipped_bytes,
              d.session_id IS NOT NULL AS readForDurations, d.wall_ms AS wallMs,
              d.api_ms AS modelMs, d.api_without_retries_ms AS withoutRetriesMs,
              d.tool_ms AS toolsMs
         FROM sessions s
         LEFT JOIN session_durations d ON d.session_id = s.id
        WHERE s.id = ?`,
    )
    .get(sessionId) as SessionRow | undefined;
  if (session === undefined) return undefined;

  const { wallMs, modelMs, withoutRetriesMs, toolsMs } = session;
  // Two totals that contradict each other say nothing about the retries.
  const retriesMs =
    modelMs === null || withoutRetriesMs === null || withoutRetriesMs > modelMs
      ? null
      : modelMs - withoutRetriesMs;
  const timedSum = (sql: string): TimedSum => db.prepare(sql).get(sessionId) as TimedSum;

  return {
    sessionId,
    wallMs,
    modelMs,
    retriesMs,
    toolsMs,
    thinking: timedSum(THINKING_SQL),
    hooks: timedSum(timedSumSql('hook_runs')),
    compactions: timedSum(timedSumSql('compactions')),
    coverage: {
      readForDurations: session.readForDurations === 1,
      partial: toHonesty(session.partial_reason, session.partial_skipped_bytes, 0).partial,
    },
  };
}
