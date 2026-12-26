/**
 * The delegating sessions of the ledger: which ones a scope reads, one session
 * rebuilt from its stored rows, and the per-session cache over both.
 *
 * Two answers of the cost page read exactly this and must not disagree on it:
 * the delegation savings (`savings.ts`, where all of it was written) and the
 * subagent usage on the parent's model (`leakage.ts`, CST-5).
 */
import type { DedupedUsage, ParsedAgent } from '@agenthropic/core';
import type { SqliteDatabase } from '../../db/connection';
import { datedInWindowSql, type DayWindow } from './shared';

/**
 * The scan's universe, with each session's change stamp. A session with no
 * persisted subagent cannot contribute a cent — the estimator sums over
 * `type = 'subagent'` agents only — so it is left out of the scan and
 * reported as a measured zero (`sessionsTotal - sessionsWithSubagents`),
 * never as a gap.
 *
 * LEFT JOIN, not JOIN: this connection enforces the `agents.session_id`
 * foreign key, but a foreign writer (a hand-run sqlite3 repair) need not, and
 * an agent whose session row is missing must still be counted exactly as it
 * was before the cache existed. Such a session carries a NULL stamp and is
 * never served from the cache (see {@link UNSTAMPED}).
 *
 * The ORDER BY is load-bearing: totals are summed in this order, and binary
 * `session_id` order is the order the pre-cache single-scan reader summed in,
 * so the floating-point totals stay bit-identical to it.
 */
const DELEGATING_SESSIONS_SQL = `
  SELECT d.session_id AS session_id, s.ingest_seq AS ingest_seq
  FROM (SELECT DISTINCT session_id FROM agents WHERE type = 'subagent') d
  LEFT JOIN sessions s ON s.id = d.session_id
  ORDER BY d.session_id ASC
`;

/**
 * The scan's universe inside a scope (2026-12-24): {@link DELEGATING_SESSIONS_SQL}
 * narrowed to one project and, inside a day window, to the sessions that hold
 * a usage row dated in the window or one with no date at all. That second
 * narrowing is a superset filter, not the rule: which sessions count as
 * delegating in the window is decided per message in
 * `priceDelegatingSession` (`savings.ts`). It only spares a "today" read from
 * rebuilding every session the corpus ever held; the undated arm keeps the
 * sessions whose undated usage the scope has to report.
 */
function scopedDelegatingSessionsSql(
  project: string | undefined,
  window: DayWindow | null,
): { readonly sql: string; readonly params: string[] } {
  const conditions: string[] = [];
  const params: string[] = [];
  if (project !== undefined) {
    conditions.push('s.project_slug = ?');
    params.push(project);
  }
  if (window !== null) {
    const dated = datedInWindowSql(window);
    conditions.push(
      `d.session_id IN (SELECT session_id FROM token_usage WHERE occurred_at IS NULL
                        UNION SELECT session_id FROM token_usage WHERE ${dated.sql})`,
    );
    params.push(...dated.params);
  }
  return {
    sql: `
  SELECT d.session_id AS session_id, s.ingest_seq AS ingest_seq
  FROM (SELECT DISTINCT session_id FROM agents WHERE type = 'subagent') d
  LEFT JOIN sessions s ON s.id = d.session_id
  WHERE ${conditions.join(' AND ')}
  ORDER BY d.session_id ASC
`,
    params,
  };
}

interface DelegatingSessionRow {
  readonly session_id: string;
  readonly ingest_seq: number | null;
}

interface DelegationAgentRow {
  readonly id: string;
  readonly type: ParsedAgent['type'];
  readonly subagent_type: string | null;
  readonly parent_agent_id: string | null;
}

/**
 * Agents of ONE delegating session. The `type IN (...)` filter is not
 * cosmetic: the column is nullable and a NULL type has no meaning in the
 * estimator's tree walk. Such rows are counted separately (`untypedAgents`)
 * so their exclusion is stated rather than silently applied.
 */
const DELEGATION_AGENTS_SQL = `
  SELECT id, type, subagent_type, parent_agent_id
  FROM agents
  WHERE session_id = ? AND type IN ('main', 'subagent')
  ORDER BY id ASC
`;

interface DelegationUsageRow {
  readonly message_id: string;
  readonly agent_id: string | null;
  readonly model: string;
  readonly occurred_at: string;
  readonly undated_rows: number;
  readonly input: number;
  readonly output: number;
  readonly cache_read: number;
  readonly cache_write_5m: number;
  readonly cache_write_1h: number;
}

/**
 * One row per stored message of ONE session — the DB's own dedup, since
 * ingest already collapsed each `message.id` to its per-bucket maximum before
 * writing. Scoped by `session_id`, so it is an `idx_token_usage_session_id`
 * range read bounded by that session's rows, not a corpus-wide GROUP BY.
 *
 * The `MAX()`s over `agent_id`/`model`/`occurred_at` are identities on
 * anything this server wrote (the writer settles all three at MESSAGE level
 * and replicates them across the five bucket rows); they exist so a
 * hand-inserted row set that disagrees resolves deterministically instead of
 * depending on scan order. `undated_rows` counts the timestamps SQLite cannot
 * price against — the session carrying any is excluded and named, never priced
 * from an empty date; inside a day window only those messages are left out,
 * and reported in the scope (see `priceDelegatingSession` in `savings.ts`).
 */
const DELEGATION_USAGE_SQL = `
  SELECT
    message_id,
    MAX(agent_id) AS agent_id,
    MAX(model) AS model,
    COALESCE(MAX(occurred_at), '') AS occurred_at,
    SUM(CASE WHEN occurred_at IS NULL THEN 1 ELSE 0 END) AS undated_rows,
    SUM(CASE WHEN bucket = 'input' THEN tokens ELSE 0 END) AS input,
    SUM(CASE WHEN bucket = 'output' THEN tokens ELSE 0 END) AS output,
    SUM(CASE WHEN bucket = 'cache_read' THEN tokens ELSE 0 END) AS cache_read,
    SUM(CASE WHEN bucket = 'cache_write_5m' THEN tokens ELSE 0 END) AS cache_write_5m,
    SUM(CASE WHEN bucket = 'cache_write_1h' THEN tokens ELSE 0 END) AS cache_write_1h
  FROM token_usage
  WHERE session_id = ?
  GROUP BY message_id
  ORDER BY message_id ASC
`;

/** A UTC day inside `window`, both ends included; text order is day order. */
export function dayInWindow(day: string, window: DayWindow): boolean {
  return (
    (window.from === undefined || day >= window.from) &&
    (window.to === undefined || day <= window.to)
  );
}

/** One stored message of a delegating session, as the estimator reads it. */
export interface DelegatingMessage {
  readonly usage: DedupedUsage;
  /** Its five buckets summed. */
  readonly tokens: number;
  /** Bucket rows of it with no timestamp; the writer dates all five alike. */
  readonly undatedRows: number;
}

export interface DelegatingSession {
  readonly agents: readonly ParsedAgent[];
  /** Typed to accept a usage row's nullable agent id: `has(null)` is false. */
  readonly subagentIds: ReadonlySet<string | null>;
  readonly messages: readonly DelegatingMessage[];
}

/**
 * Rebuild one session as the parts of a `ParsedSession` straight off the
 * stored rows. The placeholder timestamps of its agents must never reach a DTO.
 */
export function readDelegatingSession(db: SqliteDatabase, sessionId: string): DelegatingSession {
  const agents: ParsedAgent[] = [];
  // The main-agent ids of THIS session. Scoped per session on purpose (the
  // pre-cache reader used one corpus-wide set): a usage row that names
  // another session's main agent is this session's unattributed usage, never
  // that agent's — the same rule the session tree and the global DAG apply —
  // and per-session scope is what lets one session be repriced alone.
  // Typed to accept the nullable usage column: `has(null)` is false and the
  // false arm returns that same null, so the inversion below needs no separate
  // null guard for usage rows that carry no agent id.
  const mainAgentIds = new Set<string | null>();
  const subagentIds = new Set<string | null>();
  for (const row of db.prepare(DELEGATION_AGENTS_SQL).all(sessionId) as DelegationAgentRow[]) {
    agents.push({
      id: row.id,
      type: row.type,
      subagentType: row.subagent_type,
      parentAgentId: row.parent_agent_id,
      // NOT measurements, and never presented as any. `computeDelegationSavings`
      // reads neither field; they exist only to satisfy `ParsedAgent`. Empty
      // strings rather than a fabricated timestamp, so a future core version
      // that starts reading them fails loudly instead of pricing a lie.
      startedAt: '',
      endedAt: '',
    });
    if (row.type === 'main') mainAgentIds.add(row.id);
    else subagentIds.add(row.id);
  }
  const messages: DelegatingMessage[] = [];
  for (const row of db.prepare(DELEGATION_USAGE_SQL).all(sessionId) as DelegationUsageRow[]) {
    // The one mandatory translation. Ingest stores the MAIN agent's usage
    // under that agent's id, while the parser — and therefore the estimator —
    // keys main-transcript usage as `null`. Without inverting it here, every
    // subagent whose nearest usage-bearing ancestor is the main agent would
    // be reported as having no derivable top-tier model.
    const agentId = mainAgentIds.has(row.agent_id) ? null : row.agent_id;
    messages.push({
      usage: {
        messageId: row.message_id,
        model: row.model,
        timestamp: row.occurred_at,
        agentId,
        usage: {
          input: row.input,
          output: row.output,
          cacheRead: row.cache_read,
          cacheWrite5m: row.cache_write_5m,
          cacheWrite1h: row.cache_write_1h,
        },
      },
      tokens: row.input + row.output + row.cache_read + row.cache_write_5m + row.cache_write_1h,
      undatedRows: row.undated_rows,
    });
  }
  return { agents, subagentIds, messages };
}

/**
 * Marker for a delegating session whose `sessions` row is missing (see
 * {@link DELEGATING_SESSIONS_SQL}). No real stamp is negative — migration 22
 * CHECKs `ingest_seq >= 0` — so it can never match a cached stamp, and such a
 * session is recomputed on every request instead of trusted.
 */
export const UNSTAMPED = -1;

/** One session's cached outcome, valid only while its stamp is `seq`. */
interface CachedSessionOutcome<Outcome> {
  readonly seq: number;
  readonly outcome: Outcome;
}

interface DelegatingSessionCacheEntry<Outcome> {
  /** Everything that recomputes EVERY session at once; the caller's to choose. */
  readonly globalKey: string;
  /**
   * Per day window ({@link windowKeyOf}), each session's outcome under it. The
   * all-time map sits under {@link ALL_TIME}.
   */
  readonly windows: Map<string, Map<string, CachedSessionOutcome<Outcome>>>;
}

/** The cache's view of a day window: JSON over a fixed-order pair. */
function windowKeyOf(window: DayWindow | null): string {
  return JSON.stringify([window?.from ?? null, window?.to ?? null]);
}

/** The key of the all-time map, the one a window can never evict. */
const ALL_TIME = windowKeyOf(null);

/**
 * How many DAY-WINDOW maps one connection keeps besides the all-time map, most
 * recently used first out of the door last. PROVISIONAL, like the summary's one
 * slot: the cost page asks for one window at a time and a reader flips between
 * a handful, so four covers today / 7 days / 30 days / one custom range.
 */
export const MAX_CACHED_SAVINGS_WINDOWS = 4;

/** One read of the delegating sessions in a scope. */
export interface DelegatingSessionsRead<Outcome> {
  readonly globalKey: string;
  readonly project: string | undefined;
  readonly window: DayWindow | null;
  /** Called only for a session no valid cached outcome exists for. */
  readonly compute: (sessionId: string) => Outcome;
}

/**
 * A per-connection cache of one outcome per delegating session. The rules -
 * what the stamp sees, what `globalKey` has to cover, why a project read
 * evicts nothing, the window bound - are documented once, at
 * `delegationSavingsCache` in `savings.ts`.
 *
 * The returned function answers the outcomes in binary session-id order.
 */
export function createDelegatingSessionCache<Outcome>(): (
  db: SqliteDatabase,
  read: DelegatingSessionsRead<Outcome>,
) => Outcome[] {
  const cache = new WeakMap<SqliteDatabase, DelegatingSessionCacheEntry<Outcome>>();
  return (db, { globalKey, project, window, compute }) => {
    const previous = cache.get(db);
    const windows =
      previous?.globalKey === globalKey
        ? previous.windows
        : new Map<string, Map<string, CachedSessionOutcome<Outcome>>>();
    const windowKey = windowKeyOf(window);
    const cached = windows.get(windowKey) ?? new Map<string, CachedSessionOutcome<Outcome>>();

    const listing =
      window !== null || project !== undefined
        ? scopedDelegatingSessionsSql(project, window)
        : { sql: DELEGATING_SESSIONS_SQL, params: [] };
    const delegating = db.prepare(listing.sql).all(...listing.params) as DelegatingSessionRow[];
    // Over every project the map is rebuilt from the listing, so a session that
    // stopped delegating (or vanished) drops out instead of lingering in the
    // cache. A project read lists one project only, and rebuilding from that
    // would evict every other project's sessions: it updates a copy instead.
    const perSession =
      project === undefined
        ? new Map<string, CachedSessionOutcome<Outcome>>()
        : new Map<string, CachedSessionOutcome<Outcome>>(cached);

    const outcomes = delegating.map(({ session_id: sessionId, ingest_seq }) => {
      const seq = ingest_seq ?? UNSTAMPED;
      const hit = cached.get(sessionId);
      const outcome =
        hit !== undefined && seq !== UNSTAMPED && hit.seq === seq
          ? hit.outcome
          : compute(sessionId);
      perSession.set(sessionId, { seq, outcome });
      return outcome;
    });
    // Stored only after every session was computed: a failure above throws out
    // and leaves the previous entry in place. Re-inserted so the map's order is
    // recency, then trimmed past the bound - oldest window first, never the
    // all-time map.
    windows.delete(windowKey);
    windows.set(windowKey, perSession);
    const windowMaps = (): number => windows.size - (windows.has(ALL_TIME) ? 1 : 0);
    for (const key of windows.keys()) {
      if (windowMaps() <= MAX_CACHED_SAVINGS_WINDOWS) break;
      if (key !== ALL_TIME) windows.delete(key);
    }
    cache.set(db, { globalKey, windows });
    return outcomes;
  };
}
