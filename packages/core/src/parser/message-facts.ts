/**
 * The prompts of a session, and what each usage-bearing message says beside its
 * tokens (2026-12-30): which prompt it was spent on and how long the model
 * thought.
 *
 * THE PROMPT of a message is not on its record. It is reached by walking
 * `parentUuid` (and `logicalParentUuid`, where a compaction cut the chain) up to
 * the nearest `type: 'user'` record, whose `promptId` names it. MEASURED on the
 * author's corpus (2026-12-30, 5,668 transcripts, ids and counts only): all
 * 551,227 user records carried a uuid-shaped `promptId`; of the usage records'
 * messages every one on a main transcript and all but 24 on an agent's reached
 * one, within three steps mostly and in more than 50 on 91. No chain was a
 * cycle. An agent's records carry the id of the prompt its session was working
 * on, so the walk needs no spawn edge.
 *
 * 15,487 prompt ids were found, each in one session only. A prompt is not always
 * a person's: `origin.kind` says what submitted it. The first record of 268
 * prompts lacks it where a later one has it, so the earliest that has it counts;
 * some prompts have none. A word not listed in {@link PromptOrigin} is `other`.
 *
 * THINKING TIME is `thinkingDurationMs` on the assistant record that holds the
 * thinking block: a positive integer on each of 244,366 records. 13,084
 * messages thought twice; the sum over the message's distinct records is its
 * time. It is part of the time spent waiting for the model, not beside it.
 *
 * WHAT IS READ, and nothing else: `uuid`, `parentUuid`, `logicalParentUuid`,
 * `type`, `timestamp`, `promptId`, `origin.kind`, `thinkingDurationMs` and what
 * the usage ledger's ownership rule reads (`usage-attribution.ts`). A prompt's
 * text never leaves this module.
 *
 * Null is "not recorded". Messages come in the ledger's order, one per row.
 *
 * Pure: no I/O, never throws.
 */
import { asRecord, instantOf } from './owned-records';
import { recordUuid } from './record-uuid';
import { milliseconds } from './session-durations';
import { ownedUsageRecords, type UsageAttributionTranscript } from './usage-attribution';

const ORIGINS = [
  'human',
  'peer',
  'task-notification',
  'coordinator',
  'auto-continuation',
  'unclassified',
] as const;

/** What submitted a prompt; `other` for a word this reader does not know. */
export type PromptOrigin = (typeof ORIGINS)[number] | 'other';

export interface ParsedPrompt {
  readonly promptId: string;
  /** The instant of its earliest record. */
  readonly submittedAt: string;
  /** What the earliest record that names one says; null when none does. */
  readonly origin: PromptOrigin | null;
}

export interface ParsedMessageFacts {
  /** The usage ledger's key. */
  readonly messageId: string;
  /** The prompt the message was spent on; null when the walk reached none. */
  readonly promptId: string | null;
  readonly thinkingMs: number | null;
}

export interface ParsedPromptFacts {
  readonly prompts: readonly ParsedPrompt[];
  readonly messages: readonly ParsedMessageFacts[];
}

interface Link {
  readonly parent: unknown;
  readonly promptId: string | null;
}

function originOf(kind: unknown): PromptOrigin | null {
  if (typeof kind !== 'string') return null;
  return ORIGINS.find((word) => word === kind) ?? 'other';
}

function promptIdOf(record: Readonly<Record<string, unknown>>): string | null {
  return record['type'] === 'user' ? recordUuid(record['promptId']) : null;
}

/** The nearest prompt at or above `start`; every record passed on the way is remembered. */
function promptAbove(
  start: unknown,
  links: ReadonlyMap<unknown, Link>,
  answers: Map<unknown, string | null>,
): string | null {
  const passed: unknown[] = [];
  let at = start;
  let found: string | null = null;
  for (;;) {
    const answered = answers.get(at);
    if (answered !== undefined) {
      found = answered;
      break;
    }
    const link = links.get(at);
    if (link === undefined) break;
    // Answered null until the walk ends, so a cycle ends it.
    answers.set(at, null);
    passed.push(at);
    if (link.promptId !== null) {
      found = link.promptId;
      break;
    }
    at = link.parent;
  }
  for (const uuid of passed) answers.set(uuid, found);
  return found;
}

/**
 * The prompts of a session and the prompt and thinking time of each of its
 * billed messages. `transcripts` are the ones the ledger bills, main first.
 */
export function extractPromptFacts(
  transcripts: readonly UsageAttributionTranscript[],
  forkParents: ReadonlyMap<string, string> = new Map(),
): ParsedPromptFacts {
  const links = new Map<unknown, Link>();
  const prompts = new Map<string, ParsedPrompt>();
  const originAt = new Map<string, string>();
  for (const { records } of transcripts) {
    for (const raw of records) {
      const record = asRecord(raw);
      if (record === undefined) continue;
      const promptId = promptIdOf(record);
      const uuid = record['uuid'];
      if (typeof uuid === 'string') {
        // A fork's copy can come first and lack what the original says.
        const known = links.get(uuid);
        links.set(uuid, {
          parent: known?.parent ?? record['parentUuid'] ?? record['logicalParentUuid'],
          promptId: known?.promptId ?? promptId,
        });
      }
      const submittedAt = instantOf(record['timestamp']);
      if (promptId === null || submittedAt === null) continue;
      const known = prompts.get(promptId);
      const origin = originOf(asRecord(record['origin'])?.['kind']);
      const namedAt = originAt.get(promptId);
      const names = origin !== null && (namedAt === undefined || submittedAt < namedAt);
      if (names) originAt.set(promptId, submittedAt);
      prompts.set(promptId, {
        promptId,
        submittedAt:
          known !== undefined && known.submittedAt < submittedAt ? known.submittedAt : submittedAt,
        origin: names ? origin : (known?.origin ?? null),
      });
    }
  }

  const answers = new Map<unknown, string | null>();
  const messages = new Map<string, ParsedMessageFacts>();
  const thought = new Set<unknown>();
  for (const { record, messageId } of ownedUsageRecords(transcripts, forkParents)) {
    const known = messages.get(messageId);
    const uuid = record['uuid'];
    // A record written twice thought once.
    const thinking = thought.has(uuid) ? null : milliseconds(record['thinkingDurationMs']);
    if (thinking !== null && uuid !== undefined) thought.add(uuid);
    const before = known?.thinkingMs ?? null;
    messages.set(messageId, {
      messageId,
      promptId:
        known?.promptId ??
        promptAbove(record['parentUuid'] ?? record['logicalParentUuid'], links, answers),
      thinkingMs: thinking === null ? before : thinking + (before ?? 0),
    });
  }
  return { prompts: [...prompts.values()], messages: [...messages.values()] };
}
