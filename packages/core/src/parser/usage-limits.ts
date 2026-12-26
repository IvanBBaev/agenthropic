/**
 * Usage limits, read from the two places Claude Code writes them into a
 * transcript (2026-12-26): the requests the API refused because a limit was
 * reached, and the snapshots a `/usage` command leaves behind.
 *
 * MEASURED on the author's corpus (2026-12-26, 5,366 JSONL files, keys, enumerated
 * words, numbers and counts only):
 *
 * - LIMIT REFUSALS: 353 records with a `quotaLimits` object, in 225 files, 184
 *   on main and 169 on subagent transcripts. All are `type: 'assistant'`
 *   placeholders for a request answered with HTTP 429, with zero tokens. Every
 *   one said `status: 'rejected'`, `overageStatus: 'rejected'`,
 *   `overageDisabledReason: 'org_level_disabled'` and `isUsingOverage: false`.
 *   `rateLimitType` was `five_hour` on 192, `seven_day` on 109 and
 *   `seven_day_overage_included` on 52. `resetsAt` was a whole number of epoch
 *   SECONDS later than the record on all of them.
 * - `/usage` SNAPSHOTS: 16 `system` / `local_command` records with a
 *   `usageReport` object, in main transcripts only. Each lists the same two
 *   limits under `rate_limits.limits`: `weekly_all`, and `weekly_scoped`, which
 *   names the model it is scoped to. `percent` was a whole number from 0 to 100
 *   and `resets_at` an ISO instant with an offset on all 32 entries.
 *
 * WHAT IS READ, and nothing else: the record's `uuid` (its identity, the dedupe
 * key) and `timestamp`; of a refusal the window, the reset time and the three
 * overage fields; of a snapshot entry the group, kind, percent, reset time and
 * scoped model, without which a `weekly_scoped` figure does not say what it
 * measures. The message text of either record is never read. A field that is
 * missing or not of the expected shape is null, never guessed. Words are handed
 * on VERBATIM; masking and bounding them is the storage rule's job (apps/server
 * `ingest/label.ts`).
 *
 * ONE RECORD PER REFUSED REQUEST, not per limit reached: agents running in
 * parallel each record the refusal of the same window. Grouping them by window
 * and reset time is the reader's decision.
 *
 * ATTRIBUTION is the usage ledger's: the transcript the record sits in owns it
 * (parser-spec 5.1), `agentId: null` for the main transcript, the hex for a
 * subagent's. The record's own `agentId` / `isSidechain` are not consulted.
 *
 * FORK COPIES (parser-spec 5.3): an inline fork opens with a verbatim copy of
 * its parent's records, `uuid`s included. A record on such a fork whose `uuid`
 * also sits on the fork's RESOLVED parent transcript is the parent's and is
 * skipped there. Any other repeated `uuid` is the same record seen twice; the
 * first transcript read keeps it, the main one first. The corpus held none.
 *
 * LEFT OUT, AND COUNTED: a record with no usable `uuid` or no readable
 * `timestamp`, a `quotaLimits` whose status is not `rejected` (it is not a
 * refusal), and a snapshot entry with no kind or no percent. The corpus held
 * none of these.
 *
 * Pure: no I/O, never throws.
 */
import { canonicalizeTimestamp } from '../time';
import { recordUuid } from './record-uuid';

/** One request the API refused because a usage limit was reached. */
export interface ParsedLimitRefusal {
  /** The record's own `uuid`: its identity and the dedupe key. */
  readonly uuid: string;
  /** Null for the main transcript (the main agent), else the subagent's hex - like usage. */
  readonly agentId: string | null;
  /** The record's `timestamp`, canonicalized to `YYYY-MM-DDTHH:mm:ss.sssZ`. */
  readonly occurredAt: string;
  /** `rateLimitType`, verbatim (e.g. `five_hour`): the window that was full. */
  readonly window: string | null;
  /** `resetsAt`, converted from epoch seconds to a canonical instant. */
  readonly resetsAt: string | null;
  /** `overageStatus`, verbatim: what the API said about paid usage past the limit. */
  readonly overageStatus: string | null;
  /** `overageDisabledReason`, verbatim (an enumerated word, not a message). */
  readonly overageDisabledReason: string | null;
  /** `isUsingOverage`; null when not recorded, which is not "no". */
  readonly usingOverage: boolean | null;
}

/** One limit as a `/usage` snapshot reported it. */
export interface ParsedUsageLimit {
  /** `group`, verbatim (e.g. `weekly`). */
  readonly group: string | null;
  /** `kind`, verbatim (e.g. `weekly_all`, `weekly_scoped`). */
  readonly kind: string;
  /** Share of the limit used, in percent. Not capped at 100. */
  readonly percent: number;
  /** `resets_at`, canonicalized. */
  readonly resetsAt: string | null;
  /** The display name of the model a scoped limit covers; null when it names none. */
  readonly scopeModel: string | null;
}

/** What one `/usage` command reported. */
export interface ParsedUsageSnapshot {
  /** The record's own `uuid`: its identity and the dedupe key. */
  readonly uuid: string;
  /** Null for the main transcript (the main agent), else the subagent's hex - like usage. */
  readonly agentId: string | null;
  /** The record's `timestamp`, canonicalized. */
  readonly recordedAt: string;
  /** The readable limits in recorded order; empty when the report listed none. */
  readonly limits: readonly ParsedUsageLimit[];
}

/** What the parser read of a session's usage limits. */
export interface ParsedUsageLimits {
  /** One entry per distinct refusal, in transcript order (main first). */
  readonly refusals: ParsedLimitRefusal[];
  /** One entry per distinct snapshot, in transcript order (main first). */
  readonly snapshots: ParsedUsageSnapshot[];
  /** Records of either sort left out: no usable `uuid`, or no readable `timestamp`. */
  readonly unreadable: number;
  /** `quotaLimits` records left out because their status is not `rejected`. */
  readonly notRefused: number;
  /** Snapshot entries left out: no kind, or no percent. */
  readonly unreadableLimits: number;
}

/** The slice of a transcript this reader needs - the parser's own `Transcript`. */
export interface UsageLimitTranscript {
  /** `sessionId` for the main transcript, the hex for an agent transcript. */
  readonly owner: string;
  readonly isMain: boolean;
  readonly records: readonly unknown[];
}

type JsonRecord = Record<string, unknown>;

/** A record this module reads, with the object that makes it one. */
type LimitRecord =
  | { readonly kind: 'quota'; readonly record: JsonRecord; readonly quota: JsonRecord }
  | { readonly kind: 'report'; readonly record: JsonRecord; readonly report: JsonRecord };

/** The `quotaLimits.status` of a refused request. */
const REFUSED_STATUS = 'rejected';

/** The last second of the year 9999: past it an instant no longer orders as text. */
const MAX_EPOCH_SECONDS = 253_402_300_799;

function asRecord(value: unknown): JsonRecord | undefined {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
    ? (value as JsonRecord)
    : undefined;
}

/** `raw` as a limit record; undefined for any other record. */
function limitRecordOf(raw: unknown): LimitRecord | undefined {
  const record = asRecord(raw);
  if (record?.['type'] === 'assistant') {
    const quota = asRecord(record['quotaLimits']);
    return quota === undefined ? undefined : { kind: 'quota', record, quota };
  }
  if (record?.['type'] === 'system') {
    const report = asRecord(record['usageReport']);
    return report === undefined ? undefined : { kind: 'report', record, report };
  }
  return undefined;
}

/** A string a reader could see, verbatim; null otherwise. */
function visibleWord(value: unknown): string | null {
  return typeof value === 'string' && value.trim() !== '' ? value : null;
}

/** The canonical instant of an ISO timestamp, or null when it is not one. */
function instant(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  try {
    return canonicalizeTimestamp(value, 'usage limit timestamp');
  } catch {
    return null;
  }
}

/**
 * The canonical instant of a whole number of epoch seconds; null otherwise. A
 * value in milliseconds falls outside the range and is not reinterpreted.
 */
function epochSecondsInstant(value: unknown): string | null {
  return Number.isInteger(value) && (value as number) > 0 && (value as number) <= MAX_EPOCH_SECONDS
    ? new Date((value as number) * 1000).toISOString()
    : null;
}

/** One entry of `rate_limits.limits`; null when it has no kind or no percent. */
function usageLimitOf(raw: unknown): ParsedUsageLimit | null {
  const entry = asRecord(raw);
  const kind = visibleWord(entry?.['kind']);
  const percent = entry?.['percent'];
  if (kind === null || typeof percent !== 'number' || !(percent >= 0 && percent < Infinity)) {
    return null;
  }
  return {
    group: visibleWord(entry?.['group']),
    kind,
    percent,
    resetsAt: instant(entry?.['resets_at']),
    scopeModel: visibleWord(asRecord(asRecord(entry?.['scope'])?.['model'])?.['display_name']),
  };
}

/** The `uuid`s of every limit record on each transcript, by owner. */
function uuidsByOwner(transcripts: readonly UsageLimitTranscript[]): Map<string, Set<unknown>> {
  return new Map(
    transcripts.map((transcript) => [
      transcript.owner,
      new Set(transcript.records.map((raw) => limitRecordOf(raw)?.record['uuid'])),
    ]),
  );
}

/**
 * Every limit refusal and `/usage` snapshot of a session, attributed,
 * deduplicated and reduced to its enumerated fields. `forkParents` maps an
 * inline fork's hex to its resolved parent agent id (the parser's own map, see
 * `parseSession`).
 */
export function extractUsageLimits(
  transcripts: readonly UsageLimitTranscript[],
  forkParents: ReadonlyMap<string, string> = new Map(),
): ParsedUsageLimits {
  const owners = uuidsByOwner(transcripts);
  const seen = new Set<string>();
  const refusals: ParsedLimitRefusal[] = [];
  const snapshots: ParsedUsageSnapshot[] = [];
  let unreadable = 0;
  let notRefused = 0;
  let unreadableLimits = 0;
  for (const transcript of transcripts) {
    const forkParent = forkParents.get(transcript.owner);
    const parentUuids = forkParent === undefined ? undefined : owners.get(forkParent);
    const agentId = transcript.isMain ? null : transcript.owner;
    for (const raw of transcript.records) {
      const found = limitRecordOf(raw);
      if (found === undefined) continue;
      const uuid = recordUuid(found.record['uuid']);
      const at = instant(found.record['timestamp']);
      if (uuid === null || at === null) {
        unreadable += 1;
        continue;
      }
      if (seen.has(uuid) || parentUuids?.has(uuid) === true) continue;
      seen.add(uuid);
      if (found.kind === 'report') {
        const listed = asRecord(found.report['rate_limits'])?.['limits'];
        const entries = Array.isArray(listed) ? listed.map(usageLimitOf) : [];
        const limits = entries.filter((entry) => entry !== null);
        unreadableLimits += entries.length - limits.length;
        snapshots.push({ uuid, agentId, recordedAt: at, limits });
        continue;
      }
      const { quota } = found;
      if (quota['status'] !== REFUSED_STATUS) {
        notRefused += 1;
        continue;
      }
      const usingOverage = quota['isUsingOverage'];
      refusals.push({
        uuid,
        agentId,
        occurredAt: at,
        window: visibleWord(quota['rateLimitType']),
        resetsAt: epochSecondsInstant(quota['resetsAt']),
        overageStatus: visibleWord(quota['overageStatus']),
        overageDisabledReason: visibleWord(quota['overageDisabledReason']),
        usingOverage: typeof usingOverage === 'boolean' ? usingOverage : null,
      });
    }
  }
  return { refusals, snapshots, unreadable, notRefused, unreadableLimits };
}
