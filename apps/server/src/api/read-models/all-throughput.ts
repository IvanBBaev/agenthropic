/**
 * Throughput over all sessions (LIM-1, 2026-12-26): what was used per minute,
 * how many requests were made per minute and how many agents worked at once,
 * inside one bounded window. The sibling of `throughput`, whose token split,
 * bucket widths, peak rule and rule for an unattributed agent it reuses.
 *
 * THE WINDOW. `hours` whole hours that end with the UTC minute holding `until`,
 * that minute included. The rows are read through
 * `idx_token_usage_occurred_at_id`, so the cost follows the window and never
 * the size of the ledger. Nothing is cached: the window moves every minute.
 *
 * A REQUEST is one API message with at least one token. A message is stored as
 * up to five bucket rows, all with the message's own timestamp, so distinct
 * message ids inside a minute are the requests of that minute.
 *
 * THE BUSIEST MINUTE. Each bucket carries, beside its sums, the highest single
 * minute of every measure: a sum over a wider bucket is not a per-minute rate,
 * and the agents of a wider bucket were not all there together.
 *
 * HONESTY. Usage with no `occurred_at` belongs to no window. `untimedUsage`
 * says whether the ledger holds any; counting it would walk all of it. What the
 * figures do not say is how they relate to a limit: the ledger holds none.
 */
import type {
  AllThroughputBucketDto,
  ThroughputDto,
  ThroughputMinuteDto,
  ThroughputPeakDto,
} from '@agenthropic/shared';
import type { SqliteDatabase } from '../../db/connection';
import {
  addTokens,
  bucketWidthMs,
  MINUTE_MS,
  minuteMs,
  peakOf,
  TOKEN_SUMS_SQL,
  type TokenSums,
  zeroTokens,
} from './throughput';

const MINUTES_PER_HOUR = 60;

/** One (UTC minute, agent) group; `agent_id` is null for unattributed usage. */
interface WindowRow extends TokenSums {
  readonly minute: string;
  readonly agent_id: string | null;
  readonly requests: number;
}

/**
 * The window's rows by the time index, each with the agent row it names if that
 * agent belongs to the same session. Ordered by minute: the minute map below
 * and the ties of the peaks rely on it.
 */
export const WINDOW_SQL = `SELECT
    substr(u.occurred_at, 1, 16) AS minute,
    a.id AS agent_id,
    ${TOKEN_SUMS_SQL},
    COUNT(DISTINCT CASE WHEN u.tokens > 0 THEN u.message_id END) AS requests
  FROM token_usage u
  LEFT JOIN agents a ON a.id = u.agent_id AND a.session_id = u.session_id
  WHERE u.occurred_at >= ? AND u.occurred_at < ?
  GROUP BY minute, a.id
  ORDER BY minute`;

const UNTIMED_SQL = 'SELECT EXISTS (SELECT 1 FROM token_usage WHERE occurred_at IS NULL)';

function zeroMinute(): { -readonly [K in keyof ThroughputMinuteDto]: number } {
  return { freshInput: 0, output: 0, cacheRead: 0, requests: 0, agents: 0 };
}

const MINUTE_MEASURES = Object.keys(zeroMinute()) as (keyof ThroughputMinuteDto)[];

function iso(ms: number): string {
  return new Date(ms).toISOString();
}

/**
 * Everything used in the `hours` hours up to and including the minute that
 * holds `untilMs`. The caller bounds `hours` (limits.ts).
 */
export function getThroughput(
  db: SqliteDatabase,
  untilMs: number,
  hours: number,
): Omit<ThroughputDto, 'coverage'> {
  const endMs = (Math.floor(untilMs / MINUTE_MS) + 1) * MINUTE_MS;
  const fromMs = endMs - hours * MINUTES_PER_HOUR * MINUTE_MS;
  const rows = db.prepare(WINDOW_SQL).all(iso(fromMs), iso(endMs)) as WindowRow[];

  const width = bucketWidthMs(fromMs, endMs - MINUTE_MS);
  const origin = Math.floor(fromMs / width);
  const buckets = Array.from(
    { length: Math.floor((endMs - MINUTE_MS) / width) - origin + 1 },
    (_, index) => ({
      at: iso((origin + index) * width),
      tokens: zeroTokens(),
      requests: 0,
      busiest: zeroMinute(),
    }),
  );
  const bucketOf = (minute: string) =>
    buckets[Math.floor(minuteMs(minute) / width) - origin] as (typeof buckets)[number];

  const tokens = zeroTokens();
  let requests = 0;
  const minutes = new Map<string, ReturnType<typeof zeroMinute>>();
  for (const row of rows) {
    if (row.requests === 0) {
      // No row of this group carries a token: nothing was used, and it must
      // not make the agent look active.
      continue;
    }
    addTokens(tokens, row);
    requests += row.requests;
    const bucket = bucketOf(row.minute);
    addTokens(bucket.tokens, row);
    bucket.requests += row.requests;
    const perMinute = minutes.get(row.minute) ?? zeroMinute();
    perMinute.freshInput += row.input + row.cache_write;
    perMinute.output += row.output;
    perMinute.cacheRead += row.cache_read;
    perMinute.requests += row.requests;
    // One group per (minute, agent), so an attributed agent is counted once.
    if (row.agent_id !== null) perMinute.agents += 1;
    minutes.set(row.minute, perMinute);
  }

  const perMinute = [...minutes.entries()];
  for (const [minute, totals] of perMinute) {
    const { busiest } = bucketOf(minute);
    for (const measure of MINUTE_MEASURES) {
      busiest[measure] = Math.max(busiest[measure], totals[measure]);
    }
  }
  const peak = (measure: keyof ThroughputMinuteDto): ThroughputPeakDto | null =>
    peakOf(perMinute, (totals) => totals[measure]);
  const requestPeak = peak('requests');
  const agentPeak = peak('agents');

  return {
    from: iso(fromMs),
    until: iso(endMs),
    bucketSeconds: width / 1000,
    buckets: buckets satisfies AllThroughputBucketDto[],
    tokens,
    requests,
    peakMinute: {
      freshInput: peak('freshInput'),
      output: peak('output'),
      cacheRead: peak('cacheRead'),
      requests: requestPeak && { at: requestPeak.at, requests: requestPeak.tokens },
      agents: agentPeak && { at: agentPeak.at, agents: agentPeak.tokens },
    },
    untimedUsage: db.prepare(UNTIMED_SQL).pluck().get() === 1,
  };
}
