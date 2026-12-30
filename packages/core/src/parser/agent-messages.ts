/**
 * Messages between agents and between sessions (2026-12-30): who sent one, to
 * whom, and when - never what it said.
 *
 * Both ends are read, because either may be all there is: a session whose
 * transcripts are gone leaves only its messages' arrivals.
 *
 * SENT: a `SendMessage` call, or a `SubagentHandback` call, by which a subagent
 * gives its result to its parent. RECEIVED: a record whose `origin.kind` is
 * `peer`, either a `user` record or a `queued_command` attachment.
 *
 * MEASURED on the author's corpus (2026-12-30, 5,668 transcripts, key names,
 * value shapes and counts only):
 *
 *   SendMessage calls             5,861 distinct ids
 *   SubagentHandback calls        3,703 distinct ids, subagents only
 *   received from a local session 3,947 records, `msg_id` on every one
 *   received over a bridge          550 records, no `msg_id`
 *   received from an agent        3,988 records, no `msg_id`; the handbacks
 *                                 among them name their call on 1,753
 *
 * PAIRING. A send that was routed answers with a `msg_id`, and the arrival
 * carries the same one: 3,904 of the 3,945 ids that arrived had their send in
 * the corpus. 482 ids that were sent never arrived in any transcript.
 * `matchKey` holds that id, or for a handback the id of the call. Without a key
 * the two ends of a message cannot be paired, so ONE MESSAGE CAN BE TWO ROWS
 * and the ends must never be added up.
 *
 * THE RECIPIENT. `recipient_kind` says what `to` is; on more than half of the
 * calls it is absent and the shape of `to` decides: `main`, an agent id, an
 * address, else a name. An ADDRESS (a path, a socket, `scheme:rest`,
 * `host:port`) names a place on the machine or the network, so it is read for
 * its kind and dropped; so is whatever a `to` recorded as a `session` holds. A
 * slash or a colon alone makes no address: session titles have both (`Fix: the
 * a/b view`), and a sender can go by its agent type (`plugin:agent`, 5
 * arrivals; no `to` had that shape, so there it is refused). A send to a name whose
 * answer says which agent was woken (`resumedAgentId`, `revivedAgentId`) keeps
 * that agent's id beside the name.
 *
 * WHAT IS READ, and nothing else: of a call its `id`, `to` and
 * `recipient_kind`; of its answer `success`, `msg_id` and the two agent ids; of
 * an arrival `uuid`, `timestamp` and, inside `origin`, `kind`, `from`,
 * `senderTaskId`, `name`, `msg_id`, `handback` and `handbackToolUseId`. The
 * message, its summary and a handback's report never leave this module. A name
 * is handed on VERBATIM; what may be stored of it is the label rule's to say.
 *
 * NEVER AN EDGE OF THE TREE: a message creates no agent and moves none.
 *
 * Attribution is the owner of the transcript the record sits in, sent messages
 * through `tool-calls.ts`, arrivals through `owned-records.ts`. Left out and
 * counted: a call with no readable instant and the arrivals that module counts.
 *
 * Pure: no I/O, never throws.
 */
import { asRecord, ownedRecords, type JsonRecord, type OwnedTranscript } from './owned-records';
import { recordUuid } from './record-uuid';
import type { ParsedToolCall } from './tool-calls';

/** What the other end is; `parent` is a handback's recipient. */
export type MessagePeerKind = 'agent' | 'name' | 'session' | 'main' | 'parent';

/** One end of a message, as the session holding it recorded it. */
export interface ParsedAgentMessage {
  /** The call's id for a sent message, the record's `uuid` for a received one. */
  readonly id: string;
  readonly direction: 'sent' | 'received';
  readonly kind: 'message' | 'handback';
  /** The agent of THIS session that sent or received it; null for the main agent. */
  readonly agentId: string | null;
  readonly occurredAt: string;
  /** Null when the record does not say. */
  readonly peerKind: MessagePeerKind | null;
  /** The other end's agent id, where one was recorded. */
  readonly peerAgentId: string | null;
  /** The name it was addressed by, or gave itself; verbatim. */
  readonly peerName: string | null;
  /** The id both ends of a message share; null when none was recorded. */
  readonly matchKey: string | null;
  /** Of a sent message: whether its answer says it was delivered. */
  readonly delivered: boolean | null;
}

export interface ParsedAgentMessages {
  readonly messages: readonly ParsedAgentMessage[];
  readonly unreadable: number;
}

const SEND = 'SendMessage';
const HANDBACK = 'SubagentHandback';
const AGENT_ID = /^a[0-9a-f]{16}$/;
const CALL_ID = /^[\x21-\x7e]{1,128}$/;
/** Characters that draw nothing: the label storage rule drops them, so they must not hide an address. */
const UNSEEN = /[\p{Cc}\p{Cf}\p{Default_Ignorable_Code_Point}]+/gu;
/** A path, a socket file or `host:port`. */
const PLACE = /^(?:[/~\\]|\.{1,2}(?:[/\\]|$)|[^\s/\\]*\\)|\.sock$|^\S+:\d+$/i;
/** `scheme:rest`, a drive letter included. A title has a space after its colon. */
const SCHEME = /^[a-z][a-z0-9+.-]*:\S/i;
/** The one form with a scheme's shape that names a correspondent: the agent type of a plugin. */
const PLUGIN_AGENT = /^[a-z][\w-]+:[a-z][\w-]*$/i;
const TRANSPORT =
  /^(?:uds|unix|bridge|tcp|udp|tls|ssl|ssh|pipe|npipe|vsock|file|fd|https?|wss?|localhost):/i;
const RECIPIENT_KINDS = ['agent', 'name', 'session', 'main'] as const;

function agentIdOf(value: unknown): string | null {
  return typeof value === 'string' && AGENT_ID.test(value) ? value : null;
}

function seen(value: string): string {
  return value.replace(UNSEEN, '').trim();
}

function isAddress(value: string): boolean {
  const text = seen(value);
  return PLACE.test(text) || SCHEME.test(text);
}

/** A name to be written to. */
function recipientName(to: unknown): string | null {
  return typeof to === 'string' && seen(to) !== '' && !isAddress(to) ? to : null;
}

/** The name a sender gave itself, which can be its agent type. */
function senderName(name: unknown): string | null {
  if (typeof name !== 'string') return null;
  const text = seen(name);
  return PLUGIN_AGENT.test(text) && !TRANSPORT.test(text) ? name : recipientName(name);
}

function kindByShape(to: unknown): MessagePeerKind | null {
  if (typeof to !== 'string' || seen(to) === '') return null;
  if (to === 'main') return 'main';
  if (agentIdOf(to) !== null) return 'agent';
  return isAddress(to) ? 'session' : 'name';
}

function blocksOf(record: JsonRecord): readonly JsonRecord[] {
  const content = asRecord(record['message'])?.['content'];
  return Array.isArray(content)
    ? content.map(asRecord).filter((block): block is JsonRecord => block !== undefined)
    : [];
}

/** The input of every `SendMessage` call and the detail of every answer, by call id. */
function sendDetails(transcripts: readonly OwnedTranscript[]): {
  readonly inputs: ReadonlyMap<unknown, JsonRecord>;
  readonly answers: ReadonlyMap<unknown, JsonRecord>;
} {
  const inputs = new Map<unknown, JsonRecord>();
  const answers = new Map<unknown, JsonRecord>();
  for (const { records } of transcripts) {
    for (const raw of records) {
      const record = asRecord(raw);
      if (record?.['type'] === 'assistant') {
        for (const block of blocksOf(record)) {
          const input = asRecord(block['input']);
          if (block['name'] === SEND && input !== undefined) inputs.set(block['id'], input);
        }
      } else if (record?.['type'] === 'user') {
        const detail = asRecord(record['toolUseResult']);
        if (detail === undefined) continue;
        const results = blocksOf(record).filter((block) => block['type'] === 'tool_result');
        // One detail beside several results belongs to none of them for sure.
        if (results.length === 1) answers.set(results[0]!['tool_use_id'], detail);
      }
    }
  }
  return { inputs, answers };
}

type Peer = Pick<
  ParsedAgentMessage,
  'peerKind' | 'peerAgentId' | 'peerName' | 'matchKey' | 'delivered'
>;

function recipientOf(input: JsonRecord | undefined, answer: JsonRecord | undefined): Peer {
  const to = input?.['to'];
  const recorded = input?.['recipient_kind'];
  const peerKind = RECIPIENT_KINDS.find((kind) => kind === recorded) ?? kindByShape(to);
  const addressed = agentIdOf(to);
  const success = answer?.['success'];
  return {
    peerKind,
    peerAgentId:
      addressed ?? agentIdOf(answer?.['resumedAgentId']) ?? agentIdOf(answer?.['revivedAgentId']),
    peerName:
      addressed === null && peerKind !== 'main' && peerKind !== 'session'
        ? recipientName(to)
        : null,
    matchKey: recordUuid(answer?.['msg_id']),
    delivered: typeof success === 'boolean' ? success : null,
  };
}

function handbackOf(toolUseId: string): Peer {
  return {
    peerKind: 'parent',
    peerAgentId: null,
    peerName: null,
    matchKey: toolUseId,
    delivered: null,
  };
}

function arrivalOf(record: JsonRecord): (Peer & Pick<ParsedAgentMessage, 'kind'>) | undefined {
  const attachment = asRecord(record['attachment']);
  const holder =
    record['type'] === 'user'
      ? record
      : record['type'] === 'attachment' && attachment?.['type'] === 'queued_command'
        ? attachment
        : undefined;
  const origin = asRecord(holder?.['origin']);
  if (origin?.['kind'] !== 'peer') return undefined;
  const from = origin['from'];
  const sender = agentIdOf(origin['senderTaskId']) ?? agentIdOf(from);
  const call = origin['handbackToolUseId'];
  return {
    kind: origin['handback'] === true ? 'handback' : 'message',
    peerKind: sender === null ? kindByShape(from) : 'agent',
    peerAgentId: sender,
    peerName: senderName(origin['name']),
    matchKey:
      recordUuid(origin['msg_id']) ??
      (typeof call === 'string' && CALL_ID.test(call) ? call : null),
    delivered: null,
  };
}

/**
 * Both ends of every message a session recorded. `calls` are the session's own
 * tool calls as `extractToolCalls` attributed them.
 */
export function extractAgentMessages(
  transcripts: readonly OwnedTranscript[],
  calls: readonly ParsedToolCall[],
  forkParents: ReadonlyMap<string, string> = new Map(),
): ParsedAgentMessages {
  const { inputs, answers } = sendDetails(transcripts);
  const messages: ParsedAgentMessage[] = [];
  let unreadable = 0;
  for (const { toolUseId, agentId, name, calledAt } of calls) {
    if (name !== SEND && name !== HANDBACK) continue;
    if (calledAt === null) {
      unreadable += 1;
      continue;
    }
    messages.push({
      id: toolUseId,
      direction: 'sent',
      kind: name === SEND ? 'message' : 'handback',
      agentId,
      occurredAt: calledAt,
      ...(name === SEND
        ? recipientOf(inputs.get(toolUseId), answers.get(toolUseId))
        : handbackOf(toolUseId)),
    });
  }
  const received = ownedRecords(transcripts, forkParents, arrivalOf);
  for (const { uuid, agentId, recordedAt, picked } of received.owned) {
    messages.push({ id: uuid, direction: 'received', agentId, occurredAt: recordedAt, ...picked });
  }
  return { messages, unreadable: unreadable + received.unreadable };
}
