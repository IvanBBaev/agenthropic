/**
 * The browser-safe entry of `@agenthropic/shared`: schemas, DTO types, port
 * types and constants that both the server and the SPA read. ARC-12: nothing
 * reachable from here imports a `node:` module or a test double -
 * `@agenthropic/shared/node` holds the node-only security primitives and
 * `@agenthropic/shared/testing` the in-memory fakes. `test/entry-points.test.ts`
 * walks this module graph and fails if either leaks back in.
 */
export type { TokenBucket, RawEventSource } from './types/enums';
export type * from './ports/event-store';
export type { AlertSinkPort, DeliveryOutcome } from './ports/alert-sink';
export {
  AlertKindSchema,
  AlertTargetKindSchema,
  ALERT_ID_PATTERN,
  TOKEN_REF_PATTERN,
  MAX_ALERTS_PER_MINUTE,
  DEFAULT_ALERTS_PER_MINUTE,
  TelegramTargetConfigSchema,
  CostThresholdRuleConfigSchema,
  StuckAgentRuleConfigSchema,
  ErrorRuleConfigSchema,
  AlertRuleConfigSchema,
  AlertsConfigSchema,
  alertsConfigProblems,
} from './schemas/alerts';
export type {
  AlertKind,
  AlertTargetKind,
  TelegramTargetConfig,
  CostThresholdRuleConfig,
  StuckAgentRuleConfig,
  ErrorRuleConfig,
  AlertRuleConfig,
  AlertsConfig,
  CostThresholdNotification,
  StuckAgentNotification,
  ErrorNotification,
  AlertNotification,
} from './schemas/alerts';
export {
  BASIS_LABEL,
  basisOfKind,
  basisOfTokens,
  credentialTokensOf,
  type MoneyBasis,
} from './money-basis';
export { HealthSchema, VersionFormatDriftSchema } from './schemas/health';
export type {
  FormatDriftDto,
  HealthDto,
  TranscriptRetentionDto,
  VersionFormatDriftDto,
} from './schemas/health';
export {
  nullable,
  ApiErrorSchema,
  SessionRejectedErrorSchema,
  SessionRejectionCodeSchema,
  AgentStatusSchema,
  AgentEndedAsSchema,
  StatusSourceSchema,
  AgentTypeSchema,
  AgentOutcomeCauseSchema,
  OrchestrationEdgeSourceSchema,
  DEFAULT_PAGE_LIMIT,
  MAX_PAGE_LIMIT,
  MAX_PAGE_OFFSET,
  DEFAULT_COST_TOP_N,
  DEFAULT_COST_TOP_BRANCHES,
  MAX_COST_TOP_N,
  DEFAULT_DAG_NODE_LIMIT,
  MAX_DAG_NODE_LIMIT,
} from './schemas/common';
export type {
  ApiErrorDto,
  SessionRejectedErrorDto,
  SessionRejectionCode,
  AgentStatus,
  AgentEndedAs,
  StatusSource,
  AgentType,
  AgentOutcomeCause,
  OrchestrationEdgeSource,
} from './schemas/common';
export {
  ApiErrorClassCountsSchema,
  ApiErrorEventSchema,
  ApiErrorHourSchema,
  ApiErrorKindSchema,
  ApiErrorReportSchema,
  ApiErrorScopeSchema,
  ApiErrorTotalsSchema,
  DEFAULT_API_ERROR_RECENT_N,
  MAX_API_ERROR_HOURS,
  MAX_API_ERROR_KINDS,
  MAX_API_ERROR_RECENT_N,
} from './schemas/api-errors';
export type {
  ApiErrorClassCountsDto,
  ApiErrorEventDto,
  ApiErrorHourDto,
  ApiErrorKindDto,
  ApiErrorReportDto,
  ApiErrorScopeDto,
  ApiErrorTotalsDto,
} from './schemas/api-errors';
export {
  AgentToolSchema,
  AgentToolsSchema,
  SessionToolsResponseSchema,
  ToolCallCountsSchema,
} from './schemas/session-tools';
export type {
  AgentToolDto,
  AgentToolsDto,
  SessionToolsDto,
  ToolCallCountsDto,
} from './schemas/session-tools';
export {
  SessionTimelineResponseSchema,
  TimelineCallSchema,
  TimelineLaneSchema,
  TimelineMarkSchema,
} from './schemas/timeline';
export type {
  SessionTimelineDto,
  TimelineCallDto,
  TimelineLaneDto,
  TimelineMarkDto,
} from './schemas/timeline';
export {
  SessionWorkflowsResponseSchema,
  WorkflowAgentSchema,
  WorkflowPhaseSchema,
  WorkflowRunSchema,
} from './schemas/workflows';
export type {
  SessionWorkflowsDto,
  WorkflowAgentDto,
  WorkflowPhaseDto,
  WorkflowRunDto,
} from './schemas/workflows';
export {
  GitOperationSchema,
  SessionGitResponseSchema,
  SessionPullRequestSchema,
} from './schemas/session-git';
export type { GitOperationDto, SessionGitDto, SessionPullRequestDto } from './schemas/session-git';
export { SessionDurationsResponseSchema } from './schemas/session-durations';
export type { SessionDurationsDto } from './schemas/session-durations';
export { LineageLinkSchema, SessionLineageResponseSchema } from './schemas/session-lineage';
export type { LineageLinkDto, SessionLineageDto } from './schemas/session-lineage';
export {
  PromptFiguresSchema,
  SessionPromptSchema,
  SessionPromptsResponseSchema,
} from './schemas/session-prompts';
export type {
  PromptFiguresDto,
  SessionPromptDto,
  SessionPromptsDto,
} from './schemas/session-prompts';
export {
  MessagePairSchema,
  MessageRecipientSchema,
  MessageSenderSchema,
  SessionMessagesResponseSchema,
} from './schemas/session-messages';
export type {
  MessagePairDto,
  MessageRecipientDto,
  MessageSenderDto,
  SessionMessagesDto,
} from './schemas/session-messages';
export { OpenToolCallSchema } from './schemas/open-calls';
export type { OpenToolCallDto } from './schemas/open-calls';
export { PromptCacheSchema } from './schemas/prompt-cache';
export type { PromptCacheDto, PromptCacheLifetime } from './schemas/prompt-cache';
export {
  AgentNodeSchema,
  AgentSpawnSchema,
  OrchestrationEdgeDtoSchema,
  SessionTreeAgentSchema,
} from './schemas/graph';
export type {
  AgentNodeDto,
  AgentSpawnDto,
  OrchestrationEdgeDto,
  SessionTreeAgentDto,
} from './schemas/graph';
export {
  SessionStatusCountsSchema,
  SessionOutcomeCauseCountsSchema,
  SessionSummarySchema,
  SessionAgentNameSchema,
  SessionCustomTitleSchema,
  SessionTitleSchema,
  SessionListResponseSchema,
  SESSION_SORT_KEYS,
  SessionDetailSchema,
  SessionTreeResponseSchema,
} from './schemas/sessions';
export type {
  SessionStatusCountsDto,
  SessionOutcomeCauseCountsDto,
  SessionSummaryDto,
  SessionListDto,
  SessionSort,
  SessionDetailDto,
  SessionTreeDto,
} from './schemas/sessions';
export {
  CostTotalsSchema,
  ModelCostSchema,
  CredentialKindSchema,
  CredentialTokensSchema,
  CredentialTotalsSchema,
  ModelUsageCostSchema,
  DailyCostSchema,
  SessionCostSchema,
  SessionPartialSchema,
  CostCoverageSchema,
  CostScopeSchema,
  ProjectCostSchema,
  BranchCostSchema,
  BranchBreakdownSchema,
  CostSummaryResponseSchema,
  TokenBucketsSchema,
  CompactionBoundarySchema,
  CompactionSegmentSchema,
  CompactionAnalysisSchema,
  AgentDelegationSavingsSchema,
  DelegationSavingsSchema,
  MAX_AGGREGATE_SKIPPED_SAMPLE,
  AggregateSavingsSkipReasonSchema,
  AggregateSavingsSkipSchema,
  AggregateDelegationSavingsSchema,
  AggregateSavingsScopeSchema,
  MAX_LEAKAGE_AGENT_TYPES,
  DelegationLeakageSchema,
  DelegationLeakageScopeSchema,
  MAIN_AGENT_VALUE,
  USAGE_DIMENSIONS,
  DEFAULT_DIMENSION_DAYS,
  MAX_DIMENSION_VALUES,
  UsageDimensionFiguresSchema,
  UsageByDimensionSchema,
  DEFAULT_TOP_AGENTS,
  MAX_TOP_AGENTS,
  TopAgentSchema,
  TopAgentsSchema,
  TopAgentsScopeSchema,
  CostAnalysisSchema,
  MAX_RECONCILIATION_SAMPLE,
  CostStateVerdictSchema,
  CostStateReasonSchema,
  ModelCostReconciliationSchema,
  SessionCostReconciliationSchema,
  CostReconciliationSchema,
} from './schemas/cost';
export type {
  CostTotalsDto,
  ModelCostDto,
  CredentialKindDto,
  CredentialTokensDto,
  CredentialTotalsDto,
  ModelUsageCostDto,
  DailyCostDto,
  SessionCostDto,
  SessionPartialDto,
  CostCoverageDto,
  CostScopeDto,
  ProjectCostDto,
  BranchCostDto,
  BranchBreakdownDto,
  CostSummaryDto,
  TokenBucketsDto,
  CompactionBoundaryDto,
  CompactionSegmentDto,
  CompactionAnalysisDto,
  AgentDelegationSavingsDto,
  DelegationSavingsDto,
  AggregateSavingsSkipReason,
  AggregateSavingsSkipDto,
  AggregateDelegationSavingsDto,
  AggregateSavingsScopeDto,
  DelegationLeakageDto,
  UsageDimension,
  UsageDimensionFiguresDto,
  UsageByDimensionDto,
  TopAgentDto,
  TopAgentsDto,
  TopAgentsScopeDto,
  CostAnalysisDto,
  CostStateVerdictDto,
  ModelCostReconciliationDto,
  SessionCostReconciliationDto,
  CostReconciliationDto,
} from './schemas/cost';
export {
  HookEventTimeSourceSchema,
  SessionHookEventSchema,
  SessionEventsResponseSchema,
} from './schemas/events';
export type { HookEventTimeSource, SessionHookEventDto, SessionEventsDto } from './schemas/events';
export {
  MAX_THROUGHPUT_BUCKETS,
  ThroughputTokensSchema,
  ThroughputAgentSchema,
  ThroughputCellSchema,
  ThroughputBucketSchema,
  ThroughputPeakSchema,
  SessionThroughputSchema,
  ThroughputMinuteSchema,
  AllThroughputBucketSchema,
  ThroughputSchema,
} from './schemas/throughput';
export type {
  ThroughputTokensDto,
  ThroughputAgentDto,
  ThroughputCellDto,
  ThroughputBucketDto,
  ThroughputPeakDto,
  SessionThroughputDto,
  ThroughputMinuteDto,
  AllThroughputBucketDto,
  ThroughputDto,
} from './schemas/throughput';
export {
  ContextTokensSchema,
  ContextWindowSchema,
  ContextRequestSchema,
  ContextAgentSchema,
  ContextSchema,
} from './schemas/context';
export type {
  ContextTokensDto,
  ContextWindowDto,
  ContextRequestDto,
  ContextAgentDto,
  ContextDto,
} from './schemas/context';
export {
  LimitOverageSchema,
  LimitHitAgentSchema,
  LimitHitSchema,
  LimitHitsSchema,
} from './schemas/limit-hits';
export type {
  LimitOverageDto,
  LimitHitAgentDto,
  LimitHitDto,
  LimitHitsDto,
} from './schemas/limit-hits';
export { NowActivitySchema, NowTodaySchema, NowSessionSchema, NowSchema } from './schemas/now';
export type { NowActivityDto, NowTodayDto, NowSessionDto, NowDto } from './schemas/now';
export {
  CompactionDroppedSchema,
  CompactionDurationSchema,
  CompactionSessionSchema,
  CompactionAgentSchema,
  CompactionsSchema,
} from './schemas/compactions';
export type {
  CompactionDroppedDto,
  CompactionDurationDto,
  CompactionSessionDto,
  CompactionAgentDto,
  CompactionsDto,
} from './schemas/compactions';
export {
  LimitAnchorSchema,
  LimitWindowSchema,
  LimitSnapshotRowSchema,
  LimitWindowsSchema,
} from './schemas/limit-windows';
export type {
  LimitAnchorDto,
  LimitWindowDto,
  LimitSnapshotRowDto,
  LimitWindowsDto,
} from './schemas/limit-windows';
export {
  HookTimeSchema,
  HookGroupSchema,
  HookSessionSchema,
  HookToolCallSchema,
  HookHealthSchema,
} from './schemas/hook-health';
export type {
  HookTimeDto,
  HookGroupDto,
  HookSessionDto,
  HookToolCallDto,
  HookHealthDto,
} from './schemas/hook-health';
export { HookDeliveryRowSchema, HookDeliverySchema } from './schemas/hook-delivery';
export type { HookDeliveryRowDto, HookDeliveryDto } from './schemas/hook-delivery';
export {
  ToolLatencyRowSchema,
  SlowToolCallSchema,
  ToolLatencySchema,
} from './schemas/tool-latency';
export type { ToolLatencyRowDto, SlowToolCallDto, ToolLatencyDto } from './schemas/tool-latency';
export { McpServerProblemsSchema, McpProblemsSchema } from './schemas/mcp-problems';
export type { McpServerProblemsDto, McpProblemsDto } from './schemas/mcp-problems';
export { ToolDenialRowSchema, ToolRefusalSchema, ToolDenialsSchema } from './schemas/tool-denials';
export type { ToolDenialRowDto, ToolRefusalDto, ToolDenialsDto } from './schemas/tool-denials';
export {
  PeerSessionRefSchema,
  PeerSessionPairSchema,
  PeerSessionsSchema,
} from './schemas/peer-sessions';
export type {
  PeerSessionRefDto,
  PeerSessionPairDto,
  PeerSessionsDto,
} from './schemas/peer-sessions';
export {
  DAG_RANGE_KEYS,
  DagCountsSchema,
  DagScopeSchema,
  DagSessionSchema,
  GlobalDagResponseSchema,
} from './schemas/dag';
export type {
  DagCountsDto,
  DagRange,
  DagScopeDto,
  DagSessionDto,
  GlobalDagDto,
} from './schemas/dag';
export {
  SessionChangeKindSchema,
  ChangedSessionSchema,
  ChangeTotalsSchema,
  ChangesCoverageSchema,
  LateIngestedSchema,
  ChangesResponseSchema,
} from './schemas/changes';
export type {
  SessionChangeKind,
  ChangedSessionDto,
  ChangeTotalsDto,
  ChangesCoverageDto,
  LateIngestedDto,
  ChangesDto,
} from './schemas/changes';
export {
  SessionIngestedEventSchema,
  AgentStatusChangedEventSchema,
  IngestFailedEventSchema,
  RealtimeEventSchema,
} from './schemas/realtime';
export type {
  SessionIngestedEvent,
  AgentStatusChangedEvent,
  IngestFailedEvent,
  RealtimeEvent,
} from './schemas/realtime';
export { SERVER_EVENT_TYPES } from './realtime/event-types';
export type { ServerEventType } from './realtime/event-types';
