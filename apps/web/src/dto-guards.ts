/**
 * Runtime shape checks for the API response bodies (CA-8 / AU-10).
 *
 * WHY THESE ARE HAND-WRITTEN AND NOT THE REAL SCHEMAS
 * ---------------------------------------------------
 * `dto.ts` is a deliberately type-ONLY bridge to `@agenthropic/shared`: the web
 * package has no runtime dependency on that package, because its schemas pull
 * in TypeBox and the browser bundle never needs it. `import type` is fully
 * erased at build time, so nothing here may reach for `SessionListResponseSchema`
 * and friends - importing one would drag a validator library into the bundle to
 * check payloads that a few dozen lines of narrowing can check for free. That
 * decision stands; these predicates are its cost, paid on purpose.
 *
 * WHAT THEY ARE FOR
 * -----------------
 * `api.ts` used to end every read with `body as T`. A cast is not provenance:
 * it asserts a shape nobody checked, and the views then dereference containers
 * and print leaves straight off it. Two things follow from an unchecked body,
 * and only one of them is loud:
 *
 *   1. A missing CONTAINER is a TypeError during render - `skippedAgentIds.length`
 *      on `undefined`. The per-route error boundary in `Shell.tsx` contains it,
 *      so the page survives, but the panel is replaced by a failure notice that
 *      cannot say what went wrong.
 *   2. A missing or non-numeric LEAF is quiet, and quiet is worse. Note that the
 *      leaf formatters are NOT the hole any more: `formatUsd` / `formatTokens`
 *      (F-5) and `messageCountLabel` (CA-1) already answer a non-finite input
 *      with "cost unreadable" / "tokens unreadable" rather than `$NaN`. What
 *      those guards cannot reach is everything that happens to a number BEFORE
 *      or INSTEAD of formatting:
 *        - arithmetic that is then printed raw. `CostView` computes
 *          `subagentsPriced + subagentsSkipped` and interpolates it with
 *          `String(...)`, so one absent counter prints the denominator `NaN`;
 *        - and, worst of all, DISCLOSURE GATES. Every honesty notice in this app
 *          is spelled `x > 0 && <notice/>`. `undefined > 0` and `null > 0` are
 *          both `false`, so an absent `unpricedTokens` does not render as a gap -
 *          it silently withdraws the sentence that says the figure is partial,
 *          and the page then asserts complete pricing coverage it never had. The
 *          same falsiness turns an absent `counts.truncated` into a cut-short DAG
 *          presented as the whole graph, and an absent `skippedSessionCount` into
 *          an aggregate that hides the sessions it could not price.
 *
 * A defaulted zero is the exact failure this project exists to avoid, so nothing
 * here ever repairs a body. A payload either satisfies the check and is served
 * unchanged, or it is refused whole and the caller is told the body is unreadable.
 *
 * WHERE THE STRICTNESS LINE IS DRAWN, AND WHY THERE
 * -------------------------------------------------
 * Refusing a whole payload trades a small lie for a total blackout, and a
 * blackout is not automatically the more honest outcome. Two rules keep the
 * trade on the right side, and both were checked against what the suite already
 * proves rather than reasoned about in the abstract.
 *
 * RULE 1 - SHAPE, NOT SANITY. A numeric leaf is tested with
 * `typeof x === 'number'`, which refuses `undefined`, `null`, `'1.5'`, `true`
 * and `{}` - and ACCEPTS `NaN` and `Infinity`. That is not a loophole. JSON has
 * no literal for either, so `response.json()` cannot produce one: across the
 * wire this module actually defends, the two tests are equivalent. The
 * difference shows up only against a hand-built body, and there
 * `Number.isFinite` would refuse payloads whose rendering this app has already
 * been made honest about (`formatUsd`/`formatTokens` answer a non-finite input
 * with "cost unreadable"/"tokens unreadable", F-5). Deciding what is a NUMBER is
 * this module's job because only the server can get it wrong; deciding what is a
 * SANE number belongs to the formatters, which do it per cell instead of per
 * page.
 *
 * RULE 2 - DEFER TO A RENDERER THAT IS ALREADY HONEST. A leaf whose every
 * consumer answers a missing value with an explicit marker is left unchecked,
 * because refusing the payload would REPLACE a precise "this one cell could not
 * be read" with "none of this page can be shown". Four exemptions are claimed
 * under this rule, each pinned by an existing test - the three numeric ones
 * below, plus enum membership in the unchecked list further down (DG-4):
 *   - the five `statusCounts` buckets: `bucketCount` returns `undefined` for a
 *     bucket the server omitted and the board prints NO_FIGURE_META - honesty
 *     suite, "renders an explicit unknown marker, never a blank next to the
 *     label" (LV-3);
 *   - `segment.messageCount`: `messageCountLabel` prints "messages unreadable"
 *     (CA-1);
 *   - the five `segment.tokens` buckets: they are summed and formatted, so one
 *     missing bucket yields "tokens unreadable" for that row (CA-1, same test).
 * Everything else numeric that a view reads IS checked, because it either gates
 * a disclosure or is printed raw, and neither has a fallback:
 *   - DISCLOSURE GATES are the quiet ones. Every honesty notice in this app is
 *     spelled `x > 0 && <notice/>`; `undefined > 0` and `null > 0` are both
 *     false, so an absent `unpricedTokens` does not render as a gap - it
 *     silently withdraws the sentence that says the figure is partial, and the
 *     page then asserts complete pricing coverage it never had. The same
 *     falsiness turns an absent `counts.truncated` into a cut-short DAG
 *     presented as the whole graph, and an absent `skippedSessionCount` into an
 *     aggregate that hides the sessions it could not price;
 *   - RAW PRINTS bypass the formatters entirely: `plural(...)`, `String(...)`
 *     and template interpolation render `undefined` and `NaN` verbatim, and
 *     `subagentsPriced + subagentsSkipped` is interpolated as the denominator of
 *     a coverage claim.
 *
 * Left unchecked besides the three numeric exemptions:
 *   - strings - ids, model names, day labels, project slugs. A wrong string
 *     prints as itself and is self-evident; it cannot masquerade as a precise
 *     figure. Rejecting a cost summary over an odd day label would be exactly
 *     the blackout-for-a-typo trade rule 1 exists to refuse;
 *
 *     AMENDED 2026-09-23 (lane-M). The VERDICT stands - `day` is still unchecked
 *     here, and tightening it would still be the blackout-for-a-typo trade - but
 *     the reason given for it was too broad. "A wrong string prints as itself
 *     and is self-evident; it cannot masquerade as a precise figure" is true of
 *     an id or a model name, and was false of `day`: nothing printed it, the
 *     cost windows ROUTED on it. A row carrying `''` matched no window and fell
 *     out of all four buckets, so its tokens and dollars left the page while the
 *     four totals still read as a partition of the whole; and `'2026-8-5'` sorts
 *     lexicographically above `'2026-08-15'`, so a ten-day-old row was announced
 *     as future-dated evidence that the corpus and the browser disagree about
 *     the clock. That is a string masquerading as a precise figure, by way of
 *     the arithmetic it silently selected. The defence belongs where it now
 *     lives - `isReadableDay` in `views/cost-windows.ts`, which round-trips the
 *     day through `Date.parse` and routes anything that does not survive into an
 *     explicit `unreadableDay` bucket the view discloses. The rule to carry
 *     forward: a string is safe to leave unchecked when it is only ever
 *     RENDERED, and is not when something COMPARES or BUCKETS on it.
 *
 *   - enum membership (`status`, `source`, `outcomeCause`, and since ST-1
 *     `statusSource` and `endedAs`, see `provenance.ts`) - the views already
 *     funnel an unrecognised value into an explicit "unknown" bucket, which is
 *     rule 2 again;
 *
 *     AMENDED 2026-09-08 (DG-4). Two things wrong with the sentence above, and
 *     the second one mattered. First the wording: there is no "unknown bucket".
 *     `status.ts` keeps three separate words on purpose - `unknown` (▲, amber)
 *     is a REAL status the missing-Stop watchdog assigns, `unrecorded` (·) means
 *     the server recorded none, and `unrecognised` (?) means this build cannot
 *     read what arrived. An unrecognised value lands in the third. Naming it
 *     "unknown" here reintroduces, in the justification for skipping the check,
 *     exactly the conflation that file exists to prevent.
 *
 *     Second, and this is the part that was not merely imprecise: rule 2 defers
 *     to a renderer that is ALREADY honest, and for a NON-STRING `status` that
 *     renderer was not. Until SV-3 (2026-09-07) `statusMeta` interpolated
 *     whatever it received, so a server that dropped the `status` field reached
 *     the screen as `unrecognised (undefined)` - a sentence that tells the
 *     reader their server sent the status word "undefined" when it had sent no
 *     status at all. The exemption was claimed for a year of commits against a
 *     renderer that did not hold up its end, and nothing pinned it, so nothing
 *     said so.
 *
 *     The exemption STANDS - refusing a whole session list because one row lost
 *     its status word is the blackout-for-a-cell trade rule 2 exists to refuse,
 *     and a non-string now renders as `unrecognised (no status word sent)`,
 *     which names the payload defect precisely. What changes is that it is now
 *     pinned like the other three, from both ends: `dto-guards.test.ts`
 *     ("accepts a `status` that is not a string at all (rule 2)") holds the
 *     guard open, and `status.test.ts` (SV-3) holds the renderer honest. Tighten
 *     either and the other fails.
 *
 *     AMENDED 2026-09-23 (lane-EP). DG-4 audited the exemption one field at a
 *     time and stopped at two of the three. `status` had `statusMeta` and
 *     `outcomeCause` had `outcomeCauseText`; both answer `unrecognised (...)`
 *     for a word they do not know AND for a value that is not a word. `source`
 *     had no such renderer at all. Four sites asked `source === 'tool_use'` and
 *     sent everything else down the `inferred` arm, so the exemption above was
 *     claimed - in the amendment written to check exactly this - against a
 *     funnel that did not exist for the field in the middle of its own list.
 *
 *     The failure is worse than the one DG-4 found, because `inferred` is not a
 *     vaguer word for the same thing: it is a positive claim that the server
 *     DERIVED the parent-child link, made on the sole evidence that the word
 *     was not `tool_use`. A source this build has not learned could equally be
 *     a new OBSERVATION, in which case the page understated the graph. Both
 *     legends made it concrete by enumerating the four inferred sources beside
 *     a dashed stroke that, by construction, was also being drawn for words not
 *     on that list. The exemption STANDS for the same reason as above, and
 *     `views/provenance.ts` is now the funnel it was always said to have:
 *     `provenance.test.ts` holds the renderer honest from one end and the
 *     guard test holds the check open from the other.
 *
 *   - fields no view reads (`limit`, `offset` on the session list). Checking one
 *     can only ever cost a blackout, since nothing downstream could have
 *     misreported it;
 *   - the schemas' `Integer` / `minimum: 0` refinements. A negative or fractional
 *     count is a SERVER bug and displays as the number it actually is - the
 *     reader can see it and disbelieve it. That is a different class from `null`,
 *     which displays as a number the server never sent. Only the second is this
 *     module's problem.
 *
 * Consequently these predicates certify the load-bearing subset of each DTO, not
 * the whole contract, and `api.ts` says so where it casts.
 *
 * AMENDED 2026-09-09 (L1). `GET /api/cost/summary` gained two required fields,
 * `sessionCount` and `hasMore`, and both are now checked. Neither is a new
 * category: they are the two failure modes this header already names, arriving
 * on one payload.
 *
 * `sessionCount` is the POPULATION the `topSessions` slice was cut from, and
 * the scope sentence over that table prints it RAW as a denominator - "5 of 51
 * sessions". No formatter stands between it and the screen, so an absent
 * counter renders literally, exactly as the header's raw-print bullet says
 * template interpolation renders `undefined`, and the table then claims to be
 * five sessions out of nothing. `hasMore` is a DISCLOSURE GATE, spelled the way
 * every honesty notice in this app is spelled, so an absent flag is false and
 * silently withdraws the sentence that says the table is only a slice - the
 * falsiness failure the header already names for `unpricedTokens` and
 * `counts.truncated`. Rule 2 claims no exemption for either: there is no
 * renderer that answers a missing one with "unreadable" in that one cell, so
 * the whole body is refused and a stale server is named as stale.
 *
 * The two are checked with DIFFERENT strictness, and the difference is rule 1.
 * `sessionCount` goes through `hasNumbers` - `typeof x === 'number'`, nothing
 * more. A `Number.isInteger` test here would contradict the rule this header
 * spends its longest section justifying, and the unchecked list already says
 * why: a fractional count is a SERVER bug that displays as the number it
 * actually is and can be disbelieved, which is a different class from `null`,
 * which displays as a number the server never sent. `hasMore` is checked as a
 * boolean on the precedent of `counts.truncated` in `isGlobalDag` - "the one
 * boolean worth refusing a payload over ... an absent flag is not a blank - it
 * is an assertion of completeness" - the same flag over a table rather than a
 * graph.
 */

// --- primitives --------------------------------------------------------------

/** A non-null, non-array object: the only shape whose properties are safe to read. */
function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/**
 * Every key holds a value the server sent as a number (rule 1 above: shape, not
 * sanity). `typeof` rather than `Number.isFinite`, and never the global
 * `isFinite`, which coerces and so would accept the string `'1.5'` and even `''`.
 *
 * A loop rather than a chain of `&&`s so that adding a key costs no new branch:
 * an exhaustive predicate whose every branch cannot be reached from a test is
 * one this repo's 100% gate would reject anyway.
 */
function hasNumbers(record: Record<string, unknown>, keys: readonly string[]): boolean {
  for (const key of keys) {
    if (typeof record[key] !== 'number') return false;
  }
  return true;
}

/** The nested record at `key`, or `null` when it is absent or not a record. */
function recordAt(record: Record<string, unknown>, key: string): Record<string, unknown> | null {
  const value = record[key];
  return isRecord(value) ? value : null;
}

/** An array whose every element is a record satisfying `check`. */
function isArrayOfRecords(
  value: unknown,
  check: (row: Record<string, unknown>) => boolean,
): boolean {
  if (!Array.isArray(value)) return false;
  // Widen away the `any[]` that `Array.isArray` narrows to - the elements are
  // untrusted input and must stay `unknown` until `isRecord` says otherwise.
  const rows: readonly unknown[] = value;
  return rows.every((row) => isRecord(row) && check(row));
}

// --- the repeated numeric vocabularies --------------------------------------
// Three shapes carry the same rollup triple under two different spellings, so
// the key lists are shared rather than restated per DTO.

/** `AgentNodeDto` and the session tree's `unattributed` rollup. */
const AGENT_NUMBERS = ['totalTokens', 'costUsd', 'unpricedTokens'] as const;

/** `CostTotalsDto` / `ModelCostDto` / `DailyCostDto` / `SessionCostDto`. */
const COST_ROW_NUMBERS = ['tokens', 'costUsd', 'unpricedTokens'] as const;

/** The delegation counterfactual, per session and per agent alike. */
const SAVINGS_NUMBERS = ['actualUsd', 'hypotheticalUsd', 'savingsUsd'] as const;

function hasAgentNumbers(row: Record<string, unknown>): boolean {
  return hasNumbers(row, AGENT_NUMBERS);
}

function hasCostRowNumbers(row: Record<string, unknown>): boolean {
  return hasNumbers(row, COST_ROW_NUMBERS);
}

function hasSavingsNumbers(row: Record<string, unknown>): boolean {
  return hasNumbers(row, SAVINGS_NUMBERS);
}

// --- per-session honesty (owner decisions 1 and 2) ---------------------------

/** The one partial reason the contract knows; any other is a newer server. */
const PARTIAL_REASONS: readonly unknown[] = ['main-transcript-oversize'];

const CREDENTIAL_KINDS: readonly unknown[] = ['subscription_login', 'api_key', 'not_recorded'];

/** How a session was paid for: it decides what its dollars are called. */
function hasCredentialKind(row: Record<string, unknown>): boolean {
  return CREDENTIAL_KINDS.includes(row['credentialKind']);
}

/**
 * `partial` + `usageRecordsDropped`, on every row that shows a session total.
 * Both GATE a disclosure - the "totals are a lower bound" badge and the
 * "N usage records ... were excluded" note - so an absent one is not a blank:
 * it is an assertion that the session is whole and nothing was dropped, the
 * same claim an absent `hasMore` makes about a table. `partial: null` is the
 * honest "whole" and is accepted; `partial` present but malformed is refused,
 * because a reason the view cannot name is a disclosure it cannot make.
 * `skippedBytes` is nullable in the contract (the size may be unknown), so
 * only its type is held.
 */
function hasHonesty(row: Record<string, unknown>): boolean {
  return isPartialOrNull(row['partial']) && typeof row['usageRecordsDropped'] === 'number';
}

/** `partial` as {@link hasHonesty} holds it: null, or a reason the view can name. */
function isPartialOrNull(partial: unknown): boolean {
  return (
    partial === null ||
    (isRecord(partial) &&
      PARTIAL_REASONS.includes(partial['reason']) &&
      (partial['skippedBytes'] === null || typeof partial['skippedBytes'] === 'number'))
  );
}

// --- per-endpoint predicates -------------------------------------------------

/**
 * `limit` and `offset` are in the contract but no view reads them, so they are
 * not checked - see rule 2's last bullet.
 */
const SESSION_LIST_NUMBERS = ['total'] as const;
const SESSION_SUMMARY_NUMBERS = [
  'agentCount',
  'totalTokens',
  'totalCostUsd',
  'unpricedTokens',
] as const;
function isSessionSummary(row: Record<string, unknown>): boolean {
  // The `statusCounts` OBJECT is required - `bucketCount` reads a property off
  // it and would throw - but its five buckets are NOT checked: a bucket the
  // server omitted already renders as NO_FIGURE_META, which says more than a
  // blacked-out board would (rule 2).
  return (
    recordAt(row, 'statusCounts') !== null &&
    hasNumbers(row, SESSION_SUMMARY_NUMBERS) &&
    hasHonesty(row) &&
    hasCredentialKind(row)
  );
}

/**
 * One working agent's unanswered call; `openCount` gates the "and N more"
 * clause. ST-3: a missing `waitingOnUser` would read as "nobody waits for you",
 * so it is required too.
 */
function isOpenToolCall(row: Record<string, unknown>): boolean {
  return hasNumbers(row, ['openCount']) && typeof row['waitingOnUser'] === 'boolean';
}

/** LAT-10: one live session's cache; the card counts each part down to its own instant. */
function isPromptCache(row: Record<string, unknown>): boolean {
  return isArrayOfRecords(row['parts'], (part) => hasNumbers(part, ['lifetimeSeconds']));
}

/** `GET /api/sessions` - drives the live board and the session list. */
export function isSessionList(body: Record<string, unknown>): boolean {
  return (
    hasNumbers(body, SESSION_LIST_NUMBERS) &&
    isArrayOfRecords(body['sessions'], isSessionSummary) &&
    isArrayOfRecords(body['openCalls'], isOpenToolCall) &&
    isArrayOfRecords(body['promptCaches'], isPromptCache)
  );
}

const SESSION_DETAIL_NUMBERS = ['totalTokens', 'totalCostUsd', 'unpricedTokens'] as const;

/**
 * `GET /api/sessions/:id` - the per-model breakdown of one session (SES-2). The
 * rest of the summary it carries (`agentCount`, `statusCounts`, `edgeCount`) is
 * read by no view from here, so it is not checked (rule 2).
 */
export function isSessionDetail(body: Record<string, unknown>): boolean {
  return (
    hasNumbers(body, SESSION_DETAIL_NUMBERS) &&
    hasHonesty(body) &&
    hasCredentialKind(body) &&
    isArrayOfRecords(body['models'], hasCostRowNumbers)
  );
}

const HOOK_EVENT_NULLABLE_STRINGS = ['agentId', 'eventType', 'occurredAt'] as const;

/**
 * A row's three nullable strings are checked, unlike most strings: the panel
 * reads an explicit null as "none recorded", so an absent one is not that.
 */
function isHookEvent(row: Record<string, unknown>): boolean {
  return (
    typeof row['id'] === 'number' &&
    HOOK_EVENT_NULLABLE_STRINGS.every((key) => row[key] === null || typeof row[key] === 'string')
  );
}

/**
 * `GET /api/sessions/:id/events` - one page of stored hook events (SES-3).
 * `total` and `offset` drive the paging and the "N of M" line. `limit`,
 * `rawEventId` and `occurredAtSource` are read by no view (rule 2).
 */
export function isSessionEvents(body: Record<string, unknown>): boolean {
  return hasNumbers(body, ['total', 'offset']) && isArrayOfRecords(body['events'], isHookEvent);
}

const SESSION_TREE_NUMBERS = ['agentCount', 'edgeCount'] as const;

/** `spawn` is read into on every node, so a tree served without it is refused. */
function isTreeAgent(row: Record<string, unknown>): boolean {
  const { spawn } = row;
  return hasAgentNumbers(row) && (spawn === null || isRecord(spawn));
}

/** `GET /api/sessions/:id/tree` - the persisted subagent tree for one session. */
export function isSessionTree(body: Record<string, unknown>): boolean {
  const unattributed = recordAt(body, 'unattributed');
  return (
    unattributed !== null &&
    hasAgentNumbers(unattributed) &&
    hasNumbers(body, SESSION_TREE_NUMBERS) &&
    hasHonesty(body) &&
    hasCredentialKind(body) &&
    isArrayOfRecords(body['agents'], isTreeAgent) &&
    isArrayOfRecords(body['openCalls'], isOpenToolCall) &&
    // Edges carry no figure - only ids, which are checked nowhere by design -
    // but the array itself is mapped and counted, so it must exist.
    Array.isArray(body['edges'])
  );
}

const DAG_COUNT_NUMBERS = [
  'totalSessions',
  'totalAgents',
  'totalEdges',
  'returnedAgents',
  'returnedEdges',
] as const;

/**
 * DAG-2: a server older than the filters sends no `scope`, and the view then
 * says nothing about one. A scope that is there is counted with.
 */
function hasDagScope(body: Record<string, unknown>, counts: Record<string, unknown>): boolean {
  if (body['scope'] === undefined) return true;
  const scope = recordAt(body, 'scope');
  return (
    scope !== null &&
    hasNumbers(scope, ['recordedAgents']) &&
    hasNumbers(counts, ['edgesAcrossScope'])
  );
}

/** `GET /api/dag/global` - the cross-session DAG. */
export function isGlobalDag(body: Record<string, unknown>): boolean {
  const counts = recordAt(body, 'counts');
  return (
    counts !== null &&
    hasNumbers(counts, DAG_COUNT_NUMBERS) &&
    // The one boolean worth refusing a payload over: DagView
    // renders its "this graph was cut short" notice behind `counts.truncated`,
    // so an absent flag is not a blank - it is an assertion of completeness.
    typeof counts['truncated'] === 'boolean' &&
    isArrayOfRecords(body['nodes'], hasAgentNumbers) &&
    hasDagScope(body, counts) &&
    // A server older than the field sends none, and the DAG then labels by id.
    (body['sessions'] === undefined || isArrayOfRecords(body['sessions'], hasCredentialKind)) &&
    Array.isArray(body['edges'])
  );
}

const COVERAGE_NUMBERS = ['sessionsExcluded', 'sessionsQuarantined', 'sessionsStale'] as const;

/**
 * `coverage` is `Type.Optional` in the schema and its absence is meaningful -
 * "the server has no ingest seam wired", which is a different fact from zero and
 * must not be refused as malformed. Present, though, it prints three counts, so it
 * is held to the same standard as any other figure.
 */
function hasOptionalCoverage(body: Record<string, unknown>): boolean {
  const coverage = body['coverage'];
  return coverage === undefined || (isRecord(coverage) && hasNumbers(coverage, COVERAGE_NUMBERS));
}

/**
 * The corpus-scope counter beside the top-sessions table: how many sessions the
 * corpus holds, not how many rows the slice carries. `hasMore` travels with it
 * but is a boolean, so it is checked in place rather than listed here.
 * `partialSessions` / `usageRecordsDropped` (owner decisions 1 and 2) are the
 * corpus-wide honesty aggregates: each gates the "includes N partial sessions
 * (lower bound)" / "N usage records ... excluded" note, so absence is refused.
 * `sessionsWithMalformedLines` / `malformedLinesSkipped` (OPS-14) gate the
 * "N transcript lines could not be read" note the same way.
 */
const COST_SUMMARY_NUMBERS = [
  'sessionCount',
  'partialSessions',
  'usageRecordsDropped',
  'sessionsWithMalformedLines',
  'malformedLinesSkipped',
] as const;

const CREDENTIAL_FIELDS = ['subscriptionLogin', 'apiKey', 'notRecorded'] as const;

/**
 * A top-sessions row prints a session total, so it carries the honesty pair,
 * and the kind that decides what its dollars are called (2026-12-29).
 */
function isTopSession(row: Record<string, unknown>): boolean {
  return hasCostRowNumbers(row) && hasHonesty(row) && hasCredentialKind(row);
}

/**
 * The tokens of a row by how their sessions were paid (2026-12-29). They decide
 * whether an amount is called a bill, so a row without them is refused: every
 * default would be a claim about money nobody made.
 */
function hasCredentialTokens(row: Record<string, unknown>): boolean {
  const tokens = recordAt(row, 'credentialTokens');
  return tokens !== null && hasNumbers(tokens, CREDENTIAL_FIELDS);
}

/** `perCredential` - the totals once more, one part per credential kind. */
function hasCredentialTotals(body: Record<string, unknown>): boolean {
  const parts = recordAt(body, 'perCredential');
  return (
    parts !== null &&
    CREDENTIAL_FIELDS.every((field) => {
      const part = recordAt(parts, field);
      return part !== null && hasCostRowNumbers(part);
    })
  );
}

const TOKEN_SPLIT_NUMBERS = [
  'input',
  'output',
  'cacheRead',
  'cacheWrite5m',
  'cacheWrite1h',
] as const;

/**
 * A per-model, per-day or per-project row: its three figures, the split of its
 * tokens and the cache-hit ratio. A null ratio is an answer ("not available");
 * an absent one is a server older than the columns, and is refused.
 */
function isSplitCostRow(row: Record<string, unknown>): boolean {
  const split = recordAt(row, 'tokenSplit');
  return (
    hasCostRowNumbers(row) &&
    split !== null &&
    hasNumbers(split, TOKEN_SPLIT_NUMBERS) &&
    isNumberOrNull(row['cacheHitRatio']) &&
    hasCredentialTokens(row)
  );
}

/** A `perProject` row prints a session count beside the figures of a split row. */
function isProjectCost(row: Record<string, unknown>): boolean {
  return isSplitCostRow(row) && hasNumbers(row, ['sessions']);
}

/**
 * A `branches.top` row. Its two names are printed through `projectLabel` and
 * `branchLabel`, which take a string or null and nothing else - so, unlike a
 * per-project row, the names are checked here and not only the figures.
 */
function isBranchCost(row: Record<string, unknown>): boolean {
  return (
    hasCostRowNumbers(row) &&
    hasNumbers(row, ['sessions']) &&
    hasCredentialTokens(row) &&
    ['projectSlug', 'gitBranch'].every((key) => row[key] === null || typeof row[key] === 'string')
  );
}

/**
 * `branches` (2026-12-19) - the scope by git branch, or `null` when the server
 * withheld it. Both are answers; an ABSENT key is not. It is how a server older
 * than the field looks, and rendering that as "withheld" would report a broken
 * database to a reader whose database is fine. `count` is printed raw as a
 * denominator and `hasMore` gates the slice sentence, the same pair - for the
 * same reasons - as `sessionCount` and `hasMore` on the summary itself.
 */
function hasBranchBreakdown(body: Record<string, unknown>): boolean {
  if (body['branches'] === null) return true;
  const branches = recordAt(body, 'branches');
  if (branches === null) return false;
  const withoutBranch = recordAt(branches, 'withoutBranch');
  return (
    isArrayOfRecords(branches['top'], isBranchCost) &&
    hasNumbers(branches, ['count']) &&
    typeof branches['hasMore'] === 'boolean' &&
    withoutBranch !== null &&
    hasCostRowNumbers(withoutBranch)
  );
}

/**
 * `scope` - what the summary was computed in. It captions every total on the
 * page ("all time", or the window and project it names), so an absent one is
 * not a blank: it would be read as "all time" over figures that may be a
 * week's. Each bound and the project must be a string or null - the caption
 * is built from them - and `undatedExcluded` carries the three figures the
 * "outside this window" sentence prints. The delegation-savings estimate
 * echoes the same shape since 2026-12-24 and is held to the same check.
 */
function hasCostScope(body: Record<string, unknown>): boolean {
  const scope = recordAt(body, 'scope');
  if (scope === null) return false;
  const undated = recordAt(scope, 'undatedExcluded');
  return (
    ['from', 'to', 'project'].every(
      (key) => scope[key] === null || typeof scope[key] === 'string',
    ) &&
    undated !== null &&
    hasCostRowNumbers(undated)
  );
}

/**
 * `GET /api/cost/summary` - the KPI row, the day windows and the cost flow.
 *
 * AMENDED 2026-09-09 (L1). And the scope sentence over the top-sessions table,
 * which is what the two checks below defend. `sessionCount` is interpolated
 * raw as the denominator of "n of N sessions", and `hasMore` gates the notice
 * that the table is a slice, so a server that predates the pair is refused
 * whole rather than rendered as "5 of undefined sessions" with the truncation
 * notice silently withdrawn.
 */
export function isCostSummary(body: Record<string, unknown>): boolean {
  const totals = recordAt(body, 'totals');
  return (
    totals !== null &&
    hasCostRowNumbers(totals) &&
    hasCredentialTotals(body) &&
    isArrayOfRecords(body['perModel'], isSplitCostRow) &&
    isArrayOfRecords(body['perDay'], isSplitCostRow) &&
    // 2026-12-19: the scope the figures were computed in, and the per-project
    // rows the scope form lists - a server older than the pair is refused
    // whole rather than captioned "all time" by default.
    hasCostScope(body) &&
    isArrayOfRecords(body['perProject'], isProjectCost) &&
    hasBranchBreakdown(body) &&
    isArrayOfRecords(body['topSessions'], isTopSession) &&
    // The population the slice above was cut from, printed raw as a
    // denominator: an absent counter reaches the reader as itself.
    hasNumbers(body, COST_SUMMARY_NUMBERS) &&
    // The second boolean worth refusing a payload over, on the precedent of
    // `counts.truncated` in `isGlobalDag`: an absent flag is not a blank - it
    // is an assertion of completeness, here about a table rather than a graph.
    typeof body['hasMore'] === 'boolean' &&
    hasOptionalCoverage(body)
  );
}

const AGGREGATE_NUMBERS = [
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
] as const;

/**
 * `GET /api/cost/delegation-savings`. The scope counters are checked with the
 * same force as the dollar figures on purpose: the schema calls them mandatory
 * because an aggregate quietly computed over a subset is a lie, and every one of
 * them is either summed into a printed denominator or used as a `> 0` gate on a
 * disclosure. So is the echoed `scope` (2026-12-24): the section's caption is
 * written from it, and an absent one would caption a week's estimate "all time".
 */
export function isAggregateSavings(body: Record<string, unknown>): boolean {
  return (
    hasNumbers(body, AGGREGATE_NUMBERS) &&
    Array.isArray(body['skippedSessions']) &&
    Array.isArray(body['hypotheticalModels']) &&
    hasCostScope(body)
  );
}

const LEAKAGE_FIGURES = ['agents', 'tokens', 'costUsd', 'unpricedTokens'] as const;

function hasLeakageFigures(row: Record<string, unknown>): boolean {
  return hasNumbers(row, LEAKAGE_FIGURES);
}

/**
 * The delegation leakage (CST-5). `subagentTokens` is the denominator of every
 * printed share, the unresolved counts gate a disclosure, and the caption is
 * written from the echoed scope: an absent one would caption a week "all time".
 */
export function isDelegationLeakage(body: Record<string, unknown>): boolean {
  return (
    hasLeakageFigures(body) &&
    hasNumbers(body, [
      'subagentTokens',
      'unresolvedTokens',
      'unresolvedAgents',
      'agentTypeCount',
    ]) &&
    isArrayOfRecords(
      body['byModel'],
      (row) => typeof row['model'] === 'string' && hasLeakageFigures(row),
    ) &&
    isArrayOfRecords(
      body['byAgentType'],
      (row) =>
        (row['agentType'] === null || typeof row['agentType'] === 'string') &&
        hasLeakageFigures(row),
    ) &&
    hasCostScope(body)
  );
}

const DIMENSION_NUMBERS = [
  'tokens',
  'costUsd',
  'unpricedTokens',
  'messages',
  'sessions',
  'agents',
] as const;

function hasDimensionFigures(row: Record<string, unknown>): boolean {
  return (
    hasNumbers(row, DIMENSION_NUMBERS) &&
    hasCredentialTokens(row) &&
    (row['lastAt'] === null || typeof row['lastAt'] === 'string') &&
    isArrayOfRecords(
      row['models'],
      (model) => typeof model['model'] === 'string' && hasNumbers(model, ['tokens']),
    )
  );
}

/**
 * The usage by one label (DIM-5). `total` and `notRecorded` are printed beside
 * the rows and are what makes them add up, and the caption is written from the
 * echoed scope: an absent one would hide which days were read.
 */
export function isUsageByDimension(body: Record<string, unknown>): boolean {
  return (
    typeof body['dimension'] === 'string' &&
    [recordAt(body, 'total'), recordAt(body, 'notRecorded')].every(
      (row) => row !== null && hasDimensionFigures(row),
    ) &&
    isArrayOfRecords(
      body['values'],
      (row) => typeof row['value'] === 'string' && hasDimensionFigures(row),
    ) &&
    hasNumbers(body, ['valueCount']) &&
    hasCostScope(body)
  );
}

/**
 * The top-agents ranking (UX-7). Both counts are printed as denominators, every
 * row's figures reach a formatter, and the caption is written from the echoed
 * scope: an absent one would caption a week's ranking "all time".
 */
export function isTopAgents(body: Record<string, unknown>): boolean {
  return (
    hasNumbers(body, ['rankedCount', 'zeroUsageCount']) &&
    isArrayOfRecords(body['entries'], (row) => hasAgentNumbers(row) && hasCredentialKind(row)) &&
    hasCostScope(body)
  );
}

const RECONCILIATION_NUMBERS = [
  'sessionsWithCostState',
  'sessionsReconciled',
  'reportedUsd',
  'malformedRecords',
] as const;
const RECONCILIATION_SKIPS = ['noValidRecord', 'noSpan', 'unreadable'] as const;
const RECONCILIATION_VERDICTS = ['drift', 'unpriced', 'unverifiable', 'inBand'] as const;

function isNumberOrNull(value: unknown): boolean {
  return value === null || typeof value === 'number';
}

/**
 * The pricing drift report (CST-2). Every count decides a sentence, and every
 * dollar reaches a formatter. A band edge may be null (nothing to compare with),
 * but an absent one is refused: it would print as "no band", which is an answer.
 * The ids are read through (`shortId`, `nameOrBlank`), so they must be strings;
 * the verdict and reason words are left alone (rule 2), the panel quotes them.
 */
export function isCostReconciliation(body: Record<string, unknown>): boolean {
  const skipped = recordAt(body, 'skipped');
  const verdicts = recordAt(body, 'verdicts');
  return (
    hasNumbers(body, RECONCILIATION_NUMBERS) &&
    skipped !== null &&
    hasNumbers(skipped, RECONCILIATION_SKIPS) &&
    verdicts !== null &&
    hasNumbers(verdicts, RECONCILIATION_VERDICTS) &&
    isArrayOfRecords(
      body['sessions'],
      (session) =>
        typeof session['sessionId'] === 'string' &&
        hasNumbers(session, ['reportedUsd', 'ledgerUsd']) &&
        isArrayOfRecords(
          session['models'],
          (model) =>
            typeof model['model'] === 'string' &&
            hasNumbers(model, ['reportedUsd']) &&
            isNumberOrNull(model['computedLowUsd']) &&
            isNumberOrNull(model['computedHighUsd']),
        ),
    )
  );
}

const COMPACTION_NUMBERS = ['naiveUsd', 'repricedUsd', 'deltaUsd', 'compactionCount'] as const;
const SEGMENT_NUMBERS = ['usd', 'index'] as const;

/**
 * Only the `tokens` OBJECT and `usd` are checked. `segmentTokens(segment.tokens)`
 * reads five properties off `tokens`, so its absence throws - but the buckets
 * inside it, and `messageCount` beside it, are two of the exemptions rule 2 names:
 * a missing bucket makes the row's sum non-finite and `formatTokens` prints
 * "tokens unreadable", and `messageCountLabel` prints "messages unreadable".
 * Refusing the payload would trade those two precise cells for an empty panel.
 *
 * AMENDED 2026-09-23 (K1, K2). The sentence above is still the rule; the row it
 * was applied to had three more fields that the rule sends the other way, and
 * none of them was audited against it. Each is a category this header already
 * names, so nothing new is being decided here - only applied.
 *
 * K1 - `index` is a RAW PRINT, now in `SEGMENT_NUMBERS`. `SessionCostAnalysis`
 * renders the leading `#` column as `{segment.index + 1}` and keys the row as
 * `${agentId ?? 'main'}-${String(index)}`. No formatter stands between either
 * and the screen, which is the header's raw-print bullet verbatim: an absent
 * counter numbers every segment `NaN` down a column of otherwise real figures,
 * and every row keys to the same `main-undefined`, which React reconciles as
 * one row - so the table also silently loses segments it was handed. Rule 2
 * claims no exemption because there is no renderer that says "unreadable" in
 * that one cell; `index` reaches the DOM through arithmetic and `String`.
 *
 * K2 - `agentId` and `boundary` are read THROUGH, so their absence is the
 * TypeError of category 1, exactly as `tokens`' absence is. Both are nullABLE
 * and both nulls are handled and meaningful - a null `agentId` prints "main"
 * and a null `boundary` prints "session start" - which is why the test is "null
 * or the right kind of thing" rather than a bare presence check. Undefined is a
 * different fact and is handled nowhere: `shortId(segment.agentId)` reads
 * `.length` off it and `segment.boundary.trigger` reads `.trigger` off it, and
 * the route error boundary then replaces the panel with a notice that cannot
 * say what went wrong. `agentId` is additionally required to be a STRING, which
 * is not a retreat from rule 1's string exemption: that exemption covers a
 * WRONG string, which prints as itself, and `shortId(42)` prints as itself too -
 * but `shortId({})` returns the object unchanged and React refuses an object as
 * a child, which takes the panel down as surely as the undefined does.
 */
function isCompactionSegment(row: Record<string, unknown>): boolean {
  const agentId = row['agentId'];
  const boundary = row['boundary'];
  return (
    recordAt(row, 'tokens') !== null &&
    hasNumbers(row, SEGMENT_NUMBERS) &&
    (agentId === null || typeof agentId === 'string') &&
    (boundary === null || isRecord(boundary))
  );
}

/**
 * K2 (2026-09-23). One `perAgent` row of the delegation estimate: the three
 * dollar figures, plus the `agentId` the row is read through.
 *
 * `hasSavingsNumbers` alone cannot stand here, because it is shared with the
 * delegation ROLLUP, which carries the same three figures and no agent id -
 * and a predicate that certifies the rollup cannot also certify what the rows
 * have that the rollup does not. The row is rendered as
 * `<code>{shortId(agent.agentId)}</code>` under `key={agent.agentId}`, so an
 * absent id throws inside `shortId` and takes the whole delegation table with
 * it. The schema types it a plain `Type.String()`, not a nullable one: unlike
 * a compaction segment, a per-agent savings row with no agent is not a fact
 * this panel has any way to render.
 */
function isAgentSavingsRow(row: Record<string, unknown>): boolean {
  return hasSavingsNumbers(row) && typeof row['agentId'] === 'string';
}

/** `GET /api/sessions/:id/cost-analysis` - compaction repricing + delegation savings. */
export function isCostAnalysis(body: Record<string, unknown>): boolean {
  const compaction = recordAt(body, 'compaction');
  const delegationSavings = recordAt(body, 'delegationSavings');
  return (
    compaction !== null &&
    delegationSavings !== null &&
    hasNumbers(compaction, COMPACTION_NUMBERS) &&
    isArrayOfRecords(compaction['segments'], isCompactionSegment) &&
    hasSavingsNumbers(delegationSavings) &&
    isArrayOfRecords(delegationSavings['perAgent'], isAgentSavingsRow) &&
    // Counted (`.length`) to report how many subagents were left out; an absent
    // array crashes the panel, and an absent COUNT would erase the exclusion.
    Array.isArray(delegationSavings['skippedAgentIds']) &&
    // The analysis prints session figures, so it carries the honesty pair and
    // the kind that labels its dollars.
    hasHonesty(body) &&
    hasCredentialKind(body)
  );
}

const CHANGE_TOTALS_NUMBERS = [
  'sessionsNew',
  'sessionsUpdated',
  'sessionsUnknownStart',
  'agentsAppeared',
  'tokensAdded',
  'costAddedUsd',
  'unpricedTokensAdded',
  'tokensAddedOutsideChangedSessions',
] as const;

const CHANGES_COVERAGE_NUMBERS = ['undatedSessions', 'undatedAgents', 'undatedUsageRows'] as const;

const CHANGED_SESSION_NUMBERS = [
  'agentsAppeared',
  'tokensAdded',
  'costAddedUsd',
  'unpricedTokensAdded',
] as const;

/** `total` is the window's session count, printed raw as the denominator of the page. */
const CHANGES_NUMBERS = ['total'] as const;

/**
 * D11(a) (2026-09-30). `GET /api/changes` - the "changed since" list on the
 * Sessions view. The same two categories as every predicate above, and nothing
 * new decided:
 *
 * - every figure the panel prints (`totals`, `coverage`, each row's four
 *   numbers, `total`) is either printed raw or gates a disclosure - the
 *   `tokensAddedOutsideChangedSessions > 0` residue notice, the coverage notice,
 *   the "showing n of total" slice notice - so each is checked;
 * - `since` and `until` are strings, but they are not merely rendered: they ARE
 *   the answer's scope. An absent `until` would print the window as
 *   `(since, ]`, which reads as open-ended - a claim of completeness to the
 *   present that the server never made. They are refused when absent for the
 *   same reason `counts.truncated` is: the missing value asserts more than the
 *   server did. Their SPELLING is not checked (rule 1's string exemption);
 * - `change` is an enum and, per DG-4, is left to the renderer's funnel
 *   (`changeKindText` in `views/ChangesPanel.tsx`), which names an unrecognised
 *   or absent word instead of folding it into `updated`.
 */
export function isChanges(body: Record<string, unknown>): boolean {
  const totals = recordAt(body, 'totals');
  const coverage = recordAt(body, 'coverage');
  return (
    typeof body['since'] === 'string' &&
    typeof body['until'] === 'string' &&
    totals !== null &&
    hasNumbers(totals, CHANGE_TOTALS_NUMBERS) &&
    hasCredentialTokens(totals) &&
    coverage !== null &&
    hasNumbers(coverage, CHANGES_COVERAGE_NUMBERS) &&
    hasNumbers(body, CHANGES_NUMBERS) &&
    isArrayOfRecords(
      body['sessions'],
      (row) => hasNumbers(row, CHANGED_SESSION_NUMBERS) && hasCredentialKind(row),
    )
  );
}

/** The five class counts, on the report and on every hour of its series. */
const API_ERROR_CLASS_NUMBERS = [
  'http429',
  'http529',
  'httpOther',
  'connection',
  'unclassified',
] as const;

const API_ERROR_HOUR_NUMBERS = ['attempts', ...API_ERROR_CLASS_NUMBERS] as const;

const API_ERROR_TOTALS_NUMBERS = ['attempts', 'sessions'] as const;

const API_ERROR_KIND_NUMBERS = ['attempts', 'networkDown'] as const;

/** Each is printed raw beside a failed attempt, and each may honestly be null. */
const API_ERROR_EVENT_NULLABLE_NUMBERS = [
  'status',
  'retryAttempt',
  'maxRetries',
  'retryInMs',
] as const;

/** Every key holds a number or an explicit null - never an absent value. */
function hasNullableNumbers(record: Record<string, unknown>, keys: readonly string[]): boolean {
  for (const key of keys) {
    if (record[key] !== null && typeof record[key] !== 'number') return false;
  }
  return true;
}

/**
 * 2026-12-22. `GET /api/errors` - the "API errors" section on the Live page.
 * Nothing new is decided; the same two categories as every predicate above:
 *
 * - every count the section prints or gates on is checked: the totals, the
 *   class split (summed and compared with the total), each kind's two counts,
 *   `kindCount` (the "N of M kinds" slice notice), each hour's six counts (the
 *   bars and their text alternative), `perHourTruncated` (the cut-series
 *   notice) and `coverage` when present;
 * - each recent row's status and retry counters are printed raw, so each must
 *   be a number or an explicit null. Strings (ids, words, instants) are left
 *   to the renderer under rule 1, which names a blank or unreadable one.
 * - `scope` is the window the page says it shows, so it must be there; its
 *   values are strings the page only prints.
 */
export function isApiErrorReport(body: Record<string, unknown>): boolean {
  const totals = recordAt(body, 'totals');
  const classes = recordAt(body, 'classes');
  return (
    recordAt(body, 'scope') !== null &&
    totals !== null &&
    hasNumbers(totals, API_ERROR_TOTALS_NUMBERS) &&
    classes !== null &&
    hasNumbers(classes, API_ERROR_CLASS_NUMBERS) &&
    typeof body['kindCount'] === 'number' &&
    isArrayOfRecords(body['kinds'], (row) => hasNumbers(row, API_ERROR_KIND_NUMBERS)) &&
    typeof body['perHourTruncated'] === 'boolean' &&
    isArrayOfRecords(body['perHour'], (row) => hasNumbers(row, API_ERROR_HOUR_NUMBERS)) &&
    isArrayOfRecords(body['recent'], (row) =>
      hasNullableNumbers(row, API_ERROR_EVENT_NULLABLE_NUMBERS),
    ) &&
    hasOptionalCoverage(body)
  );
}

/** The four token kinds every throughput figure is split into. */
const THROUGHPUT_TOKEN_NUMBERS = ['input', 'cacheWrite', 'output', 'cacheRead'] as const;

function hasThroughputTokens(row: Record<string, unknown> | null): boolean {
  return row !== null && hasNumbers(row, THROUGHPUT_TOKEN_NUMBERS);
}

/** A peak is null (nothing of that kind) or carries the figure it names. */
function isThroughputPeak(value: unknown, key: string): boolean {
  return value === null || (isRecord(value) && typeof value[key] === 'number');
}

/**
 * 2026-12-22. `GET /api/sessions/:id/throughput` - the session's token
 * throughput panel. The same two categories as above, nothing new decided:
 *
 * - every token figure is summed into a bar height, a legend total or a peak,
 *   and an absent one would draw as zero - so each cell's four kinds, each
 *   series' four kinds, `timed` and `untimed.tokens` are checked;
 * - `bucketSeconds`, each bucket's `agents` and the two peaks' figures are
 *   printed raw; `untimed.rows` gates the "not on the chart" notice;
 * - a peak is null when nothing of its kind was timed, which the panel says in
 *   words, so null passes and only a present peak is held to its number;
 * - the `at` instants and agent labels are strings that are only rendered
 *   (positions come from the bucket's index, never from `at`), so they are
 *   left to the renderer like every other string here. A cell's `agent` index
 *   is a number the panel looks up, and one naming no series is drawn under
 *   "other" rather than refused.
 */
export function isSessionThroughput(body: Record<string, unknown>): boolean {
  const peakMinute = recordAt(body, 'peakMinute');
  const untimed = recordAt(body, 'untimed');
  return (
    typeof body['bucketSeconds'] === 'number' &&
    isArrayOfRecords(
      body['buckets'],
      (bucket) =>
        typeof bucket['agents'] === 'number' &&
        isArrayOfRecords(
          bucket['cells'],
          (cell) => typeof cell['agent'] === 'number' && hasThroughputTokens(cell),
        ),
    ) &&
    isArrayOfRecords(body['agents'], (agent) => hasThroughputTokens(recordAt(agent, 'tokens'))) &&
    peakMinute !== null &&
    isThroughputPeak(peakMinute['freshInput'], 'tokens') &&
    isThroughputPeak(peakMinute['output'], 'tokens') &&
    isThroughputPeak(peakMinute['cacheRead'], 'tokens') &&
    isThroughputPeak(body['peakConcurrency'], 'agents') &&
    hasThroughputTokens(recordAt(body, 'timed')) &&
    untimed !== null &&
    typeof untimed['rows'] === 'number' &&
    hasThroughputTokens(recordAt(untimed, 'tokens')) &&
    hasHonesty(body)
  );
}

/** The five measures the Limits page draws per minute. */
const THROUGHPUT_MINUTE_NUMBERS = [
  'freshInput',
  'output',
  'cacheRead',
  'requests',
  'agents',
] as const;

/**
 * LIM-1. `GET /api/throughput` - the Limits page. By the same rules as the
 * session read above: every figure drawn or printed is a number, a null peak
 * passes because the page says it in words, `untimedUsage` gates a notice, and
 * the instants are only rendered.
 */
export function isThroughput(body: Record<string, unknown>): boolean {
  const peakMinute = recordAt(body, 'peakMinute');
  return (
    typeof body['bucketSeconds'] === 'number' &&
    typeof body['requests'] === 'number' &&
    typeof body['untimedUsage'] === 'boolean' &&
    hasThroughputTokens(recordAt(body, 'tokens')) &&
    isArrayOfRecords(body['buckets'], (bucket) => {
      const busiest = recordAt(bucket, 'busiest');
      return busiest !== null && hasNumbers(busiest, THROUGHPUT_MINUTE_NUMBERS);
    }) &&
    peakMinute !== null &&
    isThroughputPeak(peakMinute['freshInput'], 'tokens') &&
    isThroughputPeak(peakMinute['output'], 'tokens') &&
    isThroughputPeak(peakMinute['cacheRead'], 'tokens') &&
    isThroughputPeak(peakMinute['requests'], 'requests') &&
    isThroughputPeak(peakMinute['agents'], 'agents') &&
    hasOptionalCoverage(body)
  );
}

/** The input side of one request, printed part by part. */
const CONTEXT_TOKEN_NUMBERS = ['input', 'cacheRead', 'cacheWrite'] as const;

function isContextRequest(value: unknown): boolean {
  if (!isRecord(value) || typeof value['context'] !== 'number') return false;
  const tokens = recordAt(value, 'tokens');
  const window = recordAt(value, 'window');
  return (
    tokens !== null &&
    hasNumbers(tokens, CONTEXT_TOKEN_NUMBERS) &&
    window !== null &&
    hasNullableNumbers(window, ['tokens'])
  );
}

/**
 * LIM-2. `GET /api/context` - the Limits page's context panel. Every count is a
 * number; an unknown window is an explicit null, which the panel says in words,
 * and so is an absent largest request. `settings.autoCompact` and
 * `untimedUsage` each gate a sentence.
 */
export function isContext(body: Record<string, unknown>): boolean {
  const settings = recordAt(body, 'settings');
  return (
    hasNumbers(body, ['requestCount', 'agentCount']) &&
    (body['largest'] === null || isContextRequest(body['largest'])) &&
    isArrayOfRecords(
      body['agents'],
      (agent) =>
        typeof agent['requests'] === 'number' &&
        isContextRequest(agent['latest']) &&
        isContextRequest(agent['largest']),
    ) &&
    isArrayOfRecords(body['requests'], isContextRequest) &&
    settings !== null &&
    typeof settings['autoCompact'] === 'boolean' &&
    typeof body['untimedUsage'] === 'boolean' &&
    hasOptionalCoverage(body)
  );
}

/**
 * LIM-3. `GET /api/limits/hits` - the Limits page's log of limits reached. A
 * hit always has a reset time and the agent it refused first; what was not
 * recorded about extra usage is an explicit null.
 */
export function isLimitHits(body: Record<string, unknown>): boolean {
  const withoutReset = recordAt(body, 'withoutReset');
  return (
    hasNumbers(body, ['hitCount', 'refusalCount']) &&
    withoutReset !== null &&
    hasNumbers(withoutReset, ['refusals']) &&
    isArrayOfRecords(body['hits'], (hit) => {
      const first = recordAt(hit, 'first');
      const using = recordAt(hit, 'overage')?.['using'];
      return (
        hasNumbers(hit, ['refusals', 'sessions', 'agents']) &&
        typeof hit['resetsAt'] === 'string' &&
        first !== null &&
        typeof first['sessionId'] === 'string' &&
        (using === null || typeof using === 'boolean')
      );
    }) &&
    hasOptionalCoverage(body)
  );
}

/** A window that is not open has explicit nulls for its times and its usage. */
function isLimitWindow(window: Record<string, unknown>): boolean {
  const anchor = recordAt(window, 'anchor');
  const usage = recordAt(window, 'usage');
  const tokens = usage === null ? null : recordAt(usage, 'tokens');
  return (
    typeof window['window'] === 'string' &&
    typeof window['state'] === 'string' &&
    (window['startsAt'] === null || typeof window['startsAt'] === 'string') &&
    (window['resetsAt'] === null || typeof window['resetsAt'] === 'string') &&
    (window['anchor'] === null || typeof anchor?.['seenAt'] === 'string') &&
    (window['usage'] === null ||
      (usage !== null &&
        hasNumbers(usage, ['requests']) &&
        tokens !== null &&
        hasNumbers(tokens, ['input', 'cacheWrite', 'output', 'cacheRead'])))
  );
}

/** LIM-4. `GET /api/limits/windows` - the Limits page's windows open now. */
export function isLimitWindows(body: Record<string, unknown>): boolean {
  const snapshot = recordAt(body, 'snapshot');
  return (
    typeof body['at'] === 'string' &&
    typeof body['untimedUsage'] === 'boolean' &&
    isArrayOfRecords(body['windows'], isLimitWindow) &&
    (body['snapshot'] === null ||
      (snapshot !== null &&
        typeof snapshot['at'] === 'string' &&
        isArrayOfRecords(
          snapshot['limits'],
          (limit) => typeof limit['kind'] === 'string' && hasNumbers(limit, ['percent']),
        ))) &&
    hasOptionalCoverage(body)
  );
}

/** The two sums of a compaction row, each beside the number of compactions behind it. */
function hasCompactionSums(value: Record<string, unknown>): boolean {
  const dropped = recordAt(value, 'dropped');
  const duration = recordAt(value, 'duration');
  return (
    dropped !== null &&
    hasNumbers(dropped, ['tokens', 'compactions']) &&
    duration !== null &&
    hasNumbers(duration, ['ms', 'compactions'])
  );
}

/**
 * LIM-5. `GET /api/compactions` - the Limits page's compaction panel. The rule
 * behind `thrashing` is printed, so its numbers are required; a token count that
 * the latest compaction did not record is an explicit null.
 */
export function isCompactions(body: Record<string, unknown>): boolean {
  const rule = recordAt(body, 'rule');
  return (
    hasNumbers(body, ['compactionCount', 'sessionCount', 'agentCount', 'thrashingAgentCount']) &&
    hasCompactionSums(body) &&
    rule !== null &&
    hasNumbers(rule, ['requests', 'inARow']) &&
    isArrayOfRecords(
      body['sessions'],
      (session) =>
        typeof session['sessionId'] === 'string' &&
        hasNumbers(session, ['compactions', 'agents', 'thrashingAgents']) &&
        hasCompactionSums(session),
    ) &&
    isArrayOfRecords(body['agents'], (agent) => {
      const latest = recordAt(agent, 'latest');
      return (
        typeof agent['sessionId'] === 'string' &&
        typeof agent['thrashing'] === 'boolean' &&
        hasNumbers(agent, ['compactions']) &&
        hasCompactionSums(agent) &&
        latest !== null &&
        hasNullableNumbers(latest, ['tokensBefore', 'tokensAfter'])
      );
    }) &&
    hasOptionalCoverage(body)
  );
}

/** How a set of hook runs ended, and the time of those that recorded one. */
function hasHookOutcomes(value: Record<string, unknown>): boolean {
  return (
    hasNumbers(value, ['runs', 'succeeded', 'errors', 'cancelled', 'timedOut']) &&
    hasHookTime(value, 'time')
  );
}

function hasHookTime(value: Record<string, unknown>, key: string): boolean {
  const time = recordAt(value, key);
  return time !== null && hasNumbers(time, ['ms', 'runs']);
}

const isStringOrNull = (value: unknown): boolean => value === null || typeof value === 'string';

/**
 * HK-1. `GET /api/hooks/health` - the System page's hook panel. A script, an
 * exit code or a tool name that was not recorded is an explicit null.
 */
export function isHookHealth(body: Record<string, unknown>): boolean {
  return (
    hasHookOutcomes(body) &&
    hasNumbers(body, ['asyncRuns', 'unnamedRuns', 'groupCount', 'sessionCount', 'toolCallCount']) &&
    hasHookTime(body, 'toolCallTime') &&
    isStringOrNull(body['sessionId']) &&
    isStringOrNull(body['project']) &&
    isArrayOfRecords(
      body['groups'],
      (group) =>
        isStringOrNull(group['label']) &&
        isStringOrNull(group['event']) &&
        typeof group['isAsync'] === 'boolean' &&
        hasNullableNumbers(group, ['exitCode']) &&
        hasNumbers(group, ['sessions']) &&
        hasHookOutcomes(group),
    ) &&
    isArrayOfRecords(
      body['sessions'],
      (session) =>
        typeof session['sessionId'] === 'string' &&
        isStringOrNull(session['project']) &&
        hasHookOutcomes(session),
    ) &&
    isArrayOfRecords(
      body['toolCalls'],
      (call) =>
        typeof call['toolUseId'] === 'string' &&
        typeof call['sessionId'] === 'string' &&
        typeof call['agentId'] === 'string' &&
        isStringOrNull(call['toolName']) &&
        hasNumbers(call, ['runs', 'errors']) &&
        hasHookTime(call, 'time'),
    ) &&
    hasOptionalCoverage(body)
  );
}

const hasCallCounts = (record: Record<string, unknown>): boolean =>
  hasNumbers(record, ['calls', 'timed', 'withoutResult', 'untimed']);

/**
 * LAT-2. `GET /api/tools/latency` - the System page's tool latency panel. The
 * times of a tool with no timed call are explicit nulls.
 */
export function isToolLatency(body: Record<string, unknown>): boolean {
  return (
    hasCallCounts(body) &&
    hasNumbers(body, ['undated', 'toolCount']) &&
    isStringOrNull(body['project']) &&
    typeof body['from'] === 'string' &&
    typeof body['until'] === 'string' &&
    isArrayOfRecords(
      body['tools'],
      (tool) =>
        isStringOrNull(tool['toolName']) &&
        hasCallCounts(tool) &&
        hasNullableNumbers(tool, ['p50Ms', 'p95Ms', 'longestMs']),
    ) &&
    isArrayOfRecords(
      body['slowest'],
      (call) =>
        ['toolUseId', 'sessionId', 'agentId', 'calledAt'].every(
          (key) => typeof call[key] === 'string',
        ) &&
        isStringOrNull(call['toolName']) &&
        isStringOrNull(call['project']) &&
        hasNumbers(call, ['durationMs']),
    ) &&
    hasOptionalCoverage(body)
  );
}

/** LAT-8. `GET /api/mcp/problems` - the System page's MCP server panel. */
export function isMcpProblems(body: Record<string, unknown>): boolean {
  return (
    hasNumbers(body, ['sessionCount', 'times', 'serverCount']) &&
    typeof body['from'] === 'string' &&
    typeof body['until'] === 'string' &&
    isArrayOfRecords(
      body['servers'],
      (row) =>
        isStringOrNull(row['server']) &&
        isStringOrNull(row['lastErrorCode']) &&
        typeof row['lastAt'] === 'string' &&
        typeof row['lastSessionId'] === 'string' &&
        hasNumbers(row, [
          'sessions',
          'pendingSessions',
          'failedSessions',
          'pendingTimes',
          'failedTimes',
        ]),
    ) &&
    hasOptionalCoverage(body)
  );
}

const hasDenialCounts = (record: Record<string, unknown>): boolean =>
  hasNumbers(record, [
    'refused',
    'rule',
    'hook',
    'user',
    'autoMode',
    'autoModeUnavailable',
    'other',
    'interrupted',
    'cancelled',
  ]);

/**
 * LAT-9. `GET /api/tools/denials` - the System page's refused tool calls panel.
 * `by` is any string: the panel shows a word it does not know as other.
 */
export function isToolDenials(body: Record<string, unknown>): boolean {
  return (
    hasDenialCounts(body) &&
    hasNumbers(body, ['sessionCount', 'sessionsNotRecorded', 'toolCount']) &&
    typeof body['from'] === 'string' &&
    typeof body['until'] === 'string' &&
    isArrayOfRecords(
      body['tools'],
      (tool) => isStringOrNull(tool['toolName']) && hasDenialCounts(tool),
    ) &&
    isArrayOfRecords(
      body['latest'],
      (call) =>
        ['uuid', 'refusedAt', 'by', 'sessionId', 'agentId'].every(
          (key) => typeof call[key] === 'string',
        ) && isStringOrNull(call['toolName']),
    ) &&
    hasOptionalCoverage(body)
  );
}

function isPeerSessionRef(value: unknown): boolean {
  return (
    isRecord(value) &&
    typeof value['sessionId'] === 'string' &&
    isStringOrNull(value['project']) &&
    isStringOrNull(value['title']) &&
    isStringOrNull(value['customTitle'])
  );
}

/** LAT-6. `GET /api/peers` - the two panels on messages between sessions. */
export function isPeerSessions(body: Record<string, unknown>): boolean {
  const unplaced = body['unplaced'];
  return (
    hasNumbers(body, ['messages', 'pairCount', 'sessionsNotRecorded']) &&
    isStringOrNull(body['sessionId']) &&
    isStringOrNull(body['from']) &&
    isStringOrNull(body['until']) &&
    isRecord(unplaced) &&
    hasNumbers(unplaced, ['sent', 'received']) &&
    isArrayOfRecords(
      body['pairs'],
      (row) =>
        isPeerSessionRef(row['session']) &&
        (row['peer'] === null || isPeerSessionRef(row['peer'])) &&
        isStringOrNull(row['peerName']) &&
        typeof row['lastAt'] === 'string' &&
        hasNumbers(row, ['sent', 'received', 'notDelivered']),
    ) &&
    hasOptionalCoverage(body)
  );
}

/**
 * HK-2. `GET /api/hooks/delivery` - the System page's delivery check. A period,
 * a session or an instant that does not apply is an explicit null.
 */
export function isHookDelivery(body: Record<string, unknown>): boolean {
  return (
    hasNumbers(body, [
      'runs',
      'asyncRuns',
      'curlRuns',
      'unnamedRuns',
      'received',
      'gap',
      'rowCount',
    ]) &&
    hasNullableNumbers(body, ['receivedWithoutSession']) &&
    ['sessionId', 'project', 'from', 'until', 'firstReceivedAt', 'lastReceivedAt'].every((key) =>
      isStringOrNull(body[key]),
    ) &&
    isArrayOfRecords(
      body['rows'],
      (row) =>
        typeof row['sessionId'] === 'string' &&
        isStringOrNull(row['project']) &&
        typeof row['event'] === 'string' &&
        hasNumbers(row, ['runs', 'received', 'gap']) &&
        typeof row['lastAt'] === 'string',
    ) &&
    hasOptionalCoverage(body)
  );
}

/** The eight counters of a tool, an agent and the session alike. */
const TOOL_CALL_NUMBERS = [
  'calls',
  'noResult',
  'errors',
  'errorFlagMissing',
  'interrupted',
  'interruptFlagRecorded',
  'timedOut',
  'detailMissing',
] as const;

function hasToolCallNumbers(row: Record<string, unknown>): boolean {
  return hasNumbers(row, TOOL_CALL_NUMBERS);
}

function isAgentTools(row: Record<string, unknown>): boolean {
  const totals = recordAt(row, 'totals');
  return (
    totals !== null &&
    hasToolCallNumbers(totals) &&
    isArrayOfRecords(row['tools'], hasToolCallNumbers)
  );
}

/**
 * 2026-12-23. `GET /api/sessions/:id/tools` - the session's "Tools" panel.
 * The same two categories as every predicate above:
 *
 * - every counter the panel prints is checked, on the session, on each agent
 *   and on each tool row, and so is `toolCount`;
 * - the three coverage notes each GATE a sentence, so each is held: `partial`
 *   as the honesty predicate holds it, `unnamedCalls` as a number, and
 *   `latestIngestFailed` as a boolean when it is present (absent is the
 *   honest "this server has no ingest to ask"). Strings (ids, names, labels)
 *   are left to the renderer under rule 1.
 */
export function isSessionTools(body: Record<string, unknown>): boolean {
  const totals = recordAt(body, 'totals');
  const coverage = recordAt(body, 'coverage');
  return (
    totals !== null &&
    hasToolCallNumbers(totals) &&
    typeof body['toolCount'] === 'number' &&
    isArrayOfRecords(body['agents'], isAgentTools) &&
    coverage !== null &&
    isPartialOrNull(coverage['partial']) &&
    typeof coverage['unnamedCalls'] === 'number' &&
    (coverage['latestIngestFailed'] === undefined ||
      typeof coverage['latestIngestFailed'] === 'boolean')
  );
}

function isTimelineCall(call: Record<string, unknown>): boolean {
  return (
    isStringOrNull(call['tool']) &&
    typeof call['calledAt'] === 'string' &&
    isStringOrNull(call['resultAt']) &&
    typeof call['resultRecorded'] === 'boolean'
  );
}

const TIMELINE_MARKS: readonly unknown[] = ['compaction', 'limit', 'question'];

/**
 * SES-5. `GET /api/sessions/:id/timeline` - the session's "Timeline" panel.
 *
 * - every call's start and every mark's instant must be a string; one that does
 *   not parse is left out and counted by the panel, not refused here;
 * - a mark's kind is a closed list here, because each kind is a letter and a
 *   label this build has to know; a new kind asks for a reload, not a blank;
 * - the page bounds steer the paging, and the coverage notes each GATE a
 *   sentence. Names and labels are left to the renderer under rule 1.
 */
export function isSessionTimeline(body: Record<string, unknown>): boolean {
  const window = recordAt(body, 'window');
  const coverage = recordAt(body, 'coverage');
  return (
    window !== null &&
    isStringOrNull(window['from']) &&
    isStringOrNull(window['before']) &&
    isArrayOfRecords(
      body['lanes'],
      (lane) =>
        typeof lane['agentId'] === 'string' && isArrayOfRecords(lane['calls'], isTimelineCall),
    ) &&
    isArrayOfRecords(
      body['marks'],
      (mark) => TIMELINE_MARKS.includes(mark['kind']) && typeof mark['at'] === 'string',
    ) &&
    coverage !== null &&
    isPartialOrNull(coverage['partial']) &&
    hasNumbers(coverage, ['sessionCalls', 'undatedCalls', 'calls', 'marks']) &&
    (coverage['latestIngestFailed'] === undefined ||
      typeof coverage['latestIngestFailed'] === 'boolean')
  );
}

function isWorkflowAgent(agent: Record<string, unknown>): boolean {
  return (
    typeof agent['agentId'] === 'string' &&
    typeof agent['inTree'] === 'boolean' &&
    isStringOrNull(agent['label']) &&
    (agent['resultRecorded'] === null || typeof agent['resultRecorded'] === 'boolean') &&
    isStringOrNull(agent['firstSeenAt']) &&
    isStringOrNull(agent['lastSeenAt'])
  );
}

function isWorkflowPhase(group: Record<string, unknown>): boolean {
  const usage = recordAt(group, 'usage');
  return (
    isStringOrNull(group['phase']) &&
    usage !== null &&
    hasNumbers(usage, ['tokens', 'costUsd', 'unpricedTokens']) &&
    isArrayOfRecords(group['agents'], isWorkflowAgent)
  );
}

/**
 * DIM-4. `GET /api/sessions/:id/workflows` - the session's "Workflow runs" panel.
 *
 * - `inTree` GATES the link to an agent and `journalRecorded` a sentence, so
 *   each must be a boolean; a missing result must not pass for "none";
 * - the instants are strings or null; one that does not parse is left out of
 *   the span by the panel. Type names are left to the renderer under rule 1.
 */
export function isSessionWorkflows(body: Record<string, unknown>): boolean {
  const coverage = recordAt(body, 'coverage');
  return (
    typeof body['sessionId'] === 'string' &&
    hasCredentialKind(body) &&
    isArrayOfRecords(
      body['runs'],
      (run) =>
        typeof run['runId'] === 'string' &&
        typeof run['journalRecorded'] === 'boolean' &&
        isArrayOfRecords(run['phases'], isWorkflowPhase),
    ) &&
    coverage !== null &&
    (coverage['latestIngestFailed'] === undefined ||
      typeof coverage['latestIngestFailed'] === 'boolean')
  );
}

const GIT_OPERATION_KINDS: readonly unknown[] = ['branch', 'commit', 'push', 'pr'];

function isGitOperation(operation: Record<string, unknown>): boolean {
  const pull = recordAt(operation, 'pullRequest');
  return (
    GIT_OPERATION_KINDS.includes(operation['kind']) &&
    isStringOrNull(operation['action']) &&
    typeof operation['occurredAt'] === 'string' &&
    isStringOrNull(operation['branch']) &&
    typeof operation['agentId'] === 'string' &&
    (operation['pullRequest'] === null ||
      (pull !== null && hasNumbers(pull, ['number']) && isStringOrNull(pull['repository'])))
  );
}

/**
 * DIM-2. `GET /api/sessions/:id/git` - the session's "Git and pull requests"
 * panel.
 *
 * - an operation's kind is a closed list, because each one is a noun this build
 *   has to know; its action is a word the panel prints as it came;
 * - the counts decide whether the panel is there at all and whether a list says
 *   that it was cut, so each must be a number.
 */
export function isSessionGit(body: Record<string, unknown>): boolean {
  const coverage = recordAt(body, 'coverage');
  const counts = coverage === null ? null : recordAt(coverage, 'operations');
  return (
    typeof body['sessionId'] === 'string' &&
    isArrayOfRecords(
      body['pullRequests'],
      (pull) =>
        typeof pull['repository'] === 'string' &&
        hasNumbers(pull, ['number']) &&
        isStringOrNull(pull['linkedAt']),
    ) &&
    isArrayOfRecords(body['operations'], isGitOperation) &&
    coverage !== null &&
    counts !== null &&
    isPartialOrNull(coverage['partial']) &&
    hasNumbers(coverage, ['pullRequests']) &&
    hasNumbers(counts, ['branch', 'commit', 'push', 'pr']) &&
    (coverage['latestIngestFailed'] === undefined ||
      typeof coverage['latestIngestFailed'] === 'boolean')
  );
}

/**
 * LAT-1. `GET /api/sessions/:id/durations` - the "Where the time went" panel.
 *
 * - a duration is a number or null: anything else would print as a time or go
 *   missing from the list of what was not recorded;
 * - `readForDurations` decides whether the panel says that the session was not
 *   read again.
 */
export function isSessionDurations(body: Record<string, unknown>): boolean {
  const coverage = recordAt(body, 'coverage');
  const isMs = (value: unknown): boolean => value === null || typeof value === 'number';
  return (
    typeof body['sessionId'] === 'string' &&
    ['wallMs', 'modelMs', 'retriesMs', 'toolsMs'].every((key) => isMs(body[key])) &&
    ['thinking', 'hooks', 'compactions'].every((key) => {
      const sum = recordAt(body, key);
      return sum !== null && isMs(sum['ms']) && hasNumbers(sum, ['timed', 'recorded']);
    }) &&
    coverage !== null &&
    typeof coverage['readForDurations'] === 'boolean' &&
    isPartialOrNull(coverage['partial']) &&
    (coverage['latestIngestFailed'] === undefined ||
      typeof coverage['latestIngestFailed'] === 'boolean')
  );
}

const PROMPT_FIGURES = ['tokens', 'costUsd', 'unpricedTokens', 'messages', 'agents'];

function isPromptFigures(figures: Record<string, unknown>): boolean {
  return (
    hasNumbers(figures, PROMPT_FIGURES) &&
    isArrayOfRecords(
      figures['models'],
      (model) =>
        typeof model['model'] === 'string' && hasNumbers(model, ['tokens', 'unpricedTokens']),
    )
  );
}

/**
 * LAT-7. `GET /api/sessions/:id/prompts` - the session's "Prompts" panel.
 *
 * - every row prints all its figures, and the rows are read as adding up to the
 *   total, so a missing part refuses the body;
 * - `recorded` tells "no prompt" from "not looked for", so it must be there;
 * - an origin is a word: one this build does not know is printed as it came.
 */
export function isSessionPrompts(body: Record<string, unknown>): boolean {
  const coverage = recordAt(body, 'coverage');
  return (
    typeof body['sessionId'] === 'string' &&
    hasCredentialKind(body) &&
    ['total', 'notRecorded', 'notListed'].every((key) => {
      const figures = recordAt(body, key);
      return figures !== null && isPromptFigures(figures);
    }) &&
    isArrayOfRecords(
      body['prompts'],
      (prompt) =>
        hasNumbers(prompt, ['number']) &&
        typeof prompt['submittedAt'] === 'string' &&
        isStringOrNull(prompt['origin']) &&
        isPromptFigures(prompt),
    ) &&
    coverage !== null &&
    isPartialOrNull(coverage['partial']) &&
    hasNumbers(coverage, ['usageRecordsDropped', 'prompts']) &&
    typeof coverage['recorded'] === 'boolean' &&
    (coverage['latestIngestFailed'] === undefined ||
      typeof coverage['latestIngestFailed'] === 'boolean')
  );
}

const RECIPIENT_KINDS: readonly unknown[] = ['agent', 'name', 'session', 'parent', null];

function isMessagePair(pair: Record<string, unknown>): boolean {
  const sender = recordAt(pair, 'sender');
  const recipient = recordAt(pair, 'recipient');
  return (
    sender !== null &&
    typeof sender['agentId'] === 'string' &&
    recipient !== null &&
    RECIPIENT_KINDS.includes(recipient['kind']) &&
    (recipient['agentId'] === null || typeof recipient['agentId'] === 'string') &&
    Array.isArray(recipient['names']) &&
    recipient['names'].every((name) => typeof name === 'string') &&
    hasNumbers(pair, ['messages', 'handbacks', 'delivered', 'notDelivered']) &&
    typeof pair['firstAt'] === 'string' &&
    typeof pair['lastAt'] === 'string'
  );
}

/**
 * LAT-4. `GET /api/sessions/:id/messages` - the session's "Messages between
 * agents" panel.
 *
 * - `recorded` decides between "not recorded" and no panel, so it must be there;
 * - a recipient's kind is a closed list, because each one is a sentence this
 *   build has to know.
 */
export function isSessionMessages(body: Record<string, unknown>): boolean {
  const coverage = recordAt(body, 'coverage');
  const arrivals = coverage === null ? null : recordAt(coverage, 'arrivals');
  return (
    typeof body['sessionId'] === 'string' &&
    typeof body['recorded'] === 'boolean' &&
    isArrayOfRecords(body['pairs'], isMessagePair) &&
    coverage !== null &&
    arrivals !== null &&
    isPartialOrNull(coverage['partial']) &&
    hasNumbers(coverage, ['pairs', 'messages']) &&
    hasNumbers(arrivals, ['matched', 'unmatched', 'unkeyed']) &&
    (coverage['latestIngestFailed'] === undefined ||
      typeof coverage['latestIngestFailed'] === 'boolean')
  );
}

/**
 * LAT-5. `GET /api/sessions/:id/lineage` - the session's "Where it came from"
 * panel.
 *
 * - the flags decide what the panel states as a fact, so each is a real boolean;
 * - `known` decides whether a session is a link; a `relation` this build does
 *   not know is still a link.
 */
export function isSessionLineage(body: Record<string, unknown>): boolean {
  const coverage = recordAt(body, 'coverage');
  return (
    typeof body['sessionId'] === 'string' &&
    typeof body['resumed'] === 'boolean' &&
    typeof body['compacted'] === 'boolean' &&
    ['sources', 'derived'].every((key) =>
      isArrayOfRecords(
        body[key],
        (link) =>
          typeof link['sessionId'] === 'string' &&
          typeof link['relation'] === 'string' &&
          isStringOrNull(link['startedAt']) &&
          typeof link['known'] === 'boolean',
      ),
    ) &&
    coverage !== null &&
    isPartialOrNull(coverage['partial']) &&
    typeof coverage['recorded'] === 'boolean' &&
    hasNumbers(coverage, ['sources', 'derived']) &&
    (coverage['latestIngestFailed'] === undefined ||
      typeof coverage['latestIngestFailed'] === 'boolean')
  );
}

// --- GET /api/health ----------------------------------------------------------

const HEALTH_NUMBERS = [
  'crossSessionUsageCollisions',
  'sessionsExcluded',
  'sessionsQuarantined',
  'lastBackupAgeSeconds',
] as const;

const HEALTH_STRINGS = [
  'ingest',
  'lastTickAt',
  'corpusTrouble',
  'lastBackupAt',
  'lastBackupError',
  'lastMirrorError',
] as const;

const HOOK_DELIVERY_NUMBERS = [
  'stored',
  'duplicate',
  'unauthorized',
  'rejected',
  'failed',
] as const;

const FORMAT_DRIFT_NUMBERS = [
  'sessionsCensused',
  'sessionsWithDrift',
  'malformedLinesSkipped',
] as const;

/** A record whose every value is a number - an open `<name> -> count` map. */
function isCountMap(value: unknown): boolean {
  return isRecord(value) && hasNumbers(value, Object.keys(value));
}

function isVersionDrift(value: unknown): boolean {
  return (
    isRecord(value) &&
    typeof value['zeroUsageRecords'] === 'number' &&
    isCountMap(value['unknownRecordTypes']) &&
    isCountMap(value['unknownUsageKeys']) &&
    isCountMap(value['unpricedUsage'])
  );
}

function isFormatDrift(value: unknown): boolean {
  if (!isRecord(value)) return false;
  const byVersion = recordAt(value, 'byClaudeCodeVersion');
  return (
    hasNumbers(value, FORMAT_DRIFT_NUMBERS) &&
    isCountMap(value['claudeCodeVersions']) &&
    byVersion !== null &&
    Object.values(byVersion).every(isVersionDrift)
  );
}

/** A `settings` reading without its number would leave nothing to compare. */
function isTranscriptRetention(value: unknown): boolean {
  return (
    isRecord(value) &&
    typeof value['source'] === 'string' &&
    typeof value['recommendedMinDays'] === 'number' &&
    (typeof value['days'] === 'number' ||
      (value['days'] === undefined && value['source'] !== 'settings'))
  );
}

/**
 * `GET /api/health` as the status strip and the System view read it (SYS-1).
 *
 * Nearly every field is optional and its absence is an answer ("this server
 * did not ask"), which the view prints as such. So absence is accepted, and
 * only a field that is PRESENT in the wrong shape refuses the body: the view
 * could not tell it from either of the two honest cases. The strings are held
 * to being strings, because they are rendered and an object would crash the
 * page; what they SAY is left to the renderer (enum words, timestamps).
 */
export function isHealthReport(body: Record<string, unknown>): boolean {
  const absentOr = (key: string, check: (value: unknown) => boolean): boolean =>
    body[key] === undefined || check(body[key]);
  return (
    typeof body['status'] === 'string' &&
    HEALTH_NUMBERS.every((key) => absentOr(key, (value) => typeof value === 'number')) &&
    HEALTH_STRINGS.every((key) => absentOr(key, (value) => typeof value === 'string')) &&
    absentOr('ingestSkips', isCountMap) &&
    absentOr(
      'hookDeliveries',
      (value) => isRecord(value) && hasNumbers(value, HOOK_DELIVERY_NUMBERS),
    ) &&
    absentOr('formatDrift', isFormatDrift) &&
    absentOr('transcriptRetention', isTranscriptRetention)
  );
}
