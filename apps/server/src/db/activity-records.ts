/**
 * Layouts of the tables of migration 44 (2026-12-30): what each message's
 * tokens were spent on and how long it thought, the prompts of a session, its
 * recorded durations, the messages between agents and sessions, where a session
 * came from, MCP servers that were not ready, and refused tool calls. The
 * columns are explained in the migration.
 *
 * Three writers, chosen by what a row is:
 *  - one transcript record: `insertRecords`, with its ownership rule
 *    ({@link AGENT_MESSAGES}, {@link MCP_SERVER_PROBLEMS}, {@link TOOL_DENIALS});
 *  - a fact about a session or a prompt, which a pass that could not read every
 *    file must not take back: `mergeFacts` ({@link PROMPTS},
 *    {@link SESSION_DURATIONS}, {@link SESSION_LINEAGE});
 *  - a fact about a usage message: `writeMessageRows` ({@link USAGE_MESSAGE_FACTS}).
 */
import type {
  MessagePeerKind,
  PromptOrigin,
  SessionRelation,
  ToolDenialKind,
} from '@agenthropic/core';
import type { FactTable } from './identity-records';
import type { MessageTable } from './message-records';
import { flag, type RecordTable } from './session-records';

/** The prompt and the thinking time of one usage message. */
export interface UsageMessageFactsRow {
  readonly messageId: string;
  readonly promptId: string | null;
  readonly thinkingMs: number | null;
}

export interface PromptRow {
  readonly promptId: string;
  /** Canonical `YYYY-MM-DDTHH:mm:ss.sssZ`, as every instant below. */
  readonly submittedAt: string;
  readonly origin: PromptOrigin | null;
}

/** One per session read, with nulls where it recorded nothing (see the migration). */
export interface SessionDurationsRow {
  readonly wallMs: number | null;
  readonly apiMs: number | null;
  readonly apiWithoutRetriesMs: number | null;
  readonly toolMs: number | null;
}

/** One end of one message between agents or sessions. */
export interface AgentMessageRow {
  readonly id: string;
  readonly direction: 'sent' | 'received';
  readonly kind: 'message' | 'handback';
  /** Resolved: the main agent's id is the session id, never null. As below. */
  readonly agentId: string;
  readonly occurredAt: string;
  readonly peerKind: MessagePeerKind | null;
  readonly peerAgentId: string | null;
  /** After the label storage rule (`ingest/label.ts`). */
  readonly peerName: string | null;
  readonly matchKey: string | null;
  readonly delivered: boolean | null;
}

export interface SessionLineageRow {
  readonly sourceSessionId: string;
  readonly relation: SessionRelation;
  readonly sourceStartedAt: string | null;
}

/** One MCP server named as pending or failed by one record. */
export interface McpServerProblemRow {
  readonly uuid: string;
  readonly state: 'pending' | 'failed';
  readonly ordinal: number;
  readonly agentId: string;
  readonly recordedAt: string;
  readonly server: string | null;
  readonly errorCode: string | null;
  readonly willRetry: boolean | null;
}

export interface ToolDenialRow {
  readonly uuid: string;
  readonly agentId: string;
  readonly deniedAt: string;
  readonly kind: ToolDenialKind;
  readonly decidedBy: 'config' | 'hook' | null;
  readonly toolUseId: string | null;
}

export const USAGE_MESSAGE_FACTS: MessageTable<UsageMessageFactsRow> = {
  table: 'usage_message_facts',
  columns: ['prompt_id', 'thinking_ms'],
  cells: (row) => [row.promptId, row.thinkingMs],
};

export const PROMPTS: FactTable<PromptRow> = {
  table: 'prompts',
  key: ['prompt_id'],
  columns: ['prompt_id', 'submitted_at', 'origin'],
  // A pass without the main transcript sees a later record of the prompt, which
  // must not overwrite the origin that an earlier one names.
  merge: { submitted_at: 'least', origin: { follows: 'submitted_at' } },
  cells: (row) => [row.promptId, row.submittedAt, row.origin],
};

export const SESSION_DURATIONS: FactTable<SessionDurationsRow> = {
  table: 'session_durations',
  key: ['session_id'],
  columns: ['wall_ms', 'api_ms', 'api_without_retries_ms', 'tool_ms'],
  merge: {
    wall_ms: 'together',
    api_ms: 'together',
    api_without_retries_ms: 'together',
    tool_ms: 'together',
  },
  cells: (row) => [row.wallMs, row.apiMs, row.apiWithoutRetriesMs, row.toolMs],
};

export const AGENT_MESSAGES: RecordTable<AgentMessageRow> = {
  table: 'agent_messages',
  columns: [
    'id',
    'direction',
    'kind',
    'agent_id',
    'occurred_at',
    'peer_kind',
    'peer_agent_id',
    'peer_name',
    'match_key',
    'delivered',
  ],
  keyLength: 1,
  cells: (row) => [
    row.id,
    row.direction,
    row.kind,
    row.agentId,
    row.occurredAt,
    row.peerKind,
    row.peerAgentId,
    row.peerName,
    row.matchKey,
    flag(row.delivered),
  ],
};

export const SESSION_LINEAGE: FactTable<SessionLineageRow> = {
  table: 'session_lineage',
  key: ['session_id', 'relation', 'source_session_id'],
  columns: ['relation', 'source_session_id', 'source_started_at'],
  merge: { source_started_at: 'latest' },
  cells: (row) => [row.relation, row.sourceSessionId, row.sourceStartedAt],
};

export const MCP_SERVER_PROBLEMS: RecordTable<McpServerProblemRow> = {
  table: 'mcp_server_problems',
  columns: [
    'uuid',
    'state',
    'ordinal',
    'agent_id',
    'recorded_at',
    'server',
    'error_code',
    'will_retry',
  ],
  keyLength: 3,
  cells: (row) => [
    row.uuid,
    row.state,
    row.ordinal,
    row.agentId,
    row.recordedAt,
    row.server,
    row.errorCode,
    flag(row.willRetry),
  ],
};

export const TOOL_DENIALS: RecordTable<ToolDenialRow> = {
  table: 'tool_denials',
  columns: ['uuid', 'agent_id', 'denied_at', 'kind', 'decided_by', 'tool_use_id'],
  keyLength: 1,
  cells: (row) => [row.uuid, row.agentId, row.deniedAt, row.kind, row.decidedBy, row.toolUseId],
};
