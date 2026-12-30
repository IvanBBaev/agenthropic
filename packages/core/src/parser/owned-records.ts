/**
 * The transcript records one session owns, for the readers that store one row
 * per record (2026-12-30): messages received, MCP server problems and tool
 * denials.
 *
 * ATTRIBUTION is the usage ledger's: the transcript the record sits in owns it
 * (parser-spec 5.1), `agentId: null` for the main transcript, the hex for a
 * subagent's. The record's own `agentId` / `isSidechain` are not consulted.
 *
 * FORK COPIES (parser-spec 5.3): an inline fork opens with a verbatim copy of
 * its parent's records, `uuid`s included. A record on such a fork whose `uuid`
 * also sits on the fork's RESOLVED parent transcript is the parent's and is
 * skipped there. Any other repeated `uuid` is the same record seen twice; the
 * first transcript read keeps it, the main one first. Copies ACROSS sessions
 * are the writer's to settle.
 *
 * UNREADABLE RECORDS: one whose `uuid` is missing or not uuid-shaped cannot be
 * deduplicated, and one with no readable `timestamp` cannot be placed in time.
 * Both are left out and counted.
 *
 * Pure: no I/O, never throws.
 */
import { canonicalizeTimestamp } from '../time';
import { recordUuid } from './record-uuid';

/** One transcript as the readers see it: who owns it and its records in file order. */
export interface OwnedTranscript {
  readonly owner: string;
  readonly isMain: boolean;
  readonly records: readonly unknown[];
}

/** What a reader picked from one record, with the record's identity. */
export interface OwnedRecord<Picked> {
  readonly uuid: string;
  /** Null for the main transcript (the main agent), else the subagent's hex. */
  readonly agentId: string | null;
  /** The record's `timestamp`, canonicalized. */
  readonly recordedAt: string;
  readonly picked: Picked;
}

export type JsonRecord = Record<string, unknown>;

export function asRecord(value: unknown): JsonRecord | undefined {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
    ? (value as JsonRecord)
    : undefined;
}

/** `value` as a canonical instant; null when it is not a readable one. */
export function instantOf(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  try {
    return canonicalizeTimestamp(value, 'record timestamp');
  } catch {
    return null;
  }
}

/**
 * Every record of a session from which `pick` takes something, attributed and
 * deduplicated. `forkParents` maps an inline fork's hex to its resolved parent
 * agent id (the parser's own map, see `parseSession`).
 */
export function ownedRecords<Picked>(
  transcripts: readonly OwnedTranscript[],
  forkParents: ReadonlyMap<string, string>,
  pick: (record: JsonRecord) => Picked | undefined,
): { readonly owned: readonly OwnedRecord<Picked>[]; readonly unreadable: number } {
  const parents = new Set(forkParents.values());
  const uuidsByParent = new Map<string, Set<unknown>>();
  for (const { owner, records } of transcripts) {
    if (!parents.has(owner)) continue;
    uuidsByParent.set(owner, new Set(records.map((raw) => asRecord(raw)?.['uuid'])));
  }
  const seen = new Set<string>();
  const owned: OwnedRecord<Picked>[] = [];
  let unreadable = 0;
  for (const { owner, isMain, records } of transcripts) {
    const parentUuids = uuidsByParent.get(forkParents.get(owner) ?? '');
    for (const raw of records) {
      const record = asRecord(raw);
      const picked = record === undefined ? undefined : pick(record);
      if (record === undefined || picked === undefined) continue;
      const uuid = recordUuid(record['uuid']);
      const recordedAt = instantOf(record['timestamp']);
      if (uuid === null || recordedAt === null) {
        unreadable += 1;
        continue;
      }
      if (seen.has(uuid) || parentUuids?.has(uuid) === true) continue;
      seen.add(uuid);
      owned.push({ uuid, agentId: isMain ? null : owner, recordedAt, picked });
    }
  }
  return { owned, unreadable };
}
