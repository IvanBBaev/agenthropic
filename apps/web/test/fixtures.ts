/**
 * Shared DTO builders + fetch-response helper for the view tests (WP-U6..U9).
 * Every builder returns a fully-populated, schema-shaped object; tests
 * override only the fields they assert on. Nothing here touches the network
 * or the real ~/.claude tree.
 */
import type {
  AggregateDelegationSavingsDto,
  AgentDelegationSavingsDto,
  AgentNodeDto,
  AgentSpawnDto,
  AgentToolDto,
  AgentToolsDto,
  ApiErrorEventDto,
  ApiErrorHourDto,
  ApiErrorKindDto,
  ApiErrorReportDto,
  BranchBreakdownDto,
  BranchCostDto,
  ChangedSessionDto,
  ChangesDto,
  CompactionSegmentDto,
  CostAnalysisDto,
  CostReconciliationDto,
  CostScopeDto,
  CostSummaryDto,
  CredentialKindDto,
  CredentialTokensDto,
  GlobalDagDto,
  OpenToolCallDto,
  OrchestrationEdgeDto,
  ProjectCostDto,
  PromptCacheDto,
  SessionCostDto,
  SessionCostReconciliationDto,
  SessionDetailDto,
  SessionEventsDto,
  SessionHookEventDto,
  SessionListDto,
  SessionPartialDto,
  SessionOutcomeCauseCountsDto,
  SessionStatusCountsDto,
  SessionSummaryDto,
  ContextDto,
  ContextRequestDto,
  CompactionAgentDto,
  CompactionsDto,
  HookGroupDto,
  HookDeliveryDto,
  HookDeliveryRowDto,
  HookHealthDto,
  SlowToolCallDto,
  ToolLatencyDto,
  ToolLatencyRowDto,
  McpProblemsDto,
  PeerSessionPairDto,
  PeerSessionsDto,
  McpServerProblemsDto,
  ToolDenialRowDto,
  ToolDenialsDto,
  ToolRefusalDto,
  HookSessionDto,
  HookToolCallDto,
  LimitHitDto,
  LimitHitsDto,
  LimitWindowDto,
  LimitWindowsDto,
  SessionThroughputDto,
  TokenBucketsDto,
  SessionToolsDto,
  GitOperationDto,
  SessionDurationsDto,
  SessionGitDto,
  PromptFiguresDto,
  SessionPromptDto,
  SessionPromptsDto,
  MessagePairDto,
  SessionMessagesDto,
  LineageLinkDto,
  SessionLineageDto,
  SessionTimelineDto,
  SessionWorkflowsDto,
  WorkflowAgentDto,
  WorkflowPhaseDto,
  WorkflowRunDto,
  TimelineCallDto,
  TimelineLaneDto,
  SessionTreeAgentDto,
  SessionTreeDto,
  ThroughputAgentDto,
  ThroughputDto,
  ToolCallCountsDto,
  DelegationLeakageDto,
  UsageByDimensionDto,
  UsageDimensionFiguresDto,
  TopAgentsDto,
} from '../src/dto';
import type { RowBudget } from '../src/views/cost/table-controls';

/** A served row whose `credentialKind` a test may leave out. */
type WithoutKind<T extends { credentialKind: CredentialKindDto }> = Omit<T, 'credentialKind'> &
  Partial<Pick<T, 'credentialKind'>>;

export function statusCounts(
  overrides: Partial<SessionStatusCountsDto> = {},
): SessionStatusCountsDto {
  return { working: 0, waiting: 0, completed: 0, error: 0, unknown: 0, ...overrides };
}

export function outcomeCauseCounts(
  overrides: Partial<SessionOutcomeCauseCountsDto> = {},
): SessionOutcomeCauseCountsDto {
  return {
    concurrency_limit: 0,
    user_interrupt: 0,
    permission_failed: 0,
    dispatch_unavailable: 0,
    terminated_early: 0,
    unclassified: 0,
    ...overrides,
  };
}

export function sessionSummary(overrides: Partial<SessionSummaryDto> = {}): SessionSummaryDto {
  return {
    id: 'aaaaaaaa-1111-2222-3333-444444444444',
    credentialKind: 'not_recorded',
    title: null,
    customTitle: null,
    agentName: null,
    projectSlug: 'agenthropic',
    status: 'working',
    statusSource: null,
    statusAt: null,
    startedAt: '2026-07-29T10:00:00.000Z',
    lastActivityAt: '2026-07-29T10:05:00.000Z',
    agentCount: 3,
    totalTokens: 1200,
    totalCostUsd: 0.42,
    unpricedTokens: 0,
    statusCounts: statusCounts({ working: 1, completed: 2 }),
    outcomeCauseCounts: outcomeCauseCounts(),
    partial: null,
    usageRecordsDropped: 0,
    ...overrides,
  };
}

/** `GET /api/sessions/:id`: two priced models whose rows add up to the totals. */
export function sessionDetail(overrides: Partial<SessionDetailDto> = {}): SessionDetailDto {
  return {
    ...sessionSummary(),
    edgeCount: 2,
    models: [
      { model: 'claude-opus-4-8', tokens: 1000, costUsd: 0.4, unpricedTokens: 0 },
      { model: 'claude-haiku-4-5', tokens: 200, costUsd: 0.02, unpricedTokens: 0 },
    ],
    ...overrides,
  };
}

/** One stored `Stop` hook that named no agent. */
export function hookEvent(overrides: Partial<SessionHookEventDto> = {}): SessionHookEventDto {
  return {
    id: 1,
    rawEventId: 1,
    agentId: null,
    eventType: 'Stop',
    occurredAt: '2026-07-29T10:04:00.000Z',
    occurredAtSource: 'receipt',
    ...overrides,
  };
}

/** `GET /api/sessions/:id/events`: one page holding every event, unless told otherwise. */
export function sessionEvents(overrides: Partial<SessionEventsDto> = {}): SessionEventsDto {
  const events = overrides.events ?? [hookEvent()];
  return {
    sessionId: 'aaaaaaaa-1111-2222-3333-444444444444',
    events,
    total: events.length,
    limit: 50,
    offset: 0,
    ...overrides,
  };
}

export function sessionList(
  sessions: readonly SessionSummaryDto[] = [],
  overrides: Partial<Omit<SessionListDto, 'sessions'>> = {},
): SessionListDto {
  return {
    sessions: [...sessions],
    total: sessions.length,
    limit: 50,
    offset: 0,
    openCalls: [],
    promptCaches: [],
    ...overrides,
  };
}

/** A live session's cache: one 5-minute part, written by the last request itself. */
export function promptCache(overrides: Partial<PromptCacheDto> = {}): PromptCacheDto {
  return {
    sessionId: 'aaaaaaaa-1111-2222-3333-444444444444',
    lastRequestAt: '2026-07-29T10:00:00.000Z',
    parts: [{ lifetimeSeconds: 300, expiresAt: '2026-07-29T10:05:00.000Z' }],
    lifetimeFrom: 'request',
    ...overrides,
  };
}

/** One working agent inside a tool; it describes `agentNode()`'s own row. */
export function openToolCall(overrides: Partial<OpenToolCallDto> = {}): OpenToolCallDto {
  return {
    sessionId: 'aaaaaaaa-1111-2222-3333-444444444444',
    agentId: 'agent-main',
    agentType: 'main',
    subagentType: null,
    agentDescription: null,
    tool: 'Bash',
    calledAt: '2026-07-29T10:04:00.000Z',
    openCount: 1,
    waitingOnUser: false,
    waitingSince: null,
    ...overrides,
  };
}

export function agentNode(overrides: Partial<AgentNodeDto> = {}): AgentNodeDto {
  return {
    id: 'agent-main',
    sessionId: 'aaaaaaaa-1111-2222-3333-444444444444',
    type: 'main',
    subagentType: null,
    // No label and no usage-derived model by default: a fixture that named
    // every agent would hide the unnamed case most real rows are in.
    description: null,
    models: [],
    status: 'working',
    statusSource: null,
    statusAt: null,
    endedAs: null,
    // NULL is the honest default: "no parent-side outcome was observed", not
    // a claim that the agent finished cleanly. A fixture that defaulted to a
    // cause would put a reason on every agent in every test.
    outcomeCause: null,
    parentAgentId: null,
    firstSeenAt: '2026-07-29T10:00:00.000Z',
    lastSeenAt: '2026-07-29T10:05:00.000Z',
    totalTokens: 800,
    costUsd: 0.3,
    unpricedTokens: 0,
    ...overrides,
  };
}

export function orchestrationEdge(
  overrides: Partial<OrchestrationEdgeDto> = {},
): OrchestrationEdgeDto {
  return {
    id: 1,
    sessionId: 'aaaaaaaa-1111-2222-3333-444444444444',
    parentAgentId: 'agent-main',
    childAgentId: 'agent-child',
    source: 'tool_use',
    instance: 'default',
    hostId: 'host-1',
    createdAt: '2026-07-29T10:01:00.000Z',
    ...overrides,
  };
}

/** One recorded spawn that says nothing beyond "this row exists". */
export function agentSpawn(overrides: Partial<AgentSpawnDto> = {}): AgentSpawnDto {
  return {
    askedBackground: null,
    ranBackground: null,
    askedModel: null,
    askedEffort: null,
    askedIsolation: null,
    isFork: false,
    spawnDepth: null,
    worktreePath: null,
    worktreeBranch: null,
    worktreeRemoved: false,
    ...overrides,
  };
}

/** A plain node is taken as one with no recorded spawn. */
export type SessionTreeOverrides = Omit<Partial<SessionTreeDto>, 'agents'> & {
  readonly agents?: readonly (AgentNodeDto & Partial<Pick<SessionTreeAgentDto, 'spawn'>>)[];
};

export function sessionTree(overrides: SessionTreeOverrides = {}): SessionTreeDto {
  const agents = (
    overrides.agents ?? [
      agentNode(),
      agentNode({
        id: 'agent-child',
        type: 'subagent',
        subagentType: 'Explore',
        status: 'completed',
      }),
    ]
  ).map((agent) => ({ spawn: null, ...agent }));
  const edges = overrides.edges ?? [orchestrationEdge()];
  return {
    sessionId: 'aaaaaaaa-1111-2222-3333-444444444444',
    credentialKind: 'not_recorded',
    startedAt: '2026-07-29T10:00:00.000Z',
    lastActivityAt: '2026-07-29T10:05:00.000Z',
    agentCount: agents.length,
    edgeCount: edges.length,
    openCalls: [],
    unattributed: { totalTokens: 0, costUsd: 0, unpricedTokens: 0 },
    partial: null,
    usageRecordsDropped: 0,
    ...overrides,
    agents,
    edges,
  };
}

export function globalDag(
  overrides: Omit<Partial<GlobalDagDto>, 'counts' | 'scope' | 'sessions'> & {
    sessions?: readonly WithoutKind<GlobalDagDto['sessions'][number]>[];
    counts?: Partial<GlobalDagDto['counts']>;
    scope?: Partial<GlobalDagDto['scope']>;
  } = {},
): GlobalDagDto {
  const nodes = overrides.nodes ?? [];
  const edges = overrides.edges ?? [];
  return {
    counts: {
      totalSessions: 0,
      totalAgents: nodes.length,
      totalEdges: edges.length,
      edgesAcrossScope: 0,
      returnedAgents: nodes.length,
      returnedEdges: edges.length,
      truncated: false,
      ...overrides.counts,
    },
    // Nothing left out by default: the scope holds every recorded agent.
    scope: {
      range: 'all',
      from: null,
      to: null,
      project: null,
      status: null,
      session: null,
      q: null,
      recordedAgents: overrides.counts?.totalAgents ?? nodes.length,
      ...overrides.scope,
    },
    nodes,
    edges,
    // The server names every session its nodes belong to; untitled by default.
    // A session given without its credential kind did not record one.
    sessions: (
      overrides.sessions ??
      [...new Set(nodes.map((node) => node.sessionId))].map((id) => ({
        id,
        title: null,
        customTitle: null,
      }))
    ).map((session) => ({ credentialKind: 'not_recorded', ...session })),
  };
}

/** The five buckets of a cost row, all zero unless a test says otherwise. */
export function tokenSplit(overrides: Partial<TokenBucketsDto> = {}): TokenBucketsDto {
  return { input: 0, output: 0, cacheRead: 0, cacheWrite5m: 0, cacheWrite1h: 0, ...overrides };
}

/** The tokens of a cost row by how their sessions were paid, all zero by default. */
export function credentialTokens(
  overrides: Partial<CredentialTokensDto> = {},
): CredentialTokensDto {
  return { subscriptionLogin: 0, apiKey: 0, notRecorded: 0, ...overrides };
}

type SplitFields = 'tokenSplit' | 'cacheHitRatio' | 'credentialTokens';
type WithoutSplit<Row> = Omit<Row, SplitFields> & Partial<Pick<Row & AnySplit, SplitFields>>;
type AnySplit = Pick<ProjectCostDto, SplitFields>;

/** A session row that says nothing of its credential did not record one. */
function sessionCostKind(row: Partial<SessionCostDto>): SessionCostDto {
  return { credentialKind: 'not_recorded', ...row } as SessionCostDto;
}

type CostSummaryOverrides = Partial<Omit<CostSummaryDto, 'perModel' | 'perDay' | 'topSessions'>> & {
  readonly topSessions?: readonly (Omit<SessionCostDto, 'credentialKind'> &
    Partial<Pick<SessionCostDto, 'credentialKind'>>)[];
  readonly perModel?: readonly WithoutSplit<CostSummaryDto['perModel'][number]>[];
  readonly perDay?: readonly WithoutSplit<CostSummaryDto['perDay'][number]>[];
};

/**
 * Rows with the split a test left out filled in: every token an input token,
 * so the split adds up and nothing came from the cache, and every token from a
 * session that did not record how it was paid. A test that wants a
 * value the contract refuses passes it whole and gets it back as passed.
 */
function withSplits<Row extends { readonly tokens: number } & Partial<AnySplit>>(
  rows: readonly Row[],
): (Row & AnySplit)[] {
  // A malformed payload under test (`null`, an object) goes through untouched.
  if (!Array.isArray(rows)) return rows as (Row & AnySplit)[];
  return rows.map((row: Row) => ({
    tokenSplit: tokenSplit({ input: row.tokens }),
    cacheHitRatio: 0,
    credentialTokens: credentialTokens({ notRecorded: row.tokens }),
    ...row,
  }));
}

/**
 * `GET /api/cost/summary`.
 *
 * `sessionCount` and `hasMore` (added 2026-09-09, L1) default to what the rest
 * of the fixture already implies rather than to a flat zero. A builder called
 * as `costSummary({ topSessions: [a, b, c] })` yields `sessionCount: 3` and
 * `hasMore: false`, so a test that omits the counter cannot hand a view three
 * rows and a denominator of nought: "3 of 0 sessions" is not a smaller lie than
 * the hedge CV-5 replaced, it is a louder one, and it would be produced by
 * forgetting rather than by deciding.
 *
 * The two numbers legitimately disagree in exactly one case - a corpus larger
 * than the slice - and a test that wants that case says so by passing
 * `sessionCount` itself. Passing `hasMore` on its own is possible too, and is
 * how the suite builds the payloads a consistent server cannot send.
 */
export function costSummary({
  perModel = [],
  perDay = [],
  ...overrides
}: CostSummaryOverrides = {}): CostSummaryDto {
  const given = overrides.topSessions ?? [];
  const topSessions = Array.isArray(given)
    ? given.map((row: Partial<SessionCostDto>) => sessionCostKind(row))
    : (given as SessionCostDto[]);
  const sessionCount = overrides.sessionCount ?? topSessions.length;
  const nothing = { tokens: 0, costUsd: 0, unpricedTokens: 0 };
  const totals = overrides.totals ?? nothing;
  return {
    // The whole corpus by default: a fixture that defaulted to a window would
    // caption every total in every test with a scope nobody asked for.
    scope: costScope(),
    totals,
    perCredential: { subscriptionLogin: nothing, apiKey: nothing, notRecorded: totals },
    perModel: withSplits(perModel),
    perDay: withSplits(perDay),
    perProject: [],
    // Present and empty by default: `null` is the server WITHHOLDING the
    // breakdown, a warning a test opts into by passing it.
    branches: branchBreakdown(),
    partialSessions: 0,
    usageRecordsDropped: 0,
    sessionsWithMalformedLines: 0,
    malformedLinesSkipped: 0,
    ...overrides,
    topSessions,
    sessionCount,
    hasMore: overrides.hasMore ?? sessionCount > topSessions.length,
  };
}

/** The scope of a cost summary - no window, no project, nothing left out. */
export function costScope(overrides: Partial<CostScopeDto> = {}): CostScopeDto {
  return {
    from: null,
    to: null,
    project: null,
    undatedExcluded: { tokens: 0, costUsd: 0, unpricedTokens: 0 },
    ...overrides,
  };
}

/**
 * The cost summary's `branches`: the per-branch rows and the population they
 * were cut from. Like `costSummary`, the two derive from the rows unless a
 * test says otherwise - `count` from `top`, `hasMore` from the pair - so a
 * slice is something a test asks for by passing a larger `count`.
 */
export function branchBreakdown(overrides: Partial<BranchBreakdownDto> = {}): BranchBreakdownDto {
  const top = overrides.top ?? [];
  const count = overrides.count ?? top.length;
  return {
    withoutBranch: { tokens: 0, costUsd: 0, unpricedTokens: 0 },
    ...overrides,
    top,
    count,
    hasMore: overrides.hasMore ?? count > top.length,
  };
}

/** One `branches.top` row of the cost summary. */
export function branchCost(overrides: Partial<BranchCostDto> = {}): BranchCostDto {
  return {
    projectSlug: 'agenthropic',
    gitBranch: 'main',
    sessions: 1,
    tokens: 1000,
    costUsd: 1,
    unpricedTokens: 0,
    credentialTokens: credentialTokens({ notRecorded: overrides.tokens ?? 1000 }),
    ...overrides,
  };
}

/** One `perProject` row of the cost summary. */
export function projectCost(overrides: Partial<ProjectCostDto> = {}): ProjectCostDto {
  return {
    projectSlug: 'agenthropic',
    sessions: 1,
    tokens: 1000,
    costUsd: 1,
    unpricedTokens: 0,
    tokenSplit: tokenSplit({ input: overrides.tokens ?? 1000 }),
    cacheHitRatio: 0,
    credentialTokens: credentialTokens({ notRecorded: overrides.tokens ?? 1000 }),
    ...overrides,
  };
}

/**
 * One `topSessions` row of the cost summary, whole by default: `partial: null`
 * and nothing dropped, so a test opts INTO the owner-decision-1/2 disclosures.
 */
export function sessionCost(overrides: Partial<SessionCostDto> = {}): SessionCostDto {
  return {
    sessionId: 'aaaaaaaa-1111-2222-3333-444444444444',
    title: null,
    customTitle: null,
    projectSlug: 'agenthropic',
    tokens: 1000,
    costUsd: 1,
    unpricedTokens: 0,
    credentialKind: 'not_recorded',
    partial: null,
    usageRecordsDropped: 0,
    ...overrides,
  };
}

/** Owner decision 1: the main transcript was over the per-file read cap. */
export const OVERSIZE_PARTIAL: SessionPartialDto = {
  reason: 'main-transcript-oversize',
  skippedBytes: 73_400_320,
};

/** The size control of a top-N cost table, at rest: nothing asked for, nothing pending. */
export function rowBudget(overrides: Partial<RowBudget> = {}): RowBudget {
  return { requested: 10, pending: false, onRequest: () => undefined, ...overrides };
}

/**
 * `GET /api/cost/top-agents` (UX-7). The default is the empty corpus; with
 * `entries` given, `rankedCount` follows them unless the test sets it.
 */
export function topAgents(
  overrides: Omit<Partial<TopAgentsDto>, 'entries'> & {
    entries?: readonly WithoutKind<TopAgentsDto['entries'][number]>[];
  } = {},
): TopAgentsDto {
  // An agent given without its session's credential kind did not record one.
  const entries = (overrides.entries ?? []).map((entry) => ({
    credentialKind: 'not_recorded' as const,
    ...entry,
  }));
  return {
    rankedCount: entries.length,
    zeroUsageCount: 0,
    scope: {
      from: null,
      to: null,
      project: null,
      undatedExcluded: { tokens: 0, costUsd: 0, unpricedTokens: 0 },
    },
    ...overrides,
    entries,
  };
}

/** `GET /api/cost/delegation-leakage` (CST-5). Defaults to the empty corpus. */
export function delegationLeakage(
  overrides: Partial<DelegationLeakageDto> = {},
): DelegationLeakageDto {
  return {
    agents: 0,
    tokens: 0,
    costUsd: 0,
    unpricedTokens: 0,
    subagentTokens: 0,
    unresolvedTokens: 0,
    unresolvedAgents: 0,
    isEstimate: true,
    basis: 'stored-usage-rows',
    byModel: [],
    byAgentType: [],
    agentTypeCount: 0,
    scope: {
      from: null,
      to: null,
      project: null,
      undatedExcluded: { tokens: 0, costUsd: 0, unpricedTokens: 0 },
    },
    ...overrides,
  };
}

/** A leakage answer with one row in each breakdown. */
export function filledLeakage(overrides: Partial<DelegationLeakageDto> = {}): DelegationLeakageDto {
  const figures = { agents: 2, tokens: 3000, costUsd: 1.5, unpricedTokens: 0 };
  return delegationLeakage({
    ...figures,
    subagentTokens: 12_000,
    byModel: [{ model: 'claude-fable-5', ...figures }],
    byAgentType: [{ agentType: 'Explore', ...figures }],
    agentTypeCount: 1,
    ...overrides,
  });
}

/** One line of `GET /api/cost/by-dimension` (DIM-5). Defaults to no usage. */
export function dimensionFigures(
  overrides: Partial<UsageDimensionFiguresDto> = {},
): UsageDimensionFiguresDto {
  return {
    tokens: 0,
    costUsd: 0,
    unpricedTokens: 0,
    credentialTokens: { subscriptionLogin: 0, apiKey: 0, notRecorded: 0 },
    messages: 0,
    sessions: 0,
    agents: 0,
    lastAt: null,
    models: [],
    ...overrides,
  };
}

/** `GET /api/cost/by-dimension` (DIM-5). Defaults to a week with no usage. */
export function usageByDimension(
  overrides: Partial<UsageByDimensionDto> = {},
): UsageByDimensionDto {
  return {
    dimension: 'skill',
    total: dimensionFigures(),
    notRecorded: dimensionFigures(),
    values: [],
    valueCount: 0,
    scope: {
      from: '2026-12-24',
      to: null,
      project: null,
      undatedExcluded: { tokens: 0, costUsd: 0, unpricedTokens: 0 },
    },
    ...overrides,
  };
}

/** A usage answer with one skill, and the rest of the week without one. */
export function filledUsageByDimension(
  overrides: Partial<UsageByDimensionDto> = {},
): UsageByDimensionDto {
  return usageByDimension({
    total: dimensionFigures({
      tokens: 4000,
      costUsd: 2,
      credentialTokens: { subscriptionLogin: 3000, apiKey: 1000, notRecorded: 0 },
      messages: 9,
      sessions: 2,
      agents: 3,
      lastAt: '2026-12-29T10:00:00.000Z',
      models: [
        { model: 'model-large', tokens: 3500, messages: 7 },
        { model: 'model-small', tokens: 500, messages: 2 },
      ],
    }),
    notRecorded: dimensionFigures({
      tokens: 3000,
      costUsd: 1.5,
      credentialTokens: { subscriptionLogin: 3000, apiKey: 0, notRecorded: 0 },
      messages: 7,
      sessions: 2,
      agents: 3,
      lastAt: '2026-12-29T10:00:00.000Z',
      models: [
        { model: 'model-large', tokens: 2500, messages: 5 },
        { model: 'model-small', tokens: 500, messages: 2 },
      ],
    }),
    values: [
      {
        value: 'gadget-kit:sort',
        ...dimensionFigures({
          tokens: 1000,
          costUsd: 0.5,
          credentialTokens: { subscriptionLogin: 0, apiKey: 1000, notRecorded: 0 },
          messages: 2,
          sessions: 1,
          agents: 1,
          lastAt: '2026-12-28T10:00:00.000Z',
          models: [{ model: 'model-large', tokens: 1000, messages: 2 }],
        }),
      },
    ],
    valueCount: 1,
    ...overrides,
  });
}

/**
 * `GET /api/cost/delegation-savings` (M-9, aggregate half). Like the
 * per-session builder below, `isEstimate` and `basis` are schema literals a
 * fixture may not flip - and the default is the HONEST empty shape: an empty
 * corpus, every counter zero, so a test that forgets to set a scope counter
 * cannot accidentally render a dollar figure with a fabricated denominator.
 */
export function aggregateSavings(
  overrides: Partial<AggregateDelegationSavingsDto> = {},
): AggregateDelegationSavingsDto {
  return {
    actualUsd: 0,
    hypotheticalUsd: 0,
    savingsUsd: 0,
    isEstimate: true,
    basis: 'stored-usage-rows',
    sessionsTotal: 0,
    sessionsWithSubagents: 0,
    sessionsPriced: 0,
    skippedSessionCount: 0,
    skippedSessions: [],
    subagentsPriced: 0,
    subagentsSkipped: 0,
    untypedAgents: 0,
    hypotheticalModels: [],
    scope: {
      from: null,
      to: null,
      project: null,
      undatedExcluded: { tokens: 0, costUsd: 0, unpricedTokens: 0 },
    },
    ...overrides,
  };
}

/**
 * `GET /api/cost/reconciliation` (CST-2). Defaults to the honest empty report:
 * no session carries a cost record, so nothing was compared.
 */
export function costReconciliation(
  overrides: Partial<CostReconciliationDto> = {},
): CostReconciliationDto {
  return {
    isAdvisory: true,
    tolerance: 1e-6,
    sessionsWithCostState: 0,
    sessionsReconciled: 0,
    skipped: { noValidRecord: 0, noSpan: 0, unreadable: 0 },
    verdicts: { drift: 0, unpriced: 0, unverifiable: 0, inBand: 0 },
    reportedUsd: 0,
    malformedRecords: 0,
    sessions: [],
    ...overrides,
  };
}

/** One session of that report: a single model whose figure is above the band. */
export function driftSession(
  overrides: Partial<SessionCostReconciliationDto> = {},
): SessionCostReconciliationDto {
  return {
    sessionId: 'drift-session-1',
    verdict: 'drift',
    reason: null,
    reportedUsd: 3,
    ledgerUsd: 1.75,
    models: [
      {
        model: 'claude-opus-4-8',
        verdict: 'drift',
        reason: null,
        reportedUsd: 3,
        computedLowUsd: 1.5,
        computedHighUsd: 2,
      },
    ],
    ...overrides,
  };
}

/**
 * `GET /api/sessions/:id/cost-analysis` (WP-C4 + WP-C5). `isEstimate` is a
 * literal `true` in the schema, not a flag a fixture may flip: the delegation
 * counterfactual is not observable, so no builder is allowed to produce a
 * shape that presents it as a measured dollar amount.
 */
export function costAnalysis(overrides: Partial<CostAnalysisDto> = {}): CostAnalysisDto {
  return {
    credentialKind: 'not_recorded',
    compaction: {
      naiveUsd: 0,
      repricedUsd: 0,
      deltaUsd: 0,
      compactionCount: 0,
      segments: [],
    },
    delegationSavings: {
      actualUsd: 0,
      hypotheticalUsd: 0,
      savingsUsd: 0,
      perAgent: [],
      skippedAgentIds: [],
      isEstimate: true,
    },
    partial: null,
    usageRecordsDropped: 0,
    ...overrides,
  };
}

/**
 * One compaction-delimited slice of a transcript. `boundary` defaults to null -
 * the segment that opens a transcript is opened by nothing, and that is a fact
 * about the stream rather than a missing field a fixture should paper over.
 */
export function compactionSegment(
  overrides: Partial<CompactionSegmentDto> = {},
): CompactionSegmentDto {
  return {
    agentId: null,
    index: 0,
    boundary: null,
    usd: 0.5,
    messageCount: 12,
    tokens: { input: 100, output: 200, cacheRead: 300, cacheWrite5m: 40, cacheWrite1h: 5 },
    ...overrides,
  };
}

/** One subagent's delegation counterfactual; `isEstimate` is not overridable. */
export function agentSavings(
  overrides: Partial<Omit<AgentDelegationSavingsDto, 'isEstimate'>> = {},
): AgentDelegationSavingsDto {
  return {
    agentId: 'cafebabe-0000-1111-2222-333333333333',
    parentAgentId: 'aaaaaaaa-1111-2222-3333-444444444444',
    actualUsd: 0.2,
    hypotheticalUsd: 0.9,
    savingsUsd: 0.7,
    hypotheticalModel: 'claude-opus-5',
    ...overrides,
    isEstimate: true,
  };
}

/** Minimal Response stand-in covering exactly what the api helpers touch. */
export function jsonResponse(status: number, body: unknown): Response {
  return {
    ok: status >= 200 && status < 300,
    status,
    json: () => Promise.resolve(body),
  } as Response;
}

/** A promise plus its resolver, so a test can hold a fetch in flight on purpose. */
export function deferred<T>(): { promise: Promise<T>; resolve: (value: T) => void } {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((res) => {
    resolve = res;
  });
  return { promise, resolve };
}

/** A response whose body is not JSON (json() rejects). */
export function textResponse(status: number): Response {
  return {
    ok: status >= 200 && status < 300,
    status,
    json: () => Promise.reject(new SyntaxError('not json')),
  } as Response;
}

/**
 * L5 (2026-09-09, WP-U13): one agent per persisted outcome cause, plus one
 * that carries none - the payload a view has to render honestly.
 *
 * Mirrors the SHAPE of the `agent-outcome-errors` fixture in
 * @agenthropic/test-fixtures, which this package cannot import (it is not a
 * dependency of apps/web, on purpose - the web tests never touch the ingest
 * side). The two agent ids that fixture defines are reused verbatim for the
 * two causes it actually carries, so a reader who greps `fa11ed01` or
 * `de1e7ed2` lands on both halves of the same story, and the statuses match
 * what the normalizer assigns there: `terminated_early` is the ONE cause in
 * `ERROR_CAUSES`, and `user_interrupt` deliberately keeps its ordinary
 * liveness status. The remaining four causes exist in the measured corpus
 * (19 concurrency_limit, 3 permission_failed, 2 dispatch_unavailable of 33)
 * but not in that two-agent fixture, so they get synthetic ids here.
 *
 * Deliberately spread across statuses: a surface that filtered on
 * `status === 'error'` would render exactly one of these seven rows.
 */
export function outcomeCauseAgents(): readonly AgentNodeDto[] {
  return [
    agentNode({
      id: 'fa11ed01',
      type: 'subagent',
      subagentType: 'Explore',
      status: 'error',
      outcomeCause: 'terminated_early',
    }),
    agentNode({
      id: 'de1e7ed2',
      type: 'subagent',
      subagentType: 'general-purpose',
      status: 'completed',
      outcomeCause: 'user_interrupt',
    }),
    agentNode({
      id: 'c0ffee01',
      type: 'subagent',
      subagentType: 'Plan',
      status: 'unknown',
      outcomeCause: 'concurrency_limit',
    }),
    agentNode({
      id: 'c0ffee02',
      type: 'subagent',
      subagentType: 'statusline-setup',
      status: 'completed',
      outcomeCause: 'permission_failed',
    }),
    agentNode({
      id: 'c0ffee03',
      type: 'subagent',
      subagentType: 'code-reviewer',
      status: 'waiting',
      outcomeCause: 'dispatch_unavailable',
    }),
    agentNode({
      id: 'c0ffee04',
      type: 'subagent',
      subagentType: 'doc-writer',
      status: 'working',
      outcomeCause: 'unclassified',
    }),
    // No parent-side outcome was ever observed for this one - by far the
    // commonest case, and NOT a claim that it finished cleanly.
    agentNode({
      id: 'c0ffee05',
      type: 'subagent',
      subagentType: 'Explore',
      status: 'completed',
      outcomeCause: null,
    }),
  ];
}

/** D11(a): one session that changed inside a `/api/changes` window. */
export function changedSession(overrides: Partial<ChangedSessionDto> = {}): ChangedSessionDto {
  return {
    id: 'cccccccc-1111-2222-3333-444444444444',
    credentialKind: 'not_recorded',
    title: null,
    customTitle: null,
    projectSlug: 'agenthropic',
    status: 'completed',
    startedAt: '2026-09-29T08:00:00.000Z',
    lastActivityAt: '2026-09-29T09:30:00.000Z',
    changedAt: '2026-09-29T09:30:00.000Z',
    change: 'new',
    agentsAppeared: 2,
    tokensAdded: 12_000,
    costAddedUsd: 0.42,
    unpricedTokensAdded: 0,
    ...overrides,
  };
}

/**
 * D11(a): a `/api/changes` answer. By default one new session, a consistent
 * `total`, zero residue and zero undated rows - the complete, unremarkable
 * window, so each honesty notice appears only when a test asks for it.
 */
export function changes(overrides: Partial<ChangesDto> = {}): ChangesDto {
  const sessions = overrides.sessions ?? [changedSession()];
  return {
    since: '2026-09-29T00:00:00.000Z',
    until: '2026-09-29T09:30:00.000Z',
    interval: '(since, until]',
    basis: 'event-time',
    ingestCursor: 7,
    lateIngested: null,
    sessions,
    totals: {
      sessionsNew: 1,
      sessionsUpdated: 0,
      sessionsUnknownStart: 0,
      agentsAppeared: 2,
      tokensAdded: 12_000,
      costAddedUsd: 0.42,
      unpricedTokensAdded: 0,
      credentialTokens: { subscriptionLogin: 0, apiKey: 0, notRecorded: 12_000 },
      tokensAddedOutsideChangedSessions: 0,
    },
    coverage: { undatedSessions: 0, undatedAgents: 0, undatedUsageRows: 0 },
    total: sessions.length,
    limit: 50,
    offset: 0,
    ...overrides,
  };
}

/**
 * 2026-12-22: one failed API attempt of `/api/errors`'s `recent` list - an
 * HTTP 529 on the main agent of the default session, the second of ten tries.
 */
export function apiErrorEvent(overrides: Partial<ApiErrorEventDto> = {}): ApiErrorEventDto {
  return {
    id: 'err-0001',
    occurredAt: '2026-12-22T09:30:00.000Z',
    sessionId: 'sess-1111-2222-3333-444444444444',
    sessionTitle: null,
    sessionCustomTitle: null,
    projectSlug: 'agenthropic',
    agentId: 'sess-1111-2222-3333-444444444444',
    agentType: 'main',
    subagentType: null,
    agentDescription: null,
    status: 529,
    connectionCode: null,
    networkDown: false,
    source: 'request_retry',
    retryAttempt: 2,
    maxRetries: 10,
    retryInMs: 1200,
    ...overrides,
  };
}

/** One served UTC hour; by default one HTTP 529 attempt. */
export function apiErrorHour(overrides: Partial<ApiErrorHourDto> = {}): ApiErrorHourDto {
  return {
    hour: '2026-12-22T09:00:00.000Z',
    attempts: 1,
    http429: 0,
    http529: 1,
    httpOther: 0,
    connection: 0,
    unclassified: 0,
    ...overrides,
  };
}

/** One kind row; by default the HTTP 529 of the default event. */
export function apiErrorKind(overrides: Partial<ApiErrorKindDto> = {}): ApiErrorKindDto {
  return {
    status: 529,
    connectionCode: null,
    attempts: 1,
    networkDown: 0,
    lastAt: '2026-12-22T09:30:00.000Z',
    ...overrides,
  };
}

/**
 * A `/api/errors` answer. By default empty - no failed attempt in the window -
 * so a view test that is not about API errors renders the quiet sentence and
 * nothing else; `apiErrorReportWith` below builds a populated one.
 */
export function apiErrorReport(overrides: Partial<ApiErrorReportDto> = {}): ApiErrorReportDto {
  return {
    basis: 'failed-attempts',
    scope: { from: '2026-12-15', to: null, project: null },
    totals: { attempts: 0, sessions: 0, firstAt: null, lastAt: null },
    classes: { http429: 0, http529: 0, httpOther: 0, connection: 0, unclassified: 0 },
    kinds: [],
    kindCount: 0,
    perHour: [],
    perHourTruncated: false,
    recent: [],
    ...overrides,
  };
}

/** A consistent one-attempt report: the default event, its hour and its kind. */
export function apiErrorReportWith(): ApiErrorReportDto {
  return apiErrorReport({
    totals: {
      attempts: 1,
      sessions: 1,
      firstAt: '2026-12-22T09:30:00.000Z',
      lastAt: '2026-12-22T09:30:00.000Z',
    },
    classes: { http429: 0, http529: 1, httpOther: 0, connection: 0, unclassified: 0 },
    kinds: [apiErrorKind()],
    kindCount: 1,
    perHour: [apiErrorHour()],
    recent: [apiErrorEvent()],
  });
}

/**
 * A fetch stub for a view test that is NOT about the API errors section: the
 * section's own request is answered with an empty report, and every other
 * request goes to `inner` - so a response a test queued for the board is
 * never consumed by the section, and `inner`'s call log is the board's alone.
 */
export function withQuietApiErrors(
  inner: (input: unknown, init?: unknown) => unknown,
): (input: unknown, init?: unknown) => unknown {
  return (input, init) =>
    String(input).startsWith('/api/errors')
      ? Promise.resolve(jsonResponse(200, apiErrorReport()))
      : inner(input, init);
}

/** One throughput series; `tokens` defaults to 100 of each kind. */
export function throughputAgent(overrides: Partial<ThroughputAgentDto> = {}): ThroughputAgentDto {
  return {
    agentId: 'aaaaaaaa-1111-2222-3333-444444444444',
    type: 'main',
    subagentType: null,
    description: null,
    tokens: { input: 100, cacheWrite: 100, output: 100, cacheRead: 100 },
    ...overrides,
  };
}

/**
 * A two-minute session: the main agent in both minutes, one subagent in the
 * second. Figures are small and hand-summed so view tests can assert them.
 */
export function sessionThroughput(
  overrides: Partial<SessionThroughputDto> = {},
): SessionThroughputDto {
  return {
    sessionId: 'aaaaaaaa-1111-2222-3333-444444444444',
    bucketSeconds: 60,
    agents: [
      throughputAgent({ tokens: { input: 30, cacheWrite: 200, output: 60, cacheRead: 800 } }),
      throughputAgent({
        agentId: 'agent-child',
        type: 'subagent',
        subagentType: 'Explore',
        description: 'Scan the repo',
        tokens: { input: 20, cacheWrite: 0, output: 40, cacheRead: 500 },
      }),
    ],
    buckets: [
      {
        at: '2026-04-02T00:00:00.000Z',
        agents: 1,
        cells: [{ agent: 0, input: 10, cacheWrite: 200, output: 20, cacheRead: 300 }],
      },
      {
        at: '2026-04-02T00:01:00.000Z',
        agents: 2,
        cells: [
          { agent: 0, input: 20, cacheWrite: 0, output: 40, cacheRead: 500 },
          { agent: 1, input: 20, cacheWrite: 0, output: 40, cacheRead: 500 },
        ],
      },
    ],
    peakMinute: {
      freshInput: { at: '2026-04-02T00:00:00.000Z', tokens: 210 },
      output: { at: '2026-04-02T00:01:00.000Z', tokens: 80 },
      cacheRead: { at: '2026-04-02T00:01:00.000Z', tokens: 1000 },
    },
    peakConcurrency: { at: '2026-04-02T00:01:00.000Z', agents: 2 },
    timed: { input: 50, cacheWrite: 200, output: 100, cacheRead: 1300 },
    untimed: { rows: 0, tokens: { input: 0, cacheWrite: 0, output: 0, cacheRead: 0 } },
    partial: null,
    usageRecordsDropped: 0,
    ...overrides,
  };
}

/**
 * Two idle-free minutes over all sessions: the figures of `sessionThroughput`
 * with a second session's request in the second minute.
 */
export function throughput(overrides: Partial<ThroughputDto> = {}): ThroughputDto {
  return {
    from: '2026-04-02T00:00:00.000Z',
    until: '2026-04-02T00:02:00.000Z',
    bucketSeconds: 60,
    buckets: [
      {
        at: '2026-04-02T00:00:00.000Z',
        tokens: { input: 10, cacheWrite: 200, output: 20, cacheRead: 300 },
        requests: 1,
        busiest: { freshInput: 210, output: 20, cacheRead: 300, requests: 1, agents: 1 },
      },
      {
        at: '2026-04-02T00:01:00.000Z',
        tokens: { input: 60, cacheWrite: 0, output: 120, cacheRead: 1500 },
        requests: 4,
        busiest: { freshInput: 60, output: 120, cacheRead: 1500, requests: 4, agents: 3 },
      },
    ],
    tokens: { input: 70, cacheWrite: 200, output: 140, cacheRead: 1800 },
    requests: 5,
    peakMinute: {
      freshInput: { at: '2026-04-02T00:00:00.000Z', tokens: 210 },
      output: { at: '2026-04-02T00:01:00.000Z', tokens: 120 },
      cacheRead: { at: '2026-04-02T00:01:00.000Z', tokens: 1500 },
      requests: { at: '2026-04-02T00:01:00.000Z', requests: 4 },
      agents: { at: '2026-04-02T00:01:00.000Z', agents: 3 },
    },
    untimedUsage: false,
    ...overrides,
  };
}

/** One request that carried 100,000 tokens, a quarter of its default window. */
export function contextRequest(overrides: Partial<ContextRequestDto> = {}): ContextRequestDto {
  return {
    sessionId: 'session-1',
    agentId: 'agent-1',
    at: '2026-04-02T00:01:00.000Z',
    model: 'synthetic-model-a',
    tokens: { input: 1000, cacheRead: 95_000, cacheWrite: 4000 },
    context: 100_000,
    window: { tokens: 400_000, source: 'default' },
    ...overrides,
  };
}

/** One agent with two requests, the later one smaller. */
export function context(overrides: Partial<ContextDto> = {}): ContextDto {
  const largest = contextRequest();
  const latest = contextRequest({
    at: '2026-04-02T00:02:00.000Z',
    tokens: { input: 500, cacheRead: 0, cacheWrite: 1500 },
    context: 2000,
  });
  return {
    sessionId: null,
    agentId: null,
    from: '2026-04-01T00:03:00.000Z',
    until: '2026-04-02T00:03:00.000Z',
    requestCount: 2,
    agentCount: 1,
    largest,
    agents: [
      {
        sessionId: 'session-1',
        agentId: 'agent-1',
        type: 'subagent',
        subagentType: 'Explore',
        description: 'synthetic search',
        requests: 2,
        latest,
        largest,
      },
    ],
    requests: [latest, largest],
    settings: { file: 'read', autoCompact: true },
    untimedUsage: false,
    ...overrides,
  };
}

/** One 5-hour limit that refused three requests of two agents in one session. */
export function limitHit(overrides: Partial<LimitHitDto> = {}): LimitHitDto {
  return {
    window: 'five_hour',
    resetsAt: '2026-04-02T03:00:00.000Z',
    firstAt: '2026-04-02T00:10:00.000Z',
    lastAt: '2026-04-02T00:12:00.000Z',
    refusals: 3,
    sessions: 1,
    agents: 2,
    first: {
      sessionId: 'session-1',
      agentId: 'agent-1',
      type: 'subagent',
      subagentType: 'Explore',
      description: 'synthetic search',
    },
    overage: { status: 'rejected', disabledReason: 'org_level_disabled', using: false },
    ...overrides,
  };
}

/** A five-hour window open since midnight, worked out from a reset seen the day before. */
export function limitWindow(overrides: Partial<LimitWindowDto> = {}): LimitWindowDto {
  return {
    window: 'five_hour',
    state: 'estimated',
    startsAt: '2026-04-02T00:00:00.000Z',
    resetsAt: '2026-04-02T05:00:00.000Z',
    anchor: {
      resetsAt: '2026-04-01T20:00:00.000Z',
      seenAt: '2026-04-01T17:30:00.000Z',
      source: 'refusal',
    },
    usage: {
      tokens: { input: 1_200, cacheWrite: 34_000, output: 5_600, cacheRead: 780_000 },
      requests: 42,
    },
    ...overrides,
  };
}

export function limitWindows(overrides: Partial<LimitWindowsDto> = {}): LimitWindowsDto {
  return {
    at: '2026-04-02T01:00:00.000Z',
    windows: [
      limitWindow(),
      limitWindow({
        window: 'seven_day',
        state: 'observed',
        startsAt: '2026-03-30T04:00:00.000Z',
        resetsAt: '2026-04-06T04:00:00.000Z',
        anchor: {
          resetsAt: '2026-04-06T04:00:00.000Z',
          seenAt: '2026-04-01T12:00:00.000Z',
          source: 'usage_command',
        },
      }),
    ],
    snapshot: {
      at: '2026-04-01T12:00:00.000Z',
      limits: [
        {
          kind: 'weekly_all',
          group: 'weekly',
          scopeModel: null,
          percent: 41.5,
          resetsAt: '2026-04-06T04:00:00.000Z',
        },
      ],
    },
    untimedUsage: false,
    ...overrides,
  };
}

export function limitHits(overrides: Partial<LimitHitsDto> = {}): LimitHitsDto {
  return {
    hitCount: 1,
    refusalCount: 3,
    withoutReset: { refusals: 0, lastAt: null },
    hits: [limitHit()],
    ...overrides,
  };
}

/** LIM-5: one agent, compacted twice; one of the two recorded no figures. */
export function compactionAgent(overrides: Partial<CompactionAgentDto> = {}): CompactionAgentDto {
  return {
    sessionId: 'session-1',
    agentId: 'agent-1',
    type: 'subagent',
    subagentType: 'Explore',
    description: 'synthetic search',
    compactions: 2,
    thrashing: false,
    dropped: { tokens: 151_000, compactions: 1 },
    duration: { ms: 125_000, compactions: 1 },
    latest: {
      at: '2026-04-02T00:10:00.000Z',
      trigger: 'auto',
      tokensBefore: 160_000,
      tokensAfter: 9_000,
      durationMs: 125_000,
    },
    ...overrides,
  };
}

export function compactions(overrides: Partial<CompactionsDto> = {}): CompactionsDto {
  const { dropped, duration, latest } = compactionAgent();
  return {
    sessionId: null,
    from: '2026-04-01T00:30:00.000Z',
    until: '2026-04-02T00:30:00.000Z',
    compactionCount: 2,
    sessionCount: 1,
    agentCount: 1,
    thrashingAgentCount: 0,
    dropped,
    duration,
    rule: { requests: 3, inARow: 3 },
    sessions: [
      {
        sessionId: 'session-1',
        compactions: 2,
        agents: 1,
        thrashingAgents: 0,
        lastAt: latest.at,
        dropped,
        duration,
      },
    ],
    agents: [compactionAgent()],
    ...overrides,
  };
}

/** HK-1: a hook that Claude Code could not find, twice; one of the two recorded no duration. */
export function hookGroup(overrides: Partial<HookGroupDto> = {}): HookGroupDto {
  return {
    label: 'notify.sh',
    event: 'PostToolUse',
    isAsync: false,
    exitCode: 127,
    runs: 2,
    succeeded: 0,
    errors: 2,
    cancelled: 0,
    timedOut: 0,
    time: { ms: 30, runs: 1 },
    sessions: 1,
    lastAt: '2026-04-02T00:10:00.000Z',
    ...overrides,
  };
}

export function hookSession(overrides: Partial<HookSessionDto> = {}): HookSessionDto {
  return {
    sessionId: 'session-1',
    project: 'project-1',
    runs: 2,
    succeeded: 0,
    errors: 2,
    cancelled: 0,
    timedOut: 0,
    time: { ms: 30, runs: 1 },
    lastAt: '2026-04-02T00:10:00.000Z',
    ...overrides,
  };
}

export function hookToolCall(overrides: Partial<HookToolCallDto> = {}): HookToolCallDto {
  return {
    toolUseId: 'toolu_1',
    sessionId: 'session-1',
    agentId: 'agent-1',
    toolName: 'Bash',
    runs: 2,
    errors: 2,
    time: { ms: 30, runs: 1 },
    lastAt: '2026-04-02T00:10:00.000Z',
    ...overrides,
  };
}

export function hookHealth(overrides: Partial<HookHealthDto> = {}): HookHealthDto {
  return {
    sessionId: null,
    project: null,
    from: '2026-04-01T00:30:00.000Z',
    until: '2026-04-02T00:30:00.000Z',
    runs: 2,
    succeeded: 0,
    errors: 2,
    cancelled: 0,
    timedOut: 0,
    time: { ms: 30, runs: 1 },
    asyncRuns: 0,
    unnamedRuns: 0,
    groupCount: 1,
    sessionCount: 1,
    toolCallCount: 1,
    toolCallTime: { ms: 30, runs: 1 },
    groups: [hookGroup()],
    sessions: [hookSession()],
    toolCalls: [hookToolCall()],
    ...overrides,
  };
}

export function hookDeliveryRow(overrides: Partial<HookDeliveryRowDto> = {}): HookDeliveryRowDto {
  return {
    sessionId: 'session-1',
    project: 'project-1',
    event: 'Stop',
    runs: 12,
    received: 0,
    gap: 12,
    lastAt: '2026-04-02T00:10:00.000Z',
    ...overrides,
  };
}

/** Runs of our hooks can be there, and no event arrived. */
export function hookDelivery(overrides: Partial<HookDeliveryDto> = {}): HookDeliveryDto {
  return {
    sessionId: null,
    project: null,
    from: '2026-04-01T00:30:00.000Z',
    until: '2026-04-02T00:30:00.000Z',
    runs: 12,
    asyncRuns: 12,
    curlRuns: 0,
    unnamedRuns: 0,
    received: 0,
    receivedWithoutSession: 0,
    gap: 12,
    firstReceivedAt: null,
    lastReceivedAt: null,
    rowCount: 1,
    rows: [hookDeliveryRow()],
    ...overrides,
  };
}

export function toolLatencyRow(overrides: Partial<ToolLatencyRowDto> = {}): ToolLatencyRowDto {
  return {
    toolName: 'Bash',
    calls: 5,
    timed: 3,
    withoutResult: 1,
    untimed: 1,
    p50Ms: 40,
    p95Ms: 65_000,
    longestMs: 65_000,
    ...overrides,
  };
}

export function slowToolCall(overrides: Partial<SlowToolCallDto> = {}): SlowToolCallDto {
  return {
    toolUseId: 'toolu_1',
    toolName: 'Bash',
    sessionId: 'session-1',
    project: 'project-1',
    agentId: 'agent-1',
    calledAt: '2026-04-02T00:10:00.000Z',
    durationMs: 65_000,
    ...overrides,
  };
}

export function toolLatency(overrides: Partial<ToolLatencyDto> = {}): ToolLatencyDto {
  return {
    project: null,
    from: '2026-04-01T00:30:00.000Z',
    until: '2026-04-02T00:30:00.000Z',
    calls: 5,
    timed: 3,
    withoutResult: 1,
    untimed: 1,
    undated: 0,
    toolCount: 1,
    tools: [toolLatencyRow()],
    slowest: [
      slowToolCall(),
      slowToolCall({ toolUseId: 'toolu_2', agentId: 'session-1', durationMs: 40 }),
      slowToolCall({ toolUseId: 'toolu_3', durationMs: 5 }),
    ],
    ...overrides,
  };
}

export function mcpServerProblems(
  overrides: Partial<McpServerProblemsDto> = {},
): McpServerProblemsDto {
  return {
    server: 'server-1',
    sessions: 2,
    pendingSessions: 1,
    failedSessions: 2,
    pendingTimes: 3,
    failedTimes: 40,
    lastErrorCode: 'ECONNREFUSED',
    lastAt: '2026-04-02T00:10:00.000Z',
    lastSessionId: 'session-1',
    ...overrides,
  };
}

export function mcpProblems(overrides: Partial<McpProblemsDto> = {}): McpProblemsDto {
  return {
    from: '2026-04-01T00:30:00.000Z',
    until: '2026-04-02T00:30:00.000Z',
    sessionCount: 2,
    times: 43,
    serverCount: 1,
    servers: [mcpServerProblems()],
    ...overrides,
  };
}

export function toolDenialRow(overrides: Partial<ToolDenialRowDto> = {}): ToolDenialRowDto {
  return {
    toolName: 'Bash',
    refused: 21,
    rule: 1,
    hook: 2,
    user: 3,
    autoMode: 4,
    autoModeUnavailable: 5,
    other: 6,
    interrupted: 7,
    cancelled: 8,
    ...overrides,
  };
}

export function toolRefusal(overrides: Partial<ToolRefusalDto> = {}): ToolRefusalDto {
  return {
    uuid: 'record-1',
    refusedAt: '2026-04-02T00:10:00.000Z',
    by: 'hook',
    toolName: 'Bash',
    sessionId: 'session-1',
    agentId: 'agent-1',
    ...overrides,
  };
}

export function toolDenials(overrides: Partial<ToolDenialsDto> = {}): ToolDenialsDto {
  const { toolName, ...counts } = toolDenialRow();
  return {
    from: '2026-04-01T00:30:00.000Z',
    until: '2026-04-02T00:30:00.000Z',
    ...counts,
    sessionCount: 2,
    sessionsNotRecorded: 0,
    toolCount: 1,
    tools: [{ toolName, ...counts }],
    latest: [
      toolRefusal(),
      toolRefusal({ uuid: 'record-2', by: 'user', toolName: null, agentId: 'session-1' }),
    ],
    ...overrides,
  };
}

export function peerSessionPair(overrides: Partial<PeerSessionPairDto> = {}): PeerSessionPairDto {
  return {
    session: {
      sessionId: 'session-1',
      project: 'alpha',
      title: 'First session',
      customTitle: null,
    },
    peer: { sessionId: 'session-2', project: null, title: null, customTitle: 'Second session' },
    peerName: null,
    sent: 3,
    received: 1,
    notDelivered: 1,
    lastAt: '2026-04-02T00:10:00.000Z',
    ...overrides,
  };
}

export function peerSessions(overrides: Partial<PeerSessionsDto> = {}): PeerSessionsDto {
  return {
    sessionId: null,
    from: '2026-04-01T00:30:00.000Z',
    until: '2026-04-02T00:30:00.000Z',
    messages: 4,
    pairCount: 1,
    pairs: [peerSessionPair()],
    unplaced: { sent: 0, received: 0 },
    sessionsNotRecorded: 0,
    ...overrides,
  };
}

/** A window in which nothing was used. */
export function idleThroughput(overrides: Partial<ThroughputDto> = {}): ThroughputDto {
  const none = { input: 0, cacheWrite: 0, output: 0, cacheRead: 0 };
  return throughput({
    buckets: throughput().buckets.map(({ at }) => ({
      at,
      tokens: none,
      requests: 0,
      busiest: { freshInput: 0, output: 0, cacheRead: 0, requests: 0, agents: 0 },
    })),
    tokens: none,
    requests: 0,
    peakMinute: { freshInput: null, output: null, cacheRead: null, requests: null, agents: null },
    ...overrides,
  });
}

/** 2026-12-23: the eight counters of the tools route; by default one answered, clean call. */
export function toolCallCounts(overrides: Partial<ToolCallCountsDto> = {}): ToolCallCountsDto {
  return {
    calls: 1,
    noResult: 0,
    errors: 0,
    errorFlagMissing: 0,
    interrupted: 0,
    interruptFlagRecorded: 1,
    timedOut: 0,
    detailMissing: 0,
    ...overrides,
  };
}

/** One tool row of one agent; by default a single clean `Bash` call. */
export function agentTool(overrides: Partial<AgentToolDto> = {}): AgentToolDto {
  return { tool: 'Bash', ...toolCallCounts(), ...overrides };
}

/** One agent's tool table; by default the main agent of the default session with one call. */
export function agentTools(overrides: Partial<AgentToolsDto> = {}): AgentToolsDto {
  return {
    agentId: 'sess-1111-2222-3333-444444444444',
    agentType: 'main',
    subagentType: null,
    agentDescription: null,
    totals: toolCallCounts(),
    tools: [agentTool()],
    ...overrides,
  };
}

/**
 * A `/api/sessions/:id/tools` answer. By default empty - no call recorded - so
 * a view test that is not about tools renders the quiet sentence and nothing
 * else; `sessionToolsWith` below builds a populated one.
 */
export function sessionTools(overrides: Partial<SessionToolsDto> = {}): SessionToolsDto {
  return {
    sessionId: 'sess-1111-2222-3333-444444444444',
    totals: toolCallCounts({ calls: 0, interruptFlagRecorded: 0 }),
    toolCount: 0,
    agents: [],
    coverage: { partial: null, unnamedCalls: 0 },
    ...overrides,
  };
}

/** A consistent one-call profile: the default agent with its one `Bash` call. */
export function sessionToolsWith(): SessionToolsDto {
  return sessionTools({ totals: toolCallCounts(), toolCount: 1, agents: [agentTools()] });
}

/** SES-5: one call of the timeline; by default answered after three seconds. */
export function timelineCall(overrides: Partial<TimelineCallDto> = {}): TimelineCallDto {
  return {
    tool: 'Bash',
    calledAt: '2026-12-26T09:00:00.000Z',
    resultAt: '2026-12-26T09:00:03.000Z',
    resultRecorded: true,
    isError: false,
    ...overrides,
  };
}

/** One agent's line; by default the main agent of the default session with one call. */
export function timelineLane(overrides: Partial<TimelineLaneDto> = {}): TimelineLaneDto {
  return {
    agentId: 'sess-1111-2222-3333-444444444444',
    agentType: 'main',
    subagentType: null,
    agentDescription: null,
    calls: [timelineCall()],
    ...overrides,
  };
}

/**
 * A `/api/sessions/:id/timeline` answer: one page that holds the whole session.
 * The counts follow the lanes and marks given; by default there are none.
 */
export function sessionTimeline(overrides: Partial<SessionTimelineDto> = {}): SessionTimelineDto {
  const { lanes = [], marks = [] } = overrides;
  const calls = lanes.reduce((sum, lane) => sum + lane.calls.length, 0);
  return {
    sessionId: 'sess-1111-2222-3333-444444444444',
    window: { from: null, before: null },
    lanes,
    marks,
    coverage: {
      partial: null,
      sessionCalls: calls,
      undatedCalls: 0,
      calls,
      marks: marks.length,
    },
    ...overrides,
  };
}

/** DIM-4: one agent of a workflow run; by default finished, with its result recorded. */
export function workflowAgent(overrides: Partial<WorkflowAgentDto> = {}): WorkflowAgentDto {
  return {
    agentId: 'deadbe01',
    inTree: true,
    label: 'review:gadgets',
    resultRecorded: true,
    agentType: 'subagent',
    subagentType: 'Explore',
    agentDescription: null,
    firstSeenAt: '2026-12-26T09:00:00.000Z',
    lastSeenAt: '2026-12-26T09:05:00.000Z',
    ...overrides,
  };
}

/** One phase of a run, with one agent. */
export function workflowPhase(overrides: Partial<WorkflowPhaseDto> = {}): WorkflowPhaseDto {
  return {
    phase: 'Review',
    usage: { tokens: 1200, costUsd: 0.5, unpricedTokens: 0 },
    agents: [workflowAgent()],
    ...overrides,
  };
}

/** One run, with one phase. */
export function workflowRun(overrides: Partial<WorkflowRunDto> = {}): WorkflowRunDto {
  return {
    runId: 'wf_9f8e7d6c5b4a',
    journalRecorded: true,
    phases: [workflowPhase()],
    ...overrides,
  };
}

/** A `/api/sessions/:id/workflows` answer; no run by default, as for most sessions. */
export function sessionWorkflows(
  overrides: Partial<SessionWorkflowsDto> = {},
): SessionWorkflowsDto {
  return {
    sessionId: 'sess-1111-2222-3333-444444444444',
    credentialKind: 'not_recorded',
    runs: [],
    coverage: {},
    ...overrides,
  };
}

/** DIM-2: one git operation; by default the main agent's commit. */
export function gitOperation(overrides: Partial<GitOperationDto> = {}): GitOperationDto {
  return {
    kind: 'commit',
    action: 'committed',
    occurredAt: '2026-12-26T09:00:00.000Z',
    branch: 'feat/gadgets',
    pullRequest: null,
    agentId: 'sess-1111-2222-3333-444444444444',
    agentType: 'main',
    subagentType: null,
    agentDescription: null,
    ...overrides,
  };
}

/**
 * A `/api/sessions/:id/durations` answer: by default a session that was read for
 * durations and recorded none.
 */
export function sessionDurations(
  overrides: Partial<SessionDurationsDto> = {},
): SessionDurationsDto {
  const none = { ms: null, timed: 0, recorded: 0 };
  return {
    sessionId: 'sess-1111-2222-3333-444444444444',
    wallMs: null,
    modelMs: null,
    retriesMs: null,
    toolsMs: null,
    thinking: none,
    hooks: none,
    compactions: none,
    coverage: { readForDurations: true, partial: null },
    ...overrides,
  };
}

/**
 * A `/api/sessions/:id/git` answer that lists everything it counts: the counts
 * follow the lists given, and by default there is nothing.
 */
export function sessionGit(overrides: Partial<SessionGitDto> = {}): SessionGitDto {
  const { pullRequests = [], operations = [] } = overrides;
  const count = (kind: GitOperationDto['kind']): number =>
    operations.filter((operation) => operation.kind === kind).length;
  return {
    sessionId: 'sess-1111-2222-3333-444444444444',
    pullRequests,
    operations,
    coverage: {
      partial: null,
      pullRequests: pullRequests.length,
      operations: {
        branch: count('branch'),
        commit: count('commit'),
        push: count('push'),
        pr: count('pr'),
      },
    },
    ...overrides,
  };
}

/** What one set of usage records spent, for `sessionPrompts`: nothing by default. */
export function promptFigures(overrides: Partial<PromptFiguresDto> = {}): PromptFiguresDto {
  return {
    tokens: 0,
    costUsd: 0,
    unpricedTokens: 0,
    messages: 0,
    agents: 0,
    models: [],
    ...overrides,
  };
}

/** One prompt of `sessionPrompts`, answered by one call of one agent. */
export function sessionPrompt(overrides: Partial<SessionPromptDto> = {}): SessionPromptDto {
  return {
    number: 1,
    submittedAt: '2026-12-26T09:00:00.000Z',
    origin: 'human',
    ...promptFigures({
      tokens: 1000,
      costUsd: 0.5,
      messages: 1,
      agents: 1,
      models: [{ model: 'model-a', tokens: 1000, unpricedTokens: 0 }],
    }),
    ...overrides,
  };
}

/** A `/api/sessions/:id/prompts` answer: by default a session with nothing in it. */
export function sessionPrompts(overrides: Partial<SessionPromptsDto> = {}): SessionPromptsDto {
  return {
    sessionId: 'sess-1111-2222-3333-444444444444',
    credentialKind: 'subscription_login',
    total: promptFigures(),
    notRecorded: promptFigures(),
    notListed: promptFigures(),
    prompts: [],
    coverage: {
      partial: null,
      usageRecordsDropped: 0,
      recorded: true,
      prompts: overrides.prompts?.length ?? 0,
    },
    ...overrides,
  };
}

/** LAT-4: one sender and recipient; by default the main agent to a stored subagent. */
export function messagePair(overrides: Partial<MessagePairDto> = {}): MessagePairDto {
  return {
    sender: {
      agentId: 'sess-1111-2222-3333-444444444444',
      agentType: 'main',
      subagentType: null,
      agentDescription: null,
    },
    recipient: {
      kind: 'agent',
      agentId: 'abcdef0123456789',
      agentType: 'subagent',
      subagentType: 'Explore',
      agentDescription: 'Map the code',
      names: [],
    },
    messages: 2,
    handbacks: 0,
    delivered: 1,
    notDelivered: 0,
    firstAt: '2026-12-26T09:00:00.000Z',
    lastAt: '2026-12-26T09:05:00.000Z',
    ...overrides,
  };
}

/**
 * A `/api/sessions/:id/messages` answer that lists everything it counts: the
 * counts follow the pairs given, and by default the session is known to have none.
 */
export function sessionMessages(overrides: Partial<SessionMessagesDto> = {}): SessionMessagesDto {
  const { pairs = [] } = overrides;
  return {
    sessionId: 'sess-1111-2222-3333-444444444444',
    recorded: true,
    pairs,
    coverage: {
      partial: null,
      pairs: pairs.length,
      messages: pairs.reduce((total, pair) => total + pair.messages, 0),
      arrivals: { matched: 0, unmatched: 0, unkeyed: 0 },
    },
    ...overrides,
  };
}

/** One link of `sessionLineage`: a stored session, as a subprocess. */
export function lineageLink(overrides: Partial<LineageLinkDto> = {}): LineageLinkDto {
  return {
    sessionId: 'sess-5555-6666-7777-888888888888',
    relation: 'subprocess',
    startedAt: '2026-12-26T09:00:00.000Z',
    known: true,
    ...overrides,
  };
}

/** A `/api/sessions/:id/lineage` answer: by default nothing is recorded. */
export function sessionLineage(overrides: Partial<SessionLineageDto> = {}): SessionLineageDto {
  return {
    sessionId: 'sess-1111-2222-3333-444444444444',
    resumed: false,
    compacted: false,
    sources: [],
    derived: [],
    coverage: {
      partial: null,
      recorded: true,
      sources: overrides.sources?.length ?? 0,
      derived: overrides.derived?.length ?? 0,
    },
    ...overrides,
  };
}

/**
 * A fetch stub for a SessionsView test that is NOT about the Durations, the Models, the
 * Tools, the Timeline, the Workflow runs, the Git, the Prompts, the Messages, the Origin
 * or the Hook events panel (the `withQuietApiErrors` pattern): each panel's own request is answered
 * with an empty body for the session it names, and every other request goes to
 * `inner` - so `inner`'s responses and call log stay the tree's and the list's.
 */
export function withQuietSessionPanels(
  inner: (input: unknown, init?: unknown) => unknown,
): (input: unknown, init?: unknown) => unknown {
  return (input, init) => {
    const detail = /^\/api\/sessions\/([^/?]+)$/.exec(String(input));
    if (detail !== null) {
      const id = decodeURIComponent(detail[1]!);
      return Promise.resolve(jsonResponse(200, sessionDetail({ id, models: [] })));
    }
    const events = /^\/api\/sessions\/([^/?]+)\/events\?/.exec(String(input));
    if (events !== null) {
      const sessionId = decodeURIComponent(events[1]!);
      return Promise.resolve(jsonResponse(200, sessionEvents({ sessionId, events: [] })));
    }
    const timeline = /^\/api\/sessions\/([^/?]+)\/timeline$/.exec(String(input));
    if (timeline !== null) {
      const sessionId = decodeURIComponent(timeline[1]!);
      return Promise.resolve(jsonResponse(200, sessionTimeline({ sessionId })));
    }
    const workflows = /^\/api\/sessions\/([^/?]+)\/workflows$/.exec(String(input));
    if (workflows !== null) {
      const sessionId = decodeURIComponent(workflows[1]!);
      return Promise.resolve(jsonResponse(200, sessionWorkflows({ sessionId })));
    }
    const durations = /^\/api\/sessions\/([^/?]+)\/durations$/.exec(String(input));
    if (durations !== null) {
      const sessionId = decodeURIComponent(durations[1]!);
      return Promise.resolve(jsonResponse(200, sessionDurations({ sessionId })));
    }
    const git = /^\/api\/sessions\/([^/?]+)\/git$/.exec(String(input));
    if (git !== null) {
      const sessionId = decodeURIComponent(git[1]!);
      return Promise.resolve(jsonResponse(200, sessionGit({ sessionId })));
    }
    const prompts = /^\/api\/sessions\/([^/?]+)\/prompts$/.exec(String(input));
    if (prompts !== null) {
      const sessionId = decodeURIComponent(prompts[1]!);
      return Promise.resolve(jsonResponse(200, sessionPrompts({ sessionId })));
    }
    const messages = /^\/api\/sessions\/([^/?]+)\/messages$/.exec(String(input));
    if (messages !== null) {
      const sessionId = decodeURIComponent(messages[1]!);
      return Promise.resolve(jsonResponse(200, sessionMessages({ sessionId })));
    }
    const lineage = /^\/api\/sessions\/([^/?]+)\/lineage$/.exec(String(input));
    if (lineage !== null) {
      const sessionId = decodeURIComponent(lineage[1]!);
      return Promise.resolve(jsonResponse(200, sessionLineage({ sessionId })));
    }
    const peers = /^\/api\/peers\?session=([^&]+)/.exec(String(input));
    if (peers !== null) {
      const sessionId = decodeURIComponent(peers[1]!);
      const none = { from: null, until: null, messages: 0, pairCount: 0, pairs: [] };
      return Promise.resolve(jsonResponse(200, peerSessions({ sessionId, ...none })));
    }
    const match = /^\/api\/sessions\/([^/?]+)\/tools$/.exec(String(input));
    return match === null
      ? inner(input, init)
      : Promise.resolve(
          jsonResponse(200, sessionTools({ sessionId: decodeURIComponent(match[1]!) })),
        );
  };
}
