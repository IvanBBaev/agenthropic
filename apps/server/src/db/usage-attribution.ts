/**
 * Layout of `usage_attribution` (migration 43, 2026-12-29): under which
 * skill, for which MCP server and tool, by which agent type, from which request
 * source and at which effort level the tokens of one message were spent.
 *
 * One of the per-message tables: written by `writeMessageRows`, whose module
 * (`db/message-records.ts`) says who owns a row and how two reads of one merge.
 */
import type { MessageTable } from './message-records';

/** The labels of one message, shaped for storage by the normalizer. */
export interface UsageAttributionRow {
  readonly messageId: string;
  readonly skill: string | null;
  readonly plugin: string | null;
  readonly mcpServer: string | null;
  readonly mcpTool: string | null;
  readonly agentType: string | null;
  readonly requestSource: 'sdk' | 'agent:builtin' | 'agent:custom' | null;
  readonly effort: 'low' | 'medium' | 'high' | 'xhigh' | 'max' | null;
}

export const USAGE_ATTRIBUTION: MessageTable<UsageAttributionRow> = {
  table: 'usage_attribution',
  columns: ['skill', 'plugin', 'mcp_server', 'mcp_tool', 'agent_type', 'request_source', 'effort'],
  cells: (row) => [
    row.skill,
    row.plugin,
    row.mcpServer,
    row.mcpTool,
    row.agentType,
    row.requestSource,
    row.effort,
  ],
};
