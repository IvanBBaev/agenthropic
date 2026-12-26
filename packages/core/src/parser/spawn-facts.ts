/**
 * Spawn facts (2026-12-26): how an agent was asked for, read from the `Agent`
 * tool call, and where it was put, read from its `agent-<hex>.meta.json`
 * sidecar.
 *
 * MEASURED on the author's corpus (2026-12-26, 5,346 transcripts and 4,792
 * sidecars; keys, enumerated words, lengths and counts only). `Agent` calls in
 * `assistant` records, 3,756 distinct ids:
 *
 *   parameter            calls  values
 *   subagent_type        3,230  an agent type, or `fork`
 *   run_in_background    1,635  a boolean on 1,160, the STRING "true" on 475
 *   model                  837  four short aliases
 *   isolation              230  `worktree`
 *   effort                   0  a parameter of the tool, never given here
 *
 * (`api-request-blob` records repeat 437 of these blocks and are not read.)
 *
 * and sidecars:
 *
 *   requestShape         4,359  `background` or `foreground`
 *   worktreePath           219  absolute, at most 85 characters
 *   worktreeBranch         219  always beside a path, at most 32 characters
 *   worktreeCleanlyRemoved   8  `true`, never beside a path
 *
 * Of the 227 calls that asked for a worktree and have a sidecar, 219
 * name the worktree and the other 8 say it was cleanly removed. A call of type
 * `fork` and a sidecar with `isFork` always went together (94).
 *
 * WHAT IS READ, and nothing else. Of a call: the block's `id`, the record's
 * `timestamp`, and the inputs `run_in_background`, `model`, `effort`,
 * `isolation` and `subagent_type` (only as "is it a fork"). The prompt, the
 * description and every other input are never read. Of a sidecar:
 * `requestShape`, `worktreePath`, `worktreeBranch`, `worktreeCleanlyRemoved`.
 *
 * LEFT TO THE PARSER THAT HAS THEM: `parseSession` already reads `toolUseId`,
 * `agentType`, `spawnDepth`, `isFork` and `description` off the sidecar. The
 * call itself has no depth parameter, so `spawnDepth` there is the only record
 * of the depth. The sidecar's `model` is not read either: it was set on 638
 * calls that named no model, so it does not say what was asked for.
 *
 * `background` IS TWO FACTS: what the call asked for and the shape the sidecar
 * records. They can differ (30 calls asked for the background and are recorded
 * as `foreground`), so each is returned from its own source and neither
 * replaces the other.
 *
 * NOT STATED IS NOT FALSE. A parameter the call did not give is null, because
 * its default belongs to the Claude Code version that ran it. `fork` is the one
 * plain boolean: a call without `subagent_type: 'fork'` is not a fork.
 *
 * ATTRIBUTION AND DUPLICATES are those of `tool-calls.ts` (parser-spec 5.1-5.3):
 * the transcript the call sits in is the spawner, one id is one call, and the
 * copies a fork carries of its parent's records stay the parent's.
 *
 * UNREADABLE CALLS: an `Agent` call with no usable `id` cannot be matched to
 * the agent it started, so it is left out and counted. The corpus held none.
 *
 * Pure: no I/O, never throws.
 */
import { canonicalizeTimestamp } from '../time';

/** The parameters of one `Agent` call, as given. */
export interface ParsedSpawnCall {
  /** The `tool_use` block's `id`; the started agent's sidecar names it as `toolUseId`. */
  readonly toolUseId: string;
  /** The SPAWNER: null for the main agent, else the subagent's hex. */
  readonly agentId: string | null;
  /** The enclosing record's `timestamp`, canonicalized; null when it is not a readable instant. */
  readonly calledAt: string | null;
  /** `run_in_background`; null when the call did not say. */
  readonly background: boolean | null;
  /** The model as the call named it, usually an alias; null when it named none. */
  readonly model: string | null;
  /** The effort word; null when not given. */
  readonly effort: string | null;
  /** The isolation word (`worktree`); null when not given. */
  readonly isolation: string | null;
  /** Whether the call asked for a fork of the spawner. */
  readonly fork: boolean;
}

/** What the parser read of a session's `Agent` calls. */
export interface ParsedSpawnCalls {
  /** One entry per distinct call, in transcript order (main first). */
  readonly calls: ParsedSpawnCall[];
  /** `Agent` calls left out because they carried no usable `id`. */
  readonly unreadable: number;
}

/** The spawn fields of one sidecar that `parseSession` does not read. */
export interface ParsedSpawnSidecar {
  /** `requestShape` as a flag; null when absent or another word. */
  readonly background: boolean | null;
  /** The agent's worktree directory, verbatim; null when none is recorded. */
  readonly worktreePath: string | null;
  /** The branch checked out there, verbatim; null when none is recorded. */
  readonly worktreeBranch: string | null;
  /** Whether the sidecar says the worktree was removed; false when it does not. */
  readonly worktreeRemoved: boolean;
}

/** The slice of a transcript this reader needs - the parser's own `Transcript`. */
export interface SpawnTranscript {
  /** `sessionId` for the main transcript, the hex for an agent transcript. */
  readonly owner: string;
  readonly isMain: boolean;
  readonly records: readonly unknown[];
}

type JsonRecord = Record<string, unknown>;

/** Printable ASCII, no space, at most 128 characters - the bound `tool-calls.ts` uses. */
const CALL_ID = /^[\x21-\x7e]{1,128}$/;

/** A model alias or id, provider prefixes and `[1m]`-style suffixes included. */
const MODEL = /^[A-Za-z0-9][\w.:/@[\]-]{0,127}$/;

/** An enumerated word, such as `worktree` or `high`. */
const WORD = /^[A-Za-z][\w-]{0,31}$/;

/**
 * One line, no control character or line separator. An over-long value is
 * dropped, never cut: half a path or branch names something else.
 */
const PATH = /^[^\p{Cc}\p{Zl}\p{Zp}]{1,1024}$/u;
const BRANCH = /^[^\p{Cc}\p{Zl}\p{Zp}]{1,255}$/u;

function asRecord(value: unknown): JsonRecord | undefined {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
    ? (value as JsonRecord)
    : undefined;
}

/** A string of the given shape that a reader could see, verbatim; null otherwise. */
function shaped(value: unknown, shape: RegExp): string | null {
  return typeof value === 'string' && value.trim() !== '' && shape.test(value) ? value : null;
}

/** A boolean, or one written as a string, which the corpus holds too; null otherwise. */
function flag(value: unknown): boolean | null {
  if (value === true || value === 'true') return true;
  if (value === false || value === 'false') return false;
  return null;
}

/** The canonical instant of `value`, or null when it is not one. */
function instant(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  try {
    return canonicalizeTimestamp(value, 'Agent call timestamp');
  } catch {
    return null;
  }
}

/** One `Agent` block with the record it sits in. */
interface SpawnBlock {
  readonly record: JsonRecord;
  readonly block: JsonRecord;
  readonly id: string | null;
}

/** The `Agent` calls of one transcript, copies included. */
function spawnBlocks(transcript: SpawnTranscript): SpawnBlock[] {
  const blocks: SpawnBlock[] = [];
  for (const raw of transcript.records) {
    const record = asRecord(raw);
    if (record?.['type'] !== 'assistant') continue;
    const content = asRecord(record['message'])?.['content'];
    if (!Array.isArray(content)) continue;
    for (const item of content) {
      const block = asRecord(item);
      if (block?.['type'] !== 'tool_use' || block['name'] !== 'Agent') continue;
      blocks.push({ record, block, id: shaped(block['id'], CALL_ID) });
    }
  }
  return blocks;
}

/**
 * Every `Agent` call of a session with its parameters, attributed to its
 * spawner and deduplicated. `forkParents` maps an inline fork's hex to its
 * resolved parent agent id (the parser's own map, see `parseSession`).
 */
export function extractSpawnCalls(
  transcripts: readonly SpawnTranscript[],
  forkParents: ReadonlyMap<string, string> = new Map(),
): ParsedSpawnCalls {
  const read = transcripts.map((transcript) => ({ transcript, blocks: spawnBlocks(transcript) }));
  const carriersOf = new Map<string | null, Set<string>>();
  for (const { transcript, blocks } of read) {
    for (const { id } of blocks) {
      carriersOf.set(id, (carriersOf.get(id) ?? new Set<string>()).add(transcript.owner));
    }
  }

  const seen = new Set<string>();
  const calls: ParsedSpawnCall[] = [];
  let unreadable = 0;
  for (const { transcript, blocks } of read) {
    const contextRefFork = asRecord(transcript.records[0])?.['type'] === 'fork-context-ref';
    const forkParent = forkParents.get(transcript.owner);
    for (const { record, block, id } of blocks) {
      if (id === null) {
        unreadable += 1;
        continue;
      }
      if (seen.has(id)) continue;
      const carriers = carriersOf.get(id)!;
      if (contextRefFork && record['parentUuid'] === null && carriers.size > 1) continue;
      if (forkParent !== undefined && carriers.has(forkParent)) continue;
      seen.add(id);
      const input = asRecord(block['input']);
      calls.push({
        toolUseId: id,
        agentId: transcript.isMain ? null : transcript.owner,
        calledAt: instant(record['timestamp']),
        background: flag(input?.['run_in_background']),
        model: shaped(input?.['model'], MODEL),
        effort: shaped(input?.['effort'], WORD),
        isolation: shaped(input?.['isolation'], WORD),
        fork: input?.['subagent_type'] === 'fork',
      });
    }
  }
  return { calls, unreadable };
}

/**
 * The spawn fields of one parsed sidecar. A value that is not an object, like a
 * field of another shape, reads as nothing recorded; whether the sidecar itself
 * is readable is `parseSession`'s to report.
 */
export function readSpawnSidecar(sidecar: unknown): ParsedSpawnSidecar {
  const record = asRecord(sidecar);
  const shape = record?.['requestShape'];
  return {
    background: shape === 'background' ? true : shape === 'foreground' ? false : null,
    worktreePath: shaped(record?.['worktreePath'], PATH),
    worktreeBranch: shaped(record?.['worktreeBranch'], BRANCH),
    worktreeRemoved: record?.['worktreeCleanlyRemoved'] === true,
  };
}
