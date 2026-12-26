/**
 * DP-1 - where a stored status came from, when it was true, and which of two
 * pieces of evidence wins.
 *
 * Five sources can speak about one agent: a hook, its sidecar, its parent's
 * transcript, its own transcript and the watchdog. They arrive in any order and
 * at any delay, so the order of ARRIVAL says nothing. What orders them is the
 * INSTANT each one is about, which `status_at` keeps beside the status.
 *
 * THE PRECEDENCE, for the ingest upsert ({@link statusEvidenceAppliesSql}):
 *
 *  1. Later evidence wins, whatever it says. An agent is resumed: activity after
 *     a recorded ending makes the ending old news, for an observed one too.
 *  2. At the SAME instant an ending beats a liveness reading, and any reading
 *     beats 'working'. Never the other way round: a replay of the bytes that
 *     proved activity must not undo the ending recorded for them.
 *  3. The watchdog's 'unknown' is a guess about silence. Any recorded ending
 *     replaces it, at any instant; a liveness reading replaces it only when it
 *     is later than the silence began.
 *  4. Of two different endings the later stands. At one instant the stored one
 *     stands, so two readers of the same bytes cannot swap it back and forth.
 *  5. An unchanged replay writes what is already there.
 *
 * Every comparison reads recorded instants only, never the wall clock.
 *
 * ROWS FROM BEFORE MIGRATION 40 have a status and no `status_at`. For them the
 * row's activity anchor stands in for the instant, which is the rule that was in
 * force when they were written.
 */
import type { AgentStatus } from '@agenthropic/shared';
import { isLaterInstantSql } from './instant-order';

/** Every status source, in the order the migration 40 CHECK lists them. */
export const STATUS_SOURCES = [
  'hook',
  'sidecar',
  'parent_transcript',
  'own_transcript',
  'watchdog',
] as const;

export type StatusSource = (typeof STATUS_SOURCES)[number];

/** The provenance stored beside a status. */
export interface StatusEvidence {
  readonly source: StatusSource;
  /** The instant the evidence is about; null when no stamp could be read. */
  readonly at: string | null;
  /** The run is over because somebody stopped it. Only beside 'completed'. */
  readonly killed?: boolean;
}

/** What ended an agent, in the order the migration 40 CHECK lists the values. */
export const RUN_ENDINGS = ['completed', 'failed', 'killed'] as const;

export type RunEnding = (typeof RUN_ENDINGS)[number];

/**
 * What `agents.ended_as` holds beside `status`: null for a status that ends no
 * run, and for one stored without evidence.
 */
export function runEnding(
  status: AgentStatus,
  evidence: StatusEvidence | null | undefined,
): RunEnding | null {
  if (evidence === null || evidence === undefined) return null;
  if (status === 'error') return 'failed';
  if (status !== 'completed') return null;
  return evidence.killed === true ? 'killed' : 'completed';
}

/** A status that ends a run, as opposed to a liveness reading or a guess. */
export function isEndedStatus(status: AgentStatus | null): boolean {
  return status === 'completed' || status === 'error';
}

/**
 * SQL condition for `ON CONFLICT DO UPDATE`: does the incoming status replace
 * the stored one? `table` is the conflict target and `anchor` its activity
 * column. See the module doc for the rules the arms implement.
 *
 * `status`, `status_source`, `status_at` and, on an agent, `ended_as` must all be
 * set through this ONE condition: SQLite evaluates every SET expression against
 * the pre-update row, so they always move together.
 */
export function statusEvidenceAppliesSql(
  table: 'agents' | 'sessions',
  anchor: 'last_seen_at' | 'last_activity_at',
): string {
  const incoming = `COALESCE(excluded.status_at, excluded.${anchor})`;
  const stored = `COALESCE(${table}.status_at, ${table}.${anchor})`;
  return `(${table}.status IS NULL
          OR (${stored} IS NULL AND ${incoming} IS NOT NULL)
          OR ${isLaterInstantSql(incoming, stored)}
          OR (${table}.status_at IS NULL
              AND ${table}.status IN ('working', excluded.status)
              AND excluded.status_source IS NOT NULL)
          OR (${table}.status = 'working'
              AND julianday(${incoming}) = julianday(${stored}))
          OR (excluded.status IN ('completed', 'error')
              AND ${table}.status NOT IN ('completed', 'error')
              AND (${table}.status = 'unknown'
                   OR ${table}.status_at IS NULL
                   OR julianday(${incoming}) = julianday(${stored}))))`;
}

/** The SET assignments that move a status together with its provenance. */
export function statusEvidenceAssignmentsSql(
  table: 'agents' | 'sessions',
  anchor: 'last_seen_at' | 'last_activity_at',
): string {
  const applies = statusEvidenceAppliesSql(table, anchor);
  const columns = ['status', 'status_source', 'status_at'];
  return (table === 'agents' ? [...columns, 'ended_as'] : columns)
    .map(
      (column) =>
        `${column} = CASE WHEN ${applies} THEN excluded.${column} ELSE ${table}.${column} END`,
    )
    .join(',\n       ');
}
