/**
 * MCP servers that were not ready (2026-12-30): which server a session was
 * still waiting for, or had failed to reach, each time Claude Code wrote down
 * the state of its tools.
 *
 * The state is an attachment of the type `deferred_tools_delta`. MEASURED on
 * the author's corpus (2026-12-30, 5,668 transcripts, keys, codes and counts
 * only, fork copies included): `failedMcpServers` named one server on 2,916
 * records, two on 1,415 and three on 162; `pendingMcpServers` named at least
 * one on about 315. A failed entry holds `name`, `errorCode`, `error` and
 * sometimes `willRetry`; a pending entry is the name alone. The codes were
 * ENOENT, ECONNREFUSED, ENOTFOUND, CONNECTION_CLOSED, CONNECT_TIMEOUT and one
 * more word of the same shape.
 *
 * WHAT IS READ, and nothing else: the record's `uuid` and `timestamp`, the two
 * lists, and of a failed entry its name, code and `willRetry`. `error` is free
 * text and never leaves this module. `needsAuthMcpServers` is not a failure and
 * is not read.
 *
 * AN ENTRY IS AN OBSERVATION, not an attempt: a server that stays down is named
 * again on every such record. An entry whose name is not shaped like a server
 * name keeps its place with a null name, so it is still counted.
 *
 * Attribution, fork copies and unreadable records: see `owned-records.ts`.
 *
 * Pure: no I/O, never throws.
 */
import { asRecord, ownedRecords, type JsonRecord, type OwnedTranscript } from './owned-records';
import { mcpServerName } from './usage-attribution';

/** One server named by one record. */
export interface ParsedMcpProblem {
  /** The record's own `uuid`; with `state` and `ordinal` the dedupe key. */
  readonly uuid: string;
  readonly state: 'pending' | 'failed';
  /** The server's place in the record's list. */
  readonly ordinal: number;
  /** Null for the main transcript (the main agent), else the subagent's hex. */
  readonly agentId: string | null;
  readonly recordedAt: string;
  readonly server: string | null;
  /** Of a failed server: the code, never the message. */
  readonly errorCode: string | null;
  readonly willRetry: boolean | null;
}

export interface ParsedMcpProblems {
  readonly problems: readonly ParsedMcpProblem[];
  readonly unreadable: number;
}

type Problem = Omit<ParsedMcpProblem, 'uuid' | 'agentId' | 'recordedAt'>;

const ERROR_CODE = /^[A-Z][A-Z0-9_]{0,63}$/;

function entries(value: unknown): readonly unknown[] {
  return Array.isArray(value) ? value : [];
}

function problemsOf(record: JsonRecord): readonly Problem[] | undefined {
  const attachment = asRecord(record['attachment']);
  if (record['type'] !== 'attachment' || attachment?.['type'] !== 'deferred_tools_delta') {
    return undefined;
  }
  const pending = entries(attachment['pendingMcpServers']).map((name, ordinal): Problem => ({
    state: 'pending',
    ordinal,
    server: mcpServerName(name),
    errorCode: null,
    willRetry: null,
  }));
  const failed = entries(attachment['failedMcpServers']).map((raw, ordinal): Problem => {
    const entry = asRecord(raw);
    const code = entry?.['errorCode'];
    const willRetry = entry?.['willRetry'];
    return {
      state: 'failed',
      ordinal,
      server: mcpServerName(entry?.['name']),
      errorCode: typeof code === 'string' && ERROR_CODE.test(code) ? code : null,
      willRetry: typeof willRetry === 'boolean' ? willRetry : null,
    };
  });
  // A record that names no server states no problem, readable or not.
  return pending.length + failed.length === 0 ? undefined : [...pending, ...failed];
}

/** Every pending or failed MCP server a session recorded, attributed and deduplicated. */
export function extractMcpProblems(
  transcripts: readonly OwnedTranscript[],
  forkParents: ReadonlyMap<string, string> = new Map(),
): ParsedMcpProblems {
  const { owned, unreadable } = ownedRecords(transcripts, forkParents, problemsOf);
  return {
    problems: owned.flatMap(({ uuid, agentId, recordedAt, picked }) =>
      picked.map((problem) => ({ uuid, agentId, recordedAt, ...problem })),
    ),
    unreadable,
  };
}
