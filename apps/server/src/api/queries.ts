/**
 * WP-U3/WP-U4 - read-only SQL behind the API routes. SELECT statements only:
 * every write path belongs to ingest, never to this layer.
 *
 * Cost discipline (the honesty rules of ux0-design):
 * - every dollar is tokens x a dated `model_pricing` rate - the rate is the
 *   latest row with `effective_from <= occurred_at` for the exact
 *   (model, bucket); nothing is ever invented;
 * - tokens with no resolvable rate (unknown model, missing timestamp, or no
 *   effective price yet) are counted in `unpricedTokens` and contribute $0 -
 *   surfaced, never silently priced;
 * - agents with a NULL status are counted in the `unknown` bucket - an absent
 *   status IS unknown, and hiding it would fake certainty;
 * - trees/DAGs are queries over persisted rows (`agents.parent_agent_id`,
 *   `orchestration_edges`), never a render-time reconstruction, and the edge
 *   `source` provenance is served verbatim.
 *
 * ARC-4 (2026-11-19): this file is now only the public entry point. The reads
 * live in `read-models/`, one module per read model (`sessions`, `cost`, `dag`,
 * `savings`, `changes`, since 2026-12-22 `api-errors` and `throughput`, and
 * since 2026-12-24 `top-agents`)
 * over the pricing fragments in `read-models/shared`. `open-calls`
 * (2026-12-26) reads the tool calls still running and prices nothing;
 * `leakage` (2026-12-26) shares `delegating-sessions` with `savings`;
 * `usage-dimensions` (2026-12-30) splits a window's usage by a stored label;
 * `all-throughput` (2026-12-26) reads one time window of every session;
 * `context` (2026-12-26) reads such a window, or one session, per request;
 * `limit-hits` (2026-12-29) groups the refused requests by the limit they hit;
 * `compactions` (2026-12-29) groups the compactions by session and by agent;
 * `limit-windows` (2026-12-29) works out the usage windows open at one instant;
 * `now` (2026-12-29) answers for this moment without walking the ledger.
 * `hook-health` (2026-12-29) groups the hook runs by hook, session and tool call.
 * `hook-delivery` (2026-12-29) sets the runs of our own hooks beside the events received.
 * `tool-latency` (2026-12-30) times one period's tool calls per tool.
 * `mcp-problems` (2026-12-31) counts one period's pending and failed MCP servers.
 * `tool-denials` (2026-12-31) counts one period's refused tool calls by refuser and tool.
 * `peer-sessions` (2026-12-31) counts the messages between sessions.
 * `timeline` (2026-12-29) pages one session's tool calls by time.
 * `workflows` (2026-12-30) groups the agents of one session's workflow runs by phase.
 * `prompt-cache` (2026-12-30) dates the end of each live session's prompt cache.
 * Importers keep importing from here; the export list below is the exact set
 * this module exported before the split.
 */
export { COST_USD, pricedCte } from './read-models/shared';
export {
  countSessions,
  getSessionDetail,
  getSessionEvents,
  getSessionTree,
  listSessions,
  type SessionListFilter,
} from './read-models/sessions';
export {
  type CostSummaryFilter,
  type CostSummaryProbe,
  getCostSummary,
  getSessionProjectSlug,
  isUtcDay,
  listSessionCostsAtLeast,
  getSessionCredentialKind,
  type SessionCostRow,
  sessionExists,
} from './read-models/cost';
export { getGlobalDag, type GlobalDagFilter, type GlobalDagProbe } from './read-models/dag';
export { getApiErrorReport } from './read-models/api-errors';
export { getSessionThroughput, type ThroughputProbe } from './read-models/throughput';
export { getThroughput } from './read-models/all-throughput';
export { type ContextScope, getContext, sessionHasAgent } from './read-models/context';
export { getLimitHits } from './read-models/limit-hits';
export { type CompactionScope, getCompactions } from './read-models/compactions';
export { getLimitWindows } from './read-models/limit-windows';
export { getNow } from './read-models/now';
export { getHookHealth, type HookScope } from './read-models/hook-health';
export { getToolLatency, type ToolLatencyScope } from './read-models/tool-latency';
export { getMcpProblems, type McpProblemsScope } from './read-models/mcp-problems';
export { getToolDenials, type ToolDenialsScope } from './read-models/tool-denials';
export { getPeerSessions, type PeerSessionsScope } from './read-models/peer-sessions';
export { getHookDelivery } from './read-models/hook-delivery';
export { getTopAgents } from './read-models/top-agents';
export { listOpenToolCalls } from './read-models/open-calls';
export { listPromptCaches } from './read-models/prompt-cache';
export { getSessionTools } from './read-models/session-tools';
export { getSessionTimeline } from './read-models/timeline';
export { getSessionWorkflows } from './read-models/workflows';
export { getSessionDurations } from './read-models/session-durations';
export { getSessionGit } from './read-models/session-git';
export { getSessionLineage } from './read-models/session-lineage';
export { getSessionPrompts } from './read-models/session-prompts';
export { getSessionMessages } from './read-models/session-messages';
export { type DelegationLeakageProbe, getDelegationLeakage } from './read-models/leakage';
export { getUsageByDimension } from './read-models/usage-dimensions';
export {
  type AggregateDelegationSavingsOptions,
  type DelegationSavingsProbe,
  getAggregateDelegationSavings,
} from './read-models/savings';
export {
  assertChangesInvariants,
  getChanges,
  ISO_INSTANT_PATTERN,
  normalizeSinceInstant,
} from './read-models/changes';
