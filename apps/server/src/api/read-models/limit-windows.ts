/**
 * The five-hour and the seven-day usage window open at one instant, worked out
 * from recorded reset times and the usage ledger (LIM-4, 2026-12-29).
 *
 * ANCHOR. The latest reset time recorded for the window, by a refusal or by
 * `/usage`. A reset further away than the window is long, or already past when
 * it was recorded, cannot be that window's: such records exist and are ignored.
 *
 * AFTER THE ANCHOR. Seven-day windows follow each other without a gap, so the
 * anchor is moved on by whole weeks. A five-hour window opens with the first
 * request after the last one ended, and the reset times on record show that it
 * starts at that request's time rounded down to ten minutes; so the ledger is
 * walked from the anchor, one window at a time. A request made on another
 * machine or on claude.ai can open a window this ledger does not show, which is
 * why the result is called an estimate.
 *
 * COST. The walk is one index probe per window, not a scan of the ledger. The
 * usage sum reads the open window only.
 */
import type {
  LimitAnchorDto,
  LimitSnapshotRowDto,
  LimitWindowDto,
  LimitWindowsDto,
} from '@agenthropic/shared';
import type { SqliteDatabase } from '../../db/connection';
import { addTokens, MINUTE_MS, TOKEN_SUMS_SQL, type TokenSums, zeroTokens } from './throughput';

const FIVE_HOURS_MS = 5 * 60 * MINUTE_MS;
const WEEK_MS = 7 * 24 * 60 * MINUTE_MS;
/** Five-hour windows start on a multiple of this. */
const START_STEP_MS = 10 * MINUTE_MS;

const iso = (ms: number): string => new Date(ms).toISOString();

/**
 * `:window` names a refusal's window, `:kind` the same limit in a `/usage` answer.
 * A snapshot retains milliseconds at both ends. Round the elapsed days to
 * milliseconds so the open lower and inclusive upper bounds are exact.
 */
const ANCHOR_SQL = `SELECT resets_at AS resetsAt, seen_at AS seenAt, source
  FROM (
    SELECT resets_at, occurred_at AS seen_at, 'refusal' AS source
    FROM limit_refusals WHERE limit_window = :window
    UNION ALL
    SELECT resets_at, recorded_at, 'usage_command'
    FROM usage_limit_snapshots WHERE limit_kind = :kind
  )
  WHERE seen_at <= :at
    AND ROUND((julianday(resets_at) - julianday(seen_at)) * 86400000) BETWEEN 1 AND :lengthMs
  ORDER BY resets_at DESC, seen_at DESC, source
  LIMIT 1`;

export const FIRST_USE_SQL = `SELECT occurred_at FROM token_usage
  WHERE occurred_at >= ? AND occurred_at <= ? AND tokens > 0
  ORDER BY occurred_at
  LIMIT 1`;

/** COALESCE: the sums of no rows are null. */
export const WINDOW_USAGE_SQL = `SELECT
    COALESCE(input, 0) AS input, COALESCE(cache_write, 0) AS cache_write,
    COALESCE(output, 0) AS output, COALESCE(cache_read, 0) AS cache_read, requests
  FROM (
    SELECT ${TOKEN_SUMS_SQL},
      COUNT(DISTINCT CASE WHEN tokens > 0 THEN message_id END) AS requests
    FROM token_usage
    WHERE occurred_at >= ? AND occurred_at <= ?
  )`;

const SNAPSHOT_SQL = `SELECT recorded_at AS at, limit_kind AS kind, limit_group AS "group",
    scope_model AS scopeModel, percent, resets_at AS resetsAt
  FROM usage_limit_snapshots
  WHERE uuid = (
    SELECT uuid FROM usage_limit_snapshots WHERE recorded_at <= ?
    ORDER BY recorded_at DESC, uuid DESC LIMIT 1
  )
  ORDER BY ordinal`;

const UNTIMED_SQL = 'SELECT EXISTS (SELECT 1 FROM token_usage WHERE occurred_at IS NULL)';

function anchorOf(
  db: SqliteDatabase,
  window: LimitWindowDto['window'],
  atMs: number,
): LimitAnchorDto | null {
  const lengthMs = window === 'five_hour' ? FIVE_HOURS_MS : WEEK_MS;
  const row = db.prepare(ANCHOR_SQL).get({
    window,
    // The `/usage` answers seen so far hold weekly limits only. `weekly_scoped`
    // counts one model, so it says nothing about the window of all usage.
    kind: window === 'five_hour' ? window : 'weekly_all',
    at: iso(atMs),
    lengthMs,
  }) as LimitAnchorDto | undefined;
  return row ?? null;
}

/** A window that is open: used from its start up to `atMs`. */
function openWindow(
  db: SqliteDatabase,
  window: LimitWindowDto['window'],
  state: 'observed' | 'estimated',
  span: { readonly startMs: number; readonly endMs: number },
  anchor: LimitAnchorDto | null,
  atMs: number,
): LimitWindowDto {
  const row = db.prepare(WINDOW_USAGE_SQL).get(iso(span.startMs), iso(atMs)) as TokenSums & {
    readonly requests: number;
  };
  const tokens = zeroTokens();
  addTokens(tokens, row);
  return {
    window,
    state,
    startsAt: iso(span.startMs),
    resetsAt: iso(span.endMs),
    anchor,
    usage: { tokens, requests: row.requests },
  };
}

const closedWindow = (
  window: LimitWindowDto['window'],
  state: 'idle' | 'unknown',
  anchor: LimitAnchorDto | null,
): LimitWindowDto => ({ window, state, startsAt: null, resetsAt: null, anchor, usage: null });

function fiveHourWindow(db: SqliteDatabase, atMs: number): LimitWindowDto {
  const anchor = anchorOf(db, 'five_hour', atMs);
  // Without an anchor the walk starts at the first request ever recorded.
  let endMs = anchor === null ? 0 : Date.parse(anchor.resetsAt);
  if (endMs > atMs) {
    const span = { startMs: endMs - FIVE_HOURS_MS, endMs };
    return openWindow(db, 'five_hour', 'observed', span, anchor, atMs);
  }
  const firstUse = db.prepare(FIRST_USE_SQL).pluck();
  let startMs = 0;
  while (endMs <= atMs) {
    const first = firstUse.get(iso(endMs), iso(atMs)) as string | undefined;
    if (first === undefined) return closedWindow('five_hour', 'idle', anchor);
    const rounded = Math.floor(Date.parse(first) / START_STEP_MS) * START_STEP_MS;
    startMs = Math.max(endMs, rounded);
    endMs = startMs + FIVE_HOURS_MS;
  }
  return openWindow(db, 'five_hour', 'estimated', { startMs, endMs }, anchor, atMs);
}

function sevenDayWindow(db: SqliteDatabase, atMs: number): LimitWindowDto {
  const anchor = anchorOf(db, 'seven_day', atMs);
  if (anchor === null) return closedWindow('seven_day', 'unknown', null);
  const anchorMs = Date.parse(anchor.resetsAt);
  const weeks = anchorMs > atMs ? 0 : Math.floor((atMs - anchorMs) / WEEK_MS) + 1;
  const endMs = anchorMs + weeks * WEEK_MS;
  const span = { startMs: endMs - WEEK_MS, endMs };
  return openWindow(db, 'seven_day', weeks === 0 ? 'observed' : 'estimated', span, anchor, atMs);
}

function latestSnapshot(db: SqliteDatabase, atMs: number): LimitWindowsDto['snapshot'] {
  const rows = db.prepare(SNAPSHOT_SQL).all(iso(atMs)) as (LimitSnapshotRowDto & {
    readonly at: string;
  })[];
  const [first] = rows;
  if (first === undefined) return null;
  return {
    at: first.at,
    limits: rows.map(({ kind, group, scopeModel, percent, resetsAt }) => ({
      kind,
      group,
      scopeModel,
      percent,
      resetsAt,
    })),
  };
}

/** The windows open at `atMs`, from what was on record by then. */
export function getLimitWindows(
  db: SqliteDatabase,
  atMs: number,
): Omit<LimitWindowsDto, 'coverage'> {
  return {
    at: iso(atMs),
    windows: [fiveHourWindow(db, atMs), sevenDayWindow(db, atMs)],
    snapshot: latestSnapshot(db, atMs),
    untimedUsage: db.prepare(UNTIMED_SQL).pluck().get() === 1,
  };
}
