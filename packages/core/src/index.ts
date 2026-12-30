/**
 * @agenthropic/core — domain logic (parser contract, cost engine, DAG rules).
 * Server/web-import-free by design (WP-F1): only `@agenthropic/shared` and
 * the standard library, pure data-in/data-out.
 */
export const CORE_PACKAGE_NAME = '@agenthropic/core';

export { dedupeUsageByMessageId, UsageConflictError } from './usage/dedupe';
export {
  computeCostUsd,
  hasLongPromptRate,
  isLongPrompt,
  priceUsage,
  PricingError,
} from './cost/compute-cost';
export type { PricedUsage } from './cost/compute-cost';
export {
  reconcileCostState,
  COST_STATE_TOLERANCE,
  COST_STATE_VERDICTS,
} from './cost/reconcile-cost-state';
export type {
  CostStateReconciliation,
  CostStateUnverifiableReason,
  CostStateVerdict,
  ModelCostStateReconciliation,
  ReconcileSpan,
} from './cost/reconcile-cost-state';
export { extractCostState } from './parser/cost-state';
export { AI_TITLE_RECORD_TYPE, extractSessionTitle } from './parser/session-title';
export { extractCredentialKind, REQUEST_ROUTE_RECORD_TYPE } from './parser/credential-kind';
export type { CredentialKind } from './parser/credential-kind';
export { extractHookRuns, hookLabel } from './parser/hook-runs';
export type { ParsedHookRun, ParsedHookRuns } from './parser/hook-runs';
export { extractAgentMessages } from './parser/agent-messages';
export type {
  MessagePeerKind,
  ParsedAgentMessage,
  ParsedAgentMessages,
} from './parser/agent-messages';
export { extractMcpProblems } from './parser/mcp-problems';
export type { ParsedMcpProblem, ParsedMcpProblems } from './parser/mcp-problems';
export { extractPromptFacts } from './parser/message-facts';
export type {
  ParsedMessageFacts,
  ParsedPrompt,
  ParsedPromptFacts,
  PromptOrigin,
} from './parser/message-facts';
export { extractSessionDurations } from './parser/session-durations';
export type { ParsedSessionDurations } from './parser/session-durations';
export { extractSessionLineage } from './parser/session-lineage';
export type {
  ParsedSessionLineage,
  ParsedSessionSource,
  SessionRelation,
} from './parser/session-lineage';
export { extractToolDenials } from './parser/tool-denials';
export type { ParsedToolDenial, ParsedToolDenials, ToolDenialKind } from './parser/tool-denials';
export { extractIdentityRecords } from './parser/identity-records';
export type {
  GitOperationKind,
  ParsedGitOperation,
  ParsedPullRequest,
} from './parser/identity-records';
export { extractUsageAttribution } from './parser/usage-attribution';
export type {
  ParsedUsageAttribution,
  UsageAttributionTranscript,
  UsageEffort,
  UsageRequestSource,
} from './parser/usage-attribution';
export { extractUsageLimits } from './parser/usage-limits';
export type {
  ParsedLimitRefusal,
  ParsedUsageLimit,
  ParsedUsageLimits,
  ParsedUsageSnapshot,
} from './parser/usage-limits';
export { API_ERROR_SUBTYPE, extractApiErrors } from './parser/api-errors';
export type { ApiErrorTranscript, ParsedApiError, ParsedApiErrors } from './parser/api-errors';
export { extractToolCalls, MAX_TOOL_USE_ID_LENGTH } from './parser/tool-calls';
export type { ParsedToolCall, ParsedToolCalls, ToolCallTranscript } from './parser/tool-calls';
export type { CostStateModelUsage, CostStateSnapshot, ParsedCostState } from './parser/cost-state';
export { computeCompactionAwareCost } from './cost/compaction-repricing';
export type { CompactionSegment, CompactionRepricingResult } from './cost/compaction-repricing';
export { computeDelegationSavings } from './cost/delegation-savings';
export type {
  DelegationSavingsOptions,
  AgentDelegationSavings,
  DelegationSavingsResult,
} from './cost/delegation-savings';
export { groupSiblingsIntoWaves, DEFAULT_WAVE_THRESHOLD_MS } from './dag/waves';
export { canonicalizeTimestamp } from './time';
export {
  parseSession,
  peekSubstrateSessionId,
  SubstrateError,
  classifyRelativePath,
} from './parser/parse-session';
export { extractCompactionBoundaries, extractCompactions } from './parser/compaction';
export { AGENT_OUTCOME_CAUSES, classifyAgentOutcomeCause } from './parser/agent-outcome';
export type { AgentRunEvidence, AgentRunSource, AgentRunVerdict } from './parser/agent-outcome';
export type { CompactionBoundary, ParsedCompaction, ParsedCompactions } from './parser/compaction';
export type { TokenBuckets, UsageRow, DedupedUsage, PricingEntry, SiblingWave } from './types';
export { LEGACY_EXPLORE_EDGE_SOURCE, PROMPT_ID_EDGE_SOURCE } from './parser/types';
export type {
  ParsedSession,
  ParsedSessionWorkflowAgent,
  ParsedSessionWorkflowRun,
  ParsedAgent,
  ParsedAgentOutcome,
  ParsedAgentSpawn,
  ParsedEdge,
  ParsedEdgeSource,
  ParsedAgentType,
} from './parser/types';
export type { SessionSubstrate, SubstrateFile } from './parser/substrate';
export {
  censusFormat,
  KNOWN_CACHE_CREATION_KEYS,
  KNOWN_RECORD_TYPES,
  KNOWN_USAGE_KEYS,
  MISSING_RECORD_TYPE,
  PRICED_USAGE_VALUES,
  SERVER_TOOL_USE_KEY,
  UNVERSIONED,
} from './parser/format-census';
export type { CensusFile, FormatCensus, VersionFormatCensus } from './parser/format-census';
