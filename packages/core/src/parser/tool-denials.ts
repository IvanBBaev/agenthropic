/**
 * Refused tool calls (2026-12-30): which call did not run, when, and who or
 * what refused it.
 *
 * A refusal is a `type: 'user'` record with a `toolDenialKind` beside the
 * `tool_result` block that answers the call. MEASURED on the author's corpus
 * (2026-12-30, 5,668 transcripts, flags and counts only, fork copies included):
 *
 *   toolDenialKind          records  permissionDecision.source
 *   automode-blocked            257  config on 155, none on 102
 *   automode-unavailable        253  config on 161, none on 92
 *   permission-rule             211  config on 97, hook on 90, none on 24
 *   interrupted                  62  not a decision
 *   user-rejected                43
 *   cancelled                    31  not a decision
 *
 * Every one held exactly one `tool_result`, with `is_error: true`, and no
 * rejecting `permissionDecision` came without a `toolDenialKind`. A hook that
 * refuses a call is recorded as `permission-rule`; only the decision's source
 * tells it from a rule.
 *
 * WHAT IS READ, and nothing else: the record's `uuid`, `timestamp`,
 * `toolDenialKind`, the `source` of its `permissionDecision` and the
 * `tool_use_id` of its one `tool_result`. The reason, the result's content and
 * the call's input never leave this module. The tool's name is the call's
 * (`tool-calls.ts`), reached by the id.
 *
 * `interrupted` and `cancelled` are kept under their own names: the call did
 * not run, but nobody refused it. A word not listed above is `other`, never
 * dropped. A source that is neither `config` nor `hook` is null.
 *
 * Attribution, fork copies and unreadable records: see `owned-records.ts`.
 *
 * Pure: no I/O, never throws.
 */
import { asRecord, ownedRecords, type JsonRecord, type OwnedTranscript } from './owned-records';

const KINDS = [
  'automode-blocked',
  'automode-unavailable',
  'permission-rule',
  'user-rejected',
  'interrupted',
  'cancelled',
] as const;

/** Why a call did not run; `other` for a word this reader does not know. */
export type ToolDenialKind = (typeof KINDS)[number] | 'other';

/** One refused call, as recorded. */
export interface ParsedToolDenial {
  /** The record's own `uuid`, the dedupe key. */
  readonly uuid: string;
  /** Null for the main transcript (the main agent), else the subagent's hex. */
  readonly agentId: string | null;
  readonly deniedAt: string;
  readonly kind: ToolDenialKind;
  /** What decided: the settings or a hook; null when the record does not say. */
  readonly decidedBy: 'config' | 'hook' | null;
  /** The refused call; null when the record does not hold exactly one result with a usable id. */
  readonly toolUseId: string | null;
}

export interface ParsedToolDenials {
  readonly denials: readonly ParsedToolDenial[];
  readonly unreadable: number;
}

const CALL_ID = /^[\x21-\x7e]{1,128}$/;

function answeredCall(record: JsonRecord): string | null {
  const content = asRecord(record['message'])?.['content'];
  const results = (Array.isArray(content) ? content : [])
    .map(asRecord)
    .filter((block) => block?.['type'] === 'tool_result');
  const id = results.length === 1 ? results[0]?.['tool_use_id'] : undefined;
  return typeof id === 'string' && CALL_ID.test(id) ? id : null;
}

function denialOf(
  record: JsonRecord,
): Pick<ParsedToolDenial, 'kind' | 'decidedBy' | 'toolUseId'> | undefined {
  const word = record['toolDenialKind'];
  if (record['type'] !== 'user' || typeof word !== 'string') return undefined;
  const source = asRecord(record['permissionDecision'])?.['source'];
  return {
    kind: KINDS.find((kind) => kind === word) ?? 'other',
    decidedBy: source === 'config' || source === 'hook' ? source : null,
    toolUseId: answeredCall(record),
  };
}

/** Every refused call of a session, attributed and deduplicated. */
export function extractToolDenials(
  transcripts: readonly OwnedTranscript[],
  forkParents: ReadonlyMap<string, string> = new Map(),
): ParsedToolDenials {
  const { owned, unreadable } = ownedRecords(transcripts, forkParents, denialOf);
  return {
    denials: owned.map(({ uuid, agentId, recordedAt, picked }) => ({
      uuid,
      agentId,
      deniedAt: recordedAt,
      ...picked,
    })),
    unreadable,
  };
}
