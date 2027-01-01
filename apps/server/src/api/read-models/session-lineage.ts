/**
 * Where one session came from (LAT-5): `GET /api/sessions/:id/lineage` over
 * `session_lineage`.
 *
 * One step in each direction and no recursion, so sessions that name each
 * other cannot loop it. A row that names its own session is a fact about that
 * session (`resume`, `compact`) and never a link.
 *
 * Read-only, uncached: re-reading a transcript can change these rows without
 * moving the session's `ingest_seq`.
 */
import type { LineageLinkDto, SessionLineageDto } from '@agenthropic/shared';
import type { SqliteDatabase } from '../../db/connection';
import { MAX_SESSION_LINEAGE_LINKS } from '../../limits';
import { toHonesty } from './sessions';
import { canonicalInstant } from './shared';

/** Forward: the table's primary key. Exported so a test can pin the plan. */
export const SESSION_SOURCES_SQL = `
  SELECT l.source_session_id AS other_id, l.relation, l.source_started_at AS started_at,
         s.id IS NOT NULL AS known
    FROM session_lineage l
    LEFT JOIN sessions s ON s.id = l.source_session_id
   WHERE l.session_id = ?
   ORDER BY l.source_started_at DESC, l.source_session_id, l.relation`;

/**
 * Reverse: `idx_session_lineage_source`. Older sessions can store offsets or
 * whole seconds, so order by the instant but return the recorded spelling.
 */
export const DERIVED_SESSIONS_SQL = `
  SELECT l.session_id AS other_id, l.relation, s.started_at, s.id IS NOT NULL AS known
    FROM session_lineage l
    LEFT JOIN sessions s ON s.id = l.session_id
   WHERE l.source_session_id = ?
   ORDER BY ${canonicalInstant('s.started_at')} DESC, l.session_id, l.relation`;

interface LineageRow {
  readonly other_id: string;
  readonly relation: LineageLinkDto['relation'] | 'resume' | 'compact';
  readonly started_at: string | null;
  readonly known: number;
}

function linksOf(rows: readonly LineageRow[], sessionId: string): LineageLinkDto[] {
  return rows.flatMap(({ other_id, relation, started_at, known }) =>
    other_id === sessionId || relation === 'resume' || relation === 'compact'
      ? []
      : [{ sessionId: other_id, relation, startedAt: started_at, known: known === 1 }],
  );
}

/**
 * The recorded sources of the session and the sessions that name it, or
 * undefined when no session row exists (the route turns that into its 404 / 409).
 */
export function getSessionLineage(
  db: SqliteDatabase,
  sessionId: string,
  maxLinks: number = MAX_SESSION_LINEAGE_LINKS,
):
  | (Omit<SessionLineageDto, 'coverage'> & {
      readonly coverage: Omit<SessionLineageDto['coverage'], 'latestIngestFailed'>;
    })
  | undefined {
  const session = db
    .prepare(
      `SELECT partial_reason, partial_skipped_bytes,
              EXISTS (SELECT 1 FROM session_durations d WHERE d.session_id = sessions.id) AS recorded
         FROM sessions WHERE id = ?`,
    )
    .get(sessionId) as
    | {
        readonly partial_reason: string | null;
        readonly partial_skipped_bytes: number | null;
        readonly recorded: number;
      }
    | undefined;
  if (session === undefined) return undefined;

  const own = db.prepare(SESSION_SOURCES_SQL).all(sessionId) as LineageRow[];
  const sources = linksOf(own, sessionId);
  const derived = linksOf(
    db.prepare(DERIVED_SESSIONS_SQL).all(sessionId) as LineageRow[],
    sessionId,
  );
  return {
    sessionId,
    resumed: own.some(({ relation }) => relation === 'resume'),
    compacted: own.some(({ relation }) => relation === 'compact'),
    sources: sources.slice(0, maxLinks),
    derived: derived.slice(0, maxLinks),
    coverage: {
      partial: toHonesty(session.partial_reason, session.partial_skipped_bytes, 0).partial,
      recorded: session.recorded === 1,
      sources: sources.length,
      derived: derived.length,
    },
  };
}
