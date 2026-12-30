/**
 * Usage attribution, read from the assistant records that carry usage
 * (2026-12-27): under which skill, for which MCP server and tool, by which
 * agent type, from which request source and at which effort level a message's
 * tokens were spent.
 *
 * MEASURED on the author's corpus (2026-12-27, 5,440 transcripts, field names,
 * label values and counts only; fork copies included). 848,198 assistant
 * records carried usage; within one transcript, no two records of a message
 * disagreed on a label and none lacked one another had:
 *
 *   field on the usage record   records  values seen
 *   effort                      846,460  medium, high, xhigh, max
 *   attributionAgent            436,041  10
 *   attributionSkill            104,331  15
 *   attributionMcpServer          5,317  11
 *   attributionMcpTool            5,317  52
 *   attributionPlugin               231  1
 *   requestRef                  560,181  an id, see below
 *
 * THE REQUEST SOURCE is not on the usage record. It is `querySource` on the
 * `type: 'api-request'` record whose `id` the usage record's `requestRef`
 * names. 549,321 of the references resolved within their own transcript; 188 more
 * name a request that another transcript of the session records, so a reference
 * is looked up in its own transcript first and then in the session. No request
 * id was recorded with two sources. The counts are for the first lookup:
 *
 *   querySource                 usage records
 *   sdk                         185,904  all on main transcripts
 *   agent:builtin:<type>        263,767  six types
 *   agent:custom                 99,419  the type is not named
 *   agent:custom:<type>             231  plugin agents
 *
 * The type at the end equalled `attributionAgent` on every one of them, so it is
 * not read a second time: `requestSource` is the closed part in front.
 *
 * WHAT IS READ, and nothing else: the fields above, `message.id` (the usage
 * ledger's key), that `message.usage` is an object, and `parentUuid` and `type`
 * for the ledger's own fork rule. `perTurnEffort` is not read: it never
 * disagreed with `effort`, and it is alone only on 1,133 records.
 *
 * VALIDATION. A label is free text from the transcript's point of view, so it is
 * bounded, and a value outside its bound is null, never cut or cleaned:
 * effort and request source are closed sets; the names are at most 100 ASCII
 * characters with no space, no leading dash, dot or separator, and no `//`. An MCP server
 * additionally holds no `/`, so neither a URL nor a path can pass; the one form
 * with spaces is a claude.ai connector's (`claude.ai Some Name`), whose words
 * cannot open with a dash, so no option of a command line passes either.
 *
 * ATTRIBUTION AND IDENTITY are the usage ledger's (parser-spec 5.1 to 5.3): one
 * entry per `message.id`, owned by the transcript it sits on, `agentId: null`
 * for the main one, in the ledger's order. A message with usage and no label is
 * an entry of nulls, so the entries and `parseSession`'s usage match one to one:
 * 441,701 of 441,701 messages over 554 sessions (2026-12-29), same owner and same
 * order. Without `forkParents`, 188 messages of 4 sessions get another owner.
 * Labels on a record without usage are not read: there are no tokens to name.
 *
 * FORK COPIES follow the ledger too: a copy at the head of a `fork-context-ref`
 * fork, or on an inline fork whose resolved parent has the message, belongs to
 * the original. Where the ledger throws (one message on two unrelated agents)
 * this reader keeps the first transcript's and leaves the complaint to it.
 *
 * Pure: no I/O, never throws.
 */

/** The effort levels Claude Code offers. */
export type UsageEffort = 'low' | 'medium' | 'high' | 'xhigh' | 'max';

/** Who issued the request: the session's own loop, or a built-in or custom agent. */
export type UsageRequestSource = 'sdk' | 'agent:builtin' | 'agent:custom';

/** The labels of one usage-bearing message; null is "not recorded", never "none". */
export interface ParsedUsageAttribution {
  /** The usage ledger's key. */
  readonly messageId: string;
  /** Null for the main transcript (the main agent), else the subagent's hex - like usage. */
  readonly agentId: string | null;
  /** The skill the message ran under. */
  readonly skill: string | null;
  /** The plugin the skill or agent came from. */
  readonly plugin: string | null;
  /** The MCP server's name, never its address or command. */
  readonly mcpServer: string | null;
  readonly mcpTool: string | null;
  /** The agent type the record itself names; absent for a user-defined agent. */
  readonly agentType: string | null;
  readonly requestSource: UsageRequestSource | null;
  readonly effort: UsageEffort | null;
}

/** The slice of a transcript this reader needs - the parser's own `Transcript`. */
export interface UsageAttributionTranscript {
  /** `sessionId` for the main transcript, the hex for an agent transcript. */
  readonly owner: string;
  readonly isMain: boolean;
  readonly records: readonly unknown[];
}

type JsonRecord = Record<string, unknown>;

type Labels = Omit<ParsedUsageAttribution, 'messageId' | 'agentId'>;

const MAX_NAME = 100;

/** Name characters in segments joined by a single `:` or `/` (`plugin:name`, `dir/sub:name`). */
const NAME = /^(?=[\w%@])[\w%@.-]+(?:[:/][\w%@.-]+)*$/;

/** The same without `/`. */
const SERVER_NAME = /^(?=[\w%@])[\w%@.-]+(?::[\w%@.-]+)*$/;

/** A claude.ai connector: the only server names that hold spaces. */
const CONNECTOR_NAME = /^claude\.ai(?: [A-Za-z0-9][\w.-]*)+$/;

const EFFORTS: ReadonlySet<unknown> = new Set<UsageEffort>([
  'low',
  'medium',
  'high',
  'xhigh',
  'max',
]);

/** `querySource`, with the agent type it may end in. */
const QUERY_SOURCE = /^(?:(sdk)|(agent:(?:builtin|custom))(?::.*)?)$/;

function asRecord(value: unknown): JsonRecord | undefined {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
    ? (value as JsonRecord)
    : undefined;
}

/** `value` when it is a short string of one of the shapes; null otherwise. */
function named(value: unknown, ...shapes: readonly RegExp[]): string | null {
  return typeof value === 'string' &&
    value.length <= MAX_NAME &&
    shapes.some((shape) => shape.test(value))
    ? value
    : null;
}

function requestSourceOf(querySource: unknown): UsageRequestSource | null {
  if (typeof querySource !== 'string') return null;
  const match = QUERY_SOURCE.exec(querySource);
  return ((match?.[1] ?? match?.[2]) as UsageRequestSource | undefined) ?? null;
}

/** A record the usage ledger bills, with its `message.id`; undefined for any other. */
function usageRecord(raw: unknown): { record: JsonRecord; messageId: string } | undefined {
  const record = asRecord(raw);
  if (record?.['type'] !== 'assistant') return undefined;
  const message = asRecord(record['message']);
  const messageId = message?.['id'];
  return typeof messageId === 'string' && asRecord(message?.['usage']) !== undefined
    ? { record, messageId }
    : undefined;
}

/** The owners of every transcript that carries usage for each message. */
function ownersByMessage(
  transcripts: readonly UsageAttributionTranscript[],
): Map<string, Set<string>> {
  const owners = new Map<string, Set<string>>();
  for (const { owner, records } of transcripts) {
    for (const raw of records) {
      const messageId = usageRecord(raw)?.messageId;
      if (messageId === undefined) continue;
      const known = owners.get(messageId);
      if (known === undefined) owners.set(messageId, new Set([owner]));
      else known.add(owner);
    }
  }
  return owners;
}

/** Add the source of every request one transcript records, by request id. */
function addSources(
  sources: Map<unknown, UsageRequestSource>,
  records: readonly unknown[],
): Map<unknown, UsageRequestSource> {
  for (const raw of records) {
    const record = asRecord(raw);
    if (record?.['type'] !== 'api-request' || typeof record['id'] !== 'string') continue;
    const source = requestSourceOf(record['querySource']);
    if (source !== null) sources.set(record['id'], source);
  }
  return sources;
}

/** An MCP server's name; null for anything that is not shaped like one (see VALIDATION). */
export function mcpServerName(value: unknown): string | null {
  return named(value, SERVER_NAME, CONNECTOR_NAME);
}

/** Whether the transcript opens with the reference a forked subagent's does. */
function opensWithForkReference(records: readonly unknown[]): boolean {
  return (
    asRecord(records.find((raw) => asRecord(raw) !== undefined))?.['type'] === 'fork-context-ref'
  );
}

function labelsOf(record: JsonRecord, requestSource: UsageRequestSource | null): Labels {
  const effort = record['effort'];
  return {
    skill: named(record['attributionSkill'], NAME),
    plugin: named(record['attributionPlugin'], NAME),
    mcpServer: mcpServerName(record['attributionMcpServer']),
    mcpTool: named(record['attributionMcpTool'], NAME),
    agentType: named(record['attributionAgent'], NAME),
    requestSource,
    effort: EFFORTS.has(effort) ? (effort as UsageEffort) : null,
  };
}

/** The labels already read, with what they lack taken from a later record of the message. */
function filled(first: ParsedUsageAttribution, later: Labels): ParsedUsageAttribution {
  return {
    messageId: first.messageId,
    agentId: first.agentId,
    skill: first.skill ?? later.skill,
    plugin: first.plugin ?? later.plugin,
    mcpServer: first.mcpServer ?? later.mcpServer,
    mcpTool: first.mcpTool ?? later.mcpTool,
    agentType: first.agentType ?? later.agentType,
    requestSource: first.requestSource ?? later.requestSource,
    effort: first.effort ?? later.effort,
  };
}

/** One record the usage ledger bills, with the message and the owner it bills it to. */
export interface OwnedUsageRecord {
  readonly record: Readonly<Record<string, unknown>>;
  readonly messageId: string;
  /** Null for the main transcript (the main agent), else the subagent's hex. */
  readonly agentId: string | null;
  readonly transcript: UsageAttributionTranscript;
}

/**
 * Every usage-bearing record of a session in the ledger's order, copies left
 * out, so whatever is read per message agrees with the ledger on its owner. A
 * message's records all come from one transcript.
 */
export function ownedUsageRecords(
  transcripts: readonly UsageAttributionTranscript[],
  forkParents: ReadonlyMap<string, string>,
): OwnedUsageRecord[] {
  const owners = ownersByMessage(transcripts);
  const ownerOf = new Map<string, string | null>();
  const owned: OwnedUsageRecord[] = [];
  for (const transcript of transcripts) {
    const { owner, isMain, records } = transcript;
    const agentId = isMain ? null : owner;
    const isFork = opensWithForkReference(records);
    const forkParent = forkParents.get(owner);
    for (const raw of records) {
      const usage = usageRecord(raw);
      if (usage === undefined) continue;
      const { record, messageId } = usage;
      // This transcript is always among them, so a second one means a copy.
      const holders = owners.get(messageId)!;
      if (isFork && record['parentUuid'] === null && holders.size > 1) continue;
      if (forkParent !== undefined && holders.has(forkParent)) continue;
      const known = ownerOf.get(messageId);
      if (known !== undefined && known !== agentId) continue;
      ownerOf.set(messageId, agentId);
      owned.push({ record, messageId, agentId, transcript });
    }
  }
  return owned;
}

/**
 * The attribution labels of every usage-bearing message of a session, one entry
 * per usage ledger row and in its order. `forkParents` maps an inline fork's hex
 * to its resolved parent agent id (the parser's own map, see `parseSession`).
 */
export function extractUsageAttribution(
  transcripts: readonly UsageAttributionTranscript[],
  forkParents: ReadonlyMap<string, string> = new Map(),
): ParsedUsageAttribution[] {
  const entries = new Map<string, ParsedUsageAttribution>();
  const sessionSources = new Map<unknown, UsageRequestSource>();
  const sourcesByTranscript = new Map<
    UsageAttributionTranscript,
    Map<unknown, UsageRequestSource>
  >();
  for (const transcript of transcripts) {
    addSources(sessionSources, transcript.records);
    sourcesByTranscript.set(transcript, addSources(new Map(), transcript.records));
  }
  for (const { record, messageId, agentId, transcript } of ownedUsageRecords(
    transcripts,
    forkParents,
  )) {
    const request = record['requestRef'];
    const labels = labelsOf(
      record,
      sourcesByTranscript.get(transcript)!.get(request) ?? sessionSources.get(request) ?? null,
    );
    const known = entries.get(messageId);
    entries.set(
      messageId,
      known === undefined ? { messageId, agentId, ...labels } : filled(known, labels),
    );
  }
  return [...entries.values()];
}
