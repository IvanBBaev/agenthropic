/**
 * The timeline of one session (SES-5): `GET /api/sessions/:id/timeline` over
 * `tool_calls`, `compactions` and `limit_refusals`.
 *
 * PAGED BY TIME, NOT BY OFFSET. A page holds the newest calls that began
 * before `before`. It starts at the instant of the last call that fits, and
 * takes every call of that instant, so it can hold a few more than the cap and
 * the next page (`before` = this page's `from`) neither repeats nor drops one.
 * The windows of all pages together cover the whole of time: the marks of a
 * page are the ones inside its window, and each mark is on one page.
 *
 * NOTHING IS INFERRED. A call with no result has no end; a call with no
 * readable instant cannot be placed and is counted instead.
 *
 * Instants are stored in one canonical form, so text order is time order.
 * Read-only, uncached: every statement reads one session through an index.
 */
import type {
  SessionTimelineDto,
  TimelineCallDto,
  TimelineLaneDto,
  TimelineMarkDto,
} from '@agenthropic/shared';
import type { SqliteDatabase } from '../../db/connection';
import { MAX_TIMELINE_CALLS, MAX_TIMELINE_MARKS } from '../../limits';
import { QUESTION_CALL } from './open-calls';
import { toHonesty } from './sessions';

interface CallRow {
  readonly agentId: string;
  readonly tool: string | null;
  readonly calledAt: string;
  readonly resultAt: string | null;
  readonly resultRecorded: number;
  readonly isError: number | null;
}

interface AgentRow {
  readonly id: string;
  readonly type: TimelineLaneDto['agentType'];
  readonly subagentType: string | null;
  readonly description: string | null;
}

/** `[from, before)`, either side open when its parameter is null. */
function inWindow(column: string): string {
  return `(@from IS NULL OR ${column} >= @from) AND (@before IS NULL OR ${column} < @before)`;
}

/** Where the page starts: null when every older call fits on it. */
function pageStart(
  db: SqliteDatabase,
  sessionId: string,
  before: string | null,
  maxCalls: number,
): string | null {
  const instants = db
    .prepare(
      `SELECT called_at FROM tool_calls
        WHERE session_id = @sessionId AND called_at IS NOT NULL
          AND (@before IS NULL OR called_at < @before)
        ORDER BY called_at DESC
        LIMIT 1 OFFSET @offset`,
    )
    .pluck();
  const start = instants.get({ sessionId, before, offset: maxCalls - 1 }) as string | undefined;
  if (start === undefined) return null;
  const older = instants.get({ sessionId, before: start, offset: 0 });
  return older === undefined ? null : start;
}

/**
 * One page of the session's timeline, or undefined when no session row exists
 * (the route turns that into its 404 / 409). `before` must be canonical.
 */
export function getSessionTimeline(
  db: SqliteDatabase,
  sessionId: string,
  before: string | null = null,
  maxCalls: number = MAX_TIMELINE_CALLS,
  maxMarks: number = MAX_TIMELINE_MARKS,
):
  | (Omit<SessionTimelineDto, 'coverage'> & {
      readonly coverage: Omit<SessionTimelineDto['coverage'], 'latestIngestFailed'>;
    })
  | undefined {
  const session = db
    .prepare('SELECT partial_reason, partial_skipped_bytes FROM sessions WHERE id = ?')
    .get(sessionId) as
    | { readonly partial_reason: string | null; readonly partial_skipped_bytes: number | null }
    | undefined;
  if (session === undefined) return undefined;

  const totals = db
    .prepare(
      `SELECT COUNT(*) AS calls, COUNT(*) - COUNT(called_at) AS undated
         FROM tool_calls WHERE session_id = ?`,
    )
    .get(sessionId) as { readonly calls: number; readonly undated: number };

  const from = pageStart(db, sessionId, before, maxCalls);
  const bounds = { sessionId, from, before };

  const calls = db
    .prepare(
      `SELECT agent_id AS agentId, tool_name AS tool, called_at AS calledAt,
              result_at AS resultAt, result_recorded AS resultRecorded, is_error AS isError
         FROM tool_calls
        WHERE session_id = @sessionId AND called_at IS NOT NULL AND ${inWindow('called_at')}
        ORDER BY called_at, tool_use_id`,
    )
    .all(bounds) as CallRow[];

  // The window total rides on every row, so the list and its count come from
  // one read; no row means no mark.
  const markRows = db
    .prepare(
      `SELECT kind, agentId, at, COUNT(*) OVER () AS total FROM (
         SELECT 'compaction' AS kind, agent_id AS agentId, recorded_at AS at, uuid AS id
           FROM compactions
          WHERE session_id = @sessionId AND ${inWindow('recorded_at')}
         UNION ALL
         SELECT 'limit', agent_id, occurred_at, uuid
           FROM limit_refusals
          WHERE session_id = @sessionId AND ${inWindow('occurred_at')}
         UNION ALL
         SELECT 'question', tc.agent_id, tc.called_at, tc.tool_use_id
           FROM tool_calls tc
           JOIN agents ag ON ag.id = tc.agent_id AND ag.session_id = tc.session_id
          WHERE tc.session_id = @sessionId AND tc.called_at IS NOT NULL
            AND tc.result_recorded = 0 AND ${QUESTION_CALL} AND ag.status = 'working'
            AND ${inWindow('tc.called_at')}
       )
       ORDER BY at DESC, kind, id
       LIMIT @maxMarks`,
    )
    .all({ ...bounds, maxMarks }) as (TimelineMarkDto & { readonly total: number })[];
  const marks = markRows.map(({ kind, agentId, at }) => ({ kind, agentId, at })).reverse();

  const callsByAgent = new Map<string, TimelineCallDto[]>();
  const firstAt = new Map<string, string>();
  const see = (agentId: string, at: string): TimelineCallDto[] => {
    const known = firstAt.get(agentId);
    if (known === undefined || at < known) firstAt.set(agentId, at);
    const list = callsByAgent.get(agentId) ?? [];
    callsByAgent.set(agentId, list);
    return list;
  };
  for (const row of calls) {
    see(row.agentId, row.calledAt).push({
      tool: row.tool,
      calledAt: row.calledAt,
      resultAt: row.resultAt,
      resultRecorded: row.resultRecorded === 1,
      isError: row.isError === null ? null : row.isError === 1,
    });
  }
  for (const mark of marks) see(mark.agentId, mark.at);

  const labels = new Map(
    (
      db
        .prepare(
          `SELECT id, type, subagent_type AS subagentType, description
             FROM agents WHERE session_id = ?`,
        )
        .all(sessionId) as AgentRow[]
    ).map((row) => [row.id, row]),
  );
  // Main agent first, then by first appearance, then by id.
  const order = [...firstAt]
    .map(([agentId, at]) => ({ agentId, key: `${agentId === sessionId ? 0 : 1} ${at} ${agentId}` }))
    .sort((a, b) => (a.key < b.key ? -1 : 1));

  return {
    sessionId,
    window: { from, before },
    lanes: order.map(({ agentId }) => {
      const label = labels.get(agentId);
      return {
        agentId,
        agentType: label?.type ?? null,
        subagentType: label?.subagentType ?? null,
        agentDescription: label?.description ?? null,
        calls: callsByAgent.get(agentId) as TimelineCallDto[],
      };
    }),
    marks,
    coverage: {
      partial: toHonesty(session.partial_reason, session.partial_skipped_bytes, 0).partial,
      sessionCalls: totals.calls,
      undatedCalls: totals.undated,
      calls: calls.length,
      marks: markRows[0]?.total ?? 0,
    },
  };
}
