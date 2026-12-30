/**
 * CA-8 / AU-10 - unit cover for the hand-written response-body predicates.
 *
 * `api.test.ts` proves the BEHAVIOUR these back: a body that parses and still
 * cannot be trusted is refused rather than cast, and the caller is told which
 * kind of failure it was. This file proves the predicates themselves, one
 * rejected field at a time, because the boundary tests can only afford one
 * representative case per endpoint and the interesting question here is
 * per-FIELD: which absence blacks a panel out, and which one is deliberately
 * let through to a renderer that already says "unreadable" in that one cell.
 *
 * Each case is written as the malformed payload a server version-skew would
 * actually produce - a dropped key or a nulled figure - rather than as an
 * abstract type probe, so the file doubles as the record of what the guards
 * consider load-bearing.
 */
import { describe, expect, it } from 'vitest';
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
import {
  aggregateSavings,
  agentNode,
  agentSpawn,
  apiErrorEvent,
  apiErrorHour,
  apiErrorKind,
  apiErrorReport,
  apiErrorReportWith,
  changedSession,
  changes,
  agentSavings,
  compactionSegment,
  costAnalysis,
  costReconciliation,
  driftSession,
  costScope,
  costSummary,
  credentialTokens,
  globalDag,
  openToolCall,
  promptCache,
  projectCost,
  branchBreakdown,
  branchCost,
  hookEvent,
  sessionDetail,
  sessionEvents,
  sessionList,
  sessionSummary,
  sessionTree,
  agentTool,
  agentTools,
  sessionTools,
  sessionToolsWith,
  gitOperation,
  sessionDurations,
  messagePair,
  sessionGit,
  sessionPrompt,
  sessionPrompts,
  sessionMessages,
  lineageLink,
  sessionLineage,
  sessionTimeline,
  timelineCall,
  timelineLane,
  sessionWorkflows,
  workflowAgent,
  workflowPhase,
  workflowRun,
  filledLeakage,
  filledUsageByDimension,
  usageByDimension,
  delegationLeakage,
  tokenSplit,
  topAgents,
} from './fixtures';

/**
 * The predicates take what `api.ts` hands them: a parsed body, already known to
 * be a non-null object and nothing more. Building the malformed cases means
 * saying things the DTO types forbid - that is the point - so every fixture is
 * widened here rather than each case carrying its own cast.
 */
function body(value: unknown): Record<string, unknown> {
  return value as Record<string, unknown>;
}

/** A copy of `value` with one key dropped - the field a server stopped sending. */
function omit<T extends object>(value: T, key: keyof T & string): Record<string, unknown> {
  // `{ ...value }` is typed `T`, and a bare `T extends object` carries no
  // index signature - the widening is the cast, not the spread.
  const clone = { ...value } as Record<string, unknown>;
  delete clone[key];
  return clone;
}

describe('isSessionList', () => {
  it('accepts a populated list', () => {
    expect(isSessionList(body(sessionList([sessionSummary()])))).toBe(true);
  });

  it('accepts an empty list, which is a fact and not a gap', () => {
    expect(isSessionList(body(sessionList()))).toBe(true);
  });

  it('refuses a missing `sessions` container', () => {
    expect(isSessionList(omit(sessionList(), 'sessions'))).toBe(false);
  });

  it('refuses a `sessions` value that is not an array', () => {
    expect(isSessionList(body({ ...sessionList(), sessions: { 0: sessionSummary() } }))).toBe(
      false,
    );
  });

  it('refuses a non-record row, which has no properties to read', () => {
    expect(isSessionList(body({ ...sessionList(), sessions: ['aaaa-bbbb'] }))).toBe(false);
  });

  it('refuses a missing `openCalls`, and a call with no `openCount` or `waitingOnUser`', () => {
    const list = sessionList([sessionSummary()], { openCalls: [openToolCall()] });
    expect(isSessionList(body(list))).toBe(true);
    expect(isSessionList(omit(list, 'openCalls'))).toBe(false);
    expect(
      isSessionList(body({ ...list, openCalls: [omit(openToolCall(), 'openCount') as never] })),
    ).toBe(false);
    expect(
      isSessionList(body({ ...list, openCalls: [omit(openToolCall(), 'waitingOnUser') as never] })),
    ).toBe(false);
  });

  it('refuses a missing `promptCaches`, and a cache without parts or a lifetime', () => {
    const list = sessionList([sessionSummary()], { promptCaches: [promptCache()] });
    const withCache = (cache: unknown) => body({ ...list, promptCaches: [cache as never] });
    expect(isSessionList(body(list))).toBe(true);
    expect(isSessionList(omit(list, 'promptCaches'))).toBe(false);
    expect(isSessionList(withCache(omit(promptCache(), 'parts')))).toBe(false);
    expect(isSessionList(withCache({ ...promptCache(), parts: [{ expiresAt: 'x' }] }))).toBe(false);
  });

  it('refuses a missing `total`, which the list prints as a count', () => {
    expect(isSessionList(omit(sessionList(), 'total'))).toBe(false);
  });

  it.each(['agentCount', 'totalTokens', 'totalCostUsd', 'unpricedTokens'] as const)(
    'refuses a row with no `%s`',
    (key) => {
      expect(isSessionList(body(sessionList([omit(sessionSummary(), key) as never])))).toBe(false);
    },
  );

  it('refuses a nulled figure as firmly as an absent one', () => {
    // The quiet case: `null > 0` is false, so a nulled `unpricedTokens`
    // withdraws the "~ n unpriced" caveat instead of showing a gap.
    expect(
      isSessionList(body(sessionList([sessionSummary({ unpricedTokens: null as never })]))),
    ).toBe(false);
  });

  it('refuses a numeric STRING, which the global `isFinite` would have accepted', () => {
    expect(
      isSessionList(body(sessionList([sessionSummary({ totalTokens: '1200' as never })]))),
    ).toBe(false);
  });

  it('refuses a missing `statusCounts` object, which the board reads through', () => {
    expect(
      isSessionList(body(sessionList([omit(sessionSummary(), 'statusCounts') as never]))),
    ).toBe(false);
  });

  it('refuses a null `statusCounts`, which is an object to `typeof`', () => {
    expect(
      isSessionList(body(sessionList([sessionSummary({ statusCounts: null as never })]))),
    ).toBe(false);
  });

  it('refuses an array `statusCounts`, which has no named buckets', () => {
    expect(isSessionList(body(sessionList([sessionSummary({ statusCounts: [] as never })])))).toBe(
      false,
    );
  });

  it('accepts a `statusCounts` the server sent holes in (rule 2)', () => {
    // Pinned by the honesty suite: an omitted bucket renders as an explicit
    // "no figure" marker, which says strictly more than a blacked-out board.
    expect(
      isSessionList(
        body(
          sessionList([sessionSummary({ statusCounts: { working: 1, completed: 2 } as never })]),
        ),
      ),
    ).toBe(true);
  });

  it('accepts an unreadable `status` string, which prints as itself (rule 2)', () => {
    expect(isSessionList(body(sessionList([sessionSummary({ status: 'moon' as never })])))).toBe(
      true,
    );
  });

  // DG-4. The companion to the case above, and the one the docblock's rule-2
  // exemption for `status` actually rests on. A server that RENAMES or DROPS
  // the field is the realistic version-skew - far likelier than one that sends
  // a status word nobody has heard of - and it arrives here as a non-string.
  // The guard must let it through: `statusMeta` answers it with
  // `unrecognised (no status word sent)`, which is strictly more than a
  // blacked-out session list would say. Pinned from this end so that tightening
  // the guard into a blackout is a test failure and not a silent judgement
  // call; `status.test.ts` (SV-3) pins the other end, the renderer this
  // exemption defers to.
  it('accepts a `status` that is not a string at all (rule 2)', () => {
    expect(isSessionList(body(sessionList([sessionSummary({ status: undefined as never })])))).toBe(
      true,
    );
    expect(isSessionList(body(sessionList([sessionSummary({ status: 7 as never })])))).toBe(true);
  });
});

describe('isSessionDetail', () => {
  it('accepts a session with models and one with none', () => {
    expect(isSessionDetail(body(sessionDetail()))).toBe(true);
    expect(isSessionDetail(body(sessionDetail({ models: [] })))).toBe(true);
  });

  it.each([
    'models',
    'totalTokens',
    'totalCostUsd',
    'unpricedTokens',
    'partial',
    'usageRecordsDropped',
  ] as const)('refuses a body with no `%s`', (key) => {
    expect(isSessionDetail(omit(sessionDetail(), key))).toBe(false);
  });

  it.each(['tokens', 'costUsd', 'unpricedTokens'] as const)(
    'refuses a model row with no `%s`',
    (key) => {
      const row = omit(sessionDetail().models[0]!, key);
      expect(isSessionDetail(body({ ...sessionDetail(), models: [row] }))).toBe(false);
    },
  );

  it('accepts a body without the fields no view reads from it', () => {
    for (const key of ['agentCount', 'statusCounts', 'edgeCount'] as const) {
      expect(isSessionDetail(omit(sessionDetail(), key))).toBe(true);
    }
  });
});

describe('isSessionEvents', () => {
  it('accepts a page with events, with null fields, and an empty one', () => {
    expect(isSessionEvents(body(sessionEvents()))).toBe(true);
    const bare = hookEvent({ agentId: null, eventType: null, occurredAt: null });
    expect(isSessionEvents(body(sessionEvents({ events: [bare] })))).toBe(true);
    expect(isSessionEvents(body(sessionEvents({ events: [] })))).toBe(true);
  });

  it.each(['events', 'total', 'offset'] as const)('refuses a body with no `%s`', (key) => {
    expect(isSessionEvents(omit(sessionEvents(), key))).toBe(false);
  });

  it.each(['id', 'agentId', 'eventType', 'occurredAt'] as const)(
    'refuses an event with no `%s`',
    (key) => {
      const row = omit(hookEvent(), key);
      expect(isSessionEvents(body({ ...sessionEvents(), events: [row] }))).toBe(false);
    },
  );

  it('accepts a body without the fields no view reads from it', () => {
    expect(isSessionEvents(omit(sessionEvents(), 'limit'))).toBe(true);
    const row = omit(hookEvent(), 'occurredAtSource');
    expect(isSessionEvents(body({ ...sessionEvents(), events: [row] }))).toBe(true);
  });
});

describe('isSessionTree', () => {
  it('refuses a missing `openCalls`, and a call with no `openCount` or `waitingOnUser`', () => {
    const tree = sessionTree({ openCalls: [openToolCall()] });
    expect(isSessionTree(body(tree))).toBe(true);
    expect(isSessionTree(omit(tree, 'openCalls'))).toBe(false);
    expect(
      isSessionTree(body({ ...tree, openCalls: [omit(openToolCall(), 'openCount') as never] })),
    ).toBe(false);
    expect(
      isSessionTree(body({ ...tree, openCalls: [omit(openToolCall(), 'waitingOnUser') as never] })),
    ).toBe(false);
  });

  it('refuses an agent served without `spawn`, which the tree reads on every node', () => {
    const tree = sessionTree({ agents: [{ ...agentNode(), spawn: agentSpawn() }] });
    expect(isSessionTree(body(tree))).toBe(true);
    expect(isSessionTree(body({ ...tree, agents: [agentNode() as never] }))).toBe(false);
  });

  it('accepts a populated tree', () => {
    expect(isSessionTree(body(sessionTree({ agents: [agentNode()] })))).toBe(true);
  });

  it('refuses a missing `unattributed` rollup', () => {
    expect(isSessionTree(omit(sessionTree(), 'unattributed'))).toBe(false);
  });

  it('refuses an `unattributed` rollup with no `unpricedTokens`', () => {
    const tree = sessionTree();
    expect(
      isSessionTree(body({ ...tree, unattributed: omit(tree.unattributed, 'unpricedTokens') })),
    ).toBe(false);
  });

  it.each(['agentCount', 'edgeCount'] as const)('refuses a tree with no `%s`', (key) => {
    expect(isSessionTree(omit(sessionTree(), key))).toBe(false);
  });

  it('refuses an agent row with no `costUsd`', () => {
    expect(
      isSessionTree(body(sessionTree({ agents: [omit(agentNode(), 'costUsd') as never] }))),
    ).toBe(false);
  });

  it('refuses a missing `edges` array, which the tree maps and counts', () => {
    expect(isSessionTree(omit(sessionTree(), 'edges'))).toBe(false);
  });
});

describe('isGlobalDag', () => {
  it('accepts a populated graph', () => {
    expect(isGlobalDag(body(globalDag({ nodes: [agentNode()] })))).toBe(true);
  });

  it('accepts a graph from a server that sends no `sessions` yet', () => {
    expect(isGlobalDag(omit(globalDag({ nodes: [agentNode()] }), 'sessions'))).toBe(true);
  });

  it.each([null, {}, [null], ['s1']])('refuses `sessions` sent as %j', (sessions) => {
    expect(isGlobalDag(body({ ...globalDag(), sessions }))).toBe(false);
  });

  it('accepts a graph from a server that knows no scope yet', () => {
    const dag = globalDag();
    const older = { ...dag, counts: omit(dag.counts, 'edgesAcrossScope') };
    expect(isGlobalDag(omit(older, 'scope'))).toBe(true);
    // A scope without the count of what it left out is not an older server.
    expect(isGlobalDag(body(older))).toBe(false);
  });

  it.each([null, [], 'all', {}])('refuses `scope` sent as %j', (scope) => {
    expect(isGlobalDag(body({ ...globalDag(), scope }))).toBe(false);
  });

  it('refuses a missing `counts` block', () => {
    expect(isGlobalDag(omit(globalDag(), 'counts'))).toBe(false);
  });

  it.each([
    'totalSessions',
    'totalAgents',
    'totalEdges',
    'returnedAgents',
    'returnedEdges',
  ] as const)('refuses counts with no `%s`', (key) => {
    const dag = globalDag();
    expect(isGlobalDag(body({ ...dag, counts: omit(dag.counts, key) }))).toBe(false);
  });

  it('refuses a missing `truncated` flag, whose falsiness claims completeness', () => {
    const dag = globalDag();
    expect(isGlobalDag(body({ ...dag, counts: omit(dag.counts, 'truncated') }))).toBe(false);
  });

  it("refuses a `truncated` flag sent as a string, since `'false'` is truthy", () => {
    const dag = globalDag();
    expect(isGlobalDag(body({ ...dag, counts: { ...dag.counts, truncated: 'false' } }))).toBe(
      false,
    );
  });

  it('refuses a node with no `totalTokens`, which ranks the burners table', () => {
    expect(
      isGlobalDag(body(globalDag({ nodes: [omit(agentNode(), 'totalTokens') as never] }))),
    ).toBe(false);
  });

  it('refuses a missing `nodes` array', () => {
    expect(isGlobalDag(omit(globalDag(), 'nodes'))).toBe(false);
  });

  it('refuses a missing `edges` array', () => {
    expect(isGlobalDag(omit(globalDag(), 'edges'))).toBe(false);
  });
});

describe('isCostSummary', () => {
  it('accepts a fully populated summary', () => {
    expect(
      isCostSummary(
        body(
          costSummary({
            perModel: [{ model: 'claude-opus-5', tokens: 1, costUsd: 1, unpricedTokens: 0 }],
            perDay: [{ day: '2026-09-03', tokens: 1, costUsd: 1, unpricedTokens: 0 }],
            topSessions: [
              {
                sessionId: 's',
                title: null,
                customTitle: null,
                partial: null,
                usageRecordsDropped: 0,
                projectSlug: null,
                tokens: 1,
                costUsd: 1,
                unpricedTokens: 0,
              },
            ],
          }),
        ),
      ),
    ).toBe(true);
  });

  it('refuses a missing `totals` block', () => {
    expect(isCostSummary(omit(costSummary(), 'totals'))).toBe(false);
  });

  it.each(['tokens', 'costUsd', 'unpricedTokens'] as const)(
    'refuses totals with no `%s`',
    (key) => {
      const summary = costSummary();
      expect(isCostSummary(body({ ...summary, totals: omit(summary.totals, key) }))).toBe(false);
    },
  );

  it('accepts NaN, which no JSON body can carry and F-5 already renders honestly', () => {
    const summary = costSummary();
    expect(
      isCostSummary(body({ ...summary, totals: { ...summary.totals, costUsd: Number.NaN } })),
    ).toBe(true);
  });

  it.each([
    ['perModel', { model: 'claude-opus-5' }],
    ['perDay', { day: '2026-09-03' }],
    ['perProject', { projectSlug: null, sessions: 1 }],
  ] as const)('refuses a `%s` row without a whole token split or a ratio', (key, identity) => {
    const row = {
      ...identity,
      tokens: 1,
      costUsd: 1,
      unpricedTokens: 0,
      tokenSplit: tokenSplit({ input: 1 }),
      cacheHitRatio: 0,
      credentialTokens: credentialTokens({ notRecorded: 1 }),
    };
    const check = (changed: unknown) => isCostSummary(body({ ...costSummary(), [key]: [changed] }));
    expect(check(row)).toBe(true);
    // null is "not available", an answer; an absent ratio is an older server.
    expect(check({ ...row, cacheHitRatio: null })).toBe(true);
    expect(check(omit(row, 'cacheHitRatio'))).toBe(false);
    expect(check({ ...row, cacheHitRatio: '0.5' })).toBe(false);
    expect(check(omit(row, 'tokenSplit'))).toBe(false);
    for (const bucket of Object.keys(row.tokenSplit) as (keyof typeof row.tokenSplit)[]) {
      expect(check({ ...row, tokenSplit: omit(row.tokenSplit, bucket) }), bucket).toBe(false);
    }
    // CST-4: without the kinds the page could not say what the dollars are.
    expect(check(omit(row, 'credentialTokens'))).toBe(false);
    for (const kind of ['subscriptionLogin', 'apiKey', 'notRecorded'] as const) {
      const short = omit(row.credentialTokens, kind);
      expect(check({ ...row, credentialTokens: short }), kind).toBe(false);
    }
  });

  it('refuses totals per credential kind that are absent, short or not figures', () => {
    const summary = costSummary();
    const check = (perCredential: unknown) => isCostSummary(body({ ...summary, perCredential }));
    expect(check(summary.perCredential)).toBe(true);
    expect(isCostSummary(omit(summary, 'perCredential'))).toBe(false);
    for (const kind of ['subscriptionLogin', 'apiKey', 'notRecorded'] as const) {
      expect(check(omit(summary.perCredential, kind)), kind).toBe(false);
      expect(check({ ...summary.perCredential, [kind]: { tokens: 1 } }), kind).toBe(false);
    }
  });

  it('refuses a top session whose credential kind is absent or unknown', () => {
    const row = {
      sessionId: 's',
      projectSlug: null,
      tokens: 1,
      costUsd: 1,
      unpricedTokens: 0,
      partial: null,
      usageRecordsDropped: 0,
    };
    const check = (changed: unknown) =>
      isCostSummary(body({ ...costSummary(), topSessions: [changed] }));
    for (const kind of ['subscription_login', 'api_key', 'not_recorded']) {
      expect(check({ ...row, credentialKind: kind }), kind).toBe(true);
    }
    expect(check({ ...row, credentialKind: 'oauth' })).toBe(false);
    expect(check(row)).toBe(false);
  });

  it.each(['perModel', 'perDay', 'topSessions'] as const)('refuses a missing `%s` array', (key) => {
    expect(isCostSummary(omit(costSummary(), key))).toBe(false);
  });

  it('refuses a summary with no `scope`, which would be captioned "all time"', () => {
    // The shape a server from before the filter sends. Its figures may well
    // be all-time, but nothing in the payload says so, and the page captions
    // every total from this block.
    expect(isCostSummary(omit(costSummary(), 'scope'))).toBe(false);
    expect(isCostSummary(body({ ...costSummary(), scope: null }))).toBe(false);
    expect(isCostSummary(body({ ...costSummary(), scope: 'all time' }))).toBe(false);
  });

  it('accepts a scope with a window and a project', () => {
    expect(
      isCostSummary(
        body(
          costSummary({
            scope: costScope({
              from: '2026-12-13',
              to: '2026-12-19',
              project: 'agenthropic',
              undatedExcluded: { tokens: 800, costUsd: 0, unpricedTokens: 800 },
            }),
          }),
        ),
      ),
    ).toBe(true);
  });

  it.each(['from', 'to', 'project'] as const)(
    'refuses a scope whose `%s` is absent or not text',
    (key) => {
      const summary = costSummary();
      expect(isCostSummary(body({ ...summary, scope: omit(summary.scope, key) }))).toBe(false);
      expect(isCostSummary(body({ ...summary, scope: { ...summary.scope, [key]: 7 } }))).toBe(
        false,
      );
    },
  );

  it('refuses a scope with no `undatedExcluded`, or one missing a figure', () => {
    const summary = costSummary();
    expect(isCostSummary(body({ ...summary, scope: omit(summary.scope, 'undatedExcluded') }))).toBe(
      false,
    );
    expect(
      isCostSummary(
        body({
          ...summary,
          scope: {
            ...summary.scope,
            undatedExcluded: omit(summary.scope.undatedExcluded, 'tokens'),
          },
        }),
      ),
    ).toBe(false);
  });

  it('refuses a missing `perProject` array', () => {
    expect(isCostSummary(omit(costSummary(), 'perProject'))).toBe(false);
  });

  it('accepts per-project rows, the no-project group included', () => {
    expect(
      isCostSummary(
        body(costSummary({ perProject: [projectCost(), projectCost({ projectSlug: null })] })),
      ),
    ).toBe(true);
  });

  it.each(['sessions', 'tokens', 'costUsd', 'unpricedTokens'] as const)(
    'refuses a per-project row with no `%s`',
    (key) => {
      expect(
        isCostSummary(body(costSummary({ perProject: [omit(projectCost(), key) as never] }))),
      ).toBe(false);
    },
  );

  it('refuses a summary with no `branches` key - an older server, not a withheld breakdown', () => {
    expect(isCostSummary(omit(costSummary(), 'branches'))).toBe(false);
    expect(isCostSummary(body({ ...costSummary(), branches: undefined }))).toBe(false);
    expect(isCostSummary(body({ ...costSummary(), branches: [] }))).toBe(false);
  });

  it('accepts a withheld breakdown, an empty one and one with rows', () => {
    expect(isCostSummary(body(costSummary({ branches: null })))).toBe(true);
    expect(isCostSummary(body(costSummary()))).toBe(true);
    expect(
      isCostSummary(
        body(
          costSummary({
            branches: branchBreakdown({
              top: [branchCost(), branchCost({ projectSlug: null, gitBranch: null })],
              count: 9,
            }),
          }),
        ),
      ),
    ).toBe(true);
  });

  it.each(['top', 'count', 'hasMore', 'withoutBranch'] as const)(
    'refuses a breakdown with no `%s`',
    (key) => {
      expect(
        isCostSummary(body(costSummary({ branches: omit(branchBreakdown(), key) as never }))),
      ).toBe(false);
    },
  );

  it('refuses a breakdown whose flag, counter or unrecorded part is the wrong kind', () => {
    const broken = (overrides: Record<string, unknown>): boolean =>
      isCostSummary(
        body(costSummary({ branches: { ...branchBreakdown(), ...overrides } as never })),
      );
    expect(broken({ hasMore: 'no' })).toBe(false);
    expect(broken({ count: '3' })).toBe(false);
    expect(broken({ top: {} })).toBe(false);
    expect(broken({ withoutBranch: null })).toBe(false);
    expect(broken({ withoutBranch: { tokens: 1, costUsd: 0 } })).toBe(false);
  });

  it.each(['sessions', 'tokens', 'costUsd', 'unpricedTokens', 'projectSlug', 'gitBranch'] as const)(
    'refuses a per-branch row with no `%s`',
    (key) => {
      expect(
        isCostSummary(
          body(
            costSummary({ branches: branchBreakdown({ top: [omit(branchCost(), key) as never] }) }),
          ),
        ),
      ).toBe(false);
    },
  );

  it('refuses a per-branch row whose name is neither text nor null', () => {
    for (const row of [{ gitBranch: 7 }, { projectSlug: false }, { gitBranch: ['main'] }]) {
      expect(
        isCostSummary(
          body(
            costSummary({
              branches: branchBreakdown({ top: [{ ...branchCost(), ...row } as never] }),
            }),
          ),
        ),
      ).toBe(false);
    }
  });

  it('refuses a per-model row with no `costUsd`', () => {
    expect(
      isCostSummary(body(costSummary({ perModel: [{ model: 'claude-opus-5' } as never] }))),
    ).toBe(false);
  });

  it('refuses a per-day row with no `unpricedTokens`', () => {
    expect(
      isCostSummary(
        body(costSummary({ perDay: [{ day: '2026-09-03', tokens: 1, costUsd: 1 } as never] })),
      ),
    ).toBe(false);
  });

  it('refuses a top-session row with no `tokens`', () => {
    expect(
      isCostSummary(
        body(
          costSummary({
            topSessions: [{ sessionId: 's', costUsd: 1, unpricedTokens: 0 } as never],
          }),
        ),
      ),
    ).toBe(false);
  });

  it('accepts an ABSENT `coverage`, which means "no ingest seam wired"', () => {
    // Optional in the schema and meaningful by its absence: "we did not ask" is
    // a different fact from zero, and refusing it would call an honest server
    // malformed.
    expect(isCostSummary(body(costSummary()))).toBe(true);
  });

  it('accepts a complete `coverage`', () => {
    expect(
      isCostSummary(
        body(
          costSummary({
            coverage: { sessionsExcluded: 3, sessionsQuarantined: 1, sessionsStale: 1 },
          }),
        ),
      ),
    ).toBe(true);
  });

  it('refuses a `coverage` without the ARC-5 stale count', () => {
    // The banner splits excluded sessions into stale and absent off this
    // figure; a missing one would print "undefined of those".
    expect(
      isCostSummary(
        body(costSummary({ coverage: { sessionsExcluded: 3, sessionsQuarantined: 1 } as never })),
      ),
    ).toBe(false);
  });

  it('refuses a `coverage` that is present and half-filled', () => {
    expect(isCostSummary(body(costSummary({ coverage: { sessionsExcluded: 3 } as never })))).toBe(
      false,
    );
  });

  it('refuses a `coverage` sent as null rather than omitted', () => {
    // `null` is not absence: it asserts the field exists and holds nothing,
    // and it would take the two excluded-session counts down with it.
    expect(isCostSummary(body(costSummary({ coverage: null as never })))).toBe(false);
  });
});

describe('isAggregateSavings', () => {
  it('accepts the honest empty corpus', () => {
    expect(isAggregateSavings(body(aggregateSavings()))).toBe(true);
  });

  it.each([
    'actualUsd',
    'hypotheticalUsd',
    'savingsUsd',
    'sessionsTotal',
    'sessionsWithSubagents',
    'sessionsPriced',
    'skippedSessionCount',
    'subagentsPriced',
    'subagentsSkipped',
    'untypedAgents',
  ] as const)('refuses an estimate with no `%s`', (key) => {
    // The scope counters are checked as hard as the dollars on purpose: each is
    // either summed into a printed denominator or gates a `> 0` disclosure.
    expect(isAggregateSavings(omit(aggregateSavings(), key))).toBe(false);
  });

  it('refuses a missing `skippedSessions` sample', () => {
    expect(isAggregateSavings(omit(aggregateSavings(), 'skippedSessions'))).toBe(false);
  });

  it('refuses a missing `hypotheticalModels` list', () => {
    expect(isAggregateSavings(omit(aggregateSavings(), 'hypotheticalModels'))).toBe(false);
  });

  it('refuses a missing or malformed `scope`, which the section caption is written from', () => {
    expect(isAggregateSavings(omit(aggregateSavings(), 'scope'))).toBe(false);
    const scope = aggregateSavings().scope;
    expect(
      isAggregateSavings(body(aggregateSavings({ scope: { ...scope, from: 7 } as never }))),
    ).toBe(false);
    expect(
      isAggregateSavings(
        body(aggregateSavings({ scope: { ...scope, undatedExcluded: {} } as never })),
      ),
    ).toBe(false);
    expect(
      isAggregateSavings(
        body(aggregateSavings({ scope: { ...scope, from: '2026-12-13', project: 'kiko' } })),
      ),
    ).toBe(true);
  });
});

describe('isUsageByDimension', () => {
  const { total, values, scope } = filledUsageByDimension();
  const [skill] = values;

  it('accepts a filled answer and an empty week', () => {
    expect(isUsageByDimension(body(filledUsageByDimension()))).toBe(true);
    expect(isUsageByDimension(body(usageByDimension()))).toBe(true);
  });

  it.each(['dimension', 'total', 'notRecorded', 'values', 'valueCount', 'scope'] as const)(
    'refuses an answer with no `%s`',
    (key) => {
      expect(isUsageByDimension(omit(filledUsageByDimension(), key))).toBe(false);
    },
  );

  it.each([
    ['a total with no message count', { total: { ...total, messages: undefined } }],
    ['a total with no credential split', { total: { ...total, credentialTokens: undefined } }],
    ['a row with no name', { values: [{ ...skill, value: null }] }],
    ['a row with no cost', { values: [{ ...skill, costUsd: undefined }] }],
    ['a row with a numeric instant', { values: [{ ...skill, lastAt: 7 }] }],
    ['a row with no models', { values: [{ ...skill, models: undefined }] }],
    ['a model with no name', { total: { ...total, models: [{ tokens: 1 }] } }],
    ['a model with no tokens', { total: { ...total, models: [{ model: 'm' }] } }],
    ['a scope that hides its first day', { scope: { ...scope, from: undefined } }],
  ])('refuses %s', (_name, overrides) => {
    expect(isUsageByDimension(body(filledUsageByDimension(overrides as never)))).toBe(false);
  });
});

describe('isDelegationLeakage', () => {
  const [model] = filledLeakage().byModel;
  const [agentType] = filledLeakage().byAgentType;

  it('accepts a filled answer, the empty one and a type nobody recorded', () => {
    expect(isDelegationLeakage(body(filledLeakage()))).toBe(true);
    expect(isDelegationLeakage(body(delegationLeakage()))).toBe(true);
    const untyped = filledLeakage({ byAgentType: [{ ...agentType!, agentType: null }] });
    expect(isDelegationLeakage(body(untyped))).toBe(true);
  });

  it.each([
    'agents',
    'tokens',
    'costUsd',
    'unpricedTokens',
    'subagentTokens',
    'unresolvedTokens',
    'unresolvedAgents',
    'agentTypeCount',
    'byModel',
    'byAgentType',
    'scope',
  ] as const)('refuses an answer with no `%s`', (key) => {
    expect(isDelegationLeakage(omit(filledLeakage(), key))).toBe(false);
  });

  it.each([
    ['a model row with no name', { byModel: [{ ...model, model: null }] }],
    ['a model row with no cost', { byModel: [{ ...model, costUsd: undefined }] }],
    ['a type row with a numeric type', { byAgentType: [{ ...agentType, agentType: 7 }] }],
    ['a type row with no tokens', { byAgentType: [{ ...agentType, tokens: undefined }] }],
  ])('refuses %s', (_name, overrides) => {
    expect(isDelegationLeakage(body(filledLeakage(overrides as never)))).toBe(false);
  });
});

describe('isTopAgents', () => {
  const ranking = topAgents({ entries: [agentNode()] });

  it('accepts a ranking and the honest empty one', () => {
    expect(isTopAgents(body(ranking))).toBe(true);
    expect(isTopAgents(body(topAgents()))).toBe(true);
  });

  it.each(['entries', 'rankedCount', 'zeroUsageCount', 'scope'] as const)(
    'refuses a ranking with no `%s`',
    (key) => {
      expect(isTopAgents(omit(ranking, key))).toBe(false);
    },
  );
});

describe('isCostReconciliation', () => {
  const report = costReconciliation({ sessions: [driftSession()] });
  const [session] = report.sessions;
  const [model] = session!.models;
  const withSession = (row: unknown) => body({ ...report, sessions: [row] });
  const withModel = (row: unknown) => withSession({ ...session, models: [row] });

  it('accepts a report, the honest empty one and a model with no band', () => {
    expect(isCostReconciliation(body(report))).toBe(true);
    expect(isCostReconciliation(body(costReconciliation()))).toBe(true);
    expect(
      isCostReconciliation(withModel({ ...model, computedLowUsd: null, computedHighUsd: null })),
    ).toBe(true);
  });

  it('leaves the verdict and reason words to the panel', () => {
    expect(isCostReconciliation(withSession({ ...session, verdict: 'odd', reason: 7 }))).toBe(true);
  });

  it.each([
    'sessionsWithCostState',
    'sessionsReconciled',
    'reportedUsd',
    'malformedRecords',
    'skipped',
    'verdicts',
    'sessions',
  ] as const)('refuses a report with no `%s`', (key) => {
    expect(isCostReconciliation(omit(report, key))).toBe(false);
  });

  it('refuses a half-sent count block', () => {
    expect(isCostReconciliation(body({ ...report, skipped: { noSpan: 0 } }))).toBe(false);
    expect(isCostReconciliation(body({ ...report, verdicts: { drift: 0 } }))).toBe(false);
  });

  it.each(['sessionId', 'reportedUsd', 'ledgerUsd', 'models'] as const)(
    'refuses a session with no `%s`',
    (key) => {
      expect(isCostReconciliation(withSession(omit(session!, key)))).toBe(false);
    },
  );

  it.each(['model', 'reportedUsd', 'computedLowUsd', 'computedHighUsd'] as const)(
    'refuses a model with no `%s`',
    (key) => {
      expect(isCostReconciliation(withModel(omit(model!, key)))).toBe(false);
    },
  );
});

describe('isCostAnalysis', () => {
  it('accepts a populated analysis', () => {
    const analysis = costAnalysis();
    expect(
      isCostAnalysis(
        body({
          ...analysis,
          compaction: { ...analysis.compaction, segments: [compactionSegment()] },
          delegationSavings: { ...analysis.delegationSavings, perAgent: [agentSavings()] },
        }),
      ),
    ).toBe(true);
  });

  it('refuses a missing `compaction` block', () => {
    expect(isCostAnalysis(omit(costAnalysis(), 'compaction'))).toBe(false);
  });

  it('refuses a missing `delegationSavings` block', () => {
    expect(isCostAnalysis(omit(costAnalysis(), 'delegationSavings'))).toBe(false);
  });

  // The analysis prints session figures, so it carries the session honesty
  // pair: an absent one would silently withdraw the "lower bound" badge or the
  // "N usage records were excluded" note.
  it.each(['partial', 'usageRecordsDropped'] as const)(
    'refuses an analysis with no `%s`',
    (key) => {
      expect(isCostAnalysis(omit(costAnalysis(), key))).toBe(false);
    },
  );

  it('accepts a partial analysis and refuses a partial reason it cannot name', () => {
    const partial = { reason: 'main-transcript-oversize' as const, skippedBytes: 1024 };
    expect(isCostAnalysis(body(costAnalysis({ partial, usageRecordsDropped: 2 })))).toBe(true);
    expect(
      isCostAnalysis(body({ ...costAnalysis(), partial: { reason: 'newer', skippedBytes: null } })),
    ).toBe(false);
  });

  it.each(['naiveUsd', 'repricedUsd', 'deltaUsd', 'compactionCount'] as const)(
    'refuses compaction with no `%s`',
    (key) => {
      const analysis = costAnalysis();
      expect(
        isCostAnalysis(body({ ...analysis, compaction: omit(analysis.compaction, key) })),
      ).toBe(false);
    },
  );

  it('refuses a missing `segments` array', () => {
    const analysis = costAnalysis();
    expect(
      isCostAnalysis(body({ ...analysis, compaction: omit(analysis.compaction, 'segments') })),
    ).toBe(false);
  });

  it('refuses a segment with no `tokens` bucket set', () => {
    const analysis = costAnalysis();
    expect(
      isCostAnalysis(
        body({
          ...analysis,
          compaction: {
            ...analysis.compaction,
            segments: [omit(compactionSegment(), 'tokens')],
          },
        }),
      ),
    ).toBe(false);
  });

  it('refuses a segment with no `usd`', () => {
    const analysis = costAnalysis();
    expect(
      isCostAnalysis(
        body({
          ...analysis,
          compaction: { ...analysis.compaction, segments: [omit(compactionSegment(), 'usd')] },
        }),
      ),
    ).toBe(false);
  });

  /**
   * K1 (2026-09-23). `index` is a RAW PRINT twice over: the `#` column renders
   * `{segment.index + 1}` and the row key is built as
   * `${agentId ?? 'main'}-${String(index)}`. A server that stopped sending it
   * numbers every row `NaN` and keys every row identically, which React
   * reconciles into ONE row - a table that silently loses its other rows while
   * looking like a complete one. Nothing downstream can say "unreadable" for
   * it, so the shape check is the only place the absence can be caught.
   */
  it('refuses a segment with no `index`, the number the `#` column prints raw', () => {
    const analysis = costAnalysis();
    expect(
      isCostAnalysis(
        body({
          ...analysis,
          compaction: { ...analysis.compaction, segments: [omit(compactionSegment(), 'index')] },
        }),
      ),
    ).toBe(false);
  });

  /**
   * K2 (2026-09-23). `agentId` and `boundary` are read THROUGH, not printed, so
   * their absence is a category-1 TypeError during render: the panel is
   * replaced by an error notice that cannot say what went wrong. Both are
   * NULLABLE and both nulls are meaningful (`null` agentId is the main thread,
   * `null` boundary is a segment with no recorded boundary), which is why the
   * check is `null`-or-shape rather than presence. `agentId` must be a STRING
   * in particular: `shortId` slices it, and `shortId({})` hands React an object
   * as a child, which React refuses outright.
   */
  it('accepts a segment whose `agentId` is a string and whose `boundary` is a record', () => {
    const analysis = costAnalysis();
    expect(
      isCostAnalysis(
        body({
          ...analysis,
          compaction: {
            ...analysis.compaction,
            segments: [
              compactionSegment({
                agentId: '00000000-1111-2222-3333-444444444444',
                boundary: {
                  agentId: null,
                  timestamp: '2026-09-23T00:00:00.000Z',
                  trigger: null,
                  preTokens: null,
                },
              }),
            ],
          },
        }),
      ),
    ).toBe(true);
  });

  it.each([
    ['absent', omit(compactionSegment(), 'agentId')],
    ['neither null nor a string', compactionSegment({ agentId: 42 as unknown as null })],
  ])('refuses a segment whose `agentId` is %s', (_label, segment) => {
    const analysis = costAnalysis();
    expect(
      isCostAnalysis(
        body({
          ...analysis,
          compaction: { ...analysis.compaction, segments: [segment] },
        }),
      ),
    ).toBe(false);
  });

  it.each([
    ['absent', omit(compactionSegment(), 'boundary')],
    ['neither null nor a record', compactionSegment({ boundary: 'yesterday' as unknown as null })],
  ])('refuses a segment whose `boundary` is %s', (_label, segment) => {
    const analysis = costAnalysis();
    expect(
      isCostAnalysis(
        body({
          ...analysis,
          compaction: { ...analysis.compaction, segments: [segment] },
        }),
      ),
    ).toBe(false);
  });

  /**
   * K2 (2026-09-23). The per-agent rows shared their check with the delegation
   * ROLLUP, which carries the same three money fields and no agent id - so the
   * rows inherited a check that could not require one. Each row is keyed
   * `key={agent.agentId}` and labelled `shortId(agent.agentId)`, both of which
   * throw on an absent id, taking the whole analysis panel down.
   */
  it('refuses a per-agent savings row with no `agentId`, which keys and labels it', () => {
    const analysis = costAnalysis();
    expect(
      isCostAnalysis(
        body({
          ...analysis,
          delegationSavings: {
            ...analysis.delegationSavings,
            perAgent: [omit(agentSavings(), 'agentId')],
          },
        }),
      ),
    ).toBe(false);
  });

  it('accepts a segment whose `messageCount` and token buckets have holes (rule 2)', () => {
    // Both exemptions in one payload, and both pinned by the CA-1 regression:
    // the row prints "messages unreadable" and "tokens unreadable" instead of
    // taking the whole analysis panel down with it.
    const analysis = costAnalysis();
    expect(
      isCostAnalysis(
        body({
          ...analysis,
          compaction: {
            ...analysis.compaction,
            segments: [
              {
                ...omit(compactionSegment(), 'messageCount'),
                tokens: { input: 100, cacheRead: 300, cacheWrite5m: 40, cacheWrite1h: 5 },
              },
            ],
          },
        }),
      ),
    ).toBe(true);
  });

  it.each(['actualUsd', 'hypotheticalUsd', 'savingsUsd'] as const)(
    'refuses delegation savings with no `%s`',
    (key) => {
      const analysis = costAnalysis();
      expect(
        isCostAnalysis(
          body({ ...analysis, delegationSavings: omit(analysis.delegationSavings, key) }),
        ),
      ).toBe(false);
    },
  );

  it('refuses a per-agent row with no `savingsUsd`', () => {
    const analysis = costAnalysis();
    expect(
      isCostAnalysis(
        body({
          ...analysis,
          delegationSavings: {
            ...analysis.delegationSavings,
            perAgent: [omit(agentSavings(), 'savingsUsd')],
          },
        }),
      ),
    ).toBe(false);
  });

  it('refuses a missing `perAgent` array', () => {
    const analysis = costAnalysis();
    expect(
      isCostAnalysis(
        body({ ...analysis, delegationSavings: omit(analysis.delegationSavings, 'perAgent') }),
      ),
    ).toBe(false);
  });

  it('refuses a missing `skippedAgentIds` array, whose length reports the exclusions', () => {
    const analysis = costAnalysis();
    expect(
      isCostAnalysis(
        body({
          ...analysis,
          delegationSavings: omit(analysis.delegationSavings, 'skippedAgentIds'),
        }),
      ),
    ).toBe(false);
  });
});

/**
 * L1 (2026-09-09). The corpus-scope pair that describes the top-sessions
 * table. `topSessions` is a SLICE, and until these two fields existed the
 * payload could not say so: `sessionCount` is the population the slice was cut
 * from and `hasMore` says the slice is short of it. Both are refused when
 * absent because neither has a renderer that could say "unreadable" in its
 * place - the first is printed raw as a denominator, and the second gates a
 * disclosure, so a stale server would render as "5 of undefined sessions" with
 * the truncation notice quietly withdrawn.
 *
 * The fixture derives both from `topSessions.length` unless a case passes them,
 * so the malformed bodies here are built by spreading over its output: that is
 * the shape a server version-skew actually puts on the wire, and it is also the
 * only way to say `null`, which the builder's `??` would otherwise fill in.
 */
describe('isCostSummary - the corpus-scope pair (L1)', () => {
  /** One row of a corpus of 51, i.e. the truncated case the pair exists for. */
  const truncated = costSummary({
    topSessions: [
      {
        sessionId: 's',
        title: null,
        customTitle: null,
        partial: null,
        usageRecordsDropped: 0,
        projectSlug: null,
        tokens: 1,
        costUsd: 1,
        unpricedTokens: 0,
      },
    ],
    sessionCount: 51,
  });

  it('accepts a summary carrying both scope fields', () => {
    expect(isCostSummary(body(truncated))).toBe(true);
  });

  it('accepts a slice that is the whole corpus, where `hasMore` is false', () => {
    expect(isCostSummary(body(costSummary()))).toBe(true);
  });

  it('refuses a missing `sessionCount`, which prints raw as a denominator', () => {
    expect(isCostSummary(omit(truncated, 'sessionCount'))).toBe(false);
  });

  it('refuses a `sessionCount` that is not a number', () => {
    // The string is the numeric-STRING case the global `isFinite` would have
    // accepted; `null` is the quiet one, since it survives to the screen as a
    // denominator the server never sent.
    expect(isCostSummary(body({ ...truncated, sessionCount: '5' }))).toBe(false);
    expect(isCostSummary(body({ ...truncated, sessionCount: null }))).toBe(false);
  });

  it('refuses a missing `hasMore`, whose falsiness claims the table is complete', () => {
    expect(isCostSummary(omit(truncated, 'hasMore'))).toBe(false);
  });

  it('refuses a `hasMore` that is not a boolean', () => {
    // Same reasoning as `counts.truncated` in `isGlobalDag`: `0` is a falsy
    // stand-in for "not truncated" that the server never asserted, and the
    // string `'true'` is truthy whatever it spells.
    expect(isCostSummary(body({ ...truncated, hasMore: 0 }))).toBe(false);
    expect(isCostSummary(body({ ...truncated, hasMore: 'true' }))).toBe(false);
  });

  it('accepts a fractional `sessionCount` (rule 1)', () => {
    // Deliberate, not an oversight: rule 1 is SHAPE, NOT SANITY. Half a session
    // is a server bug that prints as `2.5` and can be disbelieved on sight,
    // which is a different class from `null` printing as a number nobody sent.
    // Do not "fix" this into a `Number.isInteger` check - the guard would then
    // black out a whole cost page over a figure the reader could already see
    // was wrong.
    expect(isCostSummary(body({ ...truncated, sessionCount: 2.5 }))).toBe(true);
  });
});

describe('isChanges (D11(a))', () => {
  it('accepts a populated window and an empty one', () => {
    expect(isChanges(body(changes()))).toBe(true);
    expect(isChanges(body(changes({ sessions: [], total: 0 })))).toBe(true);
  });

  it.each(['since', 'until'] as const)(
    'refuses a missing `%s`, which would print the window as open-ended',
    (key) => {
      expect(isChanges(omit(changes(), key))).toBe(false);
    },
  );

  it('refuses a missing `total`, the denominator of the page', () => {
    expect(isChanges(omit(changes(), 'total'))).toBe(false);
  });

  it('refuses a missing `totals` or `coverage` block', () => {
    expect(isChanges(omit(changes(), 'totals'))).toBe(false);
    expect(isChanges(omit(changes(), 'coverage'))).toBe(false);
  });

  it.each([
    'sessionsNew',
    'sessionsUpdated',
    'sessionsUnknownStart',
    'agentsAppeared',
    'tokensAdded',
    'costAddedUsd',
    'unpricedTokensAdded',
    'tokensAddedOutsideChangedSessions',
  ] as const)('refuses a `totals` block with no `%s`', (key) => {
    const answer = changes();
    expect(isChanges(body({ ...answer, totals: omit(answer.totals, key) }))).toBe(false);
  });

  it.each(['undatedSessions', 'undatedAgents', 'undatedUsageRows'] as const)(
    'refuses a `coverage` block with no `%s`, whose zero would withdraw the blind-spot notice',
    (key) => {
      const answer = changes();
      expect(isChanges(body({ ...answer, coverage: omit(answer.coverage, key) }))).toBe(false);
    },
  );

  it('refuses a missing or non-array `sessions`', () => {
    expect(isChanges(omit(changes(), 'sessions'))).toBe(false);
    expect(isChanges(body({ ...changes(), sessions: {} }))).toBe(false);
  });

  it.each(['agentsAppeared', 'tokensAdded', 'costAddedUsd', 'unpricedTokensAdded'] as const)(
    'refuses a row with no `%s`',
    (key) => {
      expect(isChanges(body(changes({ sessions: [omit(changedSession(), key) as never] })))).toBe(
        false,
      );
    },
  );

  it('accepts an unrecognised `change` word, which the panel names (DG-4)', () => {
    expect(
      isChanges(body(changes({ sessions: [changedSession({ change: 'renamed' as never })] }))),
    ).toBe(true);
  });
});

describe('isApiErrorReport', () => {
  it('accepts an empty and a populated report', () => {
    expect(isApiErrorReport(body(apiErrorReport()))).toBe(true);
    expect(isApiErrorReport(body(apiErrorReportWith()))).toBe(true);
  });

  it.each([
    'scope',
    'totals',
    'classes',
    'kinds',
    'kindCount',
    'perHour',
    'perHourTruncated',
    'recent',
  ] as const)('refuses a report with no `%s`', (key) => {
    expect(isApiErrorReport(omit(apiErrorReport(), key))).toBe(false);
  });

  it.each(['attempts', 'sessions'] as const)('refuses totals with no `%s`', (key) => {
    const report = apiErrorReport();
    expect(isApiErrorReport(body({ ...report, totals: omit(report.totals, key) }))).toBe(false);
  });

  it.each(['http429', 'http529', 'httpOther', 'connection', 'unclassified'] as const)(
    'refuses a split, or an hour, with no `%s`',
    (key) => {
      const report = apiErrorReport();
      expect(isApiErrorReport(body({ ...report, classes: omit(report.classes, key) }))).toBe(false);
      expect(isApiErrorReport(body({ ...report, perHour: [omit(apiErrorHour(), key)] }))).toBe(
        false,
      );
    },
  );

  it.each(['attempts', 'networkDown'] as const)('refuses a kind with no `%s`', (key) => {
    expect(
      isApiErrorReport(body({ ...apiErrorReport(), kinds: [omit(apiErrorKind(), key)] })),
    ).toBe(false);
  });

  it.each(['status', 'retryAttempt', 'maxRetries', 'retryInMs'] as const)(
    'accepts a recent row whose `%s` is null, and refuses one that leaves it out',
    (key) => {
      const answer = (row: unknown) => body({ ...apiErrorReport(), recent: [row] });
      expect(isApiErrorReport(answer(apiErrorEvent({ [key]: null })))).toBe(true);
      expect(isApiErrorReport(answer(omit(apiErrorEvent(), key)))).toBe(false);
    },
  );

  it('refuses a `coverage` block with a missing count', () => {
    expect(isApiErrorReport(body({ ...apiErrorReport(), coverage: { sessionsExcluded: 1 } }))).toBe(
      false,
    );
  });
});

describe('isSessionTools', () => {
  const COUNTERS = [
    'calls',
    'noResult',
    'errors',
    'errorFlagMissing',
    'interrupted',
    'interruptFlagRecorded',
    'timedOut',
    'detailMissing',
  ] as const;

  it('accepts an empty and a populated profile, with and without the ingest note', () => {
    expect(isSessionTools(body(sessionTools()))).toBe(true);
    expect(isSessionTools(body(sessionToolsWith()))).toBe(true);
    for (const latestIngestFailed of [true, false]) {
      expect(
        isSessionTools(
          body(sessionTools({ coverage: { partial: null, unnamedCalls: 0, latestIngestFailed } })),
        ),
      ).toBe(true);
    }
    expect(
      isSessionTools(
        body(
          sessionTools({
            coverage: {
              partial: { reason: 'main-transcript-oversize', skippedBytes: null },
              unnamedCalls: 0,
            },
          }),
        ),
      ),
    ).toBe(true);
  });

  it.each(['totals', 'toolCount', 'agents', 'coverage'] as const)(
    'refuses a body with no `%s`',
    (key) => {
      expect(isSessionTools(omit(sessionToolsWith(), key))).toBe(false);
    },
  );

  it.each(COUNTERS)('refuses `%s` missing at the session, agent or tool level', (key) => {
    const profile = sessionToolsWith();
    expect(isSessionTools(body({ ...profile, totals: omit(profile.totals, key) }))).toBe(false);
    const agent = agentTools();
    expect(
      isSessionTools(body({ ...profile, agents: [{ ...agent, totals: omit(agent.totals, key) }] })),
    ).toBe(false);
    expect(
      isSessionTools(body({ ...profile, agents: [{ ...agent, tools: [omit(agentTool(), key)] }] })),
    ).toBe(false);
  });

  it('refuses an agent with no tool list or no totals, and an agent that is not a record', () => {
    const profile = sessionToolsWith();
    expect(isSessionTools(body({ ...profile, agents: [omit(agentTools(), 'tools')] }))).toBe(false);
    expect(isSessionTools(body({ ...profile, agents: [omit(agentTools(), 'totals')] }))).toBe(
      false,
    );
    expect(isSessionTools(body({ ...profile, agents: ['agent'] }))).toBe(false);
  });

  it('refuses a coverage note it could not say', () => {
    const profile = sessionToolsWith();
    for (const coverage of [
      { unnamedCalls: 0 },
      { partial: { reason: 'something-new', skippedBytes: null }, unnamedCalls: 0 },
      { partial: null },
      { partial: null, unnamedCalls: 0, latestIngestFailed: 'yes' },
    ]) {
      expect(isSessionTools(body({ ...profile, coverage })), JSON.stringify(coverage)).toBe(false);
    }
  });
});

describe('isSessionTimeline', () => {
  const mark = { kind: 'compaction', agentId: 'a', at: '2026-12-26T09:00:00.000Z' } as const;
  const page = sessionTimeline({ lanes: [timelineLane()], marks: [mark] });

  it('accepts an empty and a populated page, a call with no result, and an older page', () => {
    expect(isSessionTimeline(body(sessionTimeline()))).toBe(true);
    expect(isSessionTimeline(body(page))).toBe(true);
    const open = timelineCall({ tool: null, resultAt: null, resultRecorded: false, isError: null });
    for (const accepted of [
      { ...page, lanes: [timelineLane({ calls: [open] })] },
      { ...page, window: { from: mark.at, before: mark.at } },
      { ...page, coverage: { ...page.coverage, latestIngestFailed: true } },
    ]) {
      expect(isSessionTimeline(body(accepted))).toBe(true);
    }
  });

  it.each(['window', 'lanes', 'marks', 'coverage'] as const)(
    'refuses a body with no `%s`',
    (key) => {
      expect(isSessionTimeline(omit(page, key))).toBe(false);
    },
  );

  it.each(['from', 'before'] as const)('refuses a window with no `%s`', (key) => {
    expect(isSessionTimeline(body({ ...page, window: omit(page.window, key) }))).toBe(false);
  });

  it.each(['tool', 'calledAt', 'resultAt', 'resultRecorded'] as const)(
    'refuses a call with no `%s`',
    (key) => {
      const lanes = [{ ...timelineLane(), calls: [omit(timelineCall(), key)] }];
      expect(isSessionTimeline(body({ ...page, lanes }))).toBe(false);
    },
  );

  it('refuses a position it could not draw, and a mark it could not name', () => {
    for (const refused of [
      { ...page, lanes: ['lane'] },
      { ...page, lanes: [omit(timelineLane(), 'agentId')] },
      { ...page, lanes: [omit(timelineLane(), 'calls')] },
      { ...page, marks: [{ ...mark, at: 5 }] },
      { ...page, marks: [{ ...mark, kind: 'something-new' }] },
    ]) {
      expect(isSessionTimeline(body(refused))).toBe(false);
    }
  });

  it('refuses a coverage note it could not say', () => {
    for (const key of ['partial', 'sessionCalls', 'undatedCalls', 'calls', 'marks'] as const) {
      expect(isSessionTimeline(body({ ...page, coverage: omit(page.coverage, key) })), key).toBe(
        false,
      );
    }
    const coverage = { ...page.coverage, latestIngestFailed: 'yes' };
    expect(isSessionTimeline(body({ ...page, coverage }))).toBe(false);
  });
});

describe('isSessionWorkflows', () => {
  const answer = sessionWorkflows({ runs: [workflowRun()] });
  const withAgent = (agent: unknown) => ({
    ...answer,
    runs: [{ ...workflowRun(), phases: [{ ...workflowPhase(), agents: [agent] }] }],
  });

  it('accepts no run, a run, an agent with nothing known, and the ingest note', () => {
    const bare = workflowAgent({
      inTree: false,
      label: null,
      resultRecorded: null,
      agentType: null,
      subagentType: null,
      firstSeenAt: null,
      lastSeenAt: null,
    });
    for (const accepted of [
      sessionWorkflows(),
      answer,
      withAgent(bare),
      { ...answer, runs: [workflowRun({ phases: [workflowPhase({ phase: null })] })] },
      { ...answer, coverage: { latestIngestFailed: true } },
    ]) {
      expect(isSessionWorkflows(body(accepted))).toBe(true);
    }
  });

  it.each(['sessionId', 'runs', 'coverage'] as const)('refuses a body with no `%s`', (key) => {
    expect(isSessionWorkflows(omit(answer, key))).toBe(false);
  });

  it.each(['runId', 'journalRecorded', 'phases'] as const)('refuses a run with no `%s`', (key) => {
    expect(isSessionWorkflows(body({ ...answer, runs: [omit(workflowRun(), key)] }))).toBe(false);
  });

  it.each(['phase', 'usage', 'agents'] as const)('refuses a phase with no `%s`', (key) => {
    const runs = [{ ...workflowRun(), phases: [omit(workflowPhase(), key)] }];
    expect(isSessionWorkflows(body({ ...answer, runs }))).toBe(false);
  });

  it.each(['agentId', 'inTree', 'label', 'resultRecorded', 'firstSeenAt', 'lastSeenAt'] as const)(
    'refuses an agent with no `%s`',
    (key) => {
      expect(isSessionWorkflows(body(withAgent(omit(workflowAgent(), key))))).toBe(false);
    },
  );

  it('refuses a figure that is no number and a note that is no boolean', () => {
    const usage = { tokens: '5', costUsd: 0, unpricedTokens: 0 };
    const runs = [{ ...workflowRun(), phases: [{ ...workflowPhase(), usage }] }];
    expect(isSessionWorkflows(body({ ...answer, runs }))).toBe(false);
    expect(isSessionWorkflows(body({ ...answer, coverage: { latestIngestFailed: 'no' } }))).toBe(
      false,
    );
  });
});

describe('isSessionDurations', () => {
  const durations = sessionDurations({ wallMs: 60_000, modelMs: 0 });

  it('accepts recorded and unrecorded durations', () => {
    for (const accepted of [
      durations,
      sessionDurations({ hooks: { ms: 41, timed: 1, recorded: 2 } }),
      { ...durations, coverage: { ...durations.coverage, latestIngestFailed: true } },
    ]) {
      expect(isSessionDurations(body(accepted))).toBe(true);
    }
  });

  it.each([
    'sessionId',
    'wallMs',
    'modelMs',
    'retriesMs',
    'toolsMs',
    'thinking',
    'hooks',
    'compactions',
    'coverage',
  ] as const)('refuses a body with no `%s`', (key) => {
    expect(isSessionDurations(omit(durations, key))).toBe(false);
  });

  it('refuses a duration that is no number, and a sum with no counts', () => {
    expect(isSessionDurations(body({ ...durations, wallMs: '60' }))).toBe(false);
    for (const key of ['ms', 'timed', 'recorded'] as const) {
      const hooks = omit(durations.hooks, key);
      expect(isSessionDurations(body({ ...durations, hooks })), key).toBe(false);
    }
  });

  it('refuses a coverage note it could not say', () => {
    for (const key of ['readForDurations', 'partial'] as const) {
      const coverage = omit(durations.coverage, key);
      expect(isSessionDurations(body({ ...durations, coverage })), key).toBe(false);
    }
    const coverage = { ...durations.coverage, latestIngestFailed: 'yes' };
    expect(isSessionDurations(body({ ...durations, coverage }))).toBe(false);
  });
});

describe('isSessionMessages', () => {
  const pair = messagePair();
  const answer = sessionMessages({ pairs: [pair] });
  const withPair = (value: unknown) => body({ ...answer, pairs: [value] });

  it('accepts an empty and a populated answer, and every kind of recipient', () => {
    expect(isSessionMessages(body(sessionMessages({ recorded: false })))).toBe(true);
    expect(isSessionMessages(body(answer))).toBe(true);
    for (const kind of ['name', 'session', 'parent', null] as const) {
      const recipient = { ...pair.recipient, kind, agentId: null, names: ['gadget-buyer'] };
      expect(isSessionMessages(withPair({ ...pair, recipient }))).toBe(true);
    }
  });

  it.each(['sessionId', 'recorded', 'pairs', 'coverage'] as const)(
    'refuses a body with no `%s`',
    (key) => {
      expect(isSessionMessages(omit(answer, key))).toBe(false);
    },
  );

  it.each([
    'sender',
    'recipient',
    'messages',
    'handbacks',
    'delivered',
    'notDelivered',
    'firstAt',
    'lastAt',
  ] as const)('refuses a pair with no `%s`', (key) => {
    expect(isSessionMessages(withPair(omit(pair, key)))).toBe(false);
  });

  it('refuses a recipient it could not name', () => {
    for (const change of [
      { kind: 'team' },
      { agentId: 7 },
      { names: 'gadget-buyer' },
      { names: [7] },
    ]) {
      const recipient = { ...pair.recipient, ...change };
      expect(isSessionMessages(withPair({ ...pair, recipient }))).toBe(false);
    }
  });

  it.each(['partial', 'pairs', 'messages', 'arrivals'] as const)(
    'refuses a coverage with no `%s`',
    (key) => {
      expect(isSessionMessages(body({ ...answer, coverage: omit(answer.coverage, key) }))).toBe(
        false,
      );
    },
  );

  it('takes the ingest note only as a boolean', () => {
    const noted = (latestIngestFailed: unknown) =>
      body({ ...answer, coverage: { ...answer.coverage, latestIngestFailed } });
    expect(isSessionMessages(noted(true))).toBe(true);
    expect(isSessionMessages(noted('no'))).toBe(false);
  });
});

describe('isSessionGit', () => {
  const pull = { repository: 'example-org/gadgets', number: 7, linkedAt: null };
  const onPull = gitOperation({
    kind: 'pr',
    action: 'created',
    branch: null,
    pullRequest: { number: 7, repository: null },
  });
  const git = sessionGit({ pullRequests: [pull], operations: [gitOperation(), onPull] });

  it('accepts an empty and a populated answer, and an action this build does not know', () => {
    for (const accepted of [
      sessionGit(),
      git,
      { ...git, operations: [gitOperation({ action: 'something-new' })] },
      { ...git, coverage: { ...git.coverage, latestIngestFailed: true } },
    ]) {
      expect(isSessionGit(body(accepted))).toBe(true);
    }
  });

  it.each(['sessionId', 'pullRequests', 'operations', 'coverage'] as const)(
    'refuses a body with no `%s`',
    (key) => {
      expect(isSessionGit(omit(git, key))).toBe(false);
    },
  );

  it.each(['repository', 'number', 'linkedAt'] as const)(
    'refuses a linked pull request with no `%s`',
    (key) => {
      expect(isSessionGit(body({ ...git, pullRequests: [omit(pull, key)] }))).toBe(false);
    },
  );

  it.each(['kind', 'action', 'occurredAt', 'branch', 'pullRequest', 'agentId'] as const)(
    'refuses an operation with no `%s`',
    (key) => {
      expect(isSessionGit(body({ ...git, operations: [omit(gitOperation(), key)] }))).toBe(false);
    },
  );

  it('refuses a kind it could not name and a pull request it could not', () => {
    for (const operation of [
      { ...onPull, kind: 'tag' },
      { ...onPull, pullRequest: { repository: null } },
      { ...onPull, pullRequest: { number: 7 } },
    ]) {
      expect(isSessionGit(body({ ...git, operations: [operation] }))).toBe(false);
    }
  });

  it('refuses a coverage note it could not say', () => {
    for (const key of ['partial', 'pullRequests', 'operations'] as const) {
      expect(isSessionGit(body({ ...git, coverage: omit(git.coverage, key) })), key).toBe(false);
    }
    for (const key of ['branch', 'commit', 'push', 'pr'] as const) {
      const operations = omit(git.coverage.operations, key);
      const coverage = { ...git.coverage, operations };
      expect(isSessionGit(body({ ...git, coverage })), key).toBe(false);
    }
    const coverage = { ...git.coverage, latestIngestFailed: 'yes' };
    expect(isSessionGit(body({ ...git, coverage }))).toBe(false);
  });
});

describe('isSessionPrompts', () => {
  const answer = sessionPrompts({ prompts: [sessionPrompt()] });
  const FIGURES = ['tokens', 'costUsd', 'unpricedTokens', 'messages', 'agents', 'models'] as const;

  it('accepts what the panel can draw', () => {
    for (const accepted of [
      answer,
      sessionPrompts(),
      { ...answer, prompts: [{ ...sessionPrompt(), origin: 'something-new' }] },
      { ...answer, prompts: [sessionPrompt({ origin: null })] },
      { ...answer, coverage: { ...answer.coverage, latestIngestFailed: true } },
    ]) {
      expect(isSessionPrompts(body(accepted))).toBe(true);
    }
  });

  it('refuses an answer without one of its parts', () => {
    for (const key of [
      'sessionId',
      'credentialKind',
      'total',
      'notRecorded',
      'notListed',
      'prompts',
      'coverage',
    ] as const) {
      expect(isSessionPrompts(omit(answer, key)), key).toBe(false);
    }
  });

  it('refuses figures it could not print', () => {
    for (const key of FIGURES) {
      expect(isSessionPrompts(body({ ...answer, total: omit(answer.total, key) })), key).toBe(
        false,
      );
      const prompt = omit(sessionPrompt(), key);
      expect(isSessionPrompts(body({ ...answer, prompts: [prompt] })), key).toBe(false);
    }
    const model = { model: 'model-a', tokens: 1, unpricedTokens: 0 };
    for (const key of ['model', 'tokens', 'unpricedTokens'] as const) {
      const total = { ...answer.total, models: [omit(model, key)] };
      expect(isSessionPrompts(body({ ...answer, total })), key).toBe(false);
    }
  });

  it('refuses a prompt without its number, time or origin', () => {
    for (const key of ['number', 'submittedAt', 'origin'] as const) {
      const prompt = omit(sessionPrompt(), key);
      expect(isSessionPrompts(body({ ...answer, prompts: [prompt] })), key).toBe(false);
    }
  });

  it('refuses a coverage note it could not say', () => {
    for (const key of ['partial', 'usageRecordsDropped', 'recorded', 'prompts'] as const) {
      const coverage = omit(answer.coverage, key);
      expect(isSessionPrompts(body({ ...answer, coverage })), key).toBe(false);
    }
    const coverage = { ...answer.coverage, latestIngestFailed: 'yes' };
    expect(isSessionPrompts(body({ ...answer, coverage }))).toBe(false);
  });
});

describe('isSessionLineage', () => {
  const answer = sessionLineage({ sources: [lineageLink()], derived: [lineageLink()] });

  it('accepts what the panel can draw', () => {
    for (const accepted of [
      answer,
      sessionLineage(),
      { ...answer, sources: [{ ...lineageLink(), relation: 'something-new' }] },
      { ...answer, derived: [lineageLink({ startedAt: null, known: false })] },
      { ...answer, coverage: { ...answer.coverage, latestIngestFailed: true } },
    ]) {
      expect(isSessionLineage(body(accepted))).toBe(true);
    }
  });

  it('refuses an answer without one of its parts', () => {
    for (const key of [
      'sessionId',
      'resumed',
      'compacted',
      'sources',
      'derived',
      'coverage',
    ] as const) {
      expect(isSessionLineage(omit(answer, key)), key).toBe(false);
    }
  });

  it('refuses a link it could not name', () => {
    for (const key of ['sessionId', 'relation', 'startedAt', 'known'] as const) {
      const link = omit(lineageLink(), key);
      expect(isSessionLineage(body({ ...answer, sources: [link] })), key).toBe(false);
      expect(isSessionLineage(body({ ...answer, derived: [link] })), key).toBe(false);
    }
  });

  it('refuses a coverage note it could not say', () => {
    for (const key of ['partial', 'recorded', 'sources', 'derived'] as const) {
      const coverage = omit(answer.coverage, key);
      expect(isSessionLineage(body({ ...answer, coverage })), key).toBe(false);
    }
    const coverage = { ...answer.coverage, latestIngestFailed: 'yes' };
    expect(isSessionLineage(body({ ...answer, coverage }))).toBe(false);
  });
});
