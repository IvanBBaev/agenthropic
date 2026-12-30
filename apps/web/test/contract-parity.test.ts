/**
 * QA-11 + ARC-10: the web <-> server contract, checked at runtime.
 *
 * `src/dto.ts` is an erased `import type` bridge and `src/dto-guards.ts`
 * hand-mirrors the shared TypeBox schemas, both on purpose: the browser bundle
 * carries no validator library. The price is that nothing at runtime tied the
 * three shapes together - the server's schemas, the guards, and the fixture
 * builders every view test is written against. TypeBox is a devDependency
 * here, so these checks cost the bundle nothing.
 *
 * Three claims, each against the real `@agenthropic/shared` schemas:
 *   1. every fixture builder produces a schema-valid DTO, so view tests cannot
 *      drift onto a shape the server is not allowed to send;
 *   2. the payloads the server actually sent in the P0 proof (recorded by
 *      `apps/server/test/p0/p0-five-daily-questions.test.ts` as file
 *      snapshots) are schema-valid and pass the guards;
 *   3. the guards are never STRICTER than the contract. They are deliberately
 *      looser (rule 1 "shape, not sanity" and rule 2 "defer to a renderer that
 *      is already honest", see dto-guards.ts), so equality is not the claim.
 *      The claim is the direction that turns into a blackout when it breaks:
 *      a payload the guard refuses must be one the schema refuses too. Every
 *      single-leaf mutation of every guarded payload is checked for it.
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import type { TSchema } from '@sinclair/typebox';
import { Value } from '@sinclair/typebox/value';
import {
  AgentDelegationSavingsSchema,
  AgentNodeSchema,
  AgentSpawnSchema,
  AgentToolSchema,
  AgentToolsSchema,
  AggregateDelegationSavingsSchema,
  ApiErrorEventSchema,
  ApiErrorHourSchema,
  ApiErrorKindSchema,
  ApiErrorReportSchema,
  SessionToolsResponseSchema,
  SessionDurationsResponseSchema,
  SessionGitResponseSchema,
  SessionPromptsResponseSchema,
  MessagePairSchema,
  SessionMessagesResponseSchema,
  SessionLineageResponseSchema,
  SessionTimelineResponseSchema,
  SessionWorkflowsResponseSchema,
  ToolCallCountsSchema,
  BranchBreakdownSchema,
  BranchCostSchema,
  ChangedSessionSchema,
  ChangesResponseSchema,
  CompactionSegmentSchema,
  CostAnalysisSchema,
  CostReconciliationSchema,
  CostScopeSchema,
  CostSummaryResponseSchema,
  CredentialTokensSchema,
  GlobalDagResponseSchema,
  OpenToolCallSchema,
  OrchestrationEdgeDtoSchema,
  ProjectCostSchema,
  PromptCacheSchema,
  SessionCostSchema,
  SessionCostReconciliationSchema,
  SessionDetailSchema,
  TokenBucketsSchema,
  SessionEventsResponseSchema,
  SessionHookEventSchema,
  SessionListResponseSchema,
  SessionOutcomeCauseCountsSchema,
  SessionPartialSchema,
  SessionStatusCountsSchema,
  SessionSummarySchema,
  ContextRequestSchema,
  ContextSchema,
  LimitHitSchema,
  CompactionAgentSchema,
  CompactionsSchema,
  HookGroupSchema,
  HookDeliveryRowSchema,
  HookDeliverySchema,
  HookHealthSchema,
  SlowToolCallSchema,
  ToolLatencyRowSchema,
  ToolLatencySchema,
  McpProblemsSchema,
  McpServerProblemsSchema,
  ToolDenialRowSchema,
  ToolDenialsSchema,
  ToolRefusalSchema,
  PeerSessionPairSchema,
  PeerSessionsSchema,
  HookSessionSchema,
  HookToolCallSchema,
  LimitHitsSchema,
  LimitWindowSchema,
  LimitWindowsSchema,
  SessionThroughputSchema,
  SessionTreeResponseSchema,
  ThroughputAgentSchema,
  DelegationLeakageSchema,
  UsageByDimensionSchema,
  UsageDimensionFiguresSchema,
  ThroughputSchema,
  TopAgentsSchema,
} from '../../../packages/shared/src/index';
import {
  isAggregateSavings,
  isDelegationLeakage,
  isUsageByDimension,
  isTopAgents,
  isApiErrorReport,
  isChanges,
  isCostAnalysis,
  isCostReconciliation,
  isCostSummary,
  isGlobalDag,
  isSessionDetail,
  isSessionEvents,
  isSessionList,
  isContext,
  isCompactions,
  isHookDelivery,
  isHookHealth,
  isToolLatency,
  isMcpProblems,
  isToolDenials,
  isPeerSessions,
  isLimitHits,
  isLimitWindows,
  isSessionThroughput,
  isThroughput,
  isSessionTools,
  isSessionDurations,
  isSessionGit,
  isSessionPrompts,
  isSessionMessages,
  isSessionLineage,
  isSessionTimeline,
  isSessionWorkflows,
  isSessionTree,
} from '../src/dto-guards';
import * as fixtures from './fixtures';

type Guard = (body: Record<string, unknown>) => boolean;

/** Schema violations as readable `path: message` lines; `[]` means valid. */
function schemaErrors(schema: TSchema, value: unknown): string[] {
  return [...Value.Errors(schema, value)].map((error) => `${error.path}: ${error.message}`);
}

// --- 1. fixture builders -----------------------------------------------------

/**
 * Every DTO builder exported by `fixtures.ts`, with the schema it stands in
 * for and the samples worth checking: the default call, plus a populated one
 * wherever the default leaves a nested array empty (an empty array checks
 * nothing about its element shape).
 */
const BUILDERS: ReadonlyArray<{
  readonly name: keyof typeof fixtures;
  readonly schema: TSchema;
  readonly samples: () => readonly unknown[];
}> = [
  {
    name: 'statusCounts',
    schema: SessionStatusCountsSchema,
    samples: () => [fixtures.statusCounts()],
  },
  {
    name: 'outcomeCauseCounts',
    schema: SessionOutcomeCauseCountsSchema,
    samples: () => [fixtures.outcomeCauseCounts()],
  },
  {
    name: 'sessionSummary',
    schema: SessionSummarySchema,
    samples: () => [
      fixtures.sessionSummary(),
      fixtures.sessionSummary({ partial: fixtures.OVERSIZE_PARTIAL, usageRecordsDropped: 2 }),
    ],
  },
  {
    name: 'sessionList',
    schema: SessionListResponseSchema,
    samples: () => [
      fixtures.sessionList(),
      fixtures.sessionList([fixtures.sessionSummary()], {
        openCalls: [fixtures.openToolCall()],
        promptCaches: [fixtures.promptCache()],
      }),
    ],
  },
  {
    name: 'sessionDetail',
    schema: SessionDetailSchema,
    samples: () => [
      fixtures.sessionDetail(),
      fixtures.sessionDetail({ partial: fixtures.OVERSIZE_PARTIAL, models: [] }),
    ],
  },
  {
    name: 'hookEvent',
    schema: SessionHookEventSchema,
    samples: () => [
      fixtures.hookEvent(),
      fixtures.hookEvent({ agentId: 'agent-main', eventType: null, occurredAt: null }),
    ],
  },
  {
    name: 'sessionEvents',
    schema: SessionEventsResponseSchema,
    samples: () => [fixtures.sessionEvents(), fixtures.sessionEvents({ events: [] })],
  },
  {
    name: 'openToolCall',
    schema: OpenToolCallSchema,
    samples: () => [
      fixtures.openToolCall(),
      fixtures.openToolCall({ agentType: null, tool: null, calledAt: null, openCount: 3 }),
      fixtures.openToolCall({ waitingOnUser: true, waitingSince: '2026-07-29T10:03:00.000Z' }),
    ],
  },
  {
    name: 'promptCache',
    schema: PromptCacheSchema,
    samples: () => [
      fixtures.promptCache(),
      fixtures.promptCache({ lifetimeFrom: 'earlier-write' }),
    ],
  },
  { name: 'agentNode', schema: AgentNodeSchema, samples: () => [fixtures.agentNode()] },
  { name: 'agentSpawn', schema: AgentSpawnSchema, samples: () => [fixtures.agentSpawn()] },
  {
    name: 'orchestrationEdge',
    schema: OrchestrationEdgeDtoSchema,
    samples: () => [fixtures.orchestrationEdge()],
  },
  {
    name: 'sessionTree',
    schema: SessionTreeResponseSchema,
    samples: () => [
      fixtures.sessionTree(),
      fixtures.sessionTree({
        startedAt: null,
        lastActivityAt: null,
        openCalls: [fixtures.openToolCall()],
      }),
      fixtures.sessionTree({
        agents: [
          { ...fixtures.agentNode(), spawn: fixtures.agentSpawn() },
          {
            ...fixtures.agentNode(),
            spawn: fixtures.agentSpawn({ askedBackground: true, isFork: true, spawnDepth: 1 }),
          },
        ],
      }),
    ],
  },
  {
    name: 'globalDag',
    schema: GlobalDagResponseSchema,
    samples: () => [
      fixtures.globalDag(),
      fixtures.globalDag({
        nodes: [fixtures.agentNode()],
        edges: [fixtures.orchestrationEdge()],
        counts: { totalSessions: 1 },
      }),
      fixtures.globalDag({
        nodes: [fixtures.agentNode({ sessionId: 's1' })],
        sessions: [{ id: 's1', title: 'Fix the flaky login test', customTitle: null }],
      }),
      fixtures.globalDag({
        counts: { edgesAcrossScope: 2 },
        scope: { range: 'custom', from: '2026-07-01', status: 'error', q: 'plan' },
      }),
    ],
  },
  {
    name: 'costSummary',
    schema: CostSummaryResponseSchema,
    samples: () => [
      fixtures.costSummary(),
      fixtures.costSummary({ topSessions: [fixtures.sessionCost()] }),
      fixtures.costSummary({
        scope: fixtures.costScope({ from: '2026-07-10', project: 'agenthropic' }),
        perProject: [fixtures.projectCost(), fixtures.projectCost({ projectSlug: null })],
      }),
      fixtures.costSummary({
        branches: fixtures.branchBreakdown({ top: [fixtures.branchCost()], count: 4 }),
      }),
      // Withheld: the per-branch table does not reproduce the cost rollup.
      fixtures.costSummary({ branches: null }),
    ],
  },
  {
    name: 'branchBreakdown',
    schema: BranchBreakdownSchema,
    samples: () => [
      fixtures.branchBreakdown(),
      fixtures.branchBreakdown({
        top: [fixtures.branchCost(), fixtures.branchCost({ gitBranch: null })],
        count: 7,
        withoutBranch: { tokens: 1000, costUsd: 1, unpricedTokens: 0 },
      }),
    ],
  },
  {
    name: 'branchCost',
    schema: BranchCostSchema,
    samples: () => [
      fixtures.branchCost(),
      fixtures.branchCost({ projectSlug: null, gitBranch: null }),
    ],
  },
  {
    name: 'costScope',
    schema: CostScopeSchema,
    samples: () => [
      fixtures.costScope(),
      fixtures.costScope({ from: '2026-07-10', to: '2026-07-12', project: 'agenthropic' }),
    ],
  },
  {
    name: 'projectCost',
    schema: ProjectCostSchema,
    samples: () => [fixtures.projectCost(), fixtures.projectCost({ projectSlug: null })],
  },
  {
    name: 'credentialTokens',
    schema: CredentialTokensSchema,
    samples: () => [fixtures.credentialTokens(), fixtures.credentialTokens({ apiKey: 5 })],
  },
  {
    name: 'tokenSplit',
    schema: TokenBucketsSchema,
    samples: () => [fixtures.tokenSplit(), fixtures.tokenSplit({ cacheRead: 5 })],
  },
  {
    name: 'sessionCost',
    schema: SessionCostSchema,
    samples: () => [
      fixtures.sessionCost(),
      fixtures.sessionCost({ partial: fixtures.OVERSIZE_PARTIAL }),
    ],
  },
  {
    name: 'OVERSIZE_PARTIAL',
    schema: SessionPartialSchema,
    samples: () => [fixtures.OVERSIZE_PARTIAL],
  },
  {
    name: 'aggregateSavings',
    schema: AggregateDelegationSavingsSchema,
    samples: () => [fixtures.aggregateSavings()],
  },
  {
    name: 'costReconciliation',
    schema: CostReconciliationSchema,
    samples: () => [fixtures.costReconciliation()],
  },
  {
    name: 'driftSession',
    schema: SessionCostReconciliationSchema,
    samples: () => [fixtures.driftSession()],
  },
  {
    name: 'delegationLeakage',
    schema: DelegationLeakageSchema,
    samples: () => [fixtures.delegationLeakage()],
  },
  {
    name: 'filledLeakage',
    schema: DelegationLeakageSchema,
    samples: () => [fixtures.filledLeakage()],
  },
  {
    name: 'dimensionFigures',
    schema: UsageDimensionFiguresSchema,
    samples: () => [fixtures.dimensionFigures()],
  },
  {
    name: 'usageByDimension',
    schema: UsageByDimensionSchema,
    samples: () => [fixtures.usageByDimension()],
  },
  {
    name: 'filledUsageByDimension',
    schema: UsageByDimensionSchema,
    samples: () => [fixtures.filledUsageByDimension()],
  },
  {
    name: 'topAgents',
    schema: TopAgentsSchema,
    samples: () => [fixtures.topAgents(), fixtures.topAgents({ entries: [fixtures.agentNode()] })],
  },
  {
    name: 'costAnalysis',
    schema: CostAnalysisSchema,
    samples: () => [
      fixtures.costAnalysis(),
      fixtures.costAnalysis({
        compaction: {
          naiveUsd: 0.5,
          repricedUsd: 0.5,
          deltaUsd: 0,
          compactionCount: 0,
          segments: [fixtures.compactionSegment()],
        },
        delegationSavings: {
          actualUsd: 0.2,
          hypotheticalUsd: 0.9,
          savingsUsd: 0.7,
          perAgent: [fixtures.agentSavings()],
          skippedAgentIds: [],
          isEstimate: true,
        },
      }),
    ],
  },
  {
    name: 'compactionSegment',
    schema: CompactionSegmentSchema,
    samples: () => [fixtures.compactionSegment()],
  },
  {
    name: 'agentSavings',
    schema: AgentDelegationSavingsSchema,
    samples: () => [fixtures.agentSavings()],
  },
  {
    name: 'outcomeCauseAgents',
    schema: AgentNodeSchema,
    samples: () => fixtures.outcomeCauseAgents(),
  },
  {
    name: 'changedSession',
    schema: ChangedSessionSchema,
    samples: () => [fixtures.changedSession()],
  },
  { name: 'changes', schema: ChangesResponseSchema, samples: () => [fixtures.changes()] },
  {
    name: 'apiErrorEvent',
    schema: ApiErrorEventSchema,
    samples: () => [
      fixtures.apiErrorEvent(),
      fixtures.apiErrorEvent({
        status: null,
        connectionCode: 'ECONNRESET',
        networkDown: null,
        source: null,
        retryAttempt: null,
        maxRetries: null,
        retryInMs: null,
        agentType: null,
      }),
    ],
  },
  { name: 'apiErrorHour', schema: ApiErrorHourSchema, samples: () => [fixtures.apiErrorHour()] },
  { name: 'apiErrorKind', schema: ApiErrorKindSchema, samples: () => [fixtures.apiErrorKind()] },
  {
    name: 'apiErrorReport',
    schema: ApiErrorReportSchema,
    samples: () => [
      fixtures.apiErrorReport(),
      fixtures.apiErrorReport({
        coverage: { sessionsExcluded: 1, sessionsQuarantined: 0, sessionsStale: 1 },
      }),
    ],
  },
  {
    name: 'apiErrorReportWith',
    schema: ApiErrorReportSchema,
    samples: () => [fixtures.apiErrorReportWith()],
  },
  {
    name: 'throughputAgent',
    schema: ThroughputAgentSchema,
    samples: () => [
      fixtures.throughputAgent(),
      fixtures.throughputAgent({ agentId: null, type: null }),
    ],
  },
  {
    name: 'sessionThroughput',
    schema: SessionThroughputSchema,
    samples: () => [
      fixtures.sessionThroughput(),
      fixtures.sessionThroughput({
        buckets: [],
        agents: [],
        peakMinute: { freshInput: null, output: null, cacheRead: null },
        peakConcurrency: null,
        untimed: { rows: 2, tokens: { input: 5, cacheWrite: 0, output: 0, cacheRead: 0 } },
        partial: fixtures.OVERSIZE_PARTIAL,
      }),
    ],
  },
  {
    name: 'throughput',
    schema: ThroughputSchema,
    samples: () => [fixtures.throughput()],
  },
  {
    name: 'idleThroughput',
    schema: ThroughputSchema,
    samples: () => [fixtures.idleThroughput()],
  },
  {
    name: 'contextRequest',
    schema: ContextRequestSchema,
    samples: () => [fixtures.contextRequest()],
  },
  {
    name: 'context',
    schema: ContextSchema,
    samples: () => [fixtures.context()],
  },
  {
    name: 'compactionAgent',
    schema: CompactionAgentSchema,
    samples: () => [fixtures.compactionAgent()],
  },
  {
    name: 'compactions',
    schema: CompactionsSchema,
    samples: () => [fixtures.compactions()],
  },
  {
    name: 'hookGroup',
    schema: HookGroupSchema,
    samples: () => [fixtures.hookGroup()],
  },
  {
    name: 'hookSession',
    schema: HookSessionSchema,
    samples: () => [fixtures.hookSession()],
  },
  {
    name: 'hookToolCall',
    schema: HookToolCallSchema,
    samples: () => [fixtures.hookToolCall()],
  },
  {
    name: 'hookHealth',
    schema: HookHealthSchema,
    samples: () => [fixtures.hookHealth()],
  },
  {
    name: 'toolLatencyRow',
    schema: ToolLatencyRowSchema,
    samples: () => [fixtures.toolLatencyRow()],
  },
  {
    name: 'slowToolCall',
    schema: SlowToolCallSchema,
    samples: () => [fixtures.slowToolCall()],
  },
  {
    name: 'toolLatency',
    schema: ToolLatencySchema,
    samples: () => [fixtures.toolLatency()],
  },
  {
    name: 'mcpServerProblems',
    schema: McpServerProblemsSchema,
    samples: () => [fixtures.mcpServerProblems()],
  },
  {
    name: 'mcpProblems',
    schema: McpProblemsSchema,
    samples: () => [fixtures.mcpProblems()],
  },
  {
    name: 'toolDenialRow',
    schema: ToolDenialRowSchema,
    samples: () => [fixtures.toolDenialRow()],
  },
  {
    name: 'toolRefusal',
    schema: ToolRefusalSchema,
    samples: () => [fixtures.toolRefusal()],
  },
  {
    name: 'toolDenials',
    schema: ToolDenialsSchema,
    samples: () => [fixtures.toolDenials()],
  },
  {
    name: 'peerSessionPair',
    schema: PeerSessionPairSchema,
    samples: () => [fixtures.peerSessionPair(), fixtures.peerSessionPair({ peer: null })],
  },
  {
    name: 'peerSessions',
    schema: PeerSessionsSchema,
    samples: () => [fixtures.peerSessions()],
  },
  {
    name: 'hookDeliveryRow',
    schema: HookDeliveryRowSchema,
    samples: () => [fixtures.hookDeliveryRow(), fixtures.hookDeliveryRow({ project: null })],
  },
  {
    name: 'hookDelivery',
    schema: HookDeliverySchema,
    samples: () => [fixtures.hookDelivery()],
  },
  {
    name: 'limitHit',
    schema: LimitHitSchema,
    samples: () => [fixtures.limitHit()],
  },
  {
    name: 'limitHits',
    schema: LimitHitsSchema,
    samples: () => [fixtures.limitHits()],
  },
  {
    name: 'limitWindow',
    schema: LimitWindowSchema,
    samples: () => [fixtures.limitWindow()],
  },
  {
    name: 'limitWindows',
    schema: LimitWindowsSchema,
    samples: () => [fixtures.limitWindows()],
  },
  {
    name: 'toolCallCounts',
    schema: ToolCallCountsSchema,
    samples: () => [fixtures.toolCallCounts()],
  },
  {
    name: 'agentTool',
    schema: AgentToolSchema,
    samples: () => [fixtures.agentTool(), fixtures.agentTool({ tool: null })],
  },
  {
    name: 'agentTools',
    schema: AgentToolsSchema,
    samples: () => [
      fixtures.agentTools(),
      fixtures.agentTools({ agentType: null, subagentType: 'Explore', agentDescription: 'x' }),
    ],
  },
  {
    name: 'sessionTools',
    schema: SessionToolsResponseSchema,
    samples: () => [
      fixtures.sessionTools(),
      fixtures.sessionTools({
        coverage: {
          partial: { reason: 'main-transcript-oversize', skippedBytes: null },
          unnamedCalls: 0,
          latestIngestFailed: true,
        },
      }),
    ],
  },
  {
    name: 'sessionToolsWith',
    schema: SessionToolsResponseSchema,
    samples: () => [fixtures.sessionToolsWith()],
  },
  {
    name: 'sessionDurations',
    schema: SessionDurationsResponseSchema,
    samples: () => [
      fixtures.sessionDurations(),
      fixtures.sessionDurations({
        wallMs: 60_000,
        modelMs: 90_000,
        retriesMs: 0,
        toolsMs: 4_000,
        thinking: { ms: 2_400, timed: 1, recorded: 2 },
        hooks: { ms: 41, timed: 1, recorded: 2 },
        compactions: { ms: 42_000, timed: 1, recorded: 1 },
      }),
    ],
  },
  {
    name: 'sessionMessages',
    schema: SessionMessagesResponseSchema,
    samples: () => [
      fixtures.sessionMessages(),
      fixtures.sessionMessages({ recorded: false, pairs: [fixtures.messagePair()] }),
    ],
  },
  {
    name: 'messagePair',
    schema: MessagePairSchema,
    samples: () => [fixtures.messagePair()],
  },
  {
    name: 'sessionGit',
    schema: SessionGitResponseSchema,
    samples: () => [
      fixtures.sessionGit(),
      fixtures.sessionGit({
        pullRequests: [{ repository: 'example-org/gadgets', number: 7, linkedAt: null }],
        operations: [
          fixtures.gitOperation(),
          fixtures.gitOperation({
            kind: 'pr',
            action: 'created',
            branch: null,
            pullRequest: { number: 7, repository: null },
          }),
        ],
      }),
    ],
  },
  {
    name: 'sessionPrompts',
    schema: SessionPromptsResponseSchema,
    samples: () => [
      fixtures.sessionPrompts(),
      fixtures.sessionPrompts({
        prompts: [fixtures.sessionPrompt(), fixtures.sessionPrompt({ number: 2, origin: null })],
      }),
    ],
  },
  {
    name: 'sessionLineage',
    schema: SessionLineageResponseSchema,
    samples: () => [
      fixtures.sessionLineage(),
      fixtures.sessionLineage({
        sources: [fixtures.lineageLink()],
        derived: [fixtures.lineageLink({ relation: 'other', startedAt: null, known: false })],
      }),
    ],
  },
  {
    name: 'sessionTimeline',
    schema: SessionTimelineResponseSchema,
    samples: () => [
      fixtures.sessionTimeline(),
      fixtures.sessionTimeline({
        lanes: [fixtures.timelineLane()],
        marks: [
          {
            kind: 'compaction',
            agentId: fixtures.timelineLane().agentId,
            at: '2026-12-26T09:00:01.000Z',
          },
        ],
      }),
    ],
  },
  {
    name: 'sessionWorkflows',
    schema: SessionWorkflowsResponseSchema,
    samples: () => [
      fixtures.sessionWorkflows(),
      fixtures.sessionWorkflows({ runs: [fixtures.workflowRun()] }),
    ],
  },
];

/** Exports of `fixtures.ts` that are test plumbing, not DTOs. */
const NOT_A_DTO = new Set([
  'jsonResponse',
  'textResponse',
  'deferred',
  'withQuietApiErrors',
  'withQuietSessionPanels',
  'rowBudget',
  // Parts of `sessionTimeline`, checked inside it.
  'timelineCall',
  'timelineLane',
  // Parts of `sessionWorkflows`, checked inside it.
  'workflowAgent',
  'workflowPhase',
  'workflowRun',
  // A part of `sessionGit`, checked inside it.
  'gitOperation',
  // Parts of `sessionPrompts`, checked inside it.
  'promptFigures',
  'sessionPrompt',
  // A part of `sessionLineage`, checked inside it.
  'lineageLink',
]);

describe('web fixture builders match the shared schemas (QA-11)', () => {
  it('covers every DTO builder fixtures.ts exports, so a new one cannot skip the check', () => {
    const exported = Object.keys(fixtures).filter((name) => !NOT_A_DTO.has(name));
    expect(BUILDERS.map((builder) => builder.name).sort()).toEqual(exported.sort());
  });

  it.each(BUILDERS)('$name builds a schema-valid DTO', ({ schema, samples }) => {
    for (const sample of samples()) {
      expect(schemaErrors(schema, sample)).toEqual([]);
    }
  });
});

// --- 2. recorded P0 payloads -------------------------------------------------

/** The recorded routes `api.ts` guards: each one's recording, its schema and its guard. */
const GUARDED_ROUTES: ReadonlyArray<{
  readonly recording: string;
  readonly schema: TSchema;
  readonly guard: Guard;
}> = [
  { recording: 'sessions', schema: SessionListResponseSchema, guard: isSessionList },
  { recording: 'session-tree', schema: SessionTreeResponseSchema, guard: isSessionTree },
  { recording: 'session-cost-analysis', schema: CostAnalysisSchema, guard: isCostAnalysis },
  { recording: 'cost-summary', schema: CostSummaryResponseSchema, guard: isCostSummary },
  {
    recording: 'delegation-savings',
    schema: AggregateDelegationSavingsSchema,
    guard: isAggregateSavings,
  },
  {
    recording: 'delegation-leakage',
    schema: DelegationLeakageSchema,
    guard: isDelegationLeakage,
  },
  { recording: 'by-dimension', schema: UsageByDimensionSchema, guard: isUsageByDimension },
  { recording: 'top-agents', schema: TopAgentsSchema, guard: isTopAgents },
  { recording: 'dag-global', schema: GlobalDagResponseSchema, guard: isGlobalDag },
  { recording: 'changes', schema: ChangesResponseSchema, guard: isChanges },
  { recording: 'api-errors', schema: ApiErrorReportSchema, guard: isApiErrorReport },
  {
    recording: 'session-throughput',
    schema: SessionThroughputSchema,
    guard: isSessionThroughput,
  },
  { recording: 'throughput', schema: ThroughputSchema, guard: isThroughput },
  { recording: 'context', schema: ContextSchema, guard: isContext },
  { recording: 'compactions', schema: CompactionsSchema, guard: isCompactions },
  { recording: 'hook-health', schema: HookHealthSchema, guard: isHookHealth },
  { recording: 'hook-delivery', schema: HookDeliverySchema, guard: isHookDelivery },
  { recording: 'tool-latency', schema: ToolLatencySchema, guard: isToolLatency },
  { recording: 'mcp-problems', schema: McpProblemsSchema, guard: isMcpProblems },
  { recording: 'tool-denials', schema: ToolDenialsSchema, guard: isToolDenials },
  { recording: 'peer-sessions', schema: PeerSessionsSchema, guard: isPeerSessions },
  { recording: 'limit-hits', schema: LimitHitsSchema, guard: isLimitHits },
  { recording: 'limit-windows', schema: LimitWindowsSchema, guard: isLimitWindows },
  { recording: 'session-tools', schema: SessionToolsResponseSchema, guard: isSessionTools },
  {
    recording: 'session-timeline',
    schema: SessionTimelineResponseSchema,
    guard: isSessionTimeline,
  },
  {
    recording: 'session-workflows',
    schema: SessionWorkflowsResponseSchema,
    guard: isSessionWorkflows,
  },
  { recording: 'session-git', schema: SessionGitResponseSchema, guard: isSessionGit },
  {
    recording: 'session-durations',
    schema: SessionDurationsResponseSchema,
    guard: isSessionDurations,
  },
  {
    recording: 'session-prompts',
    schema: SessionPromptsResponseSchema,
    guard: isSessionPrompts,
  },
  {
    recording: 'session-messages',
    schema: SessionMessagesResponseSchema,
    guard: isSessionMessages,
  },
  {
    recording: 'session-lineage',
    schema: SessionLineageResponseSchema,
    guard: isSessionLineage,
  },
];

function readRecording(name: string): Record<string, unknown> {
  // Resolved from the package root, as honesty.test.tsx does: under jsdom
  // `import.meta.url` is not a file URL.
  const file = resolve(process.cwd(), 'test', 'recorded', `p0-${name}.json`);
  return JSON.parse(readFileSync(file, 'utf8')) as Record<string, unknown>;
}

describe('recorded P0 server payloads pass the schemas and the web guards (QA-11)', () => {
  it.each(GUARDED_ROUTES)('$recording', ({ recording, schema, guard }) => {
    const body = readRecording(recording);
    expect(schemaErrors(schema, body)).toEqual([]);
    expect(guard(body)).toBe(true);
  });

  it('records a corpus that is not empty, so the checks above are not vacuous', () => {
    expect((readRecording('sessions')['sessions'] as unknown[]).length).toBeGreaterThan(0);
    expect((readRecording('dag-global')['nodes'] as unknown[]).length).toBeGreaterThan(0);
    expect((readRecording('session-tree')['agents'] as unknown[]).length).toBeGreaterThan(0);
  });
});

// --- 3. the guards are never stricter than the contract ------------------------

type Path = readonly (string | number)[];

/**
 * Every path to a property in `value`. For arrays only the first element is
 * walked: guards check elements uniformly, so one element per array covers
 * every rule without multiplying the run by the corpus size.
 */
function propertyPaths(value: unknown, prefix: Path = []): Path[] {
  if (Array.isArray(value)) {
    return value.length > 0 ? [[...prefix, 0], ...propertyPaths(value[0], [...prefix, 0])] : [];
  }
  if (value !== null && typeof value === 'object') {
    return Object.entries(value).flatMap(([key, child]) => [
      [...prefix, key],
      ...propertyPaths(child, [...prefix, key]),
    ]);
  }
  return [];
}

type Mutation = 'deleted' | 'null' | 'string' | 'number';

/** A deep copy of `body` with the property at `path` removed or replaced. */
function mutate(
  body: Record<string, unknown>,
  path: Path,
  kind: Mutation,
): Record<string, unknown> {
  const copy = structuredClone(body);
  let parent: Record<string | number, unknown> = copy;
  for (const step of path.slice(0, -1)) {
    parent = parent[step] as Record<string | number, unknown>;
  }
  const last = path[path.length - 1] as string | number;
  if (kind === 'deleted') {
    if (Array.isArray(parent)) parent.splice(last as number, 1);
    else delete parent[last];
  } else {
    parent[last] = { null: null, string: 'not-the-contract', number: 7 }[kind];
  }
  return copy;
}

/** Fixture payloads for the guarded routes, alongside the recordings. */
const FIXTURE_PAYLOADS: ReadonlyArray<{ readonly label: string; readonly body: unknown }> = [
  { label: 'fixture sessionList', body: fixtures.sessionList([fixtures.sessionSummary()]) },
  { label: 'fixture sessionTree', body: fixtures.sessionTree() },
  {
    label: 'fixture costAnalysis',
    body: BUILDERS.find((builder) => builder.name === 'costAnalysis')?.samples()[1],
  },
  {
    label: 'fixture costSummary',
    body: fixtures.costSummary({
      topSessions: [fixtures.sessionCost()],
      perModel: [{ model: 'claude-opus-5', tokens: 10, costUsd: 1, unpricedTokens: 0 }],
      perDay: [
        {
          day: '2026-07-29',
          tokens: 10,
          costUsd: 1,
          unpricedTokens: 0,
          tokenSplit: fixtures.tokenSplit({ output: 10 }),
          cacheHitRatio: null,
        },
      ],
      perProject: [fixtures.projectCost()],
      branches: fixtures.branchBreakdown({
        top: [fixtures.branchCost(), fixtures.branchCost({ gitBranch: null })],
      }),
    }),
  },
  { label: 'fixture aggregateSavings', body: fixtures.aggregateSavings() },
  { label: 'fixture delegationLeakage', body: fixtures.filledLeakage() },
  { label: 'fixture usageByDimension', body: fixtures.filledUsageByDimension() },
  {
    label: 'fixture topAgents',
    body: fixtures.topAgents({ entries: [fixtures.agentNode()] }),
  },
  {
    label: 'fixture globalDag',
    body: fixtures.globalDag({
      nodes: [fixtures.agentNode()],
      edges: [fixtures.orchestrationEdge()],
    }),
  },
  { label: 'fixture changes', body: fixtures.changes() },
  {
    label: 'fixture apiErrorReport',
    body: {
      ...fixtures.apiErrorReportWith(),
      coverage: { sessionsExcluded: 1, sessionsQuarantined: 0, sessionsStale: 1 },
    },
  },
  { label: 'fixture sessionThroughput', body: fixtures.sessionThroughput() },
  { label: 'fixture throughput', body: fixtures.throughput() },
  { label: 'fixture context', body: fixtures.context() },
  { label: 'fixture compactions', body: fixtures.compactions() },
  { label: 'fixture hook health', body: fixtures.hookHealth() },
  { label: 'fixture hook delivery', body: fixtures.hookDelivery() },
  { label: 'fixture tool latency', body: fixtures.toolLatency() },
  { label: 'fixture mcp problems', body: fixtures.mcpProblems() },
  { label: 'fixture tool denials', body: fixtures.toolDenials() },
  { label: 'fixture peer sessions', body: fixtures.peerSessions() },
  { label: 'fixture limitHits', body: fixtures.limitHits() },
  { label: 'fixture limitWindows', body: fixtures.limitWindows() },
  {
    label: 'fixture sessionTools',
    body: {
      ...fixtures.sessionToolsWith(),
      coverage: {
        partial: { reason: 'main-transcript-oversize', skippedBytes: 10 },
        unnamedCalls: 0,
        latestIngestFailed: false,
      },
    },
  },
  {
    label: 'fixture sessionTimeline',
    body: fixtures.sessionTimeline({
      lanes: [fixtures.timelineLane()],
      marks: [{ kind: 'limit', agentId: 'agent-1', at: '2026-12-26T09:00:01.000Z' }],
    }),
  },
  {
    label: 'fixture sessionWorkflows',
    body: fixtures.sessionWorkflows({
      runs: [fixtures.workflowRun()],
      coverage: { latestIngestFailed: false },
    }),
  },
  {
    label: 'fixture sessionGit',
    body: fixtures.sessionGit({
      pullRequests: [{ repository: 'example-org/gadgets', number: 7, linkedAt: null }],
      operations: [
        fixtures.gitOperation(),
        fixtures.gitOperation({
          kind: 'pr',
          action: 'created',
          branch: null,
          pullRequest: { number: 7, repository: null },
        }),
      ],
    }),
  },
  {
    label: 'fixture sessionDurations',
    body: fixtures.sessionDurations({
      wallMs: 60_000,
      modelMs: 90_000,
      retriesMs: 0,
      toolsMs: 4_000,
      thinking: { ms: 2_400, timed: 1, recorded: 2 },
      hooks: { ms: 41, timed: 1, recorded: 2 },
      compactions: { ms: 42_000, timed: 1, recorded: 1 },
    }),
  },
  {
    label: 'fixture sessionPrompts',
    body: fixtures.sessionPrompts({
      prompts: [fixtures.sessionPrompt({ origin: null })],
      coverage: {
        partial: fixtures.OVERSIZE_PARTIAL,
        usageRecordsDropped: 1,
        recorded: true,
        prompts: 3,
        latestIngestFailed: true,
      },
    }),
  },
  {
    label: 'fixture sessionMessages',
    body: fixtures.sessionMessages({ pairs: [fixtures.messagePair()] }),
  },
  {
    label: 'fixture sessionLineage',
    body: fixtures.sessionLineage({
      sources: [fixtures.lineageLink({ startedAt: null })],
      derived: [fixtures.lineageLink()],
      coverage: {
        partial: fixtures.OVERSIZE_PARTIAL,
        recorded: true,
        sources: 1,
        derived: 1,
        latestIngestFailed: true,
      },
    }),
  },
];

describe('the web guards are never stricter than the shared schemas (ARC-10)', () => {
  const cases = GUARDED_ROUTES.flatMap((route, index) => [
    { label: `recorded ${route.recording}`, body: readRecording(route.recording), ...route },
    { ...FIXTURE_PAYLOADS[index]!, schema: route.schema, guard: route.guard },
  ]);
  // SES-2: `/api/sessions/:id` has no P0 recording, so only its fixture is walked.
  cases.push({
    label: 'fixture sessionDetail',
    body: { ...fixtures.sessionDetail({ partial: fixtures.OVERSIZE_PARTIAL }) },
    schema: SessionDetailSchema,
    guard: isSessionDetail,
  });
  // SES-3: nor has `/api/sessions/:id/events`.
  cases.push({
    label: 'fixture sessionEvents',
    body: { ...fixtures.sessionEvents() },
    schema: SessionEventsResponseSchema,
    guard: isSessionEvents,
  });
  // CST-2: `/api/cost/reconciliation` has no P0 recording either.
  cases.push({
    label: 'fixture costReconciliation',
    body: { ...fixtures.costReconciliation({ sessions: [fixtures.driftSession()] }) },
    schema: CostReconciliationSchema,
    guard: isCostReconciliation,
  });

  it.each(cases)(
    '$label: no mutation the schema accepts is refused by the guard',
    ({ body, schema, guard }) => {
      const payload = body as Record<string, unknown>;
      expect(guard(payload)).toBe(true);
      const tooStrict: string[] = [];
      let refusedByGuard = 0;
      for (const path of propertyPaths(payload)) {
        for (const kind of ['deleted', 'null', 'string', 'number'] as const) {
          const mutated = mutate(payload, path, kind);
          if (guard(mutated)) continue;
          refusedByGuard += 1;
          if (Value.Check(schema, mutated)) tooStrict.push(`${path.join('.')} ${kind}`);
        }
      }
      expect(tooStrict).toEqual([]);
      // Anti-vacuity: the guard really does refuse damaged payloads here.
      expect(refusedByGuard).toBeGreaterThan(0);
    },
  );
});
