import { describe, expect, it } from 'vitest';
import { Value } from '@sinclair/typebox/value';
import {
  AgentNodeSchema,
  AgentStatusSchema,
  AgentStatusChangedEventSchema,
  ApiErrorSchema,
  CostScopeSchema,
  CostSummaryResponseSchema,
  DEFAULT_COST_TOP_N,
  DEFAULT_COST_TOP_BRANCHES,
  DEFAULT_DAG_NODE_LIMIT,
  DEFAULT_PAGE_LIMIT,
  IngestFailedEventSchema,
  GlobalDagResponseSchema,
  MAX_COST_TOP_N,
  MAX_DAG_NODE_LIMIT,
  MAX_PAGE_LIMIT,
  OrchestrationEdgeDtoSchema,
  DailyCostSchema,
  ModelUsageCostSchema,
  ProjectCostSchema,
  BranchCostSchema,
  BranchBreakdownSchema,
  RealtimeEventSchema,
  SessionDetailSchema,
  SessionEventsResponseSchema,
  SessionHookEventSchema,
  SessionIngestedEventSchema,
  SessionListResponseSchema,
  SessionRejectedErrorSchema,
  SessionTreeResponseSchema,
  nullable,
  type AgentNodeDto,
  type OrchestrationEdgeDto,
  type SessionHookEventDto,
  type SessionSummaryDto,
} from '../src/index';
import { Type } from '@sinclair/typebox';

const agentNode: AgentNodeDto = {
  id: 'agent-1',
  sessionId: 'session-1',
  type: 'subagent',
  subagentType: 'explorer',
  description: 'Map the ingest pipeline',
  models: ['claude-opus-5-5', 'claude-haiku-5-5'],
  status: 'working',
  statusSource: 'own_transcript',
  statusAt: '2026-07-11T00:05:00Z',
  endedAs: null,
  outcomeCause: 'concurrency_limit',
  parentAgentId: 'agent-0',
  firstSeenAt: '2026-07-11T00:00:00Z',
  lastSeenAt: '2026-07-11T00:05:00Z',
  totalTokens: 1200,
  costUsd: 0.012,
  unpricedTokens: 0,
};

const edge: OrchestrationEdgeDto = {
  id: 1,
  sessionId: 'session-1',
  parentAgentId: 'agent-0',
  childAgentId: 'agent-1',
  source: 'tool_use',
  instance: 'default',
  hostId: 'host-1',
  createdAt: '2026-07-11T00:00:00Z',
};

const sessionSummary: SessionSummaryDto = {
  credentialKind: 'not_recorded',
  id: 'session-1',
  title: null,
  customTitle: null,
  agentName: null,
  projectSlug: 'demo',
  status: 'active',
  statusSource: 'hook',
  statusAt: '2026-07-11T01:00:00Z',
  startedAt: '2026-07-11T00:00:00Z',
  lastActivityAt: '2026-07-11T01:00:00Z',
  agentCount: 2,
  totalTokens: 3400,
  totalCostUsd: 0.05,
  unpricedTokens: 100,
  statusCounts: { working: 1, waiting: 0, completed: 1, error: 0, unknown: 0 },
  outcomeCauseCounts: {
    concurrency_limit: 0,
    user_interrupt: 0,
    permission_failed: 0,
    dispatch_unavailable: 0,
    terminated_early: 0,
    unclassified: 0,
  },
  partial: null,
  usageRecordsDropped: 0,
};

describe('common API schemas', () => {
  it('nullable() accepts both the base type and null', () => {
    const schema = nullable(Type.String());
    expect(Value.Check(schema, 'text')).toBe(true);
    expect(Value.Check(schema, null)).toBe(true);
    expect(Value.Check(schema, 5)).toBe(false);
  });

  it('ApiErrorSchema is exactly { error: string }', () => {
    expect(Value.Check(ApiErrorSchema, { error: 'Unauthorized.' })).toBe(true);
    expect(Value.Check(ApiErrorSchema, { error: 'x', detail: 'leak' })).toBe(false);
    expect(Value.Check(ApiErrorSchema, {})).toBe(false);
  });

  it('SessionRejectedErrorSchema carries the uniform error plus a machine-readable code and reason', () => {
    for (const code of ['quarantined', 'ingest-failing'] as const) {
      expect(
        Value.Check(SessionRejectedErrorSchema, { error: 'x', code, reason: 'no price' }),
      ).toBe(true);
    }
    // A code outside the two ingest verdicts would be a promise the server never makes.
    expect(
      Value.Check(SessionRejectedErrorSchema, { error: 'x', code: 'missing', reason: 'r' }),
    ).toBe(false);
    // Nothing else may ride along - no path, no errno.
    expect(
      Value.Check(SessionRejectedErrorSchema, {
        error: 'x',
        code: 'quarantined',
        reason: 'r',
        errno: 'EACCES',
      }),
    ).toBe(false);
    expect(Value.Check(SessionRejectedErrorSchema, { error: 'x', code: 'quarantined' })).toBe(
      false,
    );
  });

  it('AgentStatusSchema accepts all five statuses including unknown', () => {
    for (const status of ['working', 'waiting', 'completed', 'error', 'unknown']) {
      expect(Value.Check(AgentStatusSchema, status)).toBe(true);
    }
    expect(Value.Check(AgentStatusSchema, 'idle')).toBe(false);
  });

  it('pagination and cap constants are coherent (default never above max)', () => {
    expect(DEFAULT_PAGE_LIMIT).toBeLessThanOrEqual(MAX_PAGE_LIMIT);
    expect(DEFAULT_COST_TOP_N).toBeLessThanOrEqual(MAX_COST_TOP_N);
    expect(DEFAULT_COST_TOP_BRANCHES).toBeGreaterThanOrEqual(1);
    expect(DEFAULT_COST_TOP_BRANCHES).toBeLessThanOrEqual(MAX_COST_TOP_N);
    expect(DEFAULT_DAG_NODE_LIMIT).toBeLessThanOrEqual(MAX_DAG_NODE_LIMIT);
  });
});

describe('graph schemas', () => {
  it('accepts a full agent node and a node with nullable fields at null', () => {
    expect(Value.Check(AgentNodeSchema, agentNode)).toBe(true);
    expect(
      Value.Check(AgentNodeSchema, {
        ...agentNode,
        type: null,
        subagentType: null,
        description: null,
        models: [],
        status: null,
        statusSource: null,
        statusAt: null,
        endedAs: null,
        outcomeCause: null,
        parentAgentId: null,
        firstSeenAt: null,
        lastSeenAt: null,
      }),
    ).toBe(true);
  });

  it('requires the description and the models list - null and empty, never absent', () => {
    // An unnamed agent is `description: null` and an agent with no usage is
    // `models: []`. Both are said, so a reader can tell "none" from "not sent".
    const withoutDescription: Record<string, unknown> = { ...agentNode };
    delete withoutDescription.description;
    const withoutModels: Record<string, unknown> = { ...agentNode };
    delete withoutModels.models;
    expect(Value.Check(AgentNodeSchema, withoutDescription)).toBe(false);
    expect(Value.Check(AgentNodeSchema, withoutModels)).toBe(false);
    expect(Value.Check(AgentNodeSchema, { ...agentNode, description: 7 })).toBe(false);
    expect(Value.Check(AgentNodeSchema, { ...agentNode, models: null })).toBe(false);
    expect(Value.Check(AgentNodeSchema, { ...agentNode, models: 'claude-opus-5-5' })).toBe(false);
    expect(Value.Check(AgentNodeSchema, { ...agentNode, models: [null] })).toBe(false);
  });

  it('rejects an agent node with negative tokens or extra properties', () => {
    expect(Value.Check(AgentNodeSchema, { ...agentNode, totalTokens: -1 })).toBe(false);
    expect(Value.Check(AgentNodeSchema, { ...agentNode, secret: true })).toBe(false);
  });

  it('holds the status source, its instant and the ending to the stored words (ST-1)', () => {
    const list = (over: Record<string, unknown>) => ({
      sessions: [{ ...sessionSummary, ...over }],
      total: 1,
      limit: 50,
      offset: 0,
      openCalls: [],
      promptCaches: [],
    });
    for (const statusSource of [
      'hook',
      'sidecar',
      'parent_transcript',
      'own_transcript',
      'watchdog',
    ]) {
      expect(Value.Check(AgentNodeSchema, { ...agentNode, statusSource })).toBe(true);
      expect(Value.Check(SessionListResponseSchema, list({ statusSource }))).toBe(true);
    }
    for (const endedAs of ['completed', 'failed', 'killed']) {
      expect(Value.Check(AgentNodeSchema, { ...agentNode, endedAs })).toBe(true);
    }
    expect(Value.Check(AgentNodeSchema, { ...agentNode, statusSource: 'guess' })).toBe(false);
    expect(Value.Check(AgentNodeSchema, { ...agentNode, endedAs: 'stopped' })).toBe(false);
    expect(Value.Check(SessionListResponseSchema, list({ statusSource: 'guess' }))).toBe(false);
    // Null is said, never left out: "not recorded" is not "not sent".
    const withoutSource: Record<string, unknown> = { ...agentNode };
    delete withoutSource.statusSource;
    expect(Value.Check(AgentNodeSchema, withoutSource)).toBe(false);
    // A session has no ending of its own.
    expect(Value.Check(SessionListResponseSchema, list({ endedAs: 'killed' }))).toBe(false);
  });

  it('accepts every persisted outcome cause and rejects an unknown one', () => {
    // The six literals are the same set migration 17's CHECK constraint holds,
    // so a cause that reaches the DB can always be served back out. A seventh
    // value must fail here, or the union would be decoration rather than a gate.
    for (const outcomeCause of [
      'concurrency_limit',
      'user_interrupt',
      'permission_failed',
      'dispatch_unavailable',
      'terminated_early',
      'unclassified',
    ]) {
      expect(Value.Check(AgentNodeSchema, { ...agentNode, outcomeCause })).toBe(true);
    }
    expect(Value.Check(AgentNodeSchema, { ...agentNode, outcomeCause: 'failed' })).toBe(false);
    expect(Value.Check(AgentNodeSchema, { ...agentNode, outcomeCause: '' })).toBe(false);
  });

  it('accepts every persisted edge source and rejects an unknown one', () => {
    for (const source of [
      'tool_use',
      'directory',
      'task_notification',
      'queue_operation',
      'legacy_explore',
      'prompt_id',
    ]) {
      expect(Value.Check(OrchestrationEdgeDtoSchema, { ...edge, source })).toBe(true);
    }
    expect(Value.Check(OrchestrationEdgeDtoSchema, { ...edge, source: 'guessed' })).toBe(false);
    expect(Value.Check(OrchestrationEdgeDtoSchema, { ...edge, extra: 1 })).toBe(false);
  });
});

describe('session schemas', () => {
  it('accepts a session list response and rejects a summary missing statusCounts', () => {
    expect(
      Value.Check(SessionListResponseSchema, {
        sessions: [sessionSummary],
        total: 1,
        limit: 50,
        offset: 0,
        openCalls: [],
        promptCaches: [],
      }),
    ).toBe(true);
    const withoutCounts: Record<string, unknown> = { ...sessionSummary };
    delete withoutCounts.statusCounts;
    expect(
      Value.Check(SessionListResponseSchema, {
        sessions: [withoutCounts],
        total: 1,
        limit: 50,
        offset: 0,
        openCalls: [],
        promptCaches: [],
      }),
    ).toBe(false);
  });

  it('a prompt cache names one or two parts under a recorded lifetime (LAT-10)', () => {
    const list = (parts: unknown): unknown => ({
      sessions: [sessionSummary],
      total: 1,
      limit: 50,
      offset: 0,
      openCalls: [],
      promptCaches: [
        {
          sessionId: 'session-1',
          lastRequestAt: '2026-07-11T10:00:00.000Z',
          parts,
          lifetimeFrom: 'request',
        },
      ],
    });
    const part = { lifetimeSeconds: 300, expiresAt: '2026-07-11T10:05:00.000Z' };
    expect(Value.Check(SessionListResponseSchema, list([part]))).toBe(true);
    expect(
      Value.Check(SessionListResponseSchema, list([part, { ...part, lifetimeSeconds: 3600 }])),
    ).toBe(true);
    expect(Value.Check(SessionListResponseSchema, list([]))).toBe(false);
    expect(Value.Check(SessionListResponseSchema, list([{ ...part, lifetimeSeconds: 60 }]))).toBe(
      false,
    );
  });

  it('statusCounts must include the unknown bucket', () => {
    const counts = { working: 0, waiting: 0, completed: 0, error: 0 };
    expect(
      Value.Check(SessionListResponseSchema, {
        sessions: [{ ...sessionSummary, statusCounts: counts }],
        total: 1,
        limit: 50,
        offset: 0,
        openCalls: [],
        promptCaches: [],
      }),
    ).toBe(false);
  });

  it('outcomeCauseCounts carries exactly the six cause buckets (D9)', () => {
    const list = (outcomeCauseCounts: unknown): unknown => ({
      sessions: [{ ...sessionSummary, outcomeCauseCounts }],
      total: 1,
      limit: 50,
      offset: 0,
      openCalls: [],
      promptCaches: [],
    });
    const missingOne: Record<string, unknown> = { ...sessionSummary.outcomeCauseCounts };
    delete missingOne.unclassified;
    expect(Value.Check(SessionListResponseSchema, list(missingOne))).toBe(false);
    // An invented "ok" bucket is refused: no cause observed is not success.
    expect(
      Value.Check(SessionListResponseSchema, list({ ...sessionSummary.outcomeCauseCounts, ok: 3 })),
    ).toBe(false);
    expect(
      Value.Check(
        SessionListResponseSchema,
        list({ ...sessionSummary.outcomeCauseCounts, terminated_early: -1 }),
      ),
    ).toBe(false);
    const withoutCauses: Record<string, unknown> = { ...sessionSummary };
    delete withoutCauses.outcomeCauseCounts;
    expect(
      Value.Check(SessionListResponseSchema, {
        sessions: [withoutCauses],
        total: 1,
        limit: 50,
        offset: 0,
        openCalls: [],
        promptCaches: [],
      }),
    ).toBe(false);
  });

  it('accepts a session detail (summary + edgeCount + models)', () => {
    const detail = {
      ...sessionSummary,
      edgeCount: 1,
      models: [{ model: 'claude-fable-5', tokens: 3400, costUsd: 0.05, unpricedTokens: 100 }],
    };
    expect(Value.Check(SessionDetailSchema, detail)).toBe(true);
    expect(Value.Check(SessionDetailSchema, { ...detail, extra: 1 })).toBe(false);
    expect(Value.Check(SessionDetailSchema, sessionSummary)).toBe(false);
  });

  it('accepts a session tree with agents, edges and the unattributed rollup', () => {
    const tree = {
      sessionId: 'session-1',
      credentialKind: 'api_key',
      startedAt: '2026-07-11T10:00:00Z',
      lastActivityAt: null,
      openCalls: [],
      agents: [{ ...agentNode, spawn: null }],
      edges: [edge],
      agentCount: 1,
      edgeCount: 1,
      unattributed: { totalTokens: 10, costUsd: 0.0001, unpricedTokens: 0 },
      partial: null,
      usageRecordsDropped: 0,
    };
    expect(Value.Check(SessionTreeResponseSchema, tree)).toBe(true);
    expect(Value.Check(SessionTreeResponseSchema, { ...tree, unattributed: {} })).toBe(false);
    // `spawn` is the tree's own field: required there, unknown to a plain node.
    expect(Value.Check(SessionTreeResponseSchema, { ...tree, agents: [agentNode] })).toBe(false);
    expect(Value.Check(AgentNodeSchema, { ...agentNode, spawn: null })).toBe(false);
  });
});

describe('hook liveness event schemas (WP-D5)', () => {
  const hookEvent: SessionHookEventDto = {
    id: 1,
    rawEventId: 10,
    agentId: 'agent-1',
    eventType: 'Stop',
    occurredAt: '2026-07-11T10:00:00Z',
    occurredAtSource: 'receipt',
  };

  it('accepts a full event and one with nullable fields at null', () => {
    expect(Value.Check(SessionHookEventSchema, hookEvent)).toBe(true);
    expect(
      Value.Check(SessionHookEventSchema, {
        ...hookEvent,
        agentId: null,
        eventType: null,
        occurredAt: null,
      }),
    ).toBe(true);
  });

  it("occurredAtSource is a closed union - only 'receipt' exists today", () => {
    expect(Value.Check(SessionHookEventSchema, { ...hookEvent, occurredAtSource: 'event' })).toBe(
      false,
    );
    const withoutSource: Record<string, unknown> = { ...hookEvent };
    delete withoutSource.occurredAtSource;
    expect(Value.Check(SessionHookEventSchema, withoutSource)).toBe(false);
  });

  it('the DTO is closed - a payload field can never ride along', () => {
    expect(Value.Check(SessionHookEventSchema, { ...hookEvent, payload: { x: 1 } })).toBe(false);
    expect(Value.Check(SessionHookEventSchema, { ...hookEvent, prompt: 'leak' })).toBe(false);
  });

  it('accepts the session events response and rejects a missing total', () => {
    const response = {
      sessionId: 'session-1',
      events: [hookEvent],
      total: 1,
      limit: 50,
      offset: 0,
    };
    expect(Value.Check(SessionEventsResponseSchema, response)).toBe(true);
    const withoutTotal: Record<string, unknown> = { ...response };
    delete withoutTotal.total;
    expect(Value.Check(SessionEventsResponseSchema, withoutTotal)).toBe(false);
    expect(Value.Check(SessionEventsResponseSchema, { ...response, extra: 1 })).toBe(false);
  });
});

/** A cost summary's scope when nothing narrowed it. */
const WHOLE_CORPUS_SCOPE = {
  from: null,
  to: null,
  project: null,
  undatedExcluded: { tokens: 0, costUsd: 0, unpricedTokens: 0 },
};

/** The per-branch breakdown of a scope that holds no usage. */
const NO_BRANCHES = {
  top: [],
  count: 0,
  hasMore: false,
  withoutBranch: { tokens: 0, costUsd: 0, unpricedTokens: 0 },
};

/** The token split of a per-model, per-day or per-project row, all input. */
const allInput = (tokens: number) => ({
  tokenSplit: { input: tokens, output: 0, cacheRead: 0, cacheWrite5m: 0, cacheWrite1h: 0 },
  cacheHitRatio: 0,
  ...unrecorded(tokens),
});

/** The credential split of a row whose sessions did not record one. */
function unrecorded(tokens: number) {
  return { credentialTokens: { subscriptionLogin: 0, apiKey: 0, notRecorded: tokens } };
}

/** The credential split of the totals of an empty scope. */
const NO_CREDENTIALS = {
  subscriptionLogin: { tokens: 0, costUsd: 0, unpricedTokens: 0 },
  apiKey: { tokens: 0, costUsd: 0, unpricedTokens: 0 },
  notRecorded: { tokens: 0, costUsd: 0, unpricedTokens: 0 },
};

describe('cost and DAG schemas', () => {
  it('accepts a full cost summary', () => {
    const summary = {
      scope: WHOLE_CORPUS_SCOPE,
      totals: { tokens: 5000, costUsd: 0.07, unpricedTokens: 100 },
      perCredential: NO_CREDENTIALS,
      perModel: [
        {
          model: 'claude-fable-5',
          tokens: 5000,
          costUsd: 0.07,
          unpricedTokens: 100,
          ...allInput(5000),
        },
      ],
      perDay: [
        { day: '2026-07-11', tokens: 4000, costUsd: 0.06, unpricedTokens: 0, ...allInput(4000) },
        { day: 'unknown', tokens: 1000, costUsd: 0.01, unpricedTokens: 100, ...allInput(1000) },
      ],
      perProject: [
        {
          projectSlug: 'proj-a',
          sessions: 1,
          tokens: 5000,
          costUsd: 0.07,
          unpricedTokens: 100,
          ...allInput(5000),
        },
      ],
      topSessions: [
        {
          sessionId: 'session-1',
          title: 'Add session titles',
          customTitle: null,
          projectSlug: null,
          tokens: 5000,
          costUsd: 0.07,
          unpricedTokens: 100,
          credentialKind: 'not_recorded',
          partial: null,
          usageRecordsDropped: 0,
        },
      ],
      sessionCount: 1,
      hasMore: false,
      branches: NO_BRANCHES,
      partialSessions: 0,
      usageRecordsDropped: 0,
      sessionsWithMalformedLines: 0,
      malformedLinesSkipped: 0,
    };
    expect(Value.Check(CostSummaryResponseSchema, summary)).toBe(true);
    expect(Value.Check(CostSummaryResponseSchema, { ...summary, totals: undefined })).toBe(false);
  });

  it('requires the population counter next to the topSessions slice (L1)', () => {
    const base = {
      scope: WHOLE_CORPUS_SCOPE,
      totals: { tokens: 0, costUsd: 0, unpricedTokens: 0 },
      perCredential: NO_CREDENTIALS,
      perModel: [],
      perDay: [],
      perProject: [],
      topSessions: [],
      branches: NO_BRANCHES,
      partialSessions: 0,
      usageRecordsDropped: 0,
      sessionsWithMalformedLines: 0,
      malformedLinesSkipped: 0,
    };
    // Both fields are mandatory: a payload without them is the pre-L1 shape,
    // which a client must refuse rather than render as "0 of 0".
    expect(Value.Check(CostSummaryResponseSchema, base)).toBe(false);
    expect(Value.Check(CostSummaryResponseSchema, { ...base, sessionCount: 0 })).toBe(false);
    expect(Value.Check(CostSummaryResponseSchema, { ...base, hasMore: false })).toBe(false);
    expect(
      Value.Check(CostSummaryResponseSchema, { ...base, sessionCount: 0, hasMore: false }),
    ).toBe(true);
    // A slice of an empty corpus that claims more, or a negative / fractional
    // population, is not a summary.
    expect(
      Value.Check(CostSummaryResponseSchema, { ...base, sessionCount: -1, hasMore: false }),
    ).toBe(false);
    expect(
      Value.Check(CostSummaryResponseSchema, { ...base, sessionCount: 1.5, hasMore: true }),
    ).toBe(false);
    expect(
      Value.Check(CostSummaryResponseSchema, { ...base, sessionCount: 51, hasMore: 'yes' }),
    ).toBe(false);
  });

  it('rejects a negative dollar figure anywhere in the cost summary', () => {
    // Whole apart from the one figure, so the refusal is about the dollars
    // and not about a field the literal happened to leave out.
    const whole = {
      scope: WHOLE_CORPUS_SCOPE,
      totals: { tokens: 0, costUsd: 0, unpricedTokens: 0 },
      perCredential: NO_CREDENTIALS,
      perModel: [],
      perDay: [],
      perProject: [],
      topSessions: [],
      sessionCount: 0,
      hasMore: false,
      branches: NO_BRANCHES,
      partialSessions: 0,
      usageRecordsDropped: 0,
      sessionsWithMalformedLines: 0,
      malformedLinesSkipped: 0,
    };
    expect(Value.Check(CostSummaryResponseSchema, whole)).toBe(true);
    expect(
      Value.Check(CostSummaryResponseSchema, {
        ...whole,
        totals: { tokens: 0, costUsd: -0.01, unpricedTokens: 0 },
      }),
    ).toBe(false);
    expect(
      Value.Check(CostSummaryResponseSchema, {
        ...whole,
        scope: {
          ...WHOLE_CORPUS_SCOPE,
          undatedExcluded: { tokens: 0, costUsd: -0.01, unpricedTokens: 0 },
        },
      }),
    ).toBe(false);
    expect(
      Value.Check(CostSummaryResponseSchema, {
        ...whole,
        perProject: [
          {
            projectSlug: 'proj-a',
            sessions: 1,
            tokens: 0,
            costUsd: -0.01,
            unpricedTokens: 0,
            ...allInput(0),
          },
        ],
      }),
    ).toBe(false);
  });

  it('requires the scope the figures were computed in (2026-12-19)', () => {
    const whole = {
      scope: WHOLE_CORPUS_SCOPE,
      totals: { tokens: 0, costUsd: 0, unpricedTokens: 0 },
      perCredential: NO_CREDENTIALS,
      perModel: [],
      perDay: [],
      perProject: [],
      topSessions: [],
      sessionCount: 0,
      hasMore: false,
      branches: NO_BRANCHES,
      partialSessions: 0,
      usageRecordsDropped: 0,
      sessionsWithMalformedLines: 0,
      malformedLinesSkipped: 0,
    };
    // A summary without its scope or its per-project list is the shape from
    // before the filter existed; a client must refuse it, not caption it
    // "all time" by default.
    for (const key of ['scope', 'perProject', 'branches'] as const) {
      const without: Record<string, unknown> = { ...whole };
      delete without[key];
      expect(Value.Check(CostSummaryResponseSchema, without), key).toBe(false);
    }
    expect(
      Value.Check(CostSummaryResponseSchema, {
        ...whole,
        scope: {
          from: '2026-07-10',
          to: '2026-07-12',
          project: 'proj-a',
          undatedExcluded: { tokens: 800, costUsd: 0, unpricedTokens: 800 },
        },
      }),
    ).toBe(true);
  });

  it('accepts a scope with any bound open and refuses one with a bound missing', () => {
    expect(Value.Check(CostScopeSchema, WHOLE_CORPUS_SCOPE)).toBe(true);
    expect(Value.Check(CostScopeSchema, { ...WHOLE_CORPUS_SCOPE, from: '2026-07-10' })).toBe(true);
    expect(Value.Check(CostScopeSchema, { ...WHOLE_CORPUS_SCOPE, to: '2026-07-10' })).toBe(true);
    // null is the statement "no bound"; an absent key is no statement at all.
    for (const key of ['from', 'to', 'project', 'undatedExcluded'] as const) {
      const without: Record<string, unknown> = { ...WHOLE_CORPUS_SCOPE };
      delete without[key];
      expect(Value.Check(CostScopeSchema, without), key).toBe(false);
    }
    expect(Value.Check(CostScopeSchema, { ...WHOLE_CORPUS_SCOPE, from: 20260710 })).toBe(false);
    expect(Value.Check(CostScopeSchema, { ...WHOLE_CORPUS_SCOPE, extra: 1 })).toBe(false);
  });

  it('accepts a per-project row with a null slug and refuses a broken count', () => {
    const row = {
      projectSlug: null,
      sessions: 2,
      tokens: 1500,
      costUsd: 3,
      unpricedTokens: 0,
      ...allInput(1500),
    };
    expect(Value.Check(ProjectCostSchema, row)).toBe(true);
    expect(Value.Check(ProjectCostSchema, { ...row, projectSlug: 'proj-a' })).toBe(true);
    expect(Value.Check(ProjectCostSchema, { ...row, sessions: -1 })).toBe(false);
    expect(Value.Check(ProjectCostSchema, { ...row, sessions: 1.5 })).toBe(false);
    expect(Value.Check(ProjectCostSchema, { ...row, extra: 1 })).toBe(false);
    const withoutSlug: Record<string, unknown> = { ...row };
    delete withoutSlug['projectSlug'];
    expect(Value.Check(ProjectCostSchema, withoutSlug)).toBe(false);
  });

  it.each([
    ['per-model', ModelUsageCostSchema, { model: 'claude-fable-5' }],
    ['per-day', DailyCostSchema, { day: '2026-07-11' }],
    ['per-project', ProjectCostSchema, { projectSlug: null, sessions: 1 }],
  ])('requires the token split and the cache-hit ratio of a %s row', (_name, schema, identity) => {
    const row = { ...identity, tokens: 9, costUsd: 0, unpricedTokens: 9, ...allInput(9) };
    expect(Value.Check(schema, row)).toBe(true);
    // null is the statement "no prompt tokens"; an absent ratio is no statement.
    expect(Value.Check(schema, { ...row, cacheHitRatio: null })).toBe(true);
    expect(Value.Check(schema, { ...row, cacheHitRatio: 1 })).toBe(true);
    for (const cacheHitRatio of [-0.1, 1.1, '0.5', undefined]) {
      expect(Value.Check(schema, { ...row, cacheHitRatio }), String(cacheHitRatio)).toBe(false);
    }
    expect(Value.Check(schema, { ...row, tokenSplit: undefined })).toBe(false);
    for (const bucket of Object.keys(row.tokenSplit)) {
      const tokenSplit: Record<string, unknown> = { ...row.tokenSplit };
      delete tokenSplit[bucket];
      expect(Value.Check(schema, { ...row, tokenSplit }), bucket).toBe(false);
    }
  });

  it.each([
    ['per-model', ModelUsageCostSchema, { model: 'claude-fable-5', ...allInput(9) }],
    ['per-day', DailyCostSchema, { day: '2026-07-11', ...allInput(9) }],
    ['per-project', ProjectCostSchema, { projectSlug: null, sessions: 1, ...allInput(9) }],
    ['per-branch', BranchCostSchema, { projectSlug: null, gitBranch: null, sessions: 1 }],
  ])('requires the tokens of a %s row by credential (2026-12-29)', (_name, schema, identity) => {
    const row = { ...identity, tokens: 9, costUsd: 0, unpricedTokens: 9, ...unrecorded(9) };
    expect(Value.Check(schema, row)).toBe(true);
    expect(Value.Check(schema, { ...row, credentialTokens: undefined })).toBe(false);
    for (const kind of Object.keys(row.credentialTokens)) {
      const credentialTokens = { ...row.credentialTokens, [kind]: undefined };
      expect(Value.Check(schema, { ...row, credentialTokens }), kind).toBe(false);
    }
  });

  it('accepts a per-branch row with either half of its identity null', () => {
    const row = {
      projectSlug: 'proj-a',
      gitBranch: 'feat/cost-by-branch',
      sessions: 2,
      tokens: 1500,
      costUsd: 3,
      unpricedTokens: 0,
      ...unrecorded(1500),
    };
    expect(Value.Check(BranchCostSchema, row)).toBe(true);
    // No branch recorded, and usage whose session has no project.
    expect(Value.Check(BranchCostSchema, { ...row, gitBranch: null })).toBe(true);
    expect(Value.Check(BranchCostSchema, { ...row, projectSlug: null, gitBranch: null })).toBe(
      true,
    );
    expect(Value.Check(BranchCostSchema, { ...row, sessions: 1.5 })).toBe(false);
    expect(Value.Check(BranchCostSchema, { ...row, costUsd: -1 })).toBe(false);
    expect(Value.Check(BranchCostSchema, { ...row, extra: 1 })).toBe(false);
    // null is the statement "no branch recorded"; an absent key is no statement.
    for (const key of ['projectSlug', 'gitBranch'] as const) {
      const without: Record<string, unknown> = { ...row };
      delete without[key];
      expect(Value.Check(BranchCostSchema, without), key).toBe(false);
    }
  });

  it('carries the per-branch breakdown in a summary, or null when it is withheld', () => {
    const summary = {
      scope: WHOLE_CORPUS_SCOPE,
      totals: { tokens: 1500, costUsd: 3, unpricedTokens: 0 },
      perCredential: NO_CREDENTIALS,
      perModel: [],
      perDay: [],
      perProject: [],
      topSessions: [],
      sessionCount: 0,
      hasMore: false,
      branches: {
        top: [
          {
            projectSlug: 'proj-a',
            gitBranch: 'main',
            sessions: 1,
            tokens: 1000,
            costUsd: 2,
            unpricedTokens: 0,
            ...unrecorded(1000),
          },
        ],
        count: 2,
        hasMore: true,
        withoutBranch: { tokens: 500, costUsd: 1, unpricedTokens: 0 },
      },
      partialSessions: 0,
      usageRecordsDropped: 0,
      sessionsWithMalformedLines: 0,
      malformedLinesSkipped: 0,
    };
    expect(Value.Check(CostSummaryResponseSchema, summary)).toBe(true);
    // Withheld: the per-branch table does not reproduce the cost rollup.
    expect(Value.Check(CostSummaryResponseSchema, { ...summary, branches: null })).toBe(true);

    const { branches } = summary;
    expect(Value.Check(BranchBreakdownSchema, branches)).toBe(true);
    expect(Value.Check(BranchBreakdownSchema, { ...branches, count: -1 })).toBe(false);
    expect(Value.Check(BranchBreakdownSchema, { ...branches, hasMore: 1 })).toBe(false);
    expect(Value.Check(BranchBreakdownSchema, { ...branches, extra: 1 })).toBe(false);
    for (const key of ['top', 'count', 'hasMore', 'withoutBranch'] as const) {
      const without: Record<string, unknown> = { ...branches };
      delete without[key];
      expect(Value.Check(BranchBreakdownSchema, without), key).toBe(false);
    }
  });

  it('accepts a global DAG response with counts and the truncated flag', () => {
    const dag = {
      nodes: [agentNode],
      edges: [edge],
      sessions: [
        {
          id: 'session-1',
          title: 'Fix the flaky login test',
          customTitle: null,
          credentialKind: 'subscription_login',
        },
        { id: 'session-2', title: null, customTitle: null, credentialKind: 'not_recorded' },
      ],
      counts: {
        totalSessions: 1,
        totalAgents: 2,
        totalEdges: 1,
        edgesAcrossScope: 1,
        returnedAgents: 1,
        returnedEdges: 1,
        truncated: true,
      },
      scope: {
        range: 'recent',
        from: '2026-06-21',
        to: '2026-07-20',
        project: null,
        status: 'working',
        session: null,
        q: null,
        recordedAgents: 7,
      },
    };
    expect(Value.Check(GlobalDagResponseSchema, dag)).toBe(true);
    expect(
      Value.Check(GlobalDagResponseSchema, {
        ...dag,
        counts: { ...dag.counts, truncated: 'yes' },
      }),
    ).toBe(false);
    for (const scope of [
      { ...dag.scope, range: 'week' },
      { ...dag.scope, status: 'running' },
      { ...dag.scope, recordedAgents: -1 },
    ]) {
      expect(Value.Check(GlobalDagResponseSchema, { ...dag, scope })).toBe(false);
    }
    for (const session of [
      { id: 'session-1' },
      { id: 'session-1', title: null },
      { id: 'session-1', title: null, customTitle: null },
      { id: 'session-1', title: null, customTitle: null, credentialKind: 'free' },
      {
        id: 'session-1',
        title: null,
        customTitle: null,
        credentialKind: 'not_recorded',
        extra: 1,
      },
    ]) {
      expect(Value.Check(GlobalDagResponseSchema, { ...dag, sessions: [session] })).toBe(false);
    }
  });
});

describe('realtime event schemas', () => {
  const ingested = {
    type: 'session-ingested',
    sessionId: 'session-1',
    projectSlug: 'demo',
    agentCount: 3,
    edgesInserted: 2,
    usageRowsInserted: 40,
    costUsd: 0.12,
    occurredAt: '2026-07-11T00:00:00Z',
  };

  const statusChanged = {
    type: 'agent-status-changed',
    sessionId: 'session-1',
    agentId: 'agent-1',
    status: 'completed',
    previousStatus: 'working',
    occurredAt: '2026-07-11T00:00:00Z',
  };

  const ingestFailed = {
    type: 'ingest-failed',
    payload: {
      sessionId: 'session-2',
      reason: 'refusing to price at $0: unknown model id "unpriced-model-z"',
      attempt: 2,
      willRetry: true,
      occurredAt: '2026-07-11T00:00:00Z',
    },
  };

  it('accepts the three typed events, each on its own arm', () => {
    expect(Value.Check(SessionIngestedEventSchema, ingested)).toBe(true);
    expect(Value.Check(AgentStatusChangedEventSchema, statusChanged)).toBe(true);
    expect(Value.Check(IngestFailedEventSchema, ingestFailed)).toBe(true);
    for (const event of [ingested, statusChanged, ingestFailed]) {
      expect(Value.Check(RealtimeEventSchema, event)).toBe(true);
    }
  });

  it('is a closed union: an unknown type with an opaque payload is not an event (D5)', () => {
    // Until 2026-09-09 a generic `{ type: string, payload: object }` arm made
    // this pass; the arm is gone, so a frame nobody publishes validates nowhere.
    expect(Value.Check(RealtimeEventSchema, { type: 'custom', payload: { a: 1 } })).toBe(false);
    expect(Value.Check(RealtimeEventSchema, { type: 'custom', payload: {} })).toBe(false);
    // And a known name with the wrong envelope is not rescued by another arm.
    expect(Value.Check(RealtimeEventSchema, { type: 'ingest-failed', sessionId: 's' })).toBe(false);
    // The `type` is a literal, not a string: a well-formed ingest-failed
    // payload under any other name is refused by the arm and by the union.
    const renamed = { ...ingestFailed, type: 'custom' };
    expect(Value.Check(IngestFailedEventSchema, renamed)).toBe(false);
    expect(Value.Check(RealtimeEventSchema, renamed)).toBe(false);
  });

  it('pins every ingest-failed payload field and refuses extras on both levels', () => {
    const { payload } = ingestFailed;
    const withPayload = (overrides: Record<string, unknown>) => ({
      type: 'ingest-failed',
      payload: { ...payload, ...overrides },
    });
    // `occurredAt` belongs inside the envelope (the dashboard narrows it there);
    // beside `type` it is an extra property and the frame is refused.
    expect(Value.Check(IngestFailedEventSchema, { ...ingestFailed, occurredAt: 'x' })).toBe(false);
    expect(Value.Check(IngestFailedEventSchema, withPayload({ path: '/Users/x' }))).toBe(false);
    for (const field of ['sessionId', 'reason', 'attempt', 'willRetry', 'occurredAt']) {
      const missing: Record<string, unknown> = { ...payload };
      delete missing[field];
      expect(
        Value.Check(IngestFailedEventSchema, { type: 'ingest-failed', payload: missing }),
      ).toBe(false);
    }
    expect(Value.Check(IngestFailedEventSchema, withPayload({ attempt: 0 }))).toBe(false);
    expect(Value.Check(IngestFailedEventSchema, withPayload({ attempt: 1.5 }))).toBe(false);
    expect(Value.Check(IngestFailedEventSchema, withPayload({ willRetry: 'yes' }))).toBe(false);
    expect(Value.Check(IngestFailedEventSchema, withPayload({ reason: null }))).toBe(false);
    expect(
      Value.Check(IngestFailedEventSchema, withPayload({ attempt: 3, willRetry: false })),
    ).toBe(true);
  });

  it('allows null costUsd (not-yet-priced) but never a missing field', () => {
    expect(Value.Check(SessionIngestedEventSchema, { ...ingested, costUsd: null })).toBe(true);
    const withoutCost: Record<string, unknown> = { ...ingested };
    delete withoutCost.costUsd;
    expect(Value.Check(SessionIngestedEventSchema, withoutCost)).toBe(false);
  });

  it('rejects an unknown status and extra properties on status-changed', () => {
    expect(Value.Check(AgentStatusChangedEventSchema, { ...statusChanged, status: 'done' })).toBe(
      false,
    );
    expect(Value.Check(AgentStatusChangedEventSchema, { ...statusChanged, extra: 1 })).toBe(false);
  });

  it('a bare { type } without payload matches no member of the union', () => {
    expect(Value.Check(RealtimeEventSchema, { type: 'mystery' })).toBe(false);
  });
});
