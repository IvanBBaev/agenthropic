/**
 * The API error report (2026-12-22): `GET /api/errors` over `api_errors`
 * (migration 34) - the failed API attempts Claude Code recorded.
 *
 * SCOPE follows the cost summary exactly, so the two pages can be read side by
 * side: `from` / `to` are UTC calendar days, both inclusive, each optional;
 * `project` is an exact `sessions.project_slug`. The caller validates them
 * (`isUtcDay`, `from <= to`); here they become one half-open instant range
 * over the canonical `occurred_at` - `[from 00:00, to + 1 day 00:00)` - which
 * is an index range, and which is the same day the cost summary files usage
 * under (the UTC day of the canonical instant). An attempt whose session has
 * no row, or no slug, is in every unfiltered figure and in no project's.
 *
 * NOTHING IS INFERRED. A kind is the recorded (status, connection word) pair
 * as stored; the classes split by the recorded status alone. An attempt with
 * neither is `unclassified`, never assigned a likely cause.
 *
 * Read-only, uncached: every figure is one aggregate over an indexed range of
 * a table whose rows are failures, which a healthy corpus keeps small.
 */
import {
  MAX_API_ERROR_HOURS,
  MAX_API_ERROR_KINDS,
  type ApiErrorClassCountsDto,
  type ApiErrorEventDto,
  type ApiErrorHourDto,
  type ApiErrorKindDto,
  type ApiErrorReportDto,
} from '@agenthropic/shared';
import type { SqliteDatabase } from '../../db/connection';
import type { CostSummaryFilter } from './cost';

/** The first instant of the UTC day after `day` (`YYYY-MM-DD`, already validated). */
function nextDayStart(day: string): string {
  return new Date(Date.parse(`${day}T00:00:00.000Z`) + 86_400_000).toISOString();
}

/**
 * The class of one row, as SQL. 429 and 529 are the two statuses the Claude
 * API documents for a rate limit and for overload; the label is the code, the
 * meaning is the API's.
 */
const CLASS_SUMS = `
  COALESCE(SUM(e.status = 429), 0) AS http429,
  COALESCE(SUM(e.status = 529), 0) AS http529,
  COALESCE(SUM(e.status IS NOT NULL AND e.status NOT IN (429, 529)), 0) AS httpOther,
  COALESCE(SUM(e.status IS NULL AND e.connection_code IS NOT NULL), 0) AS connection,
  COALESCE(SUM(e.status IS NULL AND e.connection_code IS NULL), 0) AS unclassified`;

interface ClassRow extends ApiErrorClassCountsDto {
  readonly attempts: number;
}

interface EventRow {
  readonly id: string;
  readonly occurredAt: string;
  readonly sessionId: string;
  readonly sessionTitle: string | null;
  readonly sessionCustomTitle: string | null;
  readonly projectSlug: string | null;
  readonly agentId: string;
  readonly agentType: string | null;
  readonly subagentType: string | null;
  readonly agentDescription: string | null;
  readonly status: number | null;
  readonly connectionCode: string | null;
  readonly networkDown: number | null;
  readonly source: string | null;
  readonly retryAttempt: number | null;
  readonly maxRetries: number | null;
  readonly retryInMs: number | null;
}

function classesOf(row: ClassRow): ApiErrorClassCountsDto {
  return {
    http429: row.http429,
    http529: row.http529,
    httpOther: row.httpOther,
    connection: row.connection,
    unclassified: row.unclassified,
  };
}

/** The report for one scope; `recentN` sizes the newest-first list. */
export function getApiErrorReport(
  db: SqliteDatabase,
  filter: CostSummaryFilter,
  recentN: number,
): Omit<ApiErrorReportDto, 'coverage'> {
  const params = {
    from: filter.from === undefined ? null : `${filter.from}T00:00:00.000Z`,
    to: filter.to === undefined ? null : nextDayStart(filter.to),
    project: filter.project ?? null,
  };
  // One FROM/WHERE for every figure, so they cannot disagree about the scope.
  // Both joins are primary-key lookups that add no rows: the session for the
  // project filter and the recent list, the agent for the recent list.
  const scoped = `
    FROM api_errors e
    LEFT JOIN sessions s ON s.id = e.session_id
    LEFT JOIN agents a ON a.id = e.agent_id AND a.session_id = e.session_id
   WHERE (@from IS NULL OR e.occurred_at >= @from)
     AND (@to IS NULL OR e.occurred_at < @to)
     AND (@project IS NULL OR s.project_slug = @project)`;

  const totals = db
    .prepare(
      `SELECT COUNT(*) AS attempts, COUNT(DISTINCT e.session_id) AS sessions,
              MIN(e.occurred_at) AS firstAt, MAX(e.occurred_at) AS lastAt, ${CLASS_SUMS}
       ${scoped}`,
    )
    .get(params) as ClassRow & {
    readonly sessions: number;
    readonly firstAt: string | null;
    readonly lastAt: string | null;
  };

  const kindCount = (
    db
      .prepare(
        `SELECT COUNT(*) AS n FROM (SELECT 1 ${scoped} GROUP BY e.status, e.connection_code)`,
      )
      .get(params) as { n: number }
  ).n;
  const kinds = db
    .prepare(
      `SELECT e.status AS status, e.connection_code AS connectionCode, COUNT(*) AS attempts,
              COALESCE(SUM(e.network_down = 1), 0) AS networkDown, MAX(e.occurred_at) AS lastAt
       ${scoped}
       GROUP BY e.status, e.connection_code
       ORDER BY attempts DESC, lastAt DESC, status, connectionCode
       LIMIT ${String(MAX_API_ERROR_KINDS)}`,
    )
    .all(params) as ApiErrorKindDto[];

  // Newest hours first so the cap keeps the recent end, then put back in time order.
  const hourRows = db
    .prepare(
      `SELECT substr(e.occurred_at, 1, 13) || ':00:00.000Z' AS hour, COUNT(*) AS attempts,
              ${CLASS_SUMS}
       ${scoped}
       GROUP BY hour
       ORDER BY hour DESC
       LIMIT ${String(MAX_API_ERROR_HOURS + 1)}`,
    )
    .all(params) as ApiErrorHourDto[];
  const perHourTruncated = hourRows.length > MAX_API_ERROR_HOURS;
  const perHour = hourRows.slice(0, MAX_API_ERROR_HOURS).reverse();

  const recent = (
    db
      .prepare(
        `SELECT e.uuid AS id, e.occurred_at AS occurredAt, e.session_id AS sessionId,
                s.title AS sessionTitle, s.custom_title AS sessionCustomTitle,
                s.project_slug AS projectSlug, e.agent_id AS agentId,
                a.type AS agentType, a.subagent_type AS subagentType,
                a.description AS agentDescription, e.status AS status,
                e.connection_code AS connectionCode, e.network_down AS networkDown,
                e.source AS source, e.retry_attempt AS retryAttempt,
                e.max_retries AS maxRetries, e.retry_in_ms AS retryInMs
         ${scoped}
         ORDER BY e.occurred_at DESC, e.uuid DESC
         LIMIT @recentN`,
      )
      .all({ ...params, recentN }) as EventRow[]
  ).map((row): ApiErrorEventDto => ({
    ...row,
    networkDown: row.networkDown === null ? null : row.networkDown === 1,
  }));

  return {
    basis: 'failed-attempts',
    scope: {
      from: filter.from ?? null,
      to: filter.to ?? null,
      project: filter.project ?? null,
    },
    totals: {
      attempts: totals.attempts,
      sessions: totals.sessions,
      firstAt: totals.firstAt,
      lastAt: totals.lastAt,
    },
    classes: classesOf(totals),
    kinds,
    kindCount,
    perHour,
    perHourTruncated,
    recent,
  };
}
