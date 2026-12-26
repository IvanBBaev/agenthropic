/**
 * Compaction-boundary extraction — parser-spec gate #8 (compaction resets are
 * JSONL-native: `type:'system'` / `subtype:'compact_boundary'` records carrying
 * `compactMetadata`, never a `PreCompact` hook — 30 boundaries corpus-wide, all
 * `trigger=auto`; the spike measured compaction in 63/117 sessions).
 *
 * PARSER GAP (deliberately filled here, not in `parse-session`): the
 * {@link parseSession} reconstruction does not surface `compact_boundary`
 * records — `ParsedSession` carries agents/edges/usage/outcomes only. This
 * module is a
 * NEW pure extractor over the same raw {@link SessionSubstrate} so the WP-C4
 * cost engine can segment usage at context resets without restructuring the
 * verified join model. Pure data-in/data-out; no I/O.
 *
 * Loud vs tolerant (same policy as `parse-session`):
 * - THROW {@link SubstrateError} on a non-JSON line or on a `compact_boundary`
 *   record without a string `timestamp` — a boundary that cannot be placed in
 *   time would silently corrupt cost segmentation.
 * - TOLERATE a missing/malformed `compactMetadata` (`trigger`/`preTokens`
 *   become `null`) and ignore every record that is not a compact boundary.
 *
 * THE COMPACTION LOG (2026-12-26) is a second reader of the same records,
 * {@link extractCompactions}: it runs over the parser's own transcripts, keeps
 * the record's identity, and adds the tokens after and the duration. The
 * extractor above serves the cost segmentation and is unchanged.
 *
 * MEASURED on the author's corpus (2026-12-26, 5,326 `.jsonl` files, keys,
 * numbers and counts only): 11,025 boundary records in 3,176 files, 5,116 on
 * main transcripts and 5,909 on subagent ones. Every one had a string `uuid`
 * and `timestamp` and, in `compactMetadata`:
 *
 *   field        records  over the 11,023 distinct records
 *   trigger       11,025  `auto` on all; `manual` was never seen
 *   preTokens     11,025  92,012 to 391,560, median 117,034
 *   postTokens    11,025  3,918 to 84,736, median 17,190, never above preTokens
 *   durationMs    11,025  8 to 3,675,537, median 62,041
 *
 * All the numbers were non-negative integers. Two records repeated a `uuid`,
 * each within its own file with the same values; none repeated across files.
 *
 * NOT READ: `cumulativeDroppedTokens` (on every record) is a different figure
 * from what one compaction dropped: it equals `preTokens - postTokens` on 3,127
 * distinct records and exceeds it on the other 7,896. A reader that wants the dropped
 * tokens subtracts. The lists and message references also held in
 * `compactMetadata`, the record's `content` and the summary that follows it
 * never leave this module.
 */
import { canonicalizeTimestamp } from '../time';
import { classifyRelativePath, SubstrateError } from './parse-session';
import type { SessionSubstrate } from './substrate';

/** One `compact_boundary` context reset, attributed to its owning transcript. */
export interface CompactionBoundary {
  /** Owning transcript: `null` for the main transcript, the `agent-<hex>` hex for a subagent. */
  agentId: string | null;
  /** ISO-8601 timestamp of the boundary record (segmentation anchor). */
  timestamp: string;
  /** `compactMetadata.trigger` (`'auto'` on the whole real corpus), or `null` when absent. */
  trigger: string | null;
  /**
   * `compactMetadata.preTokens` — the context-token baseline at the moment of
   * compaction (what WP-S6 calls "the PreCompact baseline"), or `null` when absent.
   */
  preTokens: number | null;
}

const AGENT_FILE_PREFIX = 'agent-';
const JSONL_SUFFIX = '.jsonl';

/** Derives the owning agent id of a transcript file: `null` for main, the hex for an agent file. */
function transcriptOwner(relativePath: string): { owner: string | null } | undefined {
  const kind = classifyRelativePath(relativePath);
  if (kind === 'main') {
    return { owner: null };
  }
  if (kind === 'agent') {
    const basename = relativePath.slice(relativePath.lastIndexOf('/') + 1);
    return { owner: basename.slice(AGENT_FILE_PREFIX.length, -JSONL_SUFFIX.length) };
  }
  return undefined; // meta / journal / other: not a transcript, cannot carry a boundary.
}

function isJsonRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/**
 * Extracts every `compact_boundary` record from the substrate's transcript
 * files (main + `agent-<hex>` — sidecars/journals are skipped), in file order
 * then line order. Consumers needing temporal order per transcript sort by
 * timestamp (see `computeCompactionAwareCost`).
 *
 * A non-JSON line is skipped, as in `parseSession` (DAT-7, R13) - it is
 * counted on the session's format census there, not here.
 *
 * @throws {SubstrateError} on a `compact_boundary` record whose `timestamp` is
 *   missing or not a string.
 */
export function extractCompactionBoundaries(substrate: SessionSubstrate): CompactionBoundary[] {
  const boundaries: CompactionBoundary[] = [];

  for (const file of substrate.files) {
    const transcript = transcriptOwner(file.relativePath);
    if (transcript === undefined) {
      continue;
    }

    file.lines.forEach((line, index) => {
      if (line.trim() === '') {
        return; // Tolerate blank lines (e.g. a trailing newline from the disk adapter).
      }
      let parsed: unknown;
      try {
        parsed = JSON.parse(line);
      } catch {
        return; // Skipped and counted by parseSession's format census.
      }
      if (!isJsonRecord(parsed)) {
        return; // Tolerate non-object lines — no rule for them, same as parseSession.
      }
      if (parsed['type'] !== 'system' || parsed['subtype'] !== 'compact_boundary') {
        return;
      }

      const timestamp = parsed['timestamp'];
      if (typeof timestamp !== 'string') {
        throw new SubstrateError(
          `${file.relativePath}:${index + 1}: compact_boundary record has no string timestamp — the boundary cannot be placed in time`,
        );
      }

      const metadata = isJsonRecord(parsed['compactMetadata'])
        ? parsed['compactMetadata']
        : undefined;
      const trigger = metadata?.['trigger'];
      const preTokens = metadata?.['preTokens'];

      boundaries.push({
        agentId: transcript.owner,
        timestamp,
        trigger: typeof trigger === 'string' ? trigger : null,
        preTokens: typeof preTokens === 'number' && Number.isFinite(preTokens) ? preTokens : null,
      });
    });
  }

  return boundaries;
}

/** One compaction of one transcript's context, as recorded. */
export interface ParsedCompaction {
  /** The record's own `uuid`: its identity and the dedupe key. */
  readonly uuid: string;
  /** Null for the main transcript (the main agent), else the subagent's hex - like usage. */
  readonly agentId: string | null;
  /** The record's `timestamp`, canonicalized: when the boundary was RECORDED. */
  readonly recordedAt: string;
  /** `compactMetadata.trigger`, verbatim (e.g. `auto`); null when it is not one short word. */
  readonly trigger: string | null;
  /** `compactMetadata.preTokens`: the context size before; null when not recorded. */
  readonly tokensBefore: number | null;
  /** `compactMetadata.postTokens`: the context size after; null when not recorded. */
  readonly tokensAfter: number | null;
  /** `compactMetadata.durationMs`; null when not recorded, which is not zero. */
  readonly durationMs: number | null;
}

/** What the parser read of a session's compactions. */
export interface ParsedCompactions {
  /** One entry per distinct compaction, in transcript order (main first). */
  readonly compactions: ParsedCompaction[];
  /** Boundary records left out: no usable `uuid`, or no readable `timestamp`. */
  readonly unreadable: number;
}

/** The slice of a transcript this reader needs - the parser's own `Transcript`. */
export interface CompactionTranscript {
  /** `sessionId` for the main transcript, the hex for an agent transcript. */
  readonly owner: string;
  readonly isMain: boolean;
  readonly records: readonly unknown[];
}

/** One short word: the trigger is an enumerated value, never free text. */
const TRIGGER_WORD = /^[A-Za-z][\w-]{0,31}$/;

/** The boundary records of one transcript, in line order. */
function boundaryRecords(transcript: CompactionTranscript): Record<string, unknown>[] {
  return transcript.records
    .filter(isJsonRecord)
    .filter((record) => record['type'] === 'system' && record['subtype'] === 'compact_boundary');
}

/** A string a reader could see, verbatim; null otherwise. */
function visibleWord(value: unknown): string | null {
  return typeof value === 'string' && value.trim() !== '' ? value : null;
}

/** A non-negative safe integer; null otherwise (a fraction is not rounded). */
function count(value: unknown): number | null {
  return Number.isSafeInteger(value) && (value as number) >= 0 ? (value as number) : null;
}

/** The canonical instant of `value`, or null when it is not one. */
function instant(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  try {
    return canonicalizeTimestamp(value, 'compact_boundary timestamp');
  } catch {
    return null;
  }
}

/**
 * Every compaction of a session, attributed to the transcript that holds it
 * (parser-spec 5.1) and deduplicated by record `uuid`. `forkParents` maps an
 * inline fork's hex to its resolved parent agent id (the parser's own map, see
 * `parseSession`): a fork opens with a verbatim copy of its parent's records
 * (parser-spec 5.3), so a `uuid` that also sits on that parent is the parent's
 * compaction. Of any other repeat the first transcript read keeps the record.
 * Copies ACROSS sessions are the writer's to settle.
 *
 * Unlike {@link extractCompactionBoundaries} it never throws: a record that
 * cannot be identified or placed in time is left out and counted.
 */
export function extractCompactions(
  transcripts: readonly CompactionTranscript[],
  forkParents: ReadonlyMap<string, string> = new Map(),
): ParsedCompactions {
  const parents = new Set(forkParents.values());
  const uuidsByParent = new Map<string, Set<unknown>>();
  for (const transcript of transcripts) {
    if (!parents.has(transcript.owner)) continue;
    const uuids = boundaryRecords(transcript).map((record) => record['uuid']);
    uuidsByParent.set(transcript.owner, new Set(uuids));
  }
  const seen = new Set<string>();
  const compactions: ParsedCompaction[] = [];
  let unreadable = 0;
  for (const transcript of transcripts) {
    const forkParent = forkParents.get(transcript.owner);
    const parentUuids = forkParent === undefined ? undefined : uuidsByParent.get(forkParent);
    for (const record of boundaryRecords(transcript)) {
      const uuid = visibleWord(record['uuid']);
      const recordedAt = instant(record['timestamp']);
      if (uuid === null || recordedAt === null) {
        unreadable += 1;
        continue;
      }
      if (seen.has(uuid) || parentUuids?.has(uuid) === true) continue;
      seen.add(uuid);
      const metadata = isJsonRecord(record['compactMetadata']) ? record['compactMetadata'] : {};
      const trigger = metadata['trigger'];
      compactions.push({
        uuid,
        agentId: transcript.isMain ? null : transcript.owner,
        recordedAt,
        trigger: typeof trigger === 'string' && TRIGGER_WORD.test(trigger) ? trigger : null,
        tokensBefore: count(metadata['preTokens']),
        tokensAfter: count(metadata['postTokens']),
        durationMs: count(metadata['durationMs']),
      });
    }
  }
  return { compactions, unreadable };
}
