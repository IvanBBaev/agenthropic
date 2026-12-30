/**
 * Which session a session came from (2026-12-30), as its main transcript says.
 *
 * Claude Code appends a `type: 'derived-from'` record listing the sessions the
 * running one derives from, each with an `id` and the word `via`. MEASURED on
 * the author's corpus (2026-12-30, 5,668 transcripts, words and counts only),
 * 322 entries in 81 sessions, no `timestamp` on any of their records:
 *
 *   via          entries  names
 *   compact          231  the session itself, on every one
 *   resume            88  the session itself, on every one
 *   subprocess         3  another session, with the instant it `started`
 *
 * So a resumed or compacted session keeps its id, and its entry says only THAT
 * it was resumed or compacted. NO OTHER BASIS EXISTS: no two main transcripts
 * shared a record `uuid`, no `compact_boundary` pointed into another session,
 * and no record names a session as the one this was forked from. Nothing is
 * inferred from names, times or directories.
 *
 * WHAT IS READ, and nothing else: each entry's `id`, `via` and `started`. An
 * entry whose id is not uuid-shaped is left out and counted. A word not listed
 * above is `other`. The list repeats earlier entries, so one source and word
 * is one row and how often it was named is not kept.
 *
 * Pure: no I/O, never throws.
 */
import { asRecord, instantOf } from './owned-records';
import { recordUuid } from './record-uuid';

const RELATIONS = ['resume', 'compact', 'subprocess'] as const;

/** How a session derives from its source; `other` for a word this reader does not know. */
export type SessionRelation = (typeof RELATIONS)[number] | 'other';

export interface ParsedSessionSource {
  /** The session itself on a resume or a compaction. It may be unknown to the database. */
  readonly sourceSessionId: string;
  readonly relation: SessionRelation;
  /** When the source started, where the entry says so. */
  readonly sourceStartedAt: string | null;
}

export interface ParsedSessionLineage {
  readonly sources: readonly ParsedSessionSource[];
  readonly unreadable: number;
}

/** The sources named by a session's MAIN transcript, each once per relation. */
export function extractSessionLineage(mainRecords: readonly unknown[]): ParsedSessionLineage {
  const sources = new Map<string, ParsedSessionSource>();
  let unreadable = 0;
  for (const raw of mainRecords) {
    const record = asRecord(raw);
    if (record?.['type'] !== 'derived-from') continue;
    const listed: unknown = record['sessions'];
    if (!Array.isArray(listed)) {
      unreadable += 1;
      continue;
    }
    for (const value of listed) {
      const entry = asRecord(value);
      const sourceSessionId = recordUuid(entry?.['id']);
      if (sourceSessionId === null) {
        unreadable += 1;
        continue;
      }
      const relation = RELATIONS.find((word) => word === entry?.['via']) ?? 'other';
      const key = `${relation} ${sourceSessionId}`;
      sources.set(key, {
        sourceSessionId,
        relation,
        sourceStartedAt: instantOf(entry?.['started']) ?? sources.get(key)?.sourceStartedAt ?? null,
      });
    }
  }
  return { sources: [...sources.values()], unreadable };
}
