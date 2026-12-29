/**
 * This dashboard's own hooks: the runs in the transcripts beside the events the
 * receiver stored, per session and event (HK-2, 2026-12-29).
 *
 * WHICH RUNS. No record says whose hook ran, so this counts every run that CAN be
 * one of ours, an upper bound. Our hooks subscribe to {@link OWN_HOOK_EVENTS} and
 * run `curl`. They are asynchronous since 2026-09-02, and such a run records no
 * script. An older install, or a Claude Code that does not know `async`, ran them
 * synchronously: named `curl`, or not named at all. A run with another name is not
 * ours. The exit code proves nothing: our command ends in `|| true`.
 *
 * WHICH EVENTS. `events_raw`, not its projection `events`: retention deletes old
 * `events` rows, and a deleted row would look like an event that never arrived.
 * `events_raw` is append-only (its triggers refuse a delete), so age makes no gap.
 *
 * COST. The runs come through the indexes of `hook_runs`. `events_raw` has no
 * index on time or session, so it is read whole, once. Measured on 500,000 events
 * (884 MB): a week in 0.4 s, one session in 1.1 s. Read it on demand, never on a
 * timer.
 */
import type { HookDeliveryDto, HookDeliveryRowDto } from '@agenthropic/shared';
import type { SqliteDatabase } from '../../db/connection';
import { extractLivenessIds } from '../../db/event-store';
import { readScope, type HookScope } from './hook-health';

/** The events `hooks/install.mjs` subscribes to; a test holds the two lists equal. */
export const OWN_HOOK_EVENTS = ['UserPromptSubmit', 'Stop', 'SubagentStop', 'PreCompact'] as const;

/** What `hookLabel` makes of the command the installer writes; pinned by a test. */
export const OWN_HOOK_LABEL = 'curl';

const EVENT_LIST = OWN_HOOK_EVENTS.map((event) => `'${event}'`).join(', ');

/** The countable runs of a `hook_runs` statement, by session, event and kind. */
export const ownRunsSql = (runsSql: string): string => `SELECT
    session_id, event, is_async, label, COUNT(*), MAX(recorded_at)
  FROM (${runsSql})
  WHERE event IN (${EVENT_LIST})
    AND (is_async = 1 OR label IS NULL OR label = '${OWN_HOOK_LABEL}')
  GROUP BY session_id, event, is_async, label`;

type RunCountRow = readonly [
  sessionId: string,
  event: string,
  isAsync: number,
  label: string | null,
  runs: number,
  lastAt: string,
];

const receivedSql = (where: string): string => `SELECT event_type, received_at, payload
  FROM events_raw WHERE source = 'hook' AND event_type IN (${EVENT_LIST}) AND ${where}`;

export const PERIOD_RECEIVED_SQL = receivedSql('received_at >= ? AND received_at < ?');
/** Finds the id anywhere in the payload; the caller then reads the field itself. */
export const SESSION_RECEIVED_SQL = receivedSql('instr(payload, ?) > 0');

type ReceivedRow = readonly [event: string, receivedAt: string, payload: string];

/** The log is written in order of receipt, so its ends are its first and last rows. */
const endOfLogSql = (order: 'ASC' | 'DESC'): string => `SELECT received_at FROM events_raw
  WHERE source = 'hook' AND event_type IN (${EVENT_LIST}) ORDER BY id ${order} LIMIT 1`;

/** Orders two instants or ids by code unit. */
const compare = (a: string, b: string): number => (a === b ? 0 : a < b ? -1 : 1);

/** The scope's comparison, with at most `limit` rows listed. */
export function getHookDelivery(
  db: SqliteDatabase,
  scope: HookScope,
  limit: number,
): Omit<HookDeliveryDto, 'coverage'> {
  const { bounds, sql, params } = readScope(scope);
  const projectStatement = db.prepare('SELECT project_slug FROM sessions WHERE id = ?').pluck();
  const projects = new Map<string, string | null>();
  const projectOf = (sessionId: string): string | null => {
    let project = projects.get(sessionId);
    if (project === undefined) {
      project = (projectStatement.get(sessionId) as string | null | undefined) ?? null;
      projects.set(sessionId, project);
    }
    return project;
  };

  const rows = new Map<string, Omit<HookDeliveryRowDto, 'gap'>>();
  const add = (
    sessionId: string,
    event: string,
    side: 'runs' | 'received',
    count: number,
    at: string,
  ): void => {
    const key = `${event}\0${sessionId}`;
    let row = rows.get(key);
    if (row === undefined) {
      row = { sessionId, project: projectOf(sessionId), event, runs: 0, received: 0, lastAt: '' };
      rows.set(key, row);
    }
    row[side] += count;
    if (at > row.lastAt) row.lastAt = at;
  };

  const runsByKind = { asyncRuns: 0, curlRuns: 0, unnamedRuns: 0 };
  for (const [sessionId, event, isAsync, label, runs, lastAt] of db
    .prepare(ownRunsSql(sql))
    .raw()
    .iterate(...params) as IterableIterator<RunCountRow>) {
    const kind = isAsync === 1 ? 'asyncRuns' : label === null ? 'unnamedRuns' : 'curlRuns';
    runsByKind[kind] += runs;
    add(sessionId, event, 'runs', runs, lastAt);
  }

  let received = 0;
  let withoutSession = 0;
  const receivedRows =
    scope.kind === 'session'
      ? // As it stands inside a JSON string, which is how the payload holds it.
        db.prepare(SESSION_RECEIVED_SQL).raw().iterate(JSON.stringify(scope.sessionId).slice(1, -1))
      : db.prepare(PERIOD_RECEIVED_SQL).raw().iterate(bounds.from, bounds.until);
  for (const [event, receivedAt, payload] of receivedRows as IterableIterator<ReceivedRow>) {
    const { sessionId } = extractLivenessIds(JSON.parse(payload));
    if (bounds.sessionId !== null && sessionId !== bounds.sessionId) continue;
    if (bounds.project !== null) {
      if (sessionId === null || projectOf(sessionId) !== bounds.project) continue;
    }
    received += 1;
    if (sessionId === null) withoutSession += 1;
    else add(sessionId, event, 'received', 1, receivedAt);
  }

  const compared = [...rows.values()].map((row): HookDeliveryRowDto => ({
    ...row,
    gap: Math.max(0, row.runs - row.received),
  }));
  const endOfLog = (order: 'ASC' | 'DESC'): string | null =>
    (db.prepare(endOfLogSql(order)).pluck().get() as string | undefined) ?? null;
  return {
    ...bounds,
    runs: runsByKind.asyncRuns + runsByKind.curlRuns + runsByKind.unnamedRuns,
    ...runsByKind,
    received,
    receivedWithoutSession:
      bounds.sessionId === null && bounds.project === null ? withoutSession : null,
    gap: compared.reduce((sum, row) => sum + row.gap, 0),
    firstReceivedAt: endOfLog('ASC'),
    lastReceivedAt: endOfLog('DESC'),
    rowCount: compared.length,
    rows: compared
      .sort(
        (a, b) =>
          b.gap - a.gap ||
          compare(b.lastAt, a.lastAt) ||
          compare(a.sessionId, b.sessionId) ||
          compare(a.event, b.event),
      )
      .slice(0, limit),
  };
}
