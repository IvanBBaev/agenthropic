/**
 * Hook runs, read from the hook attachments Claude Code writes into a
 * transcript (2026-12-26): which hook ran on which event, how it ended and how
 * long it took.
 *
 * A run is a `type: 'attachment'` record whose `attachment.type` is one of four
 * words. MEASURED on the author's corpus (2026-12-26, 5,296 transcripts, keys,
 * flags, numbers and counts only; 325,349 records, fork copies included):
 *
 *   attachment.type            records  exitCode        durationMs  command
 *   hook_success               272,482  0 on all        all         all
 *   hook_non_blocking_error     46,704  127 on 46,686,  all         all
 *                                       1 on 18
 *   async_hook_response          3,850  0 on all        none        none
 *   hook_cancelled               2,313  none            1,848       1,848
 *
 * An asynchronous record names neither its script nor its duration: of a hook
 * configured `async`, only the event and the exit code are known. On 21,737
 * records `command` was a placeholder ("command hook" and a position) instead
 * of a command line, so those runs have no label either.
 * The 1,848 cancelled runs with a duration also carry `timedOut` (true on
 * 1,847) and `timeoutMs`; the other 465, all `PostToolUse`, say only that the
 * run was cancelled. Every record had a `uuid` and a `timestamp`, every
 * duration was a non-negative integer, and the durations add up to 73.8 h over
 * parallel agents, fork copies included.
 *
 * WHAT IS READ, and nothing else: the record's `uuid` (its identity, the dedupe
 * key) and `timestamp`; the attachment's `type`, `hookEvent`, `exitCode`,
 * `durationMs`, `timedOut` and, on a tool event, `toolUseID`; and from
 * `command` the base name of the script alone (see {@link hookLabel}). The
 * command line, `stdout`, `stderr`, `content` and `response` never leave this
 * module. A field that is missing or not of the expected shape is null, never
 * guessed: an asynchronous run has no label and no duration because the record
 * holds neither.
 *
 * ATTRIBUTION is the usage ledger's: the transcript the record sits in owns it
 * (parser-spec 5.1), `agentId: null` for the main transcript, the hex for a
 * subagent's. The record's own `agentId` / `isSidechain` are not consulted.
 *
 * FORK COPIES (parser-spec 5.3): an inline fork opens with a verbatim copy of
 * its parent's records, `uuid`s included. A record on such a fork whose `uuid`
 * also sits on the fork's RESOLVED parent transcript is the parent's run and is
 * skipped there. Any other repeated `uuid` is the same record seen twice; the
 * first transcript read keeps it, the main one first. The corpus held
 * 1,308 repeats, all between subagent transcripts of one session. Copies ACROSS
 * sessions are the writer's to settle.
 *
 * UNREADABLE RECORDS: one whose `uuid` is missing or not uuid-shaped cannot be deduplicated and one
 * with no readable `timestamp` cannot be placed in time. Both are left out and
 * counted in `unreadable`. The corpus above held none.
 *
 * Pure: no I/O, never throws.
 */
import { canonicalizeTimestamp } from '../time';
import { recordUuid } from './record-uuid';

/** How a hook run ended. */
export type HookRunOutcome = 'success' | 'error' | 'cancelled';

/** One hook run, as recorded. */
export interface ParsedHookRun {
  /** The record's own `uuid`: its identity and the dedupe key. */
  readonly uuid: string;
  /** Null for the main transcript (the main agent), else the subagent's hex - like usage. */
  readonly agentId: string | null;
  /** The record's `timestamp`, canonicalized: when the run was RECORDED, not when it started. */
  readonly recordedAt: string;
  /** `hookEvent`, verbatim (e.g. `PreToolUse`); null when absent or blank. */
  readonly event: string | null;
  /** The base name of the hook's script; null when the record names none. */
  readonly label: string | null;
  /** The tool call a tool event ran for; null on every other event. */
  readonly toolUseId: string | null;
  /** Whether the run was asynchronous (an `async_hook_response`). */
  readonly isAsync: boolean;
  /** Null only for an asynchronous run that recorded no exit code. */
  readonly outcome: HookRunOutcome | null;
  /** `timedOut` of a cancelled run; null when not recorded, which is not "no". */
  readonly timedOut: boolean | null;
  readonly exitCode: number | null;
  readonly durationMs: number | null;
}

/** What the parser read of a session's hook runs. */
export interface ParsedHookRuns {
  /** One entry per distinct run, in transcript order (main first). */
  readonly runs: ParsedHookRun[];
  /** Hook run records left out: no usable `uuid`, or no readable `timestamp`. */
  readonly unreadable: number;
}

/** The slice of a transcript this reader needs - the parser's own `Transcript`. */
export interface HookRunTranscript {
  /** `sessionId` for the main transcript, the hex for an agent transcript. */
  readonly owner: string;
  readonly isMain: boolean;
  readonly records: readonly unknown[];
}

type JsonRecord = Record<string, unknown>;

/**
 * The attachment types that record a run. The other hook attachments
 * (`hook_system_message`, `hook_additional_context`) carry what a hook said,
 * not that it ran, and are not read.
 */
const RUN_TYPES: ReadonlySet<unknown> = new Set([
  'hook_success',
  'hook_non_blocking_error',
  'hook_cancelled',
  'async_hook_response',
]);

/**
 * The events whose `toolUseID` names a tool call. On every other event the
 * field holds an id that belongs to no call.
 */
const TOOL_EVENTS: ReadonlySet<unknown> = new Set([
  'PreToolUse',
  'PostToolUse',
  'PostToolUseFailure',
]);

/** Printable ASCII, no space: the same bound the tool call reader puts on an id. */
const CALL_ID = /^[\x21-\x7e]{1,128}$/;

/** What Claude Code writes in `command` when it does not name one: a position, not a script. */
const UNNAMED_HOOK = /^command hook(?: \d+)?$/;

/**
 * The next shell word, after any spaces and operators: double quotes, single
 * quotes, escapes, plain characters. It matches nothing where this module cannot
 * tell where the word ends: an unbalanced quote, a backtick, `$'...'`, or an
 * expansion with quotes of its own.
 */
const NEXT_WORD =
  /[\s;&|()<>]*((?:"(?:[^"\\$`]|\\[^]|\$\([^()"'`\\]*\)|\$\{[^{}"'`\\]*\}|\$(?![({]))*"|'[^']*'|\\[^]|[^\s"'\\$`;&|()<>]|\$\{[^{}\s"'`\\]*\}|\$(?!["'{]))+)(?=[\s;&|()<>]|$)/y;

/** An escaped character that would otherwise end a word or a quote, or a quote mark. */
const QUOTING = /\\(["'`$\s])|["']/g;

const ENV_ASSIGNMENT = /^[A-Za-z_]\w*=/;

/** A file or program name with nothing in it but name characters. */
const PLAIN_NAME = /^[\w.-]{1,100}$/;

const SCRIPT_NAME = /^[\w.-]{1,90}\.(?:[cm]?[jt]s|py|sh|bash|zsh|rb|pl|php|lua|ps1|cmd|bat|exe)$/i;

function asRecord(value: unknown): JsonRecord | undefined {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
    ? (value as JsonRecord)
    : undefined;
}

/** The attachment of a hook run record; undefined for any other record. */
function hookRunOf(record: JsonRecord): JsonRecord | undefined {
  if (record['type'] !== 'attachment') return undefined;
  const attachment = asRecord(record['attachment']);
  return RUN_TYPES.has(attachment?.['type']) ? attachment : undefined;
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
    return canonicalizeTimestamp(value, 'hook attachment timestamp');
  } catch {
    return null;
  }
}

function baseName(word: string): string {
  return word.slice(Math.max(word.lastIndexOf('/'), word.lastIndexOf('\\')) + 1);
}

/**
 * The words of a command that are not environment assignments, unquoted, up to
 * the first place the words cannot be told apart. Reading on from there could
 * take a part of a quoted or assigned value for a name.
 */
function commandWords(command: string): string[] {
  const words: string[] = [];
  NEXT_WORD.lastIndex = 0;
  for (;;) {
    const next = NEXT_WORD.exec(command)?.[1];
    if (next === undefined) return words;
    const word = next.replace(QUOTING, (_mark, escaped: string | undefined) => escaped ?? '');
    if (!ENV_ASSIGNMENT.test(word)) words.push(word);
    // The value goes on: `KEY=(a b)`, `KEY=$(a b)`.
    else if (/[(<>]/.test(command.charAt(NEXT_WORD.lastIndex))) return words;
  }
}

/**
 * The label a hook is known by: the base name of its script, never its command
 * line. It is the first word of the command that names a script file
 * (`node /x/guard.js --flag` is `guard.js`; a wrapper wins over the script it is
 * given). A command naming no script file is known by the program it runs
 * (`/opt/bin/my-hook check` is `my-hook`). Options, URLs and environment
 * assignments are never read as a name, nor is a word holding anything but name
 * characters, so inline code and expansions yield no label. Null when nothing
 * qualifies, when the words before the program cannot be told apart, and for
 * the "command hook 1" placeholder.
 */
export function hookLabel(command: unknown): string | null {
  if (typeof command !== 'string' || UNNAMED_HOOK.test(command.trim())) return null;
  const words = commandWords(command);
  if (words[0] === undefined) return null;
  const names = words
    .filter((word) => !word.startsWith('-') && !word.includes('://'))
    .map(baseName);
  const script = names.find((name) => SCRIPT_NAME.test(name));
  if (script !== undefined) return script;
  const program = baseName(words[0]);
  return PLAIN_NAME.test(program) ? program : null;
}

/** The outcome the attachment's type states; an asynchronous run's is its exit code's. */
function outcomeOf(type: unknown, exitCode: number | null): HookRunOutcome | null {
  if (type === 'hook_success') return 'success';
  if (type === 'hook_non_blocking_error') return 'error';
  if (type === 'hook_cancelled') return 'cancelled';
  if (exitCode === null) return null;
  return exitCode === 0 ? 'success' : 'error';
}

/** The `uuid`s of every hook run record on one transcript. */
function runUuids(transcript: HookRunTranscript): Set<string> {
  const uuids = new Set<string>();
  for (const raw of transcript.records) {
    const record = asRecord(raw);
    if (record === undefined || hookRunOf(record) === undefined) continue;
    const uuid = recordUuid(record['uuid']);
    if (uuid !== null) uuids.add(uuid);
  }
  return uuids;
}

/**
 * Every hook run of a session, attributed, deduplicated and reduced to its
 * enumerated fields. `forkParents` maps an inline fork's hex to its resolved
 * parent agent id (the parser's own map, see `parseSession`).
 */
export function extractHookRuns(
  transcripts: readonly HookRunTranscript[],
  forkParents: ReadonlyMap<string, string> = new Map(),
): ParsedHookRuns {
  const parents = new Set(forkParents.values());
  const uuidsByParent = new Map<string, Set<string>>();
  for (const transcript of transcripts) {
    if (parents.has(transcript.owner)) uuidsByParent.set(transcript.owner, runUuids(transcript));
  }
  const seen = new Set<string>();
  const runs: ParsedHookRun[] = [];
  let unreadable = 0;
  for (const transcript of transcripts) {
    const forkParent = forkParents.get(transcript.owner);
    const parentUuids = forkParent === undefined ? undefined : uuidsByParent.get(forkParent);
    for (const raw of transcript.records) {
      const record = asRecord(raw);
      const run = record === undefined ? undefined : hookRunOf(record);
      if (record === undefined || run === undefined) continue;
      const uuid = recordUuid(record['uuid']);
      const recordedAt = instant(record['timestamp']);
      if (uuid === null || recordedAt === null) {
        unreadable += 1;
        continue;
      }
      if (seen.has(uuid) || parentUuids?.has(uuid) === true) continue;
      seen.add(uuid);
      const type = run['type'];
      const event = visibleWord(run['hookEvent']);
      const toolUseId = run['toolUseID'];
      // Signed: a process ended by the system can report a negative code.
      const exitCode = Number.isSafeInteger(run['exitCode']) ? (run['exitCode'] as number) : null;
      const timedOut = run['timedOut'];
      runs.push({
        uuid,
        agentId: transcript.isMain ? null : transcript.owner,
        recordedAt,
        event,
        label: hookLabel(run['command']),
        toolUseId:
          TOOL_EVENTS.has(event) && typeof toolUseId === 'string' && CALL_ID.test(toolUseId)
            ? toolUseId
            : null,
        isAsync: type === 'async_hook_response',
        outcome: outcomeOf(type, exitCode),
        timedOut: typeof timedOut === 'boolean' ? timedOut : null,
        exitCode,
        durationMs: count(run['durationMs']),
      });
    }
  }
  return { runs, unreadable };
}
