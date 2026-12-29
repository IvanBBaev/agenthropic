/**
 * The usage limits that were reached (LIM-3, 2026-12-29).
 *
 * `limit_refusals` holds one row per refused request. A limit belongs to the
 * account, so the rows that share a window and a reset time are one hit, across
 * sessions. A row without a reset time names no particular hit: it is counted
 * apart, because merging such rows could join two hits that are weeks apart.
 *
 * COST. The whole table is read, in time order through
 * `idx_limit_refusals_occurred_at`. It grows by refused requests only and never
 * with the usage ledger, which this does not touch.
 */
import type { AgentType, LimitHitDto, LimitHitsDto } from '@agenthropic/shared';
import type { SqliteDatabase } from '../../db/connection';

interface RefusalRow {
  readonly session_id: string;
  readonly agent_id: string;
  readonly type: AgentType | null;
  readonly subagent_type: string | null;
  readonly description: string | null;
  readonly occurred_at: string;
  readonly limit_window: string | null;
  readonly resets_at: string | null;
  readonly overage_status: string | null;
  readonly overage_disabled_reason: string | null;
  readonly using_overage: number | null;
}

interface Hit {
  readonly resetsAt: string;
  readonly first: RefusalRow;
  last: RefusalRow;
  refusals: number;
  readonly sessions: Set<string>;
  readonly agents: Set<string>;
}

export const LIMIT_REFUSALS_SQL = `SELECT
    r.session_id, r.agent_id, a.type, a.subagent_type, a.description,
    r.occurred_at, r.limit_window, r.resets_at,
    r.overage_status, r.overage_disabled_reason, r.using_overage
  FROM limit_refusals r
  LEFT JOIN agents a ON a.id = r.agent_id AND a.session_id = r.session_id
  ORDER BY r.occurred_at, r.uuid`;

function toDto({ resetsAt, first, last, refusals, sessions, agents }: Hit): LimitHitDto {
  return {
    window: first.limit_window,
    resetsAt,
    firstAt: first.occurred_at,
    lastAt: last.occurred_at,
    refusals,
    sessions: sessions.size,
    agents: agents.size,
    first: {
      sessionId: first.session_id,
      agentId: first.agent_id,
      type: first.type,
      subagentType: first.subagent_type,
      description: first.description,
    },
    overage: {
      status: last.overage_status,
      disabledReason: last.overage_disabled_reason,
      using: last.using_overage === null ? null : last.using_overage === 1,
    },
  };
}

/** Every hit counted, and the `limit` most recently reached of them. */
export function getLimitHits(db: SqliteDatabase, limit: number): Omit<LimitHitsDto, 'coverage'> {
  const rows = db.prepare(LIMIT_REFUSALS_SQL).all() as RefusalRow[];
  // Rows come oldest first, so the map keeps hits in the order they were reached.
  const hits = new Map<string, Hit>();
  const withoutReset: LimitHitsDto['withoutReset'] = { refusals: 0, lastAt: null };
  for (const row of rows) {
    if (row.resets_at === null) {
      withoutReset.refusals += 1;
      withoutReset.lastAt = row.occurred_at;
      continue;
    }
    const key = JSON.stringify([row.limit_window, row.resets_at]);
    let hit = hits.get(key);
    if (hit === undefined) {
      hit = {
        resetsAt: row.resets_at,
        first: row,
        last: row,
        refusals: 0,
        sessions: new Set(),
        agents: new Set(),
      };
      hits.set(key, hit);
    }
    hit.last = row;
    hit.refusals += 1;
    hit.sessions.add(row.session_id);
    hit.agents.add(JSON.stringify([row.session_id, row.agent_id]));
  }
  return {
    hitCount: hits.size,
    refusalCount: rows.length,
    withoutReset,
    hits: [...hits.values()].reverse().slice(0, limit).map(toDto),
  };
}
