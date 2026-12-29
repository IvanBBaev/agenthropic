/**
 * The compactions of one period of every session, or of one whole session
 * (LIM-5, 2026-12-29), per session and per agent.
 *
 * Grouped by agent before anything is said about a session: most compactions
 * belong to subagents, and ten agents compacted once each are not one agent
 * compacted ten times.
 *
 * THRASHING. The requests between two compactions of an agent are counted from
 * the usage ledger. A run of `THRASH_RULE.inARow` refills, each within
 * `THRASH_RULE.requests` requests, sets the mark. A request stored without a
 * time could lie in any gap, so it is counted in all of them: that can hide a
 * mark and never invent one. In a period, only its own compactions form a run.
 *
 * COST. The scope is read through an index on `compactions`. The ledger is read
 * by agent, and only for agents with enough compactions to form a run.
 */
import type {
  AgentType,
  CompactionAgentDto,
  CompactionsDto,
  CompactionSessionDto,
} from '@agenthropic/shared';
import type { SqliteDatabase } from '../../db/connection';
import { MINUTE_MS } from './throughput';

const HOUR_MS = 60 * MINUTE_MS;

/**
 * Three refills in a row, each within three requests. Ordinary long work leaves
 * tens of requests between two compactions, and one short gap is common enough
 * to mean nothing.
 */
export const THRASH_RULE = { requests: 3, inARow: 3 } as const;

export type CompactionScope =
  | { readonly kind: 'period'; readonly untilMs: number; readonly hours: number }
  | { readonly kind: 'session'; readonly sessionId: string };

interface CompactionRow {
  readonly session_id: string;
  readonly agent_id: string;
  readonly type: AgentType | null;
  readonly subagent_type: string | null;
  readonly description: string | null;
  readonly recorded_at: string;
  readonly trigger_word: string | null;
  readonly tokens_before: number | null;
  readonly tokens_after: number | null;
  readonly duration_ms: number | null;
}

const compactionsSql = (where: string): string => `SELECT
    c.session_id, c.agent_id, a.type, a.subagent_type, a.description,
    c.recorded_at, c.trigger_word, c.tokens_before, c.tokens_after, c.duration_ms
  FROM compactions c
  LEFT JOIN agents a ON a.id = c.agent_id AND a.session_id = c.session_id
  WHERE ${where}
  ORDER BY c.recorded_at, c.uuid`;

export const PERIOD_COMPACTIONS_SQL = compactionsSql('c.recorded_at >= ? AND c.recorded_at < ?');
export const SESSION_COMPACTIONS_SQL = compactionsSql('c.session_id = ?');

/** When each request of one agent was made; null for one stored without a time. */
export const AGENT_REQUEST_TIMES_SQL = `SELECT MIN(occurred_at)
  FROM token_usage WHERE agent_id = ? AND session_id = ? GROUP BY message_id`;

/** The scope's bounds and rows, oldest first. The caller bounds `hours` (limits.ts). */
function readScope(db: SqliteDatabase, scope: CompactionScope) {
  if (scope.kind === 'session') {
    const { sessionId } = scope;
    const rows = db.prepare(SESSION_COMPACTIONS_SQL).all(sessionId);
    return { sessionId, from: null, until: null, rows };
  }
  // The window of `all-throughput`: it ends with the whole minute of `untilMs`.
  const endMs = (Math.floor(scope.untilMs / MINUTE_MS) + 1) * MINUTE_MS;
  const from = new Date(endMs - scope.hours * HOUR_MS).toISOString();
  const until = new Date(endMs).toISOString();
  return {
    sessionId: null,
    from,
    until,
    rows: db.prepare(PERIOD_COMPACTIONS_SQL).all(from, until),
  };
}

/** What a list of compactions adds up to, and how many recorded each figure. */
function sums(rows: readonly CompactionRow[]) {
  const dropped = { tokens: 0, compactions: 0 };
  const duration = { ms: 0, compactions: 0 };
  for (const { tokens_before, tokens_after, duration_ms } of rows) {
    if (tokens_before !== null && tokens_after !== null) {
      dropped.tokens += tokens_before - tokens_after;
      dropped.compactions += 1;
    }
    if (duration_ms !== null) {
      duration.ms += duration_ms;
      duration.compactions += 1;
    }
  }
  return { dropped, duration };
}

/** Whether one agent's compactions, oldest first, meet `THRASH_RULE`. */
function isThrashing(db: SqliteDatabase, rows: readonly CompactionRow[]): boolean {
  const [first] = rows as [CompactionRow];
  if (rows.length <= THRASH_RULE.inARow) return false;
  const times = db
    .prepare(AGENT_REQUEST_TIMES_SQL)
    .pluck()
    .all(first.agent_id, first.session_id) as (string | null)[];
  const timed = times.filter((at) => at !== null).sort();
  const untimed = times.length - timed.length;

  let run = 0;
  let after = first.recorded_at;
  for (const { recorded_at: at } of rows.slice(1)) {
    const start = after;
    const between = timed.filter((time) => time > start && time <= at).length;
    run = between + untimed <= THRASH_RULE.requests ? run + 1 : 0;
    if (run === THRASH_RULE.inARow) return true;
    after = at;
  }
  return false;
}

/** The groups of `rows` by `key`, the most recently compacted group first. */
function groupsOf(
  rows: readonly CompactionRow[],
  key: (row: CompactionRow) => string,
): [CompactionRow, ...CompactionRow[]][] {
  const groups = new Map<string, [CompactionRow, ...CompactionRow[]]>();
  for (const row of rows) {
    const id = key(row);
    const group = groups.get(id);
    if (group === undefined) groups.set(id, [row]);
    else {
      group.push(row);
      // Move the group to the end: the map stays in order of last compaction.
      groups.delete(id);
      groups.set(id, group);
    }
  }
  return [...groups.values()].reverse();
}

/** The scope's compactions, with at most `limit` sessions and `limit` agents listed. */
export function getCompactions(
  db: SqliteDatabase,
  scope: CompactionScope,
  limit: number,
): Omit<CompactionsDto, 'coverage'> {
  const { rows: untyped, ...bounds } = readScope(db, scope);
  const rows = untyped as CompactionRow[];

  const agents = groupsOf(rows, (row) => JSON.stringify([row.session_id, row.agent_id])).map(
    (group): CompactionAgentDto => {
      const latest = group[group.length - 1] as CompactionRow;
      return {
        sessionId: latest.session_id,
        agentId: latest.agent_id,
        type: latest.type,
        subagentType: latest.subagent_type,
        description: latest.description,
        compactions: group.length,
        thrashing: isThrashing(db, group),
        ...sums(group),
        latest: {
          at: latest.recorded_at,
          trigger: latest.trigger_word,
          tokensBefore: latest.tokens_before,
          tokensAfter: latest.tokens_after,
          durationMs: latest.duration_ms,
        },
      };
    },
  );

  const members = new Map<string, { agents: number; thrashingAgents: number }>();
  for (const { sessionId, thrashing } of agents) {
    const member = members.get(sessionId) ?? { agents: 0, thrashingAgents: 0 };
    members.set(sessionId, {
      agents: member.agents + 1,
      thrashingAgents: member.thrashingAgents + Number(thrashing),
    });
  }
  const sessions = groupsOf(rows, (row) => row.session_id).map((group): CompactionSessionDto => {
    const latest = group[group.length - 1] as CompactionRow;
    return {
      sessionId: latest.session_id,
      compactions: group.length,
      ...(members.get(latest.session_id) as { agents: number; thrashingAgents: number }),
      lastAt: latest.recorded_at,
      ...sums(group),
    };
  });

  // The sort is stable, so each half keeps the most recent first.
  return {
    ...bounds,
    compactionCount: rows.length,
    sessionCount: sessions.length,
    agentCount: agents.length,
    thrashingAgentCount: agents.filter((agent) => agent.thrashing).length,
    ...sums(rows),
    rule: { ...THRASH_RULE },
    sessions: sessions
      .sort((a, b) => Number(b.thrashingAgents > 0) - Number(a.thrashingAgents > 0))
      .slice(0, limit),
    agents: agents.sort((a, b) => Number(b.thrashing) - Number(a.thrashing)).slice(0, limit),
  };
}
