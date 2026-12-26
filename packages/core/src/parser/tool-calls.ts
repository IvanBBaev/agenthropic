/**
 * Tool calls, read from the transcripts' `tool_use` and `tool_result` blocks
 * (2026-12-23): which tools each agent called, and how each call ended.
 *
 * A call is a `tool_use` block inside a `type: 'assistant'` record's
 * `message.content`; its outcome is the `tool_result` block, inside a later
 * `type: 'user'` record, whose `tool_use_id` names it. Claude Code also puts a
 * record-level `toolUseResult` beside that block: an object for most built-in
 * tools, but a plain string or an array for others.
 *
 * WHAT IS READ, and nothing else: the block's `id` (the call's identity and
 * the dedupe key), its `name`, the enclosing record's `timestamp`; on the
 * result side the block's `tool_use_id` and `is_error`, the `timestamp` of the
 * record that holds it, and - from an OBJECT
 * `toolUseResult` only - the `interrupted` flag and the `timedOutAfterMs`
 * number. The call's input, the result's content and every other field of
 * `toolUseResult` (output, file paths, commands, error text) are never read.
 * The name is handed on VERBATIM; whether it may be stored is the storage
 * rule's job (apps/server `ingest/tool-name.ts`).
 *
 * MEASURED on the author's corpus (2026-12-23, keys, flags, numbers and
 * counts only): see `docs/site/architecture/data-model.md`, "tool_calls", for
 * the figures this module was shaped against.
 *
 * A MISSING FLAG IS NOT FALSE. `isError` is the block's own boolean or null;
 * `interrupted` is null unless an object `toolUseResult` carried a boolean;
 * `timedOutAfterMs` is null unless it carried a non-negative integer. When a
 * `user` record holds SEVERAL `tool_result` blocks, its single `toolUseResult`
 * cannot be told apart between them, so none of them takes its flags. A call
 * whose result was never written (the session is still running, or it ended
 * mid-call) has `resultRecorded: false` and every outcome field null: no
 * result recorded, which is not a failure.
 *
 * ATTRIBUTION is the usage ledger's: the transcript the `tool_use` block sits
 * in owns the call. A main-transcript call is `agentId: null` (the main agent,
 * whose id is the session id); a call in `agent-<hex>.jsonl` belongs to that
 * agent. The record's own `agentId` / `isSidechain` fields are not consulted
 * (parser-spec 5.1). The RESULT is looked up by id on the owning transcript
 * first and on any other transcript of the session after, so a result written
 * where the call was not is still matched - and matched to one call only.
 *
 * DUPLICATES (parser-spec 5.2, 5.3). Claude Code writes one JSONL line per
 * content block, and a line can repeat, so the same `tool_use` id can appear
 * several times in one transcript: it is one call. Across transcripts:
 *  - a `fork-context-ref` fork repeats its parent's spawning assistant message
 *    as a parent-less record; a call on that record whose id also sits on
 *    another transcript is the parent's and is skipped there;
 *  - an inline fork - sidecar `isFork: true` - opens with a verbatim copy of its
 *    RESOLVED parent's records; a call whose id also sits on that parent's
 *    transcript is the parent's and is skipped there;
 *  - any other repeated id is the same call seen twice (the id is the call's
 *    identity); the first transcript read keeps it, the main one first.
 * Copies ACROSS sessions (a resume or fork replays history into a new session
 * file) are the writer's to settle, by the usage ledger's ownership rule.
 *
 * UNREADABLE BLOCKS: a `tool_use` block with no usable `id` (absent, not a
 * string, longer than {@link MAX_TOOL_USE_ID_LENGTH} or outside printable
 * ASCII) cannot be deduplicated or matched to its result, so it is left out
 * and counted in `unreadable`, never stored under a guessed key.
 *
 * Pure: no I/O, never throws.
 */
import { canonicalizeTimestamp } from '../time';

/** One tool call, as recorded. */
export interface ParsedToolCall {
  /** The `tool_use` block's own `id`: the call's identity and the dedupe key. */
  readonly toolUseId: string;
  /** Null for the main transcript (the main agent), else the subagent's hex - like usage. */
  readonly agentId: string | null;
  /** The block's `name`, verbatim; null when it is not a string anything could show. */
  readonly name: string | null;
  /** The enclosing record's `timestamp`, canonicalized; null when it is not a readable instant. */
  readonly calledAt: string | null;
  /** Whether any transcript of the session holds a `tool_result` block answering this call. */
  readonly resultRecorded: boolean;
  /**
   * The `timestamp` of the record that holds the result, canonicalized; null
   * with no result, or when it is not a readable instant. For a call that only
   * STARTS something in the background this is the acknowledgement, not the end
   * of the work.
   */
  readonly resultAt: string | null;
  /** The result block's `is_error`; null with no result, or when it carried no boolean. */
  readonly isError: boolean | null;
  /**
   * Whether the result's record carried an OBJECT `toolUseResult` this call
   * can be sure is its own - the only place `interrupted` and
   * `timedOutAfterMs` are read from. False with no result.
   */
  readonly detailRecorded: boolean;
  /** An object `toolUseResult`'s `interrupted`; null when that was not recorded. */
  readonly interrupted: boolean | null;
  /** An object `toolUseResult`'s `timedOutAfterMs`; null when that was not recorded. */
  readonly timedOutAfterMs: number | null;
}

/** What the parser read of a session's tool calls. */
export interface ParsedToolCalls {
  /** One entry per distinct call, in transcript order (main first). */
  readonly calls: ParsedToolCall[];
  /** `tool_use` blocks left out because they carried no usable `id`. */
  readonly unreadable: number;
}

/** The slice of a transcript this reader needs - the parser's own `Transcript`. */
export interface ToolCallTranscript {
  /** `sessionId` for the main transcript, the hex for an agent transcript. */
  readonly owner: string;
  readonly isMain: boolean;
  readonly records: readonly unknown[];
}

type JsonRecord = Record<string, unknown>;

/** The outcome fields of one call: those of its `tool_result` block, or none. */
type Outcome = Pick<
  ParsedToolCall,
  'resultRecorded' | 'resultAt' | 'isError' | 'detailRecorded' | 'interrupted' | 'timedOutAfterMs'
>;

/** The outcome of a call no transcript of the session answers. */
const NO_RESULT: Outcome = {
  resultRecorded: false,
  resultAt: null,
  isError: null,
  detailRecorded: false,
  interrupted: null,
  timedOutAfterMs: null,
};

/**
 * The longest call id accepted. Real ids are `toolu_` and 24 more characters;
 * the bound keeps a corrupt or hostile line from turning a primary key into a
 * payload channel.
 */
export const MAX_TOOL_USE_ID_LENGTH = 128;

/** Printable ASCII, no space, at most {@link MAX_TOOL_USE_ID_LENGTH} characters. */
const CALL_ID = /^[\x21-\x7e]{1,128}$/;

function asRecord(value: unknown): JsonRecord | undefined {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
    ? (value as JsonRecord)
    : undefined;
}

/** The content blocks of `type` inside a record of `recordType`, or an empty list. */
function blocksOf(record: JsonRecord, recordType: string, blockType: string): JsonRecord[] {
  if (record['type'] !== recordType) return [];
  const content = asRecord(record['message'])?.['content'];
  if (!Array.isArray(content)) return [];
  const blocks: JsonRecord[] = [];
  for (const raw of content) {
    const block = asRecord(raw);
    if (block?.['type'] === blockType) blocks.push(block);
  }
  return blocks;
}

/** A call id; null otherwise. */
function idOf(value: unknown): string | null {
  return typeof value === 'string' && CALL_ID.test(value) ? value : null;
}

/** A string a reader could see, verbatim; null otherwise. */
function visibleWord(value: unknown): string | null {
  return typeof value === 'string' && value.trim() !== '' ? value : null;
}

/** The canonical instant of `value`, or null when it is not one. */
function instant(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  try {
    return canonicalizeTimestamp(value, 'tool_use timestamp');
  } catch {
    return null;
  }
}

function bool(value: unknown): boolean | null {
  return typeof value === 'boolean' ? value : null;
}

/** A non-negative safe integer; null otherwise (a fraction is not rounded). */
function count(value: unknown): number | null {
  return Number.isSafeInteger(value) && (value as number) >= 0 ? (value as number) : null;
}

/** Every record of a transcript that is a JSON object. */
function objectRecords(transcript: ToolCallTranscript): JsonRecord[] {
  const records: JsonRecord[] = [];
  for (const raw of transcript.records) {
    const record = asRecord(raw);
    if (record !== undefined) records.push(record);
  }
  return records;
}

/** Every transcript (by owner) carrying a `tool_use` block with each id. */
function callOwners(transcripts: readonly ToolCallTranscript[]): Map<string, Set<string>> {
  const owners = new Map<string, Set<string>>();
  for (const transcript of transcripts) {
    for (const record of objectRecords(transcript)) {
      for (const block of blocksOf(record, 'assistant', 'tool_use')) {
        const id = idOf(block['id']);
        if (id === null) continue;
        const set = owners.get(id) ?? new Set<string>();
        set.add(transcript.owner);
        owners.set(id, set);
      }
    }
  }
  return owners;
}

/**
 * The first `tool_result` per answered id on one transcript. The record-level
 * `toolUseResult` is read only when it is an object and the record answers
 * exactly one call - otherwise it belongs to no block for sure.
 */
function resultsOf(transcript: ToolCallTranscript): Map<string, Outcome> {
  const results = new Map<string, Outcome>();
  for (const record of objectRecords(transcript)) {
    const blocks = blocksOf(record, 'user', 'tool_result');
    const detail = blocks.length === 1 ? asRecord(record['toolUseResult']) : undefined;
    for (const block of blocks) {
      const id = idOf(block['tool_use_id']);
      if (id === null || results.has(id)) continue;
      results.set(id, {
        resultRecorded: true,
        resultAt: instant(record['timestamp']),
        isError: bool(block['is_error']),
        detailRecorded: detail !== undefined,
        interrupted: bool(detail?.['interrupted']),
        timedOutAfterMs: count(detail?.['timedOutAfterMs']),
      });
    }
  }
  return results;
}

/**
 * Every tool call of a session, attributed, deduplicated and matched to its
 * outcome. `forkParents` maps an inline fork's hex to its resolved parent
 * agent id (the parser's own map, see `parseSession`).
 */
export function extractToolCalls(
  transcripts: readonly ToolCallTranscript[],
  forkParents: ReadonlyMap<string, string> = new Map(),
): ParsedToolCalls {
  const owners = callOwners(transcripts);
  const resultsByOwner = new Map<string, Map<string, Outcome>>();
  // The first result read anywhere, main transcript first: the fallback for a
  // call whose own transcript holds no answer.
  const anyResult = new Map<string, Outcome>();
  for (const transcript of transcripts) {
    const results = resultsOf(transcript);
    resultsByOwner.set(transcript.owner, results);
    for (const [id, outcome] of results) if (!anyResult.has(id)) anyResult.set(id, outcome);
  }

  const seen = new Set<string>();
  const calls: ParsedToolCall[] = [];
  let unreadable = 0;
  for (const transcript of transcripts) {
    const records = objectRecords(transcript);
    const contextRefFork = records[0]?.['type'] === 'fork-context-ref';
    const forkParent = forkParents.get(transcript.owner);
    const ownResults = resultsByOwner.get(transcript.owner)!;
    for (const record of records) {
      for (const block of blocksOf(record, 'assistant', 'tool_use')) {
        const toolUseId = idOf(block['id']);
        if (toolUseId === null) {
          unreadable += 1;
          continue;
        }
        if (seen.has(toolUseId)) continue;
        // This transcript is always among the carriers, so a second one means
        // the call also lives on another agent's transcript.
        const carriers = owners.get(toolUseId)!;
        if (contextRefFork && record['parentUuid'] === null && carriers.size > 1) continue;
        if (forkParent !== undefined && carriers.has(forkParent)) continue;
        seen.add(toolUseId);
        calls.push({
          toolUseId,
          agentId: transcript.isMain ? null : transcript.owner,
          name: visibleWord(block['name']),
          calledAt: instant(record['timestamp']),
          ...(ownResults.get(toolUseId) ?? anyResult.get(toolUseId) ?? NO_RESULT),
        });
      }
    }
  }
  return { calls, unreadable };
}
