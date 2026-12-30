/**
 * WP-U4 - cost DTOs. Every dollar in these shapes traces to tokens x a dated
 * `model_pricing` row; tokens with no resolvable price are reported in
 * `unpricedTokens` and NEVER silently priced at $0 (honest-uncertainty rule).
 */
import { Type, type Static } from '@sinclair/typebox';
import { nullable } from './common';
import { AgentNodeSchema } from './graph';

/** Ground-truth rollup: tokens, the priced part in USD, and what wasn't priceable. */
export const CostTotalsSchema = Type.Object(
  {
    tokens: Type.Integer({ minimum: 0 }),
    costUsd: Type.Number({ minimum: 0 }),
    unpricedTokens: Type.Integer({ minimum: 0 }),
  },
  { additionalProperties: false },
);

export type CostTotalsDto = Static<typeof CostTotalsSchema>;

/** The five priced token buckets of one usage aggregate (camelCase mirror of `TokenBucket`). */
export const TokenBucketsSchema = Type.Object(
  {
    input: Type.Integer({ minimum: 0 }),
    output: Type.Integer({ minimum: 0 }),
    cacheRead: Type.Integer({ minimum: 0 }),
    cacheWrite5m: Type.Integer({ minimum: 0 }),
    cacheWrite1h: Type.Integer({ minimum: 0 }),
  },
  { additionalProperties: false },
);

export type TokenBucketsDto = Static<typeof TokenBucketsSchema>;

/**
 * What a group's `tokens` are made of. Spread into every row of the cost
 * summary that serves the split (`perModel`, `perDay`, `perProject`).
 */
const TokenSplitFields = {
  /** The group's tokens by bucket. The five always add up to `tokens`. */
  tokenSplit: TokenBucketsSchema,
  /**
   * The cache-hit ratio: the share of the prompt tokens that was read from the
   * prompt cache.
   *
   *     cacheRead / (input + cacheWrite5m + cacheWrite1h + cacheRead)
   *
   * Output tokens are in neither part, because a cache cannot serve them. Null
   * when the group holds no prompt tokens: there is no ratio then, and 0 would
   * claim that a prompt was sent and missed the cache.
   */
  cacheHitRatio: nullable(Type.Number({ minimum: 0, maximum: 1 })),
};

/**
 * How a session signed in to Claude, as its transcript recorded it - the fact
 * that decides what its dollars mean (stored as `sessions.credential_kind`).
 *
 *  - `subscription_login`: a Claude account login. The tokens are not billed one
 *    by one, so the dollars are what they WOULD cost at API prices.
 *  - `api_key`: the tokens are billed at API prices. The only kind whose dollars
 *    are a bill.
 *  - `not_recorded`: the transcript names neither. It is not evidence for either
 *    of the other two, and must never be shown as one of them.
 *
 * One value per session: when a transcript names both, the latest one.
 */
export const CredentialKindSchema = Type.Union([
  Type.Literal('subscription_login'),
  Type.Literal('api_key'),
  Type.Literal('not_recorded'),
]);

export type CredentialKindDto = Static<typeof CredentialKindSchema>;

/**
 * A group's tokens by the credential of the session they belong to. The three
 * always add up to the group's `tokens`. Usage whose session has no `sessions`
 * row counts as `notRecorded`.
 */
export const CredentialTokensSchema = Type.Object(
  {
    subscriptionLogin: Type.Integer({ minimum: 0 }),
    apiKey: Type.Integer({ minimum: 0 }),
    notRecorded: Type.Integer({ minimum: 0 }),
  },
  { additionalProperties: false },
);

export type CredentialTokensDto = Static<typeof CredentialTokensSchema>;

/** The totals of a scope by credential - see `perCredential` on the summary. */
export const CredentialTotalsSchema = Type.Object(
  {
    subscriptionLogin: CostTotalsSchema,
    apiKey: CostTotalsSchema,
    notRecorded: CostTotalsSchema,
  },
  { additionalProperties: false },
);

export type CredentialTotalsDto = Static<typeof CredentialTotalsSchema>;

export const ModelCostSchema = Type.Object(
  {
    model: Type.String(),
    tokens: Type.Integer({ minimum: 0 }),
    costUsd: Type.Number({ minimum: 0 }),
    unpricedTokens: Type.Integer({ minimum: 0 }),
  },
  { additionalProperties: false },
);

export type ModelCostDto = Static<typeof ModelCostSchema>;

/** One model's usage inside the scope of the cost summary - see `perModel`. */
export const ModelUsageCostSchema = Type.Object(
  {
    model: Type.String(),
    tokens: Type.Integer({ minimum: 0 }),
    costUsd: Type.Number({ minimum: 0 }),
    unpricedTokens: Type.Integer({ minimum: 0 }),
    ...TokenSplitFields,
    credentialTokens: CredentialTokensSchema,
  },
  { additionalProperties: false },
);

export type ModelUsageCostDto = Static<typeof ModelUsageCostSchema>;

export const DailyCostSchema = Type.Object(
  {
    /**
     * The UTC calendar day (`YYYY-MM-DD`) of the usage rows' canonical
     * `occurred_at` — not the viewer's local day — or the literal `'unknown'`
     * for usage rows without a timestamp.
     */
    day: Type.String(),
    tokens: Type.Integer({ minimum: 0 }),
    costUsd: Type.Number({ minimum: 0 }),
    unpricedTokens: Type.Integer({ minimum: 0 }),
    ...TokenSplitFields,
    credentialTokens: CredentialTokensSchema,
  },
  { additionalProperties: false },
);

export type DailyCostDto = Static<typeof DailyCostSchema>;

/**
 * Why a session's totals are a LOWER BOUND. `main-transcript-oversize`: the
 * session's `<uuid>.jsonl` main transcript was over the ingest read cap
 * (1 GiB by default), so only its subagent transcripts were read - the main agent's own
 * usage is missing from every total. `skippedBytes` is the skipped file's size
 * as observed at read time (null when unknown). A closed union on purpose:
 * a new cause is a schema change the dashboard must learn to explain.
 */
export const SessionPartialSchema = Type.Object(
  {
    reason: Type.Literal('main-transcript-oversize'),
    skippedBytes: nullable(Type.Integer({ minimum: 0 })),
  },
  { additionalProperties: false },
);

export type SessionPartialDto = Static<typeof SessionPartialSchema>;

/**
 * The two per-session honesty facts every session total carries: `partial`
 * (null when the whole session was read) and `usageRecordsDropped` - usage
 * records the parser could not deduplicate (no `message.id`) and therefore
 * EXCLUDED from the totals. Both mean "the real number is at least this".
 */
export const SessionHonestyFields = {
  partial: nullable(SessionPartialSchema),
  usageRecordsDropped: Type.Integer({ minimum: 0 }),
};

export const SessionCostSchema = Type.Object(
  {
    sessionId: Type.String(),
    /** The session's title, or null - see `SessionTitleSchema` in `sessions.ts`. */
    title: nullable(Type.String()),
    /** The title the person gave it, or null - see `SessionCustomTitleSchema` there. */
    customTitle: nullable(Type.String()),
    projectSlug: nullable(Type.String()),
    tokens: Type.Integer({ minimum: 0 }),
    costUsd: Type.Number({ minimum: 0 }),
    unpricedTokens: Type.Integer({ minimum: 0 }),
    /** `not_recorded` too when the usage has no `sessions` row. */
    credentialKind: CredentialKindSchema,
    ...SessionHonestyFields,
  },
  { additionalProperties: false },
);

export type SessionCostDto = Static<typeof SessionCostSchema>;

/**
 * How much of the corpus the figures alongside it are actually computed from.
 *
 * `unpricedTokens` already discloses the tokens present in the database that
 * carry no dollar figure. This discloses a different gap: sessions whose latest
 * ingest attempt failed to read or price them. Each such session is EITHER
 * absent from the stored rows (it never ingested) OR present at an older extent
 * than the corpus now holds (it ingested cleanly, then was quarantined at the
 * pricing gate with its last good pass still committed - see
 * `test/ingest-quarantine-coverage.test.ts`); the counts cannot say which.
 * Either way the missing part is in neither `tokens` nor `unpricedTokens`, and
 * the omission is one-directional: `totals` is a lower bound whenever these
 * counts are non-zero. (Amended 2026-09-25 (OO): this used to say "not in the
 * database AT ALL".)
 *
 * Omitted (not zeroed) when the server has no ingest seam wired: "we did not
 * ask" and "we asked and the answer is none" are different facts, and a zero
 * would assert the second while meaning the first.
 */
export const CostCoverageSchema = Type.Object(
  {
    /** Sessions whose latest ingest attempt failed; includes `sessionsQuarantined`. */
    sessionsExcluded: Type.Integer({ minimum: 0 }),
    /**
     * Subset that will NOT be retried until the session's bytes or the pricing
     * table change - the ones that need a human, typically a missing price.
     */
    sessionsQuarantined: Type.Integer({ minimum: 0 }),
    /**
     * ARC-5: subset of `sessionsExcluded` that still has rows from an earlier
     * pass that succeeded, so it IS in the totals, at an older extent than the
     * corpus now holds. `sessionsExcluded - sessionsStale` are absent from the
     * totals entirely.
     */
    sessionsStale: Type.Integer({ minimum: 0 }),
  },
  { additionalProperties: false },
);

export type CostCoverageDto = Static<typeof CostCoverageSchema>;

/**
 * The scope a cost summary was asked for and answered in (2026-12-19).
 *
 * Echoed, never implied: a payload that names its own window cannot be read as
 * "all time" when it is one week, or as "every project" when it is one.
 */
export const CostScopeSchema = Type.Object(
  {
    /**
     * First and last UTC calendar day of the window (`YYYY-MM-DD`), both
     * inclusive, exactly as asked; null is "no bound on that side". The day is
     * the usage rows' UTC day, the same basis as {@link DailyCostSchema} - never
     * the viewer's local day.
     */
    from: nullable(Type.String()),
    to: nullable(Type.String()),
    /** The exact project slug the figures are limited to; null is every project. */
    project: nullable(Type.String()),
    /**
     * What a day window cannot see: usage with no timestamp (`day: 'unknown'`)
     * belongs to no day, so a window leaves it out of every figure. This is how
     * much, inside the project scope. All zeros when no window was asked - that
     * usage is then in the figures, as the `unknown` row of `perDay`.
     */
    undatedExcluded: CostTotalsSchema,
  },
  { additionalProperties: false },
);

export type CostScopeDto = Static<typeof CostScopeSchema>;

/** One project's usage inside the day window - see `perProject`. */
export const ProjectCostSchema = Type.Object(
  {
    /**
     * `sessions.project_slug`. Null gathers usage whose session carries no slug
     * or has no `sessions` row at all - a group the `project` filter cannot
     * select, and shown so that the rows add up to the window's total.
     */
    projectSlug: nullable(Type.String()),
    /** Sessions of the project with at least one usage row in the window. */
    sessions: Type.Integer({ minimum: 0 }),
    tokens: Type.Integer({ minimum: 0 }),
    costUsd: Type.Number({ minimum: 0 }),
    unpricedTokens: Type.Integer({ minimum: 0 }),
    ...TokenSplitFields,
    credentialTokens: CredentialTokensSchema,
  },
  { additionalProperties: false },
);

export type ProjectCostDto = Static<typeof ProjectCostSchema>;

/**
 * One git branch of one project inside the scope - see `branches`.
 *
 * A branch is a fact read off the transcript: Claude Code writes the checked
 * out branch on every line, and each usage record is filed under the branch of
 * its own line. A session that changed branch therefore appears under each
 * branch it ran on, with the usage it spent there. The name is stored under
 * the same rule as a session title: credential shapes masked, one line, at
 * most 120 characters.
 */
export const BranchCostSchema = Type.Object(
  {
    /**
     * The project the branch belongs to. A branch name means nothing without
     * it - every repository has a `main` - so the pair is the row's identity.
     * Null as in {@link ProjectCostSchema}.
     */
    projectSlug: nullable(Type.String()),
    /**
     * The branch as recorded, or null for usage with no branch recorded: its
     * transcript line names none, or the row was stored before branches were
     * read and its transcript has not been re-read since. `HEAD` is a
     * recorded value, not an absence: it is the name git gives a detached
     * checkout.
     */
    gitBranch: nullable(Type.String()),
    /** Sessions with at least one usage row on this branch in scope. */
    sessions: Type.Integer({ minimum: 0 }),
    tokens: Type.Integer({ minimum: 0 }),
    costUsd: Type.Number({ minimum: 0 }),
    unpricedTokens: Type.Integer({ minimum: 0 }),
    credentialTokens: CredentialTokensSchema,
  },
  { additionalProperties: false },
);

export type BranchCostDto = Static<typeof BranchCostSchema>;

/**
 * The scope's usage by git branch - see `branches` on the summary.
 *
 * Narrowed by the day window AND by `project`, like `topSessions`. Over the
 * whole population (not the slice) the rows' tokens add up to `totals.tokens`
 * exactly: every usage row is under one branch or under "no branch recorded".
 */
export const BranchBreakdownSchema = Type.Object(
  {
    /** The `branchN` costliest (project, branch) pairs - a slice, by cost. */
    top: Type.Array(BranchCostSchema),
    /** The population `top` was cut from, not the length of the slice. */
    count: Type.Integer({ minimum: 0 }),
    /** `true` when `count` exceeds the slice - the table is truncated. */
    hasMore: Type.Boolean(),
    /**
     * The usage in scope with no branch recorded, over every project - the sum
     * of the `gitBranch: null` rows of the whole population, so it is known
     * even when the slice leaves those rows out. Right after an upgrade this is
     * everything, until the one-time re-read of the corpus has filled the
     * branches in.
     */
    withoutBranch: CostTotalsSchema,
  },
  { additionalProperties: false },
);

export type BranchBreakdownDto = Static<typeof BranchBreakdownSchema>;

/**
 * `GET /api/cost/summary` response.
 *
 * Amended 2026-12-19: the route takes an optional day window (`from`, `to`) and
 * an optional `project`. `totals`, `perModel`, `perDay`, `topSessions`,
 * `sessionCount` and `hasMore` are all computed inside that scope, which the
 * payload echoes in `scope`. With no filter the scope is the whole corpus and
 * every figure is what it was before the amendment.
 *
 * Amended again 2026-12-19: `branches` reports the same scope by git branch.
 *
 * Amended 2026-12-26: every row of `perModel`, `perDay` and `perProject` carries
 * the split of its `tokens` and the cache-hit ratio. No earlier field changed.
 *
 * Amended 2026-12-29: the payload says which credential the usage ran under -
 * `perCredential` for the totals, `credentialTokens` on every row of `perModel`,
 * `perDay`, `perProject` and `branches.top`, `credentialKind` on every top
 * session. No earlier field changed: these say what the dollars mean, not how
 * many there are.
 */
export const CostSummaryResponseSchema = Type.Object(
  {
    scope: CostScopeSchema,
    totals: CostTotalsSchema,
    /**
     * `totals` by the credential of the session. The tokens of the three add up
     * to `totals.tokens`, and `apiKey` holds the only dollars that are a bill.
     */
    perCredential: CredentialTotalsSchema,
    perModel: Type.Array(ModelUsageCostSchema),
    perDay: Type.Array(DailyCostSchema),
    /**
     * Usage by project inside the day window, costliest first - and
     * deliberately NOT narrowed by the `project` filter. It is the list a
     * reader picks a project from, so it has to keep naming the others while
     * one is selected; with no `project` its rows add up to `totals`.
     */
    perProject: Type.Array(ProjectCostSchema),
    /** The `topN` costliest sessions in scope - a slice, ordered by cost. */
    topSessions: Type.Array(SessionCostSchema),
    /**
     * How many sessions in scope hold any priced or unpriced usage - the
     * population `topSessions` was cut from, not the length of the slice. With
     * this the client can state "5 of 51" instead of hedging that five might
     * be all there is; before it, the payload could not tell a corpus of exactly
     * `topN` sessions from one with hundreds.
     */
    sessionCount: Type.Integer({ minimum: 0 }),
    /** `true` when `sessionCount` exceeds the slice - the table is truncated. */
    hasMore: Type.Boolean(),
    /**
     * The scope by git branch, or null when it cannot be stood behind.
     *
     * The per-branch table and the cost rollup are two projections of one
     * ledger, and the branch figures are priced by walking them side by side.
     * When they do not list the same usage, one of them is wrong and nothing
     * here can say which, so NO per-branch figure is served - null, never a
     * partial or a best-effort table. Every other figure in the payload comes
     * from the cost rollup alone and is unaffected. A healthy database never
     * yields null: it is a statement that something is broken, and a client
     * must say so instead of rendering an empty table.
     */
    branches: nullable(BranchBreakdownSchema),
    /**
     * Sessions marked partial (see {@link SessionPartialSchema}). Non-zero
     * means `totals` is a lower bound.
     *
     * SCOPE of this and the three counts below: narrowed by `project`, never
     * by the day window. What a partial session, a dropped record or a skipped
     * line is missing cannot be dated, so it cannot be shown to fall outside a
     * window; counting it for every window overstates the doubt at worst, and
     * never understates it.
     */
    partialSessions: Type.Integer({ minimum: 0 }),
    /** Usage records excluded because they had no `message.id` (same scope). */
    usageRecordsDropped: Type.Integer({ minimum: 0 }),
    /**
     * Sessions whose latest parse skipped at least one non-JSON transcript line
     * (a torn write or byte-level corruption, DAT-7/R13), and how many lines in
     * all. A skipped line may have carried usage, so non-zero means `totals` is
     * a lower bound. Read from the stored format census, so a session ingested
     * before R13 counts only once it is re-read (OPS-14).
     */
    sessionsWithMalformedLines: Type.Integer({ minimum: 0 }),
    malformedLinesSkipped: Type.Integer({ minimum: 0 }),
    /**
     * Always corpus-wide, whatever the scope: the ingest seam counts sessions
     * it could not read, and a session that never ingested has no project and
     * no day to filter on.
     */
    coverage: Type.Optional(CostCoverageSchema),
  },
  { additionalProperties: false },
);

export type CostSummaryDto = Static<typeof CostSummaryResponseSchema>;

/** One `compact_boundary` context reset (WP-C4). `agentId` null = the main transcript. */
export const CompactionBoundarySchema = Type.Object(
  {
    agentId: nullable(Type.String()),
    timestamp: Type.String(),
    trigger: nullable(Type.String()),
    /** The preserved pre-compaction context-token baseline, when recorded. */
    preTokens: nullable(Type.Number()),
  },
  { additionalProperties: false },
);

export type CompactionBoundaryDto = Static<typeof CompactionBoundarySchema>;

/** One compaction-delimited slice of a single transcript's usage stream. */
export const CompactionSegmentSchema = Type.Object(
  {
    agentId: nullable(Type.String()),
    index: Type.Integer({ minimum: 0 }),
    /** The boundary that OPENED this segment; null for the initial segment. */
    boundary: nullable(CompactionBoundarySchema),
    usd: Type.Number({ minimum: 0 }),
    messageCount: Type.Integer({ minimum: 0 }),
    tokens: TokenBucketsSchema,
  },
  { additionalProperties: false },
);

export type CompactionSegmentDto = Static<typeof CompactionSegmentSchema>;

/**
 * WP-C4 compaction repricing: the boundary-blind naive sum vs the
 * compaction-segmented repricing. `deltaUsd` must be ~0 on a complete
 * substrate; a materially nonzero delta is a loud mispricing signal and is
 * served as-is, never averaged away.
 */
export const CompactionAnalysisSchema = Type.Object(
  {
    naiveUsd: Type.Number({ minimum: 0 }),
    repricedUsd: Type.Number({ minimum: 0 }),
    deltaUsd: Type.Number(),
    compactionCount: Type.Integer({ minimum: 0 }),
    segments: Type.Array(CompactionSegmentSchema),
  },
  { additionalProperties: false },
);

export type CompactionAnalysisDto = Static<typeof CompactionAnalysisSchema>;

/**
 * Per-subagent WP-C5 delegation savings. `isEstimate` is a literal `true`:
 * the counterfactual cache profile is not observable, so the figure must never
 * be presented as a measured dollar amount.
 */
export const AgentDelegationSavingsSchema = Type.Object(
  {
    agentId: Type.String(),
    parentAgentId: nullable(Type.String()),
    actualUsd: Type.Number({ minimum: 0 }),
    hypotheticalUsd: Type.Number({ minimum: 0 }),
    /** `max(0, hypotheticalUsd - actualUsd)` - never negative. */
    savingsUsd: Type.Number({ minimum: 0 }),
    hypotheticalModel: Type.String(),
    isEstimate: Type.Literal(true),
  },
  { additionalProperties: false },
);

export type AgentDelegationSavingsDto = Static<typeof AgentDelegationSavingsSchema>;

/** WP-C5 delegation-savings estimate for one session (honest-uncertainty label kept). */
export const DelegationSavingsSchema = Type.Object(
  {
    actualUsd: Type.Number({ minimum: 0 }),
    hypotheticalUsd: Type.Number({ minimum: 0 }),
    /**
     * Sum of `perAgent[].savingsUsd`, i.e. Σ max(0, hypothetical - actual) per
     * subagent - NOT `hypotheticalUsd - actualUsd`. A subagent that would have
     * been cheaper on the top-tier model adds 0 here but still enters both
     * totals (A: 10 actual / 2 hyp, B: 1 / 5 -> actual 11, hyp 7, savings 4).
     */
    savingsUsd: Type.Number({ minimum: 0 }),
    perAgent: Type.Array(AgentDelegationSavingsSchema),
    /** Subagents with no resolvable top-tier model — excluded, never guessed. */
    skippedAgentIds: Type.Array(Type.String()),
    isEstimate: Type.Literal(true),
  },
  { additionalProperties: false },
);

export type DelegationSavingsDto = Static<typeof DelegationSavingsSchema>;

/**
 * Cap on the `skippedSessions` SAMPLE carried by the corpus-wide estimate.
 * The authoritative figure is `skippedSessionCount`, which is never capped -
 * the array is a readable sample so a corpus with thousands of unpriceable
 * sessions cannot turn one KPI request into a multi-megabyte payload.
 */
export const MAX_AGGREGATE_SKIPPED_SAMPLE = 20;

/** Why one session was left out of the corpus-wide estimate. */
export const AggregateSavingsSkipReasonSchema = Type.Union([
  /** Some model/bucket/date in the session has no `model_pricing` row. */
  Type.Literal('unpriceable'),
  /** Some stored usage row has no timestamp, so no dated rate can be chosen. */
  Type.Literal('undated-usage'),
]);

export type AggregateSavingsSkipReason = Static<typeof AggregateSavingsSkipReasonSchema>;

export const AggregateSavingsSkipSchema = Type.Object(
  {
    sessionId: Type.String(),
    reason: AggregateSavingsSkipReasonSchema,
    /** Human-readable cause (e.g. the pricing error naming the model). */
    detail: Type.String(),
  },
  { additionalProperties: false },
);

export type AggregateSavingsSkipDto = Static<typeof AggregateSavingsSkipSchema>;

/**
 * The scope a delegation-savings estimate was asked for and answered in
 * (2026-12-24) - the cost page's scope, on the same parameters as
 * `/api/cost/summary` and echoed under the same names.
 *
 * THE RULE, the same in every figure of the estimate:
 *   - `project` keeps only the sessions whose `project_slug` is exactly that
 *     slug;
 *   - a day window keeps only the usage MESSAGES whose timestamp falls on one
 *     of its UTC days, both ends included - for what the subagents cost AND
 *     for what the same tokens would have cost on the top-tier model, each at
 *     the price in force on the message's own date. The top-tier model itself
 *     is still derived from the whole session, so where the calendar is cut
 *     never changes which model a subagent is compared against;
 *   - inside a window a session counts as delegating only when some of its
 *     subagents' usage falls in the window, and a subagent counts (priced or
 *     skipped) only when some of its own usage does.
 */
export const AggregateSavingsScopeSchema = Type.Object(
  {
    /**
     * First and last UTC calendar day of the window (`YYYY-MM-DD`), both
     * inclusive, exactly as asked; null is "no bound on that side".
     */
    from: nullable(Type.String()),
    to: nullable(Type.String()),
    /** The exact project slug the estimate is limited to; null is every project. */
    project: nullable(Type.String()),
    /**
     * Subagent usage with no timestamp, inside the project scope. It belongs to
     * no day, so a window leaves it out of every figure, and this says how
     * much. No dated price applies to it, so it is all `unpricedTokens` and
     * `costUsd` is 0 - never a price. All zeros when no window was asked: such
     * a session is then excluded whole and named in `skippedSessions`
     * (`undated-usage`), as it always was.
     */
    undatedExcluded: CostTotalsSchema,
  },
  { additionalProperties: false },
);

export type AggregateSavingsScopeDto = Static<typeof AggregateSavingsScopeSchema>;

/**
 * `GET /api/cost/delegation-savings` - the M-9 corpus-wide delegation-savings
 * estimate. Same counterfactual as `DelegationSavingsSchema` (and the same
 * `isEstimate: true` label), summed across every session that recorded a
 * subagent - or, since 2026-12-24, across those inside the optional `scope`
 * (see `AggregateSavingsScopeSchema` for the rule). With no scope parameter
 * every figure is the whole-corpus, all-time one it always was.
 *
 * Two honesty rules are encoded in the shape rather than left to the caller:
 *
 *   1. `basis` names where the numbers came from. `'stored-usage-rows'` means
 *      the sum was rebuilt from the `token_usage` / `agents` tables, NOT by
 *      re-reading the transcripts the per-session route parses. The two agree
 *      row for row on an ingested session (proved by
 *      `api-aggregate-savings-equivalence.test.ts`); they can only diverge
 *      where the database itself lacks the rows - see the endpoint docs.
 *   2. The scope counters are mandatory, not optional extras. An aggregate
 *      quietly computed over a subset is a lie, so every session that was
 *      excluded is counted in `skippedSessionCount` (with a bounded sample in
 *      `skippedSessions`), every subagent the estimator could not resolve is
 *      counted in `subagentsSkipped`, and the sessions that legitimately
 *      contribute nothing are derivable as
 *      `sessionsTotal - sessionsWithSubagents` - they are a measured $0, not
 *      a gap.
 */
export const AggregateDelegationSavingsSchema = Type.Object(
  {
    /** What the included sessions' subagents actually cost. */
    actualUsd: Type.Number({ minimum: 0 }),
    /** What that same work would have cost on the top-tier model instead. */
    hypotheticalUsd: Type.Number({ minimum: 0 }),
    /**
     * Σ over priced subagents of max(0, hypothetical - actual) - NOT
     * `hypotheticalUsd - actualUsd`, which can be smaller (or negative) when
     * some subagent would have been cheaper on the top-tier model.
     */
    savingsUsd: Type.Number({ minimum: 0 }),
    isEstimate: Type.Literal(true),
    basis: Type.Literal('stored-usage-rows'),
    /**
     * Every session row in the database, delegating or not. In a scope: the
     * session rows of the project, and inside a day window only those with
     * some usage in the window.
     */
    sessionsTotal: Type.Integer({ minimum: 0 }),
    /**
     * Sessions with at least one persisted subagent - the estimate's universe.
     * Inside a day window, only those whose subagents' usage falls in it.
     */
    sessionsWithSubagents: Type.Integer({ minimum: 0 }),
    /** Of those, the ones actually summed into the figures above. */
    sessionsPriced: Type.Integer({ minimum: 0 }),
    skippedSessionCount: Type.Integer({ minimum: 0 }),
    /** Bounded sample of the skipped sessions (see MAX_AGGREGATE_SKIPPED_SAMPLE). */
    skippedSessions: Type.Array(AggregateSavingsSkipSchema),
    /** Subagents that carry a resolved counterfactual model in the sums. */
    subagentsPriced: Type.Integer({ minimum: 0 }),
    /** Subagents excluded for want of a top-tier model - never guessed. */
    subagentsSkipped: Type.Integer({ minimum: 0 }),
    /**
     * Agent rows with a NULL `type`: outside the estimate, counted out loud.
     * In a scope: those of the sessions `sessionsTotal` counts.
     */
    untypedAgents: Type.Integer({ minimum: 0 }),
    /** Distinct models the counterfactual was priced against, sorted. */
    hypotheticalModels: Type.Array(Type.String()),
    /**
     * The scope the figures above were computed in (2026-12-24). Last in the
     * shape on purpose: the fields before it serialize exactly as they did
     * before the scope existed.
     */
    scope: AggregateSavingsScopeSchema,
  },
  { additionalProperties: false },
);

export type AggregateDelegationSavingsDto = Static<typeof AggregateDelegationSavingsSchema>;

/**
 * `GET /api/sessions/:id/cost-analysis` response (WP-C4 + WP-C5 over one session).
 *
 * Carries the session honesty facts like every other session total. They are
 * taken from the transcript read the analysis was computed from (not from the
 * stored rows), so they describe exactly these figures: a `partial` analysis
 * is a lower bound, and `usageRecordsDropped` records were left out of it.
 */
export const CostAnalysisSchema = Type.Object(
  {
    compaction: CompactionAnalysisSchema,
    delegationSavings: DelegationSavingsSchema,
    /** How the session was paid for, from its stored row; `not_recorded` without one. */
    credentialKind: CredentialKindSchema,
    ...SessionHonestyFields,
  },
  { additionalProperties: false },
);

export type CostAnalysisDto = Static<typeof CostAnalysisSchema>;

/**
 * Cap on the `sessions` SAMPLE of `GET /api/cost/reconciliation`. The counts
 * in `verdicts` are never capped; the array is the worst sessions first, so a
 * drift is always in it while there are at most this many.
 */
export const MAX_RECONCILIATION_SAMPLE = 50;

/**
 * DAT-10 verdict of one cost-state entry against our dated price table:
 * `in-band` - Claude Code's own figure lies inside the band our rates give
 * for ITS OWN token counts; `drift` - outside it (a rate changed upstream, or
 * our table is wrong); `unpriced` - we hold no rate for a model or bucket it
 * used; `unverifiable` - the record carries something we cannot price.
 */
export const CostStateVerdictSchema = Type.Union([
  Type.Literal('drift'),
  Type.Literal('unpriced'),
  Type.Literal('unverifiable'),
  Type.Literal('in-band'),
]);

export type CostStateVerdictDto = Static<typeof CostStateVerdictSchema>;

export const CostStateReasonSchema = Type.Union([
  /** Billed per request; we hold no such rate, so the band leaves them out. */
  Type.Literal('web-search-requests'),
  /** The record's 5m/1h split adds up to more than its cache-write total. */
  Type.Literal('cache-split-exceeds-total'),
  /** Claude Code's own `hasUnknownModelCost` flag. */
  Type.Literal('unknown-model-cost'),
]);

export const ModelCostReconciliationSchema = Type.Object(
  {
    model: Type.String(),
    verdict: CostStateVerdictSchema,
    reason: nullable(CostStateReasonSchema),
    reportedUsd: Type.Number({ minimum: 0 }),
    /** Our band for the same tokens; null when it cannot be computed. */
    computedLowUsd: nullable(Type.Number({ minimum: 0 })),
    computedHighUsd: nullable(Type.Number({ minimum: 0 })),
  },
  { additionalProperties: false },
);

export type ModelCostReconciliationDto = Static<typeof ModelCostReconciliationSchema>;

export const SessionCostReconciliationSchema = Type.Object(
  {
    sessionId: Type.String(),
    verdict: CostStateVerdictSchema,
    reason: nullable(CostStateReasonSchema),
    /** Claude Code's own `totalCostUSD`. */
    reportedUsd: Type.Number({ minimum: 0 }),
    /**
     * What OUR ledger prices this session's transcript usage at - for
     * reading only. The cost-state record also counts calls the transcript
     * never logs, so the two figures differ legitimately and the verdict
     * never compares them.
     */
    ledgerUsd: Type.Number({ minimum: 0 }),
    models: Type.Array(ModelCostReconciliationSchema),
  },
  { additionalProperties: false },
);

export type SessionCostReconciliationDto = Static<typeof SessionCostReconciliationSchema>;

/**
 * `GET /api/cost/reconciliation` - the DAT-10 pricing drift alarm over every
 * session whose transcript carried a `cost-state` record. ADVISORY: it is
 * computed per request against the current price table and feeds no stored
 * figure, total or alert.
 *
 * The scope is spelled out like the other corpus-wide figures:
 * `sessionsWithCostState` = `sessionsReconciled` + every `skipped` count.
 */
export const CostReconciliationSchema = Type.Object(
  {
    isAdvisory: Type.Literal(true),
    /** Relative tolerance the band was widened by (float sums, not pricing slack). */
    tolerance: Type.Number({ minimum: 0 }),
    sessionsWithCostState: Type.Integer({ minimum: 0 }),
    sessionsReconciled: Type.Integer({ minimum: 0 }),
    skipped: Type.Object(
      {
        /** Every cost-state record of the session was malformed. */
        noValidRecord: Type.Integer({ minimum: 0 }),
        /** The session has no usable started/last-activity span to pick rates by. */
        noSpan: Type.Integer({ minimum: 0 }),
        /** The stored snapshot does not have the expected shape. */
        unreadable: Type.Integer({ minimum: 0 }),
      },
      { additionalProperties: false },
    ),
    /** Reconciled sessions per verdict. */
    verdicts: Type.Object(
      {
        drift: Type.Integer({ minimum: 0 }),
        unpriced: Type.Integer({ minimum: 0 }),
        unverifiable: Type.Integer({ minimum: 0 }),
        inBand: Type.Integer({ minimum: 0 }),
      },
      { additionalProperties: false },
    ),
    /** Σ of Claude Code's own `totalCostUSD` over the reconciled sessions. */
    reportedUsd: Type.Number({ minimum: 0 }),
    /** Malformed cost-state records skipped by the parser, over all sessions. */
    malformedRecords: Type.Integer({ minimum: 0 }),
    /** Worst first, then dearest; at most MAX_RECONCILIATION_SAMPLE. */
    sessions: Type.Array(SessionCostReconciliationSchema),
  },
  { additionalProperties: false },
);

export type CostReconciliationDto = Static<typeof CostReconciliationSchema>;

/** Most agent types one `/api/cost/delegation-leakage` answer lists. */
export const MAX_LEAKAGE_AGENT_TYPES = 20;

/**
 * The filter behind `/api/cost/delegation-leakage`, under the names of the
 * cost summary's scope and with its rule: a window keeps the usage MESSAGES
 * dated on one of its UTC days, both ends included; `project` keeps the
 * sessions carrying that slug.
 */
export const DelegationLeakageScopeSchema = Type.Object(
  {
    /** First and last UTC day of the window, exactly as asked; null is no bound. */
    from: nullable(Type.String()),
    to: nullable(Type.String()),
    /** The exact project slug; null is every project. */
    project: nullable(Type.String()),
    /**
     * Subagent usage with no timestamp, inside the project scope. It belongs to
     * no day, so a window leaves it out, and this says how much. No dated price
     * applies to it: all `unpricedTokens`, `costUsd` 0. All zeros when no
     * window was asked - such usage is then in the figures, unpriced.
     */
    undatedExcluded: CostTotalsSchema,
  },
  { additionalProperties: false },
);

/** What the subagents counted under one key used on their parent's model. */
const leakageFigures = {
  /** Subagents with any such usage in the scope. */
  agents: Type.Integer({ minimum: 0 }),
  tokens: Type.Integer({ minimum: 0 }),
  costUsd: Type.Number({ minimum: 0 }),
  /** Tokens in `tokens` no dated price covers; never shown as $0. */
  unpricedTokens: Type.Integer({ minimum: 0 }),
};

/**
 * CST-5: subagent usage that ran on the same model as the subagent's parent.
 *
 * It is a measurement with one inferred input. Tokens, models and prices are
 * the stored ones; the PARENT'S model is inferred, by the rule the delegation
 * savings use: the model of the greatest-output usage row of the nearest
 * ancestor that has usage, `<synthetic>` ignored. Hence `isEstimate`. The
 * parent's model always comes from the whole session, whatever the window.
 *
 * No figure here says what the usage would have cost on another model, and
 * nothing ranks models: a cheap parent with a cheap subagent is listed under
 * its model like any other.
 */
export const DelegationLeakageSchema = Type.Object(
  {
    ...leakageFigures,
    /** All subagent tokens in the scope, on any model: what `tokens` is part of. */
    subagentTokens: Type.Integer({ minimum: 0 }),
    /**
     * Of `subagentTokens`, the ones of subagents whose parent's model cannot be
     * inferred (no ancestor with usage). Not counted as the parent's model.
     */
    unresolvedTokens: Type.Integer({ minimum: 0 }),
    /** The subagents behind `unresolvedTokens`. */
    unresolvedAgents: Type.Integer({ minimum: 0 }),
    isEstimate: Type.Literal(true),
    basis: Type.Literal('stored-usage-rows'),
    /** The figures per model, most tokens first; they add up to the totals. */
    byModel: Type.Array(
      Type.Object({ model: Type.String(), ...leakageFigures }, { additionalProperties: false }),
    ),
    /**
     * The same figures per agent type, most tokens first, at most
     * MAX_LEAKAGE_AGENT_TYPES. `agentType` is null for a subagent stored
     * without one.
     */
    byAgentType: Type.Array(
      Type.Object(
        { agentType: nullable(Type.String()), ...leakageFigures },
        { additionalProperties: false },
      ),
    ),
    /** How many agent types there are, listed or not. */
    agentTypeCount: Type.Integer({ minimum: 0 }),
    scope: DelegationLeakageScopeSchema,
  },
  { additionalProperties: false },
);

export type DelegationLeakageDto = Static<typeof DelegationLeakageSchema>;

/** What `/api/cost/by-dimension` can group the usage by, as its parameter spells it. */
export const USAGE_DIMENSIONS = [
  'skill',
  'agent_type',
  'request_source',
  'effort',
  'mcp_server',
  'mcp_tool',
] as const;

export type UsageDimension = (typeof USAGE_DIMENSIONS)[number];

/** UTC days, today included, that answer reads when no day was asked for. */
export const DEFAULT_DIMENSION_DAYS = 7;

/** Most names one `/api/cost/by-dimension` answer lists. */
export const MAX_DIMENSION_VALUES = 50;

/**
 * The name the dimension `agent_type` gives the main agent of a session, which
 * has no type. In brackets, so it cannot be read as the type of a subagent.
 */
export const MAIN_AGENT_VALUE = '(main agent)';

/** What one name, or a whole scope, spent. */
export const UsageDimensionFiguresSchema = Type.Object(
  {
    tokens: Type.Integer({ minimum: 0 }),
    costUsd: Type.Number({ minimum: 0 }),
    unpricedTokens: Type.Integer({ minimum: 0 }),
    /** `tokens` by the credential of the sessions behind them. */
    credentialTokens: CredentialTokensSchema,
    /** Model replies in the ledger, one per message id. */
    messages: Type.Integer({ minimum: 0 }),
    /** Distinct sessions and agents those messages belong to. */
    sessions: Type.Integer({ minimum: 0 }),
    agents: Type.Integer({ minimum: 0 }),
    /** The newest of those messages; null when there is none. */
    lastAt: nullable(Type.String()),
    /**
     * `tokens` and `messages` by the model that spent them, most tokens first,
     * equal ones by name. Every model is listed, so both add up.
     */
    models: Type.Array(
      Type.Object(
        {
          model: Type.String(),
          tokens: Type.Integer({ minimum: 0 }),
          messages: Type.Integer({ minimum: 0 }),
        },
        { additionalProperties: false },
      ),
    ),
  },
  { additionalProperties: false },
);

export type UsageDimensionFiguresDto = Static<typeof UsageDimensionFiguresSchema>;

/**
 * `/api/cost/by-dimension`: the ledger's dated usage in a scope, split by one
 * label Claude Code wrote on the messages. The tokens of all names, listed or
 * not, and of `notRecorded` add up to `total`, which is the ledger's own sum.
 *
 * There is no count or duration of runs: a label says what a message was spent
 * under, and nothing stored says where one run ends and the next begins.
 */
export const UsageByDimensionSchema = Type.Object(
  {
    /** As asked: one literal per entry of USAGE_DIMENSIONS. */
    dimension: Type.Union([
      Type.Literal('skill'),
      Type.Literal('agent_type'),
      Type.Literal('request_source'),
      Type.Literal('effort'),
      Type.Literal('mcp_server'),
      Type.Literal('mcp_tool'),
    ]),
    total: UsageDimensionFiguresSchema,
    /** Messages with no name in this dimension. Not the same as "none was used". */
    notRecorded: UsageDimensionFiguresSchema,
    /**
     * Most tokens first, equal ones by name; at most MAX_DIMENSION_VALUES. An
     * MCP tool is `server/tool`, because two servers can name a tool alike; a
     * server's name holds no `/`, so the first one ends it. `/tool` is a tool
     * whose server was not recorded. The main agent is MAIN_AGENT_VALUE.
     */
    values: Type.Array(
      Type.Object(
        { value: Type.String(), ...UsageDimensionFiguresSchema.properties },
        { additionalProperties: false },
      ),
    ),
    /** How many names there are, listed or not. */
    valueCount: Type.Integer({ minimum: 0 }),
    scope: Type.Object(
      {
        /**
         * The UTC days that were read, both ends included; null is no bound.
         * When neither was asked for, `from` is the first of the last
         * DEFAULT_DIMENSION_DAYS days.
         */
        from: nullable(Type.String()),
        to: nullable(Type.String()),
        /** The exact project slug; null is every project. */
        project: nullable(Type.String()),
        /** Usage with no timestamp: on no day, so in none of the figures above. */
        undatedExcluded: CostTotalsSchema,
      },
      { additionalProperties: false },
    ),
  },
  { additionalProperties: false },
);

export type UsageByDimensionDto = Static<typeof UsageByDimensionSchema>;

/** Most agents one `/api/cost/top-agents` answer lists. */
export const MAX_TOP_AGENTS = 100;

/** How many agents `/api/cost/top-agents` lists when `topN` is absent. */
export const DEFAULT_TOP_AGENTS = 10;

/**
 * The filter behind `/api/cost/top-agents`, under the names of the cost
 * summary's scope. A window keeps the usage MESSAGES dated on one of its UTC
 * days, both ends included; `project` keeps the sessions carrying that slug.
 */
export const TopAgentsScopeSchema = Type.Object(
  {
    /** First and last UTC day of the window, exactly as asked; null is no bound. */
    from: nullable(Type.String()),
    to: nullable(Type.String()),
    /** The exact project slug; null is every project. */
    project: nullable(Type.String()),
    /**
     * Persisted agents' usage with no timestamp, inside the project scope. It
     * belongs to no day, so a window leaves it out, and this says how much. No
     * dated price applies to it: all `unpricedTokens`, `costUsd` 0. All zeros
     * when no window was asked - such usage is then in the entries, unpriced.
     */
    undatedExcluded: CostTotalsSchema,
  },
  { additionalProperties: false },
);

/** One ranked agent, with how its session was paid for: the basis of its dollars. */
export const TopAgentSchema = Type.Composite(
  [AgentNodeSchema, Type.Object({ credentialKind: CredentialKindSchema })],
  { additionalProperties: false },
);

/**
 * The agents that burned the most tokens inside a scope, ranked over EVERY
 * persisted agent rather than over a page of them.
 *
 * Usage whose agent id names no agent of its own session is outside the
 * ranking: there is no agent to list it under.
 */
export const TopAgentsSchema = Type.Object(
  {
    /**
     * At most `topN` agents: most tokens first, then the higher cost, then the
     * agent id. `models` and the three figures count only usage in the scope;
     * every other field is the agent as persisted.
     */
    entries: Type.Array(TopAgentSchema),
    /** Agents with any tokens in the scope - what the list is the top of. */
    rankedCount: Type.Integer({ minimum: 0 }),
    /** Agents of the project scope with no tokens in the scope; never listed. */
    zeroUsageCount: Type.Integer({ minimum: 0 }),
    scope: TopAgentsScopeSchema,
  },
  { additionalProperties: false },
);

export type TopAgentDto = Static<typeof TopAgentSchema>;
export type TopAgentsScopeDto = Static<typeof TopAgentsScopeSchema>;
export type TopAgentsDto = Static<typeof TopAgentsSchema>;
