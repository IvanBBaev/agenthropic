/**
 * ST-2 - what each working agent is inside: its unanswered tool calls.
 *
 * The status is part of the question. `tool_calls` keeps an unanswered call
 * for as long as no answer is read, which for an interrupted or abandoned
 * agent is forever; only while the agent is `working` does it describe the
 * present.
 *
 * ST-3 - an open question to the user is one of those calls, so "waiting on
 * you" is read here too and never written to the status. A permission prompt
 * leaves no call that tells it apart from a running tool; it is not flagged.
 */
import type { OpenToolCallDto } from '@agenthropic/shared';
import type { SqliteDatabase } from '../../db/connection';

interface OpenCallRow {
  readonly session_id: string;
  readonly agent_id: string;
  readonly type: string | null;
  readonly subagent_type: string | null;
  readonly description: string | null;
  readonly tool_name: string | null;
  readonly called_at: string | null;
  readonly open_count: number;
  readonly waiting_on_user: number;
  readonly waiting_since: string | null;
}

/** The tool that asks the user a question; its call stays open until they answer. */
export const QUESTION_CALL = `tc.tool_name IS 'AskUserQuestion'`;

/**
 * True for a session `s` that has a flagged agent, by the same rule as
 * `waitingOnUser` below. CROSS JOIN for the same reason: agents first.
 */
export const SESSION_WAITS_ON_USER = `EXISTS (
  SELECT 1
  FROM agents ag
  CROSS JOIN tool_calls tc
  WHERE ag.session_id = s.id
    AND ag.status = 'working'
    AND tc.session_id = ag.session_id
    AND tc.agent_id = ag.id
    AND tc.result_recorded = 0
    AND ${QUESTION_CALL}
)`;

/**
 * One row per working agent of `sessionIds` with an unanswered call: the ones
 * that wait on the user first, then longest open first. The card shows the
 * earliest open question for a waiting agent, even when a later call beside
 * it is the one named in the row. Order by that same question time, leaving
 * an undated question last among the waits. Other agents keep the time of
 * their latest open call. Stored instants are canonical, so text order is time order.
 *
 * CROSS JOIN fixes the join order. Left to itself SQLite reads every call of
 * every listed session and then looks at the agent; the working agents are few
 * and `idx_tool_calls_session` covers (session, agent).
 */
export function listOpenToolCalls(
  db: SqliteDatabase,
  sessionIds: readonly string[],
): OpenToolCallDto[] {
  if (sessionIds.length === 0) return [];
  const rows = db
    .prepare(
      `WITH open_calls AS (
         SELECT
           ag.session_id, ag.id AS agent_id, ag.type, ag.subagent_type, ag.description,
           tc.tool_name, tc.called_at,
           COUNT(*) OVER (PARTITION BY ag.session_id, ag.id) AS open_count,
           MAX(${QUESTION_CALL}) OVER (PARTITION BY ag.session_id, ag.id) AS waiting_on_user,
           MIN(CASE WHEN ${QUESTION_CALL} THEN tc.called_at END)
             OVER (PARTITION BY ag.session_id, ag.id) AS waiting_since,
           ROW_NUMBER() OVER (
             PARTITION BY ag.session_id, ag.id
             ORDER BY tc.called_at DESC NULLS LAST, tc.tool_use_id ASC
           ) AS position
         FROM agents ag
         CROSS JOIN tool_calls tc
         WHERE ag.session_id IN (${sessionIds.map(() => '?').join(', ')})
           AND ag.status = 'working'
           AND tc.session_id = ag.session_id
           AND tc.agent_id = ag.id
           AND tc.result_recorded = 0
       )
       SELECT session_id, agent_id, type, subagent_type, description, tool_name, called_at,
         open_count, waiting_on_user, waiting_since
       FROM open_calls
       WHERE position = 1
       ORDER BY waiting_on_user DESC,
                CASE WHEN waiting_on_user = 1 THEN waiting_since ELSE called_at END ASC NULLS LAST,
                agent_id ASC`,
    )
    .all(...sessionIds) as OpenCallRow[];
  return rows.map((row) => ({
    sessionId: row.session_id,
    agentId: row.agent_id,
    agentType: row.type as OpenToolCallDto['agentType'],
    subagentType: row.subagent_type,
    agentDescription: row.description,
    tool: row.tool_name,
    calledAt: row.called_at,
    openCount: row.open_count,
    waitingOnUser: row.waiting_on_user === 1,
    waitingSince: row.waiting_since,
  }));
}
