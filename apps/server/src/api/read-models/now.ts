/**
 * The state of this moment (CLI-3, 2026-12-29), for callers that ask often.
 *
 * COST. Nothing here walks `token_usage`. Today comes from the usage rollup, the
 * last limit from the small table of refusals, and the active counts from
 * `sessions` and `agents`. Only a named session touches the ledger, through
 * `idx_token_usage_agent_id`: the rows of its main agent, no others.
 */
import { BASIS_LABEL, basisOfTokens } from '@agenthropic/shared';
import type {
  AgentStatus,
  ContextRequestDto,
  ContextWindowDto,
  NowActivityDto,
  NowDto,
  NowSessionDto,
} from '@agenthropic/shared';
import type { SqliteDatabase } from '../../db/connection';
import { getDayUsage } from './cost';
import { getLimitHits } from './limit-hits';

export const ACTIVE_SESSIONS_SQL = `SELECT
    COUNT(CASE WHEN status = 'working' THEN 1 END) AS working,
    COUNT(CASE WHEN status = 'waiting' THEN 1 END) AS waiting
  FROM sessions`;

export const ACTIVE_AGENTS_SQL = `SELECT
    COUNT(CASE WHEN status = 'working' THEN 1 END) AS working,
    COUNT(CASE WHEN status = 'waiting' THEN 1 END) AS waiting,
    COUNT(CASE WHEN status = 'working' AND type <> 'main' THEN 1 END) AS sub_working,
    COUNT(CASE WHEN status = 'waiting' AND type <> 'main' THEN 1 END) AS sub_waiting
  FROM agents`;

/**
 * The latest request of one session's main agent, whose id is the session's.
 * What a request is and how its context adds up is the rule of `context.ts`.
 */
export const LATEST_CONTEXT_SQL = `SELECT
    MAX(u.id) AS seq, u.occurred_at, u.model,
    SUM(CASE WHEN u.bucket = 'input' THEN u.tokens ELSE 0 END) AS input,
    SUM(CASE WHEN u.bucket = 'cache_read' THEN u.tokens ELSE 0 END) AS cache_read,
    SUM(CASE WHEN u.bucket IN ('cache_write_5m', 'cache_write_1h') THEN u.tokens ELSE 0 END) AS cache_write,
    SUM(u.tokens) AS context
  FROM token_usage u
  WHERE u.agent_id = @id AND u.session_id = @id AND u.bucket <> 'output'
    AND u.message_id = (
      SELECT l.message_id FROM token_usage l
      WHERE l.agent_id = @id AND l.session_id = @id AND l.bucket <> 'output' AND l.tokens > 0
      ORDER BY l.occurred_at DESC, l.id DESC
      LIMIT 1
    )
  GROUP BY u.message_id`;

interface LatestRow {
  readonly occurred_at: string | null;
  readonly model: string;
  readonly input: number;
  readonly cache_read: number;
  readonly cache_write: number;
  readonly context: number;
}

function readSession(
  db: SqliteDatabase,
  sessionId: string,
  windowFor: (model: string) => ContextWindowDto,
): NowSessionDto {
  const session = db.prepare('SELECT status FROM sessions WHERE id = ?').get(sessionId) as
    { status: AgentStatus | null } | undefined;
  if (session === undefined) {
    return { sessionId, stored: false, status: null, context: null };
  }
  const row = db.prepare(LATEST_CONTEXT_SQL).get({ id: sessionId }) as LatestRow | undefined;
  const context: ContextRequestDto | null =
    row === undefined
      ? null
      : {
          sessionId,
          agentId: sessionId,
          at: row.occurred_at,
          model: row.model,
          tokens: { input: row.input, cacheRead: row.cache_read, cacheWrite: row.cache_write },
          context: row.context,
          window: windowFor(row.model),
        };
  return { sessionId, stored: true, status: session.status, context };
}

/** What is going on at `nowMs`, and in `sessionId` when one is named. */
export function getNow(
  db: SqliteDatabase,
  nowMs: number,
  sessionId: string | null,
  windowFor: (model: string) => ContextWindowDto,
): Omit<NowDto, 'coverage'> {
  const at = new Date(nowMs).toISOString();
  const day = at.slice(0, 10);
  const agents = db.prepare(ACTIVE_AGENTS_SQL).get() as NowActivityDto & {
    readonly sub_working: number;
    readonly sub_waiting: number;
  };
  const { hits, withoutReset } = getLimitHits(db, 1);
  const { credentialTokens, ...usage } = getDayUsage(db, day);
  return {
    at,
    sessions: db.prepare(ACTIVE_SESSIONS_SQL).get() as NowActivityDto,
    agents: { working: agents.working, waiting: agents.waiting },
    subagents: { working: agents.sub_working, waiting: agents.sub_waiting },
    today: { day, ...usage, costBasis: BASIS_LABEL[basisOfTokens(credentialTokens)] },
    limits: { lastHit: hits[0] ?? null, lastWithoutResetAt: withoutReset.lastAt },
    session: sessionId === null ? null : readSession(db, sessionId, windowFor),
  };
}
