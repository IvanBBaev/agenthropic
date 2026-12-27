/**
 * The context each request carried (LIM-2, 2026-12-26), per request and per
 * agent, over one period of every session or over one whole session.
 *
 * A request is one API message; its rows share a message id, and its context is
 * the sum of its `input`, `cache_read` and two `cache_write` rows. `output` is
 * left out of the sum, and a message with no input-side token is no request
 * here. Nothing is estimated and nothing is stored.
 *
 * COST. A period is read through `idx_token_usage_occurred_at_id`, a session
 * through `idx_token_usage_session_id` and an agent through
 * `idx_token_usage_agent_id`, so a read follows its scope and never the size of
 * the ledger.
 *
 * HONESTY. Usage with no `occurred_at` belongs to no period; `untimedUsage`
 * says whether there is any. In a session scope it is included, after
 * everything that has a time.
 */
import type {
  AgentType,
  ContextAgentDto,
  ContextDto,
  ContextRequestDto,
  ContextWindowDto,
} from '@agenthropic/shared';
import type { SqliteDatabase } from '../../db/connection';
import { MINUTE_MS } from './throughput';

const HOUR_MS = 60 * MINUTE_MS;

export type ContextScope =
  | { readonly kind: 'period'; readonly untilMs: number; readonly hours: number }
  | { readonly kind: 'session'; readonly sessionId: string; readonly agentId: string | null };

interface RequestRow {
  readonly session_id: string;
  readonly agent_id: string | null;
  readonly type: AgentType | null;
  readonly subagent_type: string | null;
  readonly description: string | null;
  readonly occurred_at: string | null;
  readonly model: string;
  readonly input: number;
  readonly cache_read: number;
  readonly cache_write: number;
  readonly context: number;
}

/**
 * One row per request, newest first. MAX(u.id) makes SQLite take the bare
 * columns from that same row; a message's rows agree on all of them.
 */
const requestsSql = (where: string): string => `SELECT
    MAX(u.id) AS seq,
    u.session_id, u.occurred_at, u.model,
    a.id AS agent_id, a.type, a.subagent_type, a.description,
    SUM(CASE WHEN u.bucket = 'input' THEN u.tokens ELSE 0 END) AS input,
    SUM(CASE WHEN u.bucket = 'cache_read' THEN u.tokens ELSE 0 END) AS cache_read,
    SUM(CASE WHEN u.bucket IN ('cache_write_5m', 'cache_write_1h') THEN u.tokens ELSE 0 END) AS cache_write,
    SUM(u.tokens) AS context
  FROM token_usage u
  LEFT JOIN agents a ON a.id = u.agent_id AND a.session_id = u.session_id
  WHERE ${where} AND u.bucket <> 'output'
  GROUP BY u.message_id
  HAVING context > 0
  ORDER BY u.occurred_at DESC, seq DESC`;

export const PERIOD_CONTEXT_SQL = requestsSql('u.occurred_at >= ? AND u.occurred_at < ?');
export const SESSION_CONTEXT_SQL = requestsSql('u.session_id = ?');
export const AGENT_CONTEXT_SQL = requestsSql('u.session_id = ? AND a.id = ?');

const UNTIMED_SQL = 'SELECT EXISTS (SELECT 1 FROM token_usage WHERE occurred_at IS NULL)';

/** Whether `agentId` is an agent of `sessionId`. */
export function sessionHasAgent(db: SqliteDatabase, sessionId: string, agentId: string): boolean {
  return (
    db.prepare('SELECT 1 FROM agents WHERE id = ? AND session_id = ?').get(agentId, sessionId) !==
    undefined
  );
}

/** The scope's bounds and rows. The caller bounds `hours` (limits.ts). */
function readScope(db: SqliteDatabase, scope: ContextScope) {
  if (scope.kind === 'session') {
    const { sessionId, agentId } = scope;
    const rows =
      agentId === null
        ? db.prepare(SESSION_CONTEXT_SQL).all(sessionId)
        : db.prepare(AGENT_CONTEXT_SQL).all(sessionId, agentId);
    return { sessionId, agentId, from: null, until: null, untimedUsage: false, rows };
  }
  // The window of `all-throughput`: it ends with the whole minute of `untilMs`.
  const endMs = (Math.floor(scope.untilMs / MINUTE_MS) + 1) * MINUTE_MS;
  const from = new Date(endMs - scope.hours * HOUR_MS).toISOString();
  const until = new Date(endMs).toISOString();
  return {
    sessionId: null,
    agentId: null,
    from,
    until,
    untimedUsage: db.prepare(UNTIMED_SQL).pluck().get() === 1,
    rows: db.prepare(PERIOD_CONTEXT_SQL).all(from, until),
  };
}

/**
 * The context of the scope's requests, the newest `limit` of them and the
 * `limit` most recently active agents, each beside its model's window.
 */
export function getContext(
  db: SqliteDatabase,
  scope: ContextScope,
  limit: number,
  windowFor: (model: string) => ContextWindowDto,
): Omit<ContextDto, 'coverage' | 'settings'> {
  const { rows: untyped, ...bounds } = readScope(db, scope);
  const rows = untyped as RequestRow[];

  let largest: RequestRow | undefined;
  // Rows come newest first, so an agent's first row is its latest request and
  // the map keeps agents in order of their last activity.
  const agents = new Map<string, { latest: RequestRow; largest: RequestRow; requests: number }>();
  for (const row of rows) {
    if (largest === undefined || row.context > largest.context) largest = row;
    const key = JSON.stringify([row.session_id, row.agent_id]);
    const agent = agents.get(key);
    if (agent === undefined) {
      agents.set(key, { latest: row, largest: row, requests: 1 });
    } else {
      agent.requests += 1;
      if (row.context > agent.largest.context) agent.largest = row;
    }
  }

  const request = (row: RequestRow): ContextRequestDto => ({
    sessionId: row.session_id,
    agentId: row.agent_id,
    at: row.occurred_at,
    model: row.model,
    tokens: { input: row.input, cacheRead: row.cache_read, cacheWrite: row.cache_write },
    context: row.context,
    window: windowFor(row.model),
  });

  return {
    ...bounds,
    requestCount: rows.length,
    agentCount: agents.size,
    largest: largest === undefined ? null : request(largest),
    agents: [...agents.values()].slice(0, limit).map((agent): ContextAgentDto => ({
      sessionId: agent.latest.session_id,
      agentId: agent.latest.agent_id,
      type: agent.latest.type,
      subagentType: agent.latest.subagent_type,
      description: agent.latest.description,
      requests: agent.requests,
      latest: request(agent.latest),
      largest: request(agent.largest),
    })),
    requests: rows.slice(0, limit).map(request),
  };
}
