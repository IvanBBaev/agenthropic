/**
 * What a session was called and what it shipped, read from the records Claude
 * Code writes about them (2026-12-26): the custom title, the agent name, the
 * pull requests linked to the session and the git operations its tool calls
 * performed.
 *
 * MEASURED on the author's corpus (2026-12-26, 5,349 JSONL files, 553 of them
 * main transcripts; keys, enumerated words, lengths and counts only). Every
 * record below sat on a main transcript:
 *
 * - `custom-title`: 257 records in 3 sessions; `agent-name`: 253 in 2. Neither
 *   has a `uuid` or a `timestamp`. No session held two different values, none
 *   was blank, the longest was 23 characters. Both sessions with a name had the
 *   same text as their title.
 * - `pr-link`: 900 records in 5 sessions, naming 56 distinct pull requests (up
 *   to 50 in one session): the record is repeated, so it is not an event. Every
 *   `prRepository` was `owner/name` and every `prNumber` a positive integer.
 * - `toolUseResult.gitOperation`: 1,095 `user` records, all with a `uuid` and a
 *   `timestamp`, holding 1,110 operations (15 records hold two):
 *     branch  636  `action` rebased 425, merged 211
 *     push    338  no action
 *     commit   75  `kind` cherry-picked 55, committed 19, amended 1
 *     pr       61  `action` created 51, closed 4, merged 3, commented 2, edited 1;
 *                  5 without a `url`
 *   `branch.ref` is what the command line named, not always a branch: 30 were a
 *   commit id and 15 held shell syntax. 2 commits named no branch.
 *
 * WHAT IS READ, and nothing else: `customTitle` and `agentName`; of a link the
 * repository, the number and the `timestamp`; of an operation its key, its
 * action word, its branch, a pull request's number, and from that pull
 * request's `url` the `owner/name` alone. A commit's `sha`, the URL, the command
 * and its output never leave this module.
 *
 * USER-WRITTEN TEXT. The title and the name are handed on VERBATIM: masking
 * credential shapes, stripping control characters and bounding the length are
 * the storage rule's job (apps/server `ingest/label.ts`), which must see the
 * whole string to mask it. A branch goes through the same rule. It is null here
 * unless it could be a branch name (see {@link branchLabel}), so a piece of a
 * command line or a remote URL is never taken for one.
 *
 * THE LAST USABLE TITLE AND NAME WIN, as for `ai-title` (`session-title.ts`):
 * the transcript is append-only. They are read from the main transcript alone.
 *
 * ONE ENTRY PER PULL REQUEST for links, keyed by repository and number. Git
 * operations are events: one entry each, keyed by `uuid` and `kind` TOGETHER,
 * because one tool result can record two of them.
 *
 * ATTRIBUTION of an operation is the usage ledger's: the transcript the record
 * sits in owns it (parser-spec 5.1), `agentId: null` for the main transcript,
 * the hex for a subagent's.
 *
 * FORK COPIES (parser-spec 5.3): an inline fork opens with a verbatim copy of
 * its parent's records, `uuid`s included. An operation on such a fork whose
 * `uuid` also sits on the fork's RESOLVED parent transcript is the parent's and
 * is skipped there. Any other repeated `uuid` is the same record seen twice; the
 * first transcript read keeps it, the main one first. The corpus held none.
 *
 * LEFT OUT, AND COUNTED: a title or name record with no visible text, a link
 * with no usable repository or number, and an operation of an unknown kind, of
 * an unexpected shape, or on a record with no usable `uuid` or `timestamp`. The
 * corpus held none of these.
 *
 * Pure: no I/O, never throws.
 */
import { canonicalizeTimestamp } from '../time';
import { recordUuid } from './record-uuid';

/** The kinds of git operation Claude Code records, by their key in `gitOperation`. */
export type GitOperationKind = 'branch' | 'commit' | 'push' | 'pr';

/** A pull request linked to the session. */
export interface ParsedPullRequest {
  /** `owner/name`, verbatim. */
  readonly repository: string;
  readonly number: number;
  /** The instant of the first link record with a readable one; null when none has. */
  readonly linkedAt: string | null;
}

/** One git operation, as recorded on the tool result that performed it. */
export interface ParsedGitOperation {
  /** The record's own `uuid`. With `kind` it is the operation's identity. */
  readonly uuid: string;
  readonly kind: GitOperationKind;
  /** Null for the main transcript (the main agent), else the subagent's hex - like usage. */
  readonly agentId: string | null;
  /** The record's `timestamp`, canonicalized to `YYYY-MM-DDTHH:mm:ss.sssZ`. */
  readonly occurredAt: string;
  /** The recorded word (e.g. `merged`, `amended`, `created`); null for a push, which has none. */
  readonly action: string | null;
  /**
   * The branch committed to or pushed, or the ref a `branch` operation merged or
   * rebased onto; null when none was recorded or it could not be a branch name.
   */
  readonly branch: string | null;
  /** The number of a `pr` operation's pull request; null on every other kind. */
  readonly pullRequestNumber: number | null;
  /** Its `owner/name`; null when the record held no URL naming that pull request. */
  readonly pullRequestRepository: string | null;
}

/** What the parser read of a session's identity records. */
export interface ParsedIdentityRecords {
  /** The last usable `customTitle` of the main transcript, verbatim. */
  readonly customTitle: string | null;
  /** The last usable `agentName` of the main transcript, verbatim. */
  readonly agentName: string | null;
  /** One entry per distinct pull request, in the order first linked. */
  readonly pullRequests: ParsedPullRequest[];
  /** One entry per distinct operation, in transcript order (main first). */
  readonly gitOperations: ParsedGitOperation[];
  /** Title and name records on the main transcript left out: no visible text. */
  readonly unreadableNames: number;
  /** Link records left out: no usable repository or number. */
  readonly unreadableLinks: number;
  /** Operations left out: unknown kind or shape, or no usable `uuid` or `timestamp`. */
  readonly unreadableOperations: number;
}

/** The slice of a transcript this reader needs - the parser's own `Transcript`. */
export interface IdentityTranscript {
  /** `sessionId` for the main transcript, the hex for an agent transcript. */
  readonly owner: string;
  readonly isMain: boolean;
  readonly records: readonly unknown[];
}

type JsonRecord = Record<string, unknown>;

/** The fields of an operation its own object states. */
type OperationFacts = Pick<
  ParsedGitOperation,
  'action' | 'branch' | 'pullRequestNumber' | 'pullRequestRepository'
>;

/** `owner/name` in the characters GitHub allows, and no more than it allows. */
const REPOSITORY = /^[\w.-]{1,100}\/[\w.-]{1,100}$/;

/** The path of a pull request's page: its repository and its number. */
const PULL_REQUEST_PATH = /^\/([^/]+\/[^/]+)\/pull\/(\d+)\/?$/;

/** An enumerated word, as opposed to text. */
const ACTION_WORD = /^[a-z][a-z_-]{0,31}$/;

/**
 * Letters, digits and the punctuation branch names use, starting with a letter,
 * a digit or `_`. No space, quote, colon or shell operator.
 */
const BRANCH_NAME = /^[\p{L}\p{N}_][\p{L}\p{N}_./@+#-]{0,254}$/u;

/** An abbreviated or full commit id. */
const COMMIT_ID = /^[0-9a-f]{7,40}$/;

function asRecord(value: unknown): JsonRecord | undefined {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
    ? (value as JsonRecord)
    : undefined;
}

/** A string a reader could see, verbatim; null otherwise. */
function visibleText(value: unknown): string | null {
  return typeof value === 'string' && value.trim() !== '' ? value : null;
}

/** The canonical instant of an ISO timestamp, or null when it is not one. */
function instant(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  try {
    return canonicalizeTimestamp(value, 'identity record timestamp');
  } catch {
    return null;
  }
}

function pullRequestNumber(value: unknown): number | null {
  return Number.isSafeInteger(value) && (value as number) > 0 ? (value as number) : null;
}

function repositoryName(value: unknown): string | null {
  return typeof value === 'string' && REPOSITORY.test(value) ? value : null;
}

/** The repository a pull request's URL names; null unless it is the page of `number`. */
function repositoryOfUrl(url: unknown, number: number): string | null {
  if (typeof url !== 'string' || !URL.canParse(url)) return null;
  const match = PULL_REQUEST_PATH.exec(new URL(url).pathname);
  return match !== null && Number(match[2]) === number ? repositoryName(match[1]) : null;
}

/**
 * `value` when it could be the name of a branch, else null. Claude Code takes a
 * ref from the command line as it stands, so it can be a commit id, `HEAD`, a
 * range or a fragment of shell syntax; none of those names a branch. A branch
 * whose name is itself 7 to 40 hex digits is not told apart from a commit id.
 */
export function branchLabel(value: unknown): string | null {
  return typeof value === 'string' &&
    BRANCH_NAME.test(value) &&
    !value.includes('..') &&
    value !== 'HEAD' &&
    !COMMIT_ID.test(value)
    ? value
    : null;
}

function actionWord(value: unknown): string | null {
  return typeof value === 'string' && ACTION_WORD.test(value) ? value : null;
}

/** What one entry of `gitOperation` states; null for an unknown kind or shape. */
function operationFacts(kind: string, value: unknown): OperationFacts | null {
  const entry = asRecord(value);
  if (entry === undefined) return null;
  const facts: OperationFacts = {
    action: null,
    branch: null,
    pullRequestNumber: null,
    pullRequestRepository: null,
  };
  switch (kind) {
    case 'branch':
      return { ...facts, action: actionWord(entry['action']), branch: branchLabel(entry['ref']) };
    case 'commit':
      return { ...facts, action: actionWord(entry['kind']), branch: branchLabel(entry['branch']) };
    case 'push':
      return { ...facts, branch: branchLabel(entry['branch']) };
    case 'pr': {
      const number = pullRequestNumber(entry['number']);
      if (number === null) return null;
      return {
        ...facts,
        action: actionWord(entry['action']),
        pullRequestNumber: number,
        pullRequestRepository: repositoryOfUrl(entry['url'], number),
      };
    }
    default:
      return null;
  }
}

/** The `gitOperation` of a tool result record; undefined for any other record. */
function gitOperationOf(record: JsonRecord): JsonRecord | undefined {
  return record['type'] === 'user'
    ? asRecord(asRecord(record['toolUseResult'])?.['gitOperation'])
    : undefined;
}

/** The `uuid`s of every git operation record on each transcript, by owner. */
function uuidsByOwner(transcripts: readonly IdentityTranscript[]): Map<string, Set<unknown>> {
  return new Map(
    transcripts.map((transcript) => [
      transcript.owner,
      new Set(
        transcript.records
          .map(asRecord)
          .filter((record) => record !== undefined && gitOperationOf(record) !== undefined)
          .map((record) => record?.['uuid']),
      ),
    ]),
  );
}

/**
 * The custom title, agent name, linked pull requests and git operations of a
 * session. `forkParents` maps an inline fork's hex to its resolved parent agent
 * id (the parser's own map, see `parseSession`).
 */
export function extractIdentityRecords(
  transcripts: readonly IdentityTranscript[],
  forkParents: ReadonlyMap<string, string> = new Map(),
): ParsedIdentityRecords {
  const owners = uuidsByOwner(transcripts);
  const seen = new Set<string>();
  const pullRequests = new Map<string, ParsedPullRequest>();
  const gitOperations: ParsedGitOperation[] = [];
  let customTitle: string | null = null;
  let agentName: string | null = null;
  let unreadableNames = 0;
  let unreadableLinks = 0;
  let unreadableOperations = 0;

  const readLink = (record: JsonRecord): void => {
    const repository = repositoryName(record['prRepository']);
    const number = pullRequestNumber(record['prNumber']);
    if (repository === null || number === null) {
      unreadableLinks += 1;
      return;
    }
    const key = `${repository}#${number}`;
    const linkedAt = pullRequests.get(key)?.linkedAt ?? instant(record['timestamp']);
    pullRequests.set(key, { repository, number, linkedAt });
  };

  for (const transcript of transcripts) {
    const forkParent = forkParents.get(transcript.owner);
    const parentUuids = forkParent === undefined ? undefined : owners.get(forkParent);
    const agentId = transcript.isMain ? null : transcript.owner;
    for (const raw of transcript.records) {
      const record = asRecord(raw);
      if (record === undefined) continue;
      const type = record['type'];
      if (type === 'pr-link') {
        readLink(record);
        continue;
      }
      if (transcript.isMain && (type === 'custom-title' || type === 'agent-name')) {
        const text = visibleText(record[type === 'custom-title' ? 'customTitle' : 'agentName']);
        if (text === null) unreadableNames += 1;
        else if (type === 'custom-title') customTitle = text;
        else agentName = text;
        continue;
      }
      const operations = gitOperationOf(record);
      if (operations === undefined) continue;
      const entries = Object.entries(operations);
      const uuid = recordUuid(record['uuid']);
      const occurredAt = instant(record['timestamp']);
      if (uuid === null || occurredAt === null) {
        unreadableOperations += entries.length;
        continue;
      }
      if (seen.has(uuid) || parentUuids?.has(uuid) === true) continue;
      seen.add(uuid);
      for (const [kind, value] of entries) {
        const facts = operationFacts(kind, value);
        if (facts === null) {
          unreadableOperations += 1;
          continue;
        }
        // A kind with facts is one of the four: `operationFacts` knows no other.
        gitOperations.push({ uuid, kind: kind as GitOperationKind, agentId, occurredAt, ...facts });
      }
    }
  }
  return {
    customTitle,
    agentName,
    pullRequests: [...pullRequests.values()],
    gitOperations,
    unreadableNames,
    unreadableLinks,
    unreadableOperations,
  };
}
