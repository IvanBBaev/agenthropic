/**
 * Session throughput (2026-12-22): how fast one session consumed tokens over
 * time, per agent, and how many agents were consuming at once - the shape of
 * a run of parallel agents that hits rate limits.
 *
 * THE SPLIT. Cache reads are usually most of a session's tokens by a wide
 * margin, so one tokens-per-minute figure would be a cache-read figure. Each
 * figure is therefore served as four kinds - uncached `input`, `cacheWrite`
 * (both cache-write buckets), `output` and `cacheRead` - and the per-minute
 * peaks are reported for fresh input (`input + cacheWrite`, everything the
 * model processed that did not come from the cache), output and cache reads
 * separately. Which of them a provider counts against which limit is not this
 * module's claim to make; keeping them apart is what lets a reader check.
 *
 * THE BUCKET RULE. The timed rows are grouped per UTC minute in SQL. The chart
 * buckets are UTC-aligned windows of the smallest width on the ladder below
 * (1 minute up to 1 day) that keeps the series at or under
 * MAX_THROUGHPUT_BUCKETS; a session longer than that ladder allows gets a
 * whole number of days, enough to stay under the cap. So a session up to six
 * hours long is drawn minute by minute. The PEAKS are always computed over
 * minutes, whatever the bucket width, because a per-minute limit is about
 * minutes.
 *
 * CONCURRENCY is "attributed agents with tokens in the bucket / minute". It is
 * read from usage rows, so an agent waiting on a long tool call in a minute
 * where it made no API call is not counted in that minute: it is a lower bound
 * on how many agents were alive, and an exact count of how many consumed.
 *
 * HONESTY. Rows with no `occurred_at` cannot be placed in time. They are
 * counted (rows and tokens) in `untimed` and appear in no bucket and no peak.
 * Usage whose agent is null or names no agent of this session is one
 * unattributed series (agentId null), as in the session tree, and is never
 * counted as an agent. `partial` / `usageRecordsDropped` ride along like on
 * every per-session read: a partial read makes every figure a lower bound.
 *
 * CACHE. The per-minute grouping is the only cost that scales with the
 * session's ledger, and it is cached per session under the never-stale
 * contract of the DAG and savings caches: served only while the session's
 * `ingest_seq` stamp (moved by every value-changing write to its sessions /
 * agents / token_usage rows) is unchanged, and the whole cache is keyed on
 * migration 39's ledger delete counter, which covers DELETEs. The agent
 * labels are read on every call: migration 32 keeps `description` out of the
 * stamp.
 */
import {
  MAX_THROUGHPUT_BUCKETS,
  type SessionThroughputDto,
  type ThroughputAgentDto,
  type ThroughputBucketDto,
  type ThroughputCellDto,
  type ThroughputPeakDto,
} from '@agenthropic/shared';
import type { SqliteDatabase } from '../../db/connection';
import { ledgerDeletes } from '../../db/ledger-deletes';
import { type HonestyRow, toHonesty } from './sessions';

export const MINUTE_MS = 60_000;
const DAY_MS = 86_400_000;

/** Bucket widths in minutes, smallest first. Each divides a day. */
const WIDTH_LADDER_MINUTES = [1, 2, 5, 10, 15, 30, 60, 120, 180, 360, 720, 1440] as const;

/**
 * The width of every bucket, in milliseconds, for timed minutes running from
 * `firstMs` to `lastMs` (both minute starts): the smallest ladder width whose
 * UTC-aligned buckets number at most MAX_THROUGHPUT_BUCKETS, else whole days.
 * Aligned buckets over a span `s` with width `w` number at most `s / w + 2`,
 * so `ceil(s / (DAY * (MAX - 2)))` days always fit.
 */
export function bucketWidthMs(firstMs: number, lastMs: number): number {
  for (const minutes of WIDTH_LADDER_MINUTES) {
    const width = minutes * MINUTE_MS;
    if (Math.floor(lastMs / width) - Math.floor(firstMs / width) + 1 <= MAX_THROUGHPUT_BUCKETS) {
      return width;
    }
  }
  return Math.ceil((lastMs - firstMs) / (DAY_MS * (MAX_THROUGHPUT_BUCKETS - 2))) * DAY_MS;
}

/** The five ledger buckets folded into the four token kinds (the split above). */
export const TOKEN_SUMS_SQL = `SUM(CASE WHEN bucket = 'input' THEN tokens ELSE 0 END) AS input,
    SUM(CASE WHEN bucket IN ('cache_write_5m', 'cache_write_1h') THEN tokens ELSE 0 END) AS cache_write,
    SUM(CASE WHEN bucket = 'output' THEN tokens ELSE 0 END) AS output,
    SUM(CASE WHEN bucket = 'cache_read' THEN tokens ELSE 0 END) AS cache_read`;

/**
 * One (agent_id, UTC minute) group of the session's ledger. `minute` is the
 * first 16 characters of the canonical instant (`YYYY-MM-DDTHH:MM`) - every
 * stored `occurred_at` is canonical since migration 15 - or null for rows with
 * no timestamp.
 */
interface MinuteRow extends TokenSums {
  readonly agent_id: string | null;
  readonly minute: string | null;
  readonly row_count: number;
}

/**
 * One indexed scan of the session's rows (`idx_token_usage_session_id`), then
 * a GROUP BY through a temporary b-tree. Ordered by minute (untimed first),
 * then agent id: the reader below relies on it - a series is first met at its
 * first active minute, so insertion order IS the chart's series order and the
 * minute map needs no sort.
 */
const MINUTE_SQL = `SELECT
    agent_id,
    substr(occurred_at, 1, 16) AS minute,
    ${TOKEN_SUMS_SQL},
    COUNT(*) AS row_count
  FROM token_usage
  WHERE session_id = ?
  GROUP BY agent_id, minute
  ORDER BY minute, agent_id`;

/** Test seam: fires exactly when a session's ledger is grouped (a cache miss). */
export interface ThroughputProbe {
  onSessionScanned(sessionId: string): void;
}

/** How many sessions' groupings are kept; the oldest scan is dropped first. */
export const THROUGHPUT_CACHE_SESSIONS = 8;

const throughputCache = new WeakMap<
  SqliteDatabase,
  {
    readonly deletes: number;
    readonly perSession: Map<string, { readonly seq: number; readonly rows: MinuteRow[] }>;
  }
>();

function minuteRows(
  db: SqliteDatabase,
  sessionId: string,
  seq: number,
  probe: ThroughputProbe | undefined,
): MinuteRow[] {
  const deletes = ledgerDeletes(db);
  let cached = throughputCache.get(db);
  if (cached?.deletes !== deletes) {
    cached = { deletes, perSession: new Map() };
    throughputCache.set(db, cached);
  }
  const hit = cached.perSession.get(sessionId);
  if (hit?.seq === seq) {
    return hit.rows;
  }
  probe?.onSessionScanned(sessionId);
  const rows = db.prepare(MINUTE_SQL).all(sessionId) as MinuteRow[];
  // Re-inserted, so Map order is oldest scan first.
  cached.perSession.delete(sessionId);
  cached.perSession.set(sessionId, { seq, rows });
  if (cached.perSession.size > THROUGHPUT_CACHE_SESSIONS) {
    const oldest = cached.perSession.keys().next().value as string;
    cached.perSession.delete(oldest);
  }
  return rows;
}

interface AgentRow {
  readonly id: string;
  readonly type: string | null;
  readonly subagent_type: string | null;
  readonly description: string | null;
}

interface SessionRow extends HonestyRow {
  readonly ingest_seq: number;
}

export function zeroTokens(): {
  input: number;
  cacheWrite: number;
  output: number;
  cacheRead: number;
} {
  return { input: 0, cacheWrite: 0, output: 0, cacheRead: 0 };
}

/** The four token sums of a grouped ledger row, as {@link TOKEN_SUMS_SQL} names them. */
export interface TokenSums {
  readonly input: number;
  readonly cache_write: number;
  readonly output: number;
  readonly cache_read: number;
}

export function addTokens(into: ReturnType<typeof zeroTokens>, row: TokenSums): void {
  into.input += row.input;
  into.cacheWrite += row.cache_write;
  into.output += row.output;
  into.cacheRead += row.cache_read;
}

/** A canonical minute (`YYYY-MM-DDTHH:MM`) as epoch milliseconds. */
export function minuteMs(minute: string): number {
  return Date.parse(`${minute}:00.000Z`);
}

interface MinuteTotals {
  freshInput: number;
  output: number;
  cacheRead: number;
  agents: number;
}

/** The highest `value` over minutes in ascending order; ties keep the earliest. */
export function peakOf<Totals>(
  minutes: readonly (readonly [string, Totals])[],
  value: (totals: Totals) => number,
): ThroughputPeakDto | null {
  let best: ThroughputPeakDto | null = null;
  for (const [minute, totals] of minutes) {
    const tokens = value(totals);
    if (tokens > 0 && (best === null || tokens > best.tokens)) {
      best = { at: new Date(minuteMs(minute)).toISOString(), tokens };
    }
  }
  return best;
}

/**
 * The session's throughput series, or undefined for a session with no
 * sessions row (the route's 404 / 409).
 */
export function getSessionThroughput(
  db: SqliteDatabase,
  sessionId: string,
  probe?: ThroughputProbe,
): SessionThroughputDto | undefined {
  const session = db
    .prepare(
      `SELECT ingest_seq, partial_reason, partial_skipped_bytes, usage_records_dropped
         FROM sessions WHERE id = ?`,
    )
    .get(sessionId) as SessionRow | undefined;
  if (session === undefined) {
    return undefined;
  }
  const rows = minuteRows(db, sessionId, session.ingest_seq, probe);
  const agentRows = new Map(
    (
      db
        .prepare('SELECT id, type, subagent_type, description FROM agents WHERE session_id = ?')
        .all(sessionId) as AgentRow[]
    ).map((row) => [row.id, row]),
  );

  // Pass 1: untimed rows out, every timed group onto its series and minute.
  const untimed = { rows: 0, tokens: zeroTokens() };
  const timed = zeroTokens();
  // Keyed by agent id; null is the unattributed series.
  const series = new Map<
    string | null,
    { readonly tokens: ReturnType<typeof zeroTokens>; readonly minutes: MinuteRow[] }
  >();
  const minutes = new Map<string, MinuteTotals>();
  for (const row of rows) {
    if (row.minute === null) {
      untimed.rows += row.row_count;
      addTokens(untimed.tokens, row);
      continue;
    }
    if (row.input + row.cache_write + row.output + row.cache_read === 0) {
      // Rows that carry no tokens (a message's empty buckets) say nothing
      // about consumption and must not make an agent look active.
      continue;
    }
    addTokens(timed, row);
    const key = row.agent_id !== null && agentRows.has(row.agent_id) ? row.agent_id : null;
    const entry = series.get(key) ?? { tokens: zeroTokens(), minutes: [] };
    addTokens(entry.tokens, row);
    entry.minutes.push(row);
    series.set(key, entry);
    const perMinute = minutes.get(row.minute) ?? {
      freshInput: 0,
      output: 0,
      cacheRead: 0,
      agents: 0,
    };
    perMinute.freshInput += row.input + row.cache_write;
    perMinute.output += row.output;
    perMinute.cacheRead += row.cache_read;
    // One group per (agent_id, minute), so an attributed agent is counted once.
    if (key !== null) perMinute.agents += 1;
    minutes.set(row.minute, perMinute);
  }

  // Series order: by first active minute, then id (the SQL order makes that
  // the insertion order); the unattributed series last.
  const unattributed = series.get(null);
  series.delete(null);
  const ordered = [...series.entries()];
  if (unattributed !== undefined) ordered.push([null, unattributed]);
  const unattributedIndex = unattributed === undefined ? -1 : ordered.length - 1;
  const agents: ThroughputAgentDto[] = ordered.map(([key, entry]) => {
    const agent = key === null ? undefined : agentRows.get(key);
    return {
      agentId: agent?.id ?? null,
      type: (agent?.type ?? null) as ThroughputAgentDto['type'],
      subagentType: agent?.subagent_type ?? null,
      description: agent?.description ?? null,
      tokens: entry.tokens,
    };
  });

  const perMinute = [...minutes.entries()];
  const buckets: ThroughputBucketDto[] = [];
  let bucketSeconds = 60;
  const firstMinute = perMinute[0]?.[0];
  if (firstMinute !== undefined) {
    const firstMs = minuteMs(firstMinute);
    const lastMs = minuteMs((perMinute.at(-1) as [string, MinuteTotals])[0]);
    const width = bucketWidthMs(firstMs, lastMs);
    bucketSeconds = width / 1000;
    const origin = Math.floor(firstMs / width);
    const count = Math.floor(lastMs / width) - origin + 1;
    const cells = Array.from({ length: count }, () => new Map<number, ThroughputCellDto>());
    ordered.forEach(([, entry], agentIndex) => {
      for (const row of entry.minutes) {
        const bucket = cells[Math.floor(minuteMs(row.minute as string) / width) - origin] as Map<
          number,
          ThroughputCellDto
        >;
        // Several minutes of one series fall into one bucket once it is wider
        // than a minute; their tokens add up in one cell.
        const cell = bucket.get(agentIndex) ?? { agent: agentIndex, ...zeroTokens() };
        cell.input += row.input;
        cell.cacheWrite += row.cache_write;
        cell.output += row.output;
        cell.cacheRead += row.cache_read;
        bucket.set(agentIndex, cell);
      }
    });
    // Series were walked in index order, so each bucket's cells already are.
    cells.forEach((bucket, index) => {
      const bucketCells = [...bucket.values()];
      buckets.push({
        at: new Date((origin + index) * width).toISOString(),
        agents: bucketCells.filter((cell) => cell.agent !== unattributedIndex).length,
        cells: bucketCells,
      });
    });
  }

  const concurrency = perMinute.reduce<{ minute: string; agents: number } | null>(
    (best, [minute, totals]) =>
      totals.agents > 0 && (best === null || totals.agents > best.agents)
        ? { minute, agents: totals.agents }
        : best,
    null,
  );

  return {
    sessionId,
    bucketSeconds,
    buckets,
    agents,
    peakMinute: {
      freshInput: peakOf(perMinute, (totals) => totals.freshInput),
      output: peakOf(perMinute, (totals) => totals.output),
      cacheRead: peakOf(perMinute, (totals) => totals.cacheRead),
    },
    peakConcurrency:
      concurrency === null
        ? null
        : { at: new Date(minuteMs(concurrency.minute)).toISOString(), agents: concurrency.agents },
    timed,
    untimed,
    ...toHonesty(
      session.partial_reason,
      session.partial_skipped_bytes,
      session.usage_records_dropped,
    ),
  };
}
