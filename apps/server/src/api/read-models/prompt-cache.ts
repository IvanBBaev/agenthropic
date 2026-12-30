/**
 * LAT-10 - when the prompt cache of each live session runs out.
 *
 * The rule, from the stored usage rows only:
 *
 * - The request is the latest one of the session's main conversation (the main
 *   agent's id is the session's). A subagent has a prefix of its own, so its
 *   requests neither refresh nor describe this cache.
 * - A request that neither read nor wrote the cache gives no row.
 * - A request that wrote the cache names the lifetime by the bucket it wrote:
 *   5 minutes, 1 hour, or both, which are then two parts.
 * - A request that only read the cache restarts its lifetime but does not say
 *   how long that is. The lifetime is then the one of the latest write before
 *   it by the same model, because a cache belongs to one model. With no such
 *   write there is no row: a lifetime is never assumed.
 * - The lifetime counts from the request's own time. No readable time, no row.
 *
 * It is an estimate. A request that writes one lifetime can also have read a
 * part kept under the other one, which the rows do not tell apart; and a write
 * recorded without a split is stored as a 5-minute one by the parser.
 */
import type { PromptCacheDto, PromptCacheLifetime, SessionSummaryDto } from '@agenthropic/shared';
import type { SqliteDatabase } from '../../db/connection';

/** The cache buckets of the latest main request that `filter` (on `l`) admits. */
const latestRequestSql = (filter: string): string => `SELECT
    u.occurred_at, u.model,
    SUM(CASE WHEN u.bucket = 'cache_read' THEN u.tokens ELSE 0 END) AS cache_read,
    SUM(CASE WHEN u.bucket = 'cache_write_5m' THEN u.tokens ELSE 0 END) AS write_5m,
    SUM(CASE WHEN u.bucket = 'cache_write_1h' THEN u.tokens ELSE 0 END) AS write_1h
  FROM token_usage u
  WHERE u.agent_id = @id AND u.session_id = @id
    AND u.message_id = (
      SELECT l.message_id FROM token_usage l
      WHERE l.agent_id = @id AND l.session_id = @id AND l.tokens > 0 AND ${filter}
      ORDER BY l.occurred_at DESC, l.id DESC
      LIMIT 1
    )
  GROUP BY u.message_id`;

export const LAST_REQUEST_CACHE_SQL = latestRequestSql(`l.bucket <> 'output'`);

/** Run only after a request that wrote nothing, so the latest write is an earlier one. */
export const EARLIER_WRITE_SQL = latestRequestSql(
  `l.bucket IN ('cache_write_5m', 'cache_write_1h')
        AND l.model = @model AND l.occurred_at IS NOT NULL`,
);

interface RequestRow {
  readonly occurred_at: string | null;
  readonly model: string;
  readonly cache_read: number;
  readonly write_5m: number;
  readonly write_1h: number;
}

function lifetimesOf(row: RequestRow | undefined): PromptCacheLifetime[] {
  const lifetimes: PromptCacheLifetime[] = [];
  if (row !== undefined && row.write_5m > 0) lifetimes.push(300);
  if (row !== undefined && row.write_1h > 0) lifetimes.push(3600);
  return lifetimes;
}

/** One row per session of `sessions` that is live and whose cache lifetime is known, in their order. */
export function listPromptCaches(
  db: SqliteDatabase,
  sessions: readonly Pick<SessionSummaryDto, 'id' | 'status'>[],
): PromptCacheDto[] {
  const live = sessions.filter(({ status }) => status === 'working' || status === 'waiting');
  if (live.length === 0) return [];
  const lastRequest = db.prepare(LAST_REQUEST_CACHE_SQL);
  const earlierWrite = db.prepare(EARLIER_WRITE_SQL);
  return live.flatMap(({ id }): PromptCacheDto[] => {
    const request = lastRequest.get({ id }) as RequestRow | undefined;
    const requestMs = Date.parse(request?.occurred_at ?? '');
    if (request === undefined || Number.isNaN(requestMs)) return [];
    const own = lifetimesOf(request);
    const carried =
      own.length === 0 && request.cache_read > 0
        ? lifetimesOf(earlierWrite.get({ id, model: request.model }) as RequestRow | undefined)
        : [];
    const lifetimes = [...own, ...carried];
    if (lifetimes.length === 0) return [];
    return [
      {
        sessionId: id,
        lastRequestAt: new Date(requestMs).toISOString(),
        parts: lifetimes.map((lifetimeSeconds) => ({
          lifetimeSeconds,
          expiresAt: new Date(requestMs + lifetimeSeconds * 1000).toISOString(),
        })),
        lifetimeFrom: own.length > 0 ? 'request' : 'earlier-write',
      },
    ];
  });
}
