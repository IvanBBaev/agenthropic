/**
 * The tool calls made in one period (LAT-2, 2026-12-30): how long they took per
 * tool, and the slowest. What the time holds and the percentile rule (nearest
 * rank) are written down in the shared schema, `tool-latency.ts`.
 *
 * COST. `tool_calls` has no index on `called_at`, so each scope has its own plan:
 * - every project: one pass over the table, whatever the period. Fetching a busy
 *   period row by row through the session index costs more than the pass;
 * - one project: its sessions active in the period, then their calls through the
 *   index on `session_id`. A call cannot be later than its session's last
 *   activity, so no call is missed.
 * Measured on 480,000 synthetic calls, in processor time: every project took
 * 0.1 s for a day of 23,000 calls and 0.3 s for a week of 118,000; one project's
 * 10,000 calls of that week took 0.06 s.
 */
import type { SlowToolCallDto, ToolLatencyDto, ToolLatencyRowDto } from '@agenthropic/shared';
import type { SqliteDatabase } from '../../db/connection';
import { MINUTE_MS } from './throughput';

const HOUR_MS = 60 * MINUTE_MS;

export interface ToolLatencyScope {
  readonly untilMs: number;
  readonly hours: number;
  /** `sessions.project_slug`, matched exactly; absent for every project. */
  readonly project?: string | undefined;
}

/** One call, in the column order of {@link COLUMNS}. */
type CallRow = readonly [
  toolUseId: string,
  sessionId: string,
  agentId: string,
  toolName: string | null,
  calledAt: string | null,
  resultRecorded: number,
  resultAt: string | null,
];

const COLUMNS =
  'c.tool_use_id, c.session_id, c.agent_id, c.tool_name, c.called_at, c.result_recorded, c.result_at';

/** Instants, not text: an old row may hold another spelling. An unknown bound excludes nothing. */
const ACTIVE = `(julianday(s.last_activity_at) >= julianday(@from)) IS NOT 0
    AND (julianday(s.started_at) < julianday(@until)) IS NOT 0`;

export const ALL_CALLS_SQL = `SELECT ${COLUMNS} FROM tool_calls c
  WHERE (c.called_at >= @from AND c.called_at < @until)
    OR (c.called_at IS NULL AND c.session_id IN (SELECT s.id FROM sessions s WHERE ${ACTIVE}))`;

/** `CROSS JOIN` fixes the order: the few sessions first, then their calls. */
export const PROJECT_CALLS_SQL = `SELECT ${COLUMNS}
  FROM sessions s CROSS JOIN tool_calls c ON c.session_id = s.id
  WHERE s.project_slug = @project AND ${ACTIVE}
    AND (c.called_at IS NULL OR (c.called_at >= @from AND c.called_at < @until))`;

/** The nearest-rank percentile of ascending times; null when there are none. */
export const percentile = (sorted: readonly number[], percent: number): number | null =>
  sorted[Math.ceil((percent * sorted.length) / 100) - 1] ?? null;

const compare = (a: string, b: string): number => (a === b ? 0 : a < b ? -1 : 1);

type SlowCall = Omit<SlowToolCallDto, 'project'>;

const slowestFirst = (a: SlowCall, b: SlowCall): number =>
  b.durationMs - a.durationMs ||
  compare(b.calledAt, a.calledAt) ||
  compare(a.toolUseId, b.toolUseId);

const newCounts = () => ({ calls: 0, timed: 0, withoutResult: 0, untimed: 0 });

/** The period's calls, with at most `limit` tools and `limit` slowest calls listed. */
export function getToolLatency(
  db: SqliteDatabase,
  scope: ToolLatencyScope,
  limit: number,
): Omit<ToolLatencyDto, 'coverage'> {
  // The window of `all-throughput`: it ends with the whole minute of `untilMs`.
  const endMs = (Math.floor(scope.untilMs / MINUTE_MS) + 1) * MINUTE_MS;
  const from = new Date(endMs - scope.hours * HOUR_MS).toISOString();
  const until = new Date(endMs).toISOString();
  const project = scope.project ?? null;

  const total = newCounts();
  let undated = 0;
  const tools = new Map<string | null, ReturnType<typeof newCounts> & { times: number[] }>();
  let slowest: SlowCall[] = [];

  const statement = db.prepare(project === null ? ALL_CALLS_SQL : PROJECT_CALLS_SQL).raw();
  const params = project === null ? { from, until } : { from, until, project };
  for (const row of statement.iterate(params) as IterableIterator<CallRow>) {
    const [toolUseId, sessionId, agentId, toolName, calledAt, resultRecorded, resultAt] = row;
    if (calledAt === null) {
      undated += 1;
      continue;
    }
    let tool = tools.get(toolName);
    if (tool === undefined) {
      tool = { ...newCounts(), times: [] };
      tools.set(toolName, tool);
    }
    total.calls += 1;
    tool.calls += 1;
    if (resultRecorded === 0) {
      total.withoutResult += 1;
      tool.withoutResult += 1;
      continue;
    }
    if (resultAt === null || resultAt < calledAt) {
      total.untimed += 1;
      tool.untimed += 1;
      continue;
    }
    const durationMs = Date.parse(resultAt) - Date.parse(calledAt);
    total.timed += 1;
    tool.timed += 1;
    tool.times.push(durationMs);
    slowest.push({ toolUseId, toolName, sessionId, agentId, calledAt, durationMs });
    // Cut now and then, so a busy week does not hold every call in memory.
    if (slowest.length >= 10 * limit) slowest = slowest.sort(slowestFirst).slice(0, limit);
  }

  const projectOf = db.prepare('SELECT project_slug FROM sessions WHERE id = ?').pluck();
  return {
    project,
    from,
    until,
    ...total,
    undated,
    toolCount: tools.size,
    tools: [...tools]
      .sort(([a, { calls: callsA }], [b, { calls: callsB }]) => {
        return callsB - callsA || compare(a ?? '', b ?? '');
      })
      .slice(0, limit)
      .map(([toolName, { times, ...counts }]): ToolLatencyRowDto => {
        times.sort((a, b) => a - b);
        return {
          toolName,
          ...counts,
          p50Ms: percentile(times, 50),
          p95Ms: percentile(times, 95),
          longestMs: percentile(times, 100),
        };
      }),
    slowest: slowest
      .sort(slowestFirst)
      .slice(0, limit)
      .map((call) => ({
        ...call,
        project: (projectOf.get(call.sessionId) as string | undefined) ?? null,
      })),
  };
}
