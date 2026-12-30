/**
 * The tool calls refused in one period (LAT-9, 2026-12-31): by who refused them,
 * by tool, and the latest. What counts as refused, and what cannot be known, is
 * written down in the shared schema, `tool-denials.ts`.
 *
 * COST. One pass over the period through the index on `denied_at`, with the call
 * of each row looked up by its key. The sessions that were never read for
 * refusals take one pass over `sessions`.
 */
import type { ToolDenialRowDto, ToolDenialsDto, ToolRefusalDto } from '@agenthropic/shared';
import type { SqliteDatabase } from '../../db/connection';
import { MINUTE_MS } from './throughput';

const HOUR_MS = 60 * MINUTE_MS;

export interface ToolDenialsScope {
  readonly untilMs: number;
  readonly hours: number;
}

/** The words of `tool_denials.kind`; its CHECK admits no other. */
type Kind =
  | 'automode-blocked'
  | 'automode-unavailable'
  | 'permission-rule'
  | 'user-rejected'
  | 'interrupted'
  | 'cancelled'
  | 'other';

/** One record, in the column order of {@link DENIALS_SQL}. */
type DenialRow = readonly [
  uuid: string,
  sessionId: string,
  agentId: string,
  deniedAt: string,
  kind: Kind,
  decidedBy: 'config' | 'hook' | null,
  toolName: string | null,
];

/** Latest first; the key after the instant makes the order the same on every replay. */
export const DENIALS_SQL = `SELECT d.uuid, d.session_id, d.agent_id, d.denied_at, d.kind,
    d.decided_by, c.tool_name
  FROM tool_denials d LEFT JOIN tool_calls c ON c.tool_use_id = d.tool_use_id
  WHERE d.denied_at >= ? AND d.denied_at < ?
  ORDER BY d.denied_at DESC, d.uuid DESC`;

/**
 * Every session read since refusals are stored has a `session_durations` row.
 * Instants, not text: an old row may hold another spelling. An unknown bound
 * excludes nothing.
 */
export const NOT_RECORDED_SQL = `SELECT COUNT(*) FROM sessions s
  WHERE (julianday(s.last_activity_at) >= julianday(?)) IS NOT 0
    AND (julianday(s.started_at) < julianday(?)) IS NOT 0
    AND NOT EXISTS (SELECT 1 FROM session_durations r WHERE r.session_id = s.id)`;

const REFUSED_BY = {
  'automode-blocked': 'autoMode',
  'automode-unavailable': 'autoModeUnavailable',
  'permission-rule': 'rule',
  'user-rejected': 'user',
  other: 'other',
} as const;

/** The unknown tool sorts first. No two rows share a name. */
const nameOf = ({ toolName }: ToolDenialRowDto): string => toolName ?? '';

const newCounts = () => ({
  refused: 0,
  rule: 0,
  hook: 0,
  user: 0,
  autoMode: 0,
  autoModeUnavailable: 0,
  other: 0,
  interrupted: 0,
  cancelled: 0,
});

/** The period's refusals, with at most `limit` tools and `limit` latest ones listed. */
export function getToolDenials(
  db: SqliteDatabase,
  scope: ToolDenialsScope,
  limit: number,
): Omit<ToolDenialsDto, 'coverage'> {
  // The window of `all-throughput`: it ends with the whole minute of `untilMs`.
  const endMs = (Math.floor(scope.untilMs / MINUTE_MS) + 1) * MINUTE_MS;
  const from = new Date(endMs - scope.hours * HOUR_MS).toISOString();
  const until = new Date(endMs).toISOString();

  const total = newCounts();
  const sessions = new Set<string>();
  const tools = new Map<string | null, ReturnType<typeof newCounts>>();
  const latest: ToolRefusalDto[] = [];
  const rows = db.prepare(DENIALS_SQL).raw().iterate(from, until);
  for (const row of rows as IterableIterator<DenialRow>) {
    const [uuid, sessionId, agentId, refusedAt, kind, decidedBy, toolName] = row;
    let tool = tools.get(toolName);
    if (tool === undefined) {
      tool = newCounts();
      tools.set(toolName, tool);
    }
    if (kind === 'interrupted' || kind === 'cancelled') {
      total[kind] += 1;
      tool[kind] += 1;
      continue;
    }
    const by = kind === 'permission-rule' && decidedBy === 'hook' ? 'hook' : REFUSED_BY[kind];
    total.refused += 1;
    total[by] += 1;
    tool.refused += 1;
    tool[by] += 1;
    sessions.add(sessionId);
    if (latest.length < limit) {
      latest.push({ uuid, refusedAt, by, toolName, sessionId, agentId });
    }
  }

  return {
    from,
    until,
    ...total,
    sessionCount: sessions.size,
    sessionsNotRecorded: db.prepare(NOT_RECORDED_SQL).pluck().get(from, until) as number,
    toolCount: tools.size,
    tools: [...tools]
      .map(([toolName, counts]): ToolDenialRowDto => ({ toolName, ...counts }))
      .sort(
        (a, b) =>
          b.refused - a.refused ||
          b.interrupted + b.cancelled - (a.interrupted + a.cancelled) ||
          (nameOf(a) < nameOf(b) ? -1 : 1),
      )
      .slice(0, limit),
    latest,
  };
}
