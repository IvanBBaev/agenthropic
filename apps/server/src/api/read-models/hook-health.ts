/**
 * The hook runs of one period, or of one whole session (HK-1, 2026-12-29): by
 * hook, event and exit code, by session, and by the tool call they ran for.
 *
 * GROUPED BY EXIT CODE, because a broken hook setup is one cause repeated: a
 * script that cannot be found ends every run with 127, and one line must say so.
 *
 * TIME. An asynchronous run recorded no duration and is counted as a run without
 * one, never as a run of zero milliseconds.
 *
 * COST. One pass over the scope, through the index on `recorded_at`, or on
 * `(session_id, recorded_at)` for a session or a project. No index holds label
 * or duration, so every row is fetched from the table; one statement per
 * grouping would fetch each row three times. Measured on a table of 345,000
 * runs (157 MB): a week holding 40,000 of them takes 0.1 s, a week holding all
 * of them about 2 s.
 */
import type {
  HookGroupDto,
  HookHealthDto,
  HookSessionDto,
  HookTimeDto,
  HookToolCallDto,
} from '@agenthropic/shared';
import type { SqliteDatabase } from '../../db/connection';
import { MINUTE_MS } from './throughput';

const HOUR_MS = 60 * MINUTE_MS;

export type HookScope =
  | {
      readonly kind: 'period';
      readonly untilMs: number;
      readonly hours: number;
      /** `sessions.project_slug`, matched exactly; absent for every project. */
      readonly project?: string | undefined;
    }
  | { readonly kind: 'session'; readonly sessionId: string };

/** One run, in the column order of {@link runsSql}. */
type RunRow = readonly [
  sessionId: string,
  agentId: string,
  recordedAt: string,
  event: string | null,
  label: string | null,
  toolUseId: string | null,
  isAsync: number,
  outcome: 'success' | 'error' | 'cancelled' | null,
  timedOut: number | null,
  exitCode: number | null,
  durationMs: number | null,
];

const runsSql = (where: string): string => `SELECT
    session_id, agent_id, recorded_at, event, label, tool_use_id,
    is_async, outcome, timed_out, exit_code, duration_ms
  FROM hook_runs WHERE ${where}`;

export const PERIOD_RUNS_SQL = runsSql('recorded_at >= ? AND recorded_at < ?');
export const PROJECT_RUNS_SQL = runsSql(
  'session_id IN (SELECT id FROM sessions WHERE project_slug = ?) AND recorded_at >= ? AND recorded_at < ?',
);
export const SESSION_RUNS_SQL = runsSql('session_id = ?');

/** The scope's bounds and its statement. The caller bounds `hours` (limits.ts). */
export function readScope(scope: HookScope) {
  if (scope.kind === 'session') {
    const { sessionId } = scope;
    return {
      bounds: { sessionId, project: null, from: null, until: null },
      sql: SESSION_RUNS_SQL,
      params: [sessionId],
    };
  }
  // The window of `all-throughput`: it ends with the whole minute of `untilMs`.
  const endMs = (Math.floor(scope.untilMs / MINUTE_MS) + 1) * MINUTE_MS;
  const from = new Date(endMs - scope.hours * HOUR_MS).toISOString();
  const until = new Date(endMs).toISOString();
  const project = scope.project ?? null;
  return {
    bounds: { sessionId: null, project, from, until },
    ...(project === null
      ? { sql: PERIOD_RUNS_SQL, params: [from, until] }
      : { sql: PROJECT_RUNS_SQL, params: [project, from, until] }),
  };
}

interface Tally {
  runs: number;
  succeeded: number;
  errors: number;
  cancelled: number;
  timedOut: number;
  time: HookTimeDto;
}

const newTally = (): Tally => ({
  runs: 0,
  succeeded: 0,
  errors: 0,
  cancelled: 0,
  timedOut: 0,
  time: { ms: 0, runs: 0 },
});

const FIELD_OF_OUTCOME = {
  success: 'succeeded',
  error: 'errors',
  cancelled: 'cancelled',
} as const;

function addTime(time: HookTimeDto, durationMs: number | null): void {
  if (durationMs === null) return;
  time.ms += durationMs;
  time.runs += 1;
}

function addRun(tally: Tally, row: RunRow): void {
  const outcome = row[7];
  tally.runs += 1;
  if (outcome !== null) tally[FIELD_OF_OUTCOME[outcome]] += 1;
  if (row[8] === 1) tally.timedOut += 1;
  addTime(tally.time, row[10]);
}

/** Adds a run to the entry of `key`, made by `create` at its first run. */
function addTo<T extends Tally & { lastAt: string }>(
  entries: Map<string, T>,
  key: string,
  row: RunRow,
  create: () => T,
): T {
  let entry = entries.get(key);
  if (entry === undefined) {
    entry = create();
    entries.set(key, entry);
  }
  addRun(entry, row);
  if (row[2] > entry.lastAt) entry.lastAt = row[2];
  return entry;
}

/** A tool call while it is summed: flat, because a busy week holds 100,000s of them. */
interface Call {
  readonly toolUseId: string;
  readonly sessionId: string;
  readonly agentId: string;
  runs: number;
  errors: number;
  ms: number;
  timedRuns: number;
  lastAt: string;
}

/** Orders two instants or ids by code unit; a locale's order is slower and says no more. */
const compare = (a: string, b: string): number => (a === b ? 0 : a < b ? -1 : 1);

/** The scope's hook runs, with at most `limit` groups, sessions and tool calls listed. */
export function getHookHealth(
  db: SqliteDatabase,
  scope: HookScope,
  limit: number,
): Omit<HookHealthDto, 'coverage'> {
  const { bounds, sql, params } = readScope(scope);

  const total = newTally();
  const toolCallTime = { ms: 0, runs: 0 };
  let asyncRuns = 0;
  let unnamedRuns = 0;
  const groups = new Map<string, Omit<HookGroupDto, 'sessions'> & { members: Set<string> }>();
  const sessions = new Map<string, Omit<HookSessionDto, 'project'>>();
  const calls = new Map<string, Call>();

  for (const row of db
    .prepare(sql)
    .raw()
    .iterate(...params) as IterableIterator<RunRow>) {
    const [sessionId, agentId, recordedAt, event, label, toolUseId, isAsync, outcome] = row;
    const exitCode = row[9];
    const durationMs = row[10];
    addRun(total, row);
    if (isAsync === 1) asyncRuns += 1;
    else if (label === null) unnamedRuns += 1;

    // A stored label or event is never empty, so '' stands for null alone.
    const groupKey = `${String(isAsync)}\0${String(exitCode)}\0${label ?? ''}\0${event ?? ''}`;
    addTo(groups, groupKey, row, () => ({
      label,
      event,
      isAsync: isAsync === 1,
      exitCode,
      ...newTally(),
      members: new Set(),
      lastAt: '',
    })).members.add(sessionId);
    addTo(sessions, sessionId, row, () => ({ sessionId, ...newTally(), lastAt: '' }));
    if (toolUseId === null) continue;
    addTime(toolCallTime, durationMs);
    // Forks can share a call ID. Keep both text IDs distinct even at a variable-width boundary.
    const callKey = JSON.stringify([toolUseId, sessionId]);
    let call = calls.get(callKey);
    if (call === undefined) {
      call = { toolUseId, sessionId, agentId, runs: 0, errors: 0, ms: 0, timedRuns: 0, lastAt: '' };
      calls.set(callKey, call);
    }
    call.runs += 1;
    if (outcome === 'error') call.errors += 1;
    if (durationMs !== null) {
      call.ms += durationMs;
      call.timedRuns += 1;
    }
    if (recordedAt > call.lastAt) call.lastAt = recordedAt;
  }

  const timedCalls = [...calls.values()].filter((call) => call.timedRuns > 0);
  const projectOf = db.prepare('SELECT project_slug FROM sessions WHERE id = ?').pluck();
  const toolNameOf = db.prepare('SELECT tool_name FROM tool_calls WHERE tool_use_id = ?').pluck();
  return {
    ...bounds,
    ...total,
    asyncRuns,
    unnamedRuns,
    groupCount: groups.size,
    sessionCount: sessions.size,
    toolCallCount: timedCalls.length,
    toolCallTime,
    groups: [...groups]
      .sort(([keyA, a], [keyB, b]) => b.errors - a.errors || b.runs - a.runs || compare(keyA, keyB))
      .slice(0, limit)
      .map(([, { members, ...group }]) => ({ ...group, sessions: members.size })),
    sessions: [...sessions.values()]
      .sort(
        (a, b) =>
          b.time.ms - a.time.ms || compare(b.lastAt, a.lastAt) || compare(a.sessionId, b.sessionId),
      )
      .slice(0, limit)
      .map((session) => ({
        ...session,
        project: (projectOf.get(session.sessionId) as string | undefined) ?? null,
      })),
    toolCalls: timedCalls
      .sort(
        (a, b) =>
          b.ms - a.ms ||
          compare(b.lastAt, a.lastAt) ||
          compare(a.toolUseId, b.toolUseId) ||
          compare(a.sessionId, b.sessionId),
      )
      .slice(0, limit)
      .map(({ ms, timedRuns, ...call }): HookToolCallDto => ({
        ...call,
        time: { ms, runs: timedRuns },
        toolName: (toolNameOf.get(call.toolUseId) as string | null | undefined) ?? null,
      })),
  };
}
