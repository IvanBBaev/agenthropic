/**
 * API errors, read from Claude Code's own `api_error` records (2026-12-22).
 *
 * When a request to the model API fails, Claude Code appends a
 * `{ type: 'system', subtype: 'api_error', level: 'error', ... }` record to the
 * transcript before it retries: one record per FAILED ATTEMPT, not per request.
 * A request that fails three times and then succeeds leaves three records.
 *
 * Measured on the author's corpus (2026-12-22: every transcript under
 * `~/.claude/projects` that holds one - 117 main transcripts, 3,004 records):
 * every record carried `uuid`, `timestamp`, `sessionId`, `source`,
 * `retryAttempt`, `maxRetries`, `retryInMs` and an `error` object. No subagent
 * transcript held one, and every record said `isSidechain: false` with no
 * `agentId`. Inside `error`: an HTTP `status` on 29 records (three distinct
 * codes), a `connection` object with a `code` word on 2,961 (six distinct
 * words), and an `isNetworkDown` flag on all of them. Two `source` words were
 * seen. The record also carries message text (`error.message`,
 * `error.formatted`, `error.connection.message`); none of it is read here.
 *
 * WHAT IS READ, and nothing else: the record's `uuid` (its identity, the dedupe
 * key), its `timestamp`, and the short enumerated fields - the HTTP status, the
 * connection error code, the network-down flag, the retry source word and the
 * three retry counters. A field that is missing or not of the expected shape is
 * null, never guessed: a status that is not an integer HTTP code, a counter
 * that is not a non-negative integer, a word that is blank. The two words are
 * handed on VERBATIM; masking and bounding them is the storage rule's job
 * (apps/server `ingest/label.ts`), as for every other label.
 *
 * ATTRIBUTION is the usage ledger's: the transcript the record sits in owns it.
 * A main-transcript record is `agentId: null` (the main agent, whose id is the
 * session id, exactly as `DedupedUsage.agentId` is null for main usage); a
 * record in `agent-<hex>.jsonl` belongs to that agent. The record's own
 * `agentId`/`isSidechain` fields are not consulted - attribution is a field
 * read of the file the line is in (parser-spec 5.1), not of the line.
 *
 * FORK COPIES (parser-spec 5.3, amended 2026-11-14): an inline fork opens with
 * a verbatim copy of its parent's records, `uuid`s included. A record on such a
 * fork whose `uuid` also sits on the fork's RESOLVED parent transcript is the
 * parent's error and is skipped there, as the usage rows of that copy are. Any
 * other repeated `uuid` is the same record seen twice (the uuid is the
 * record's identity); the first transcript read keeps it, the main one first.
 *
 * UNREADABLE RECORDS: a record with no usable `uuid` cannot be deduplicated
 * across passes, and one with no readable `timestamp` cannot be placed on a
 * timeline. Both are left out and counted in `unreadable`, never stored with a
 * guessed key or instant. The corpus above held none.
 *
 * Pure: no I/O, never throws.
 */
import { canonicalizeTimestamp } from '../time';

/** The `subtype` Claude Code writes a failed API attempt under (record `type: 'system'`). */
export const API_ERROR_SUBTYPE = 'api_error';

/** One failed API attempt, as recorded. */
export interface ParsedApiError {
  /** The record's own `uuid`: its identity and the dedupe key. */
  readonly uuid: string;
  /** Null for the main transcript (the main agent), else the subagent's hex - like usage. */
  readonly agentId: string | null;
  /** The record's `timestamp`, canonicalized to `YYYY-MM-DDTHH:mm:ss.sssZ`. */
  readonly occurredAt: string;
  /** `error.status`: the HTTP status code, when the API answered with one. */
  readonly status: number | null;
  /** `error.connection.code`, verbatim (e.g. a socket error code); null when absent or blank. */
  readonly connectionCode: string | null;
  /** `error.isNetworkDown`. */
  readonly networkDown: boolean | null;
  /** The record's `source` word, verbatim; null when absent or blank. */
  readonly source: string | null;
  /** `retryAttempt`: which retry this failure preceded. */
  readonly retryAttempt: number | null;
  /** `maxRetries`: the retry budget the CLI was working against. */
  readonly maxRetries: number | null;
  /** `retryInMs`: how long the CLI waited before the next attempt. */
  readonly retryInMs: number | null;
}

/** What the parser read of a session's `api_error` records. */
export interface ParsedApiErrors {
  /** One entry per distinct record, in transcript order (main first). */
  readonly errors: ParsedApiError[];
  /** `api_error` records left out: no usable `uuid`, or no readable `timestamp`. */
  readonly unreadable: number;
}

/** The slice of a transcript this reader needs - the parser's own `Transcript`. */
export interface ApiErrorTranscript {
  /** `sessionId` for the main transcript, the hex for an agent transcript. */
  readonly owner: string;
  readonly isMain: boolean;
  readonly records: readonly unknown[];
}

type JsonRecord = Record<string, unknown>;

function asRecord(value: unknown): JsonRecord | undefined {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
    ? (value as JsonRecord)
    : undefined;
}

function isApiErrorRecord(record: JsonRecord | undefined): record is JsonRecord {
  return record?.['type'] === 'system' && record['subtype'] === API_ERROR_SUBTYPE;
}

/** A string a reader could see, verbatim; null otherwise. */
function visibleWord(value: unknown): string | null {
  return typeof value === 'string' && value.trim() !== '' ? value : null;
}

/** A non-negative safe integer; null otherwise (a fraction is not rounded). */
function count(value: unknown): number | null {
  return Number.isSafeInteger(value) && (value as number) >= 0 ? (value as number) : null;
}

/** An integer in the HTTP status range; null otherwise. */
function httpStatus(value: unknown): number | null {
  return Number.isInteger(value) && (value as number) >= 100 && (value as number) <= 599
    ? (value as number)
    : null;
}

/** The canonical instant of `value`, or null when it is not one. */
function instant(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  try {
    return canonicalizeTimestamp(value, 'api_error timestamp');
  } catch {
    return null;
  }
}

/** The `uuid`s of every `api_error` record on each transcript, by owner. */
function uuidsByOwner(transcripts: readonly ApiErrorTranscript[]): Map<string, Set<string>> {
  const byOwner = new Map<string, Set<string>>();
  for (const transcript of transcripts) {
    const uuids = new Set<string>();
    for (const raw of transcript.records) {
      const record = asRecord(raw);
      const uuid = isApiErrorRecord(record) ? visibleWord(record['uuid']) : null;
      if (uuid !== null) uuids.add(uuid);
    }
    byOwner.set(transcript.owner, uuids);
  }
  return byOwner;
}

/**
 * Every `api_error` record of a session, attributed, deduplicated and reduced
 * to its enumerated fields. `forkParents` maps an inline fork's hex to its
 * resolved parent agent id (the parser's own map, see `parseSession`).
 */
export function extractApiErrors(
  transcripts: readonly ApiErrorTranscript[],
  forkParents: ReadonlyMap<string, string> = new Map(),
): ParsedApiErrors {
  const owners = uuidsByOwner(transcripts);
  const seen = new Set<string>();
  const errors: ParsedApiError[] = [];
  let unreadable = 0;
  for (const transcript of transcripts) {
    const forkParent = forkParents.get(transcript.owner);
    const parentUuids = forkParent === undefined ? undefined : owners.get(forkParent);
    for (const raw of transcript.records) {
      const record = asRecord(raw);
      if (!isApiErrorRecord(record)) continue;
      const uuid = visibleWord(record['uuid']);
      const occurredAt = instant(record['timestamp']);
      if (uuid === null || occurredAt === null) {
        unreadable += 1;
        continue;
      }
      if (seen.has(uuid) || parentUuids?.has(uuid) === true) continue;
      seen.add(uuid);
      const error = asRecord(record['error']);
      const networkDown = error?.['isNetworkDown'];
      errors.push({
        uuid,
        agentId: transcript.isMain ? null : transcript.owner,
        occurredAt,
        status: httpStatus(error?.['status']),
        connectionCode: visibleWord(asRecord(error?.['connection'])?.['code']),
        networkDown: typeof networkDown === 'boolean' ? networkDown : null,
        source: visibleWord(record['source']),
        retryAttempt: count(record['retryAttempt']),
        maxRetries: count(record['maxRetries']),
        retryInMs: count(record['retryInMs']),
      });
    }
  }
  return { errors, unreadable };
}
