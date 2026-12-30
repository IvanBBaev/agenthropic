/**
 * Same-origin API helpers (WP-U5, extended for WP-U6..U9). The SPA talks
 * ONLY to its own origin; the token travels as `Authorization: Bearer` on
 * every fetch (the `?token=` query form is reserved for the EventSource URL -
 * see sse.ts). The token is never logged and never appears in any error
 * message.
 *
 * AMENDED 2026-09-03 (AU-1): that last sentence held only by inspection of the
 * two strings this module copies out of somewhere else - `error.message` from a
 * rejected fetch, and the server's `{error}` body. Neither is written here, and
 * both are rendered into the DOM by the views, so a rejection that quotes the
 * request line (a wrapped fetch, a service worker, a proxy) or a server that
 * echoes the credential it just refused would have published the token into the
 * page. Every message leaving this module now passes through `redact`, so the
 * promise holds by construction rather than by the current wording of the two
 * producers.
 *
 * AMENDED 2026-09-03 (CA-8/AU-10): every read used to end in `body as T`, an
 * assertion about a shape nobody had checked. The views dereference containers
 * and print leaves straight off that cast, so a body that parsed as JSON but did
 * not hold the promised shape became either a crashed panel or - quieter and
 * worse - a withdrawn honesty disclosure, because every one of them is gated on
 * `x > 0` and `undefined > 0` is `false`. Each fetcher now names a predicate
 * from `dto-guards.ts` and a body that fails it is refused whole. See that
 * module for why the checks are hand-written (no runtime dependency on
 * `@agenthropic/shared`, hence no TypeBox in the browser bundle) and for exactly
 * where the strictness line sits.
 *
 * AMENDED 2026-09-23 (lane-P): the two copied strings are now also checked for
 * CONTENT, not just type - see `copiedMessage` below. The AU-1 promise is
 * unweakened: a copied string still reaches a view only through `redact`, and
 * the fallbacks that replace an empty one are literals written in this module,
 * so they cannot carry a token that this module never put in them.
 */
import type {
  AggregateDelegationSavingsDto,
  DelegationLeakageDto,
  UsageByDimensionDto,
  UsageDimension,
  TopAgentsDto,
  ApiErrorReportDto,
  ChangesDto,
  CostAnalysisDto,
  CostReconciliationDto,
  CostSummaryDto,
  GlobalDagDto,
  HealthDto,
  SessionDetailDto,
  SessionEventsDto,
  SessionListDto,
  SessionSort,
  ContextDto,
  CompactionsDto,
  HookDeliveryDto,
  HookHealthDto,
  ToolLatencyDto,
  McpProblemsDto,
  ToolDenialsDto,
  PeerSessionsDto,
  LimitHitsDto,
  LimitWindowsDto,
  SessionThroughputDto,
  ThroughputDto,
  SessionToolsDto,
  SessionDurationsDto,
  SessionGitDto,
  SessionPromptsDto,
  SessionMessagesDto,
  SessionLineageDto,
  SessionTimelineDto,
  SessionWorkflowsDto,
  SessionTreeDto,
} from './dto';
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
  isHealthReport,
  isSessionDetail,
  isSessionEvents,
  isSessionList,
  isSessionThroughput,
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
} from './dto-guards';
import { hasVisibleText } from './format';

/** Stands in for the token wherever a message would otherwise have quoted it. */
const REDACTED = '[redacted]';

/**
 * Remove the presented token from a string that is about to become a
 * user-visible message (AU-1). Split/join rather than a pattern: the token is
 * arbitrary input, so a pattern would need escaping, and escaping is one more
 * thing to get wrong on the one path a secret must not travel.
 *
 * An empty token would match at every position, so it passes through untouched;
 * shredding a message into `[redacted]` between every character helps nobody.
 */
function redact(message: string, token: string): string {
  return token === '' ? message : message.split(token).join(REDACTED);
}

/**
 * A message this module COPIES out of somewhere else, or the sentence this
 * module wrote for the case where the copy says nothing (2026-09-23, lane-P).
 *
 * The two copied strings are the ones the AU-1 note above names - a rejected
 * fetch's `error.message` and the server's `{error}` body - and neither is
 * obliged to carry words. `new Error('')` is legal, and `{"error": ""}` passes
 * every check this build makes, because `typeof x === 'string'` is a question
 * about the type and not about the contents. Both ended up rendered by the
 * views into `Could not load <thing>: <message>`, which with nothing in the
 * slot reads `Could not load sessions: ` - a banner that announces a failure
 * and then names none, so the reader concludes the page is broken rather than
 * that the server sent no words. The fallback is not a guess: it is the
 * status-only sentence this module had already composed, or the generic
 * `network error` the non-Error arm beside it has always used.
 *
 * Whitespace counts as nothing, because a message of three spaces is
 * pixel-identical to a message of none once it is in the DOM.
 */
function copiedMessage(raw: string, token: string, fallback: string): string {
  return hasVisibleText(raw) ? redact(raw, token) : fallback;
}

/**
 * Why an unreachable health probe is not one fact (AU-2).
 *
 * - `no-response`: nothing answered. The server is down, or the browser is
 *   offline. The token was not judged.
 * - `server-error`: something answered with a non-401 status. The server IS
 *   running - telling the user it is unreachable sends them to restart a live
 *   process - and the token was still not judged.
 * - `malformed`: 200 arrived and the body could not be read. Every /api/* route
 *   is auth-gated (only the static SPA is not), so a 200 is proof the token was
 *   ACCEPTED; the disagreement is
 *   between this build and the server's payload shape, not about the token.
 */
export type HealthUnreachableReason = 'no-response' | 'server-error' | 'malformed';

export type HealthResult =
  | { readonly kind: 'ok'; readonly schemaVersion: number }
  /**
   * Owner decision (2026-10-01): the server listens BEFORE its startup replay
   * and says `status: 'replaying'` until it finishes. The token was accepted
   * and the server is working - this is not a failure - but its figures are
   * incomplete, so it is neither `ok` nor `unreachable`.
   */
  | { readonly kind: 'replaying'; readonly schemaVersion: number }
  | { readonly kind: 'unauthorized' }
  | {
      readonly kind: 'unreachable';
      readonly message: string;
      readonly reason: HealthUnreachableReason;
      /** The HTTP status when a response existed at all, else `null`. */
      readonly status: number | null;
    };

/**
 * How often the entry screen and the shell ask a `replaying` server again, in
 * ms. The replay is a one-off at startup; a second is short enough that the
 * wait ends promptly and long enough not to crowd a busy server.
 */
export const REPLAY_POLL_MS = 1000;

/**
 * Validate a token by probing GET /api/health.
 *
 * - 200 with a well-formed body -> `ok` (+ the schemaVersion, a non-negative
 *   safe integer; any other number is a malformed body), or `replaying` when
 *   the body says `status: 'replaying'` (2026-10-01);
 * - 401 -> `unauthorized` (bad token);
 * - any network failure, non-401 error status, or malformed body ->
 *   `unreachable` with a token-free message.
 */
export async function checkHealth(token: string, signal?: AbortSignal): Promise<HealthResult> {
  let response: Response;
  try {
    response = await fetch('/api/health', {
      headers: { Authorization: `Bearer ${token}` },
      signal: signal ?? null,
    });
  } catch (error) {
    return {
      kind: 'unreachable',
      message: copiedMessage(error instanceof Error ? error.message : '', token, 'network error'),
      reason: 'no-response',
      status: null,
    };
  }
  if (response.status === 401) {
    return { kind: 'unauthorized' };
  }
  if (!response.ok) {
    return {
      kind: 'unreachable',
      message: `health check failed (HTTP ${response.status})`,
      reason: 'server-error',
      status: response.status,
    };
  }
  let body: unknown;
  try {
    body = await response.json();
  } catch {
    return {
      kind: 'unreachable',
      message: 'malformed health response',
      reason: 'malformed',
      status: response.status,
    };
  }
  if (typeof body !== 'object' || body === null) {
    return {
      kind: 'unreachable',
      message: 'malformed health response',
      reason: 'malformed',
      status: response.status,
    };
  }
  const schemaVersion = (body as Record<string, unknown>)['schemaVersion'];
  // PP5: `typeof === 'number'` alone admitted Infinity (JSON `1e400`), 1.5 and
  // -1, which the header then painted as "schema vInfinity". The promise above
  // is an integer version, so anything else is a malformed body.
  if (
    typeof schemaVersion !== 'number' ||
    !Number.isSafeInteger(schemaVersion) ||
    schemaVersion < 0
  ) {
    return {
      kind: 'unreachable',
      message: 'malformed health response',
      reason: 'malformed',
      status: response.status,
    };
  }
  // Only the one documented value changes the verdict: an older server that
  // sends no `status` (or any other string) keeps answering `ok` as before.
  if ((body as Record<string, unknown>)['status'] === 'replaying') {
    return { kind: 'replaying', schemaVersion };
  }
  return { kind: 'ok', schemaVersion };
}

/**
 * Result union shared by every data fetch (WP-U6..U9). `unauthorized` is a
 * distinct arm because the shell reacts to it by dropping the token and
 * returning to the entry screen; every other failure is a view-local,
 * token-free error message.
 *
 * The `error` arm carries the HTTP `status` alongside the message because the
 * failures are NOT interchangeable and must not be collapsed into one "could
 * not load" sentence: 503 means per-session analysis is unavailable on this
 * server, 404 means the corpus has no such session, 422 means the data itself
 * cannot be priced, parsed or analysed, and 500 is a deliberately detail-free
 * server fault.
 * `status` is `null` only when no HTTP response existed at all (network or
 * abort failure), which is again a different fact from any of the above.
 *
 * AMENDED 2026-09-03 (CA-8/AU-10): `reason` is new and OPTIONAL, added the same
 * additive way `HealthResult` gained one in AU-2 and for the same reason - an
 * arm was carrying two unrelated facts. Optional rather than required so that
 * nothing which builds an `error` result today has to change; a caller that only
 * renders `message` keeps working untouched.
 */
export type ApiResult<T> =
  | { readonly kind: 'ok'; readonly data: T }
  | { readonly kind: 'unauthorized' }
  | {
      readonly kind: 'error';
      readonly message: string;
      readonly status: number | null;
      readonly reason?: ApiErrorReason;
      /**
       * The ingest failure reason, present exactly when `reason` is
       * `'quarantined'` or `'ingest-failing'` (token-redacted, path-free).
       */
      readonly rejectionReason?: string;
    };

/**
 * Why a data fetch failed, where the status alone cannot say.
 *
 * `'malformed-body'` marks the THIRD kind of failure, the one that has no HTTP
 * status of its own: the request was made, the transport worked, the auth gate
 * passed (every /api/* route is gated, so a 2xx is proof the token was accepted) - and
 * the payload still cannot be trusted. It is neither "the server is down" nor
 * "your token is wrong", and a UI that renders it as either sends the reader to
 * fix a thing that is not broken. Absent on every other failure, where `status`
 * already carries the distinction.
 */
export type ApiErrorReason = 'malformed-body' | SessionRejectionReason;

/**
 * Owner decision (2026-10-01): the server answers 409 - not 404 - for a
 * per-session read of a session the corpus HOLDS but ingest rejected, with a
 * machine-readable `code`. `'quarantined'`: ingest stopped retrying it (it is
 * re-read when its transcript or the pricing table changes);
 * `'ingest-failing'`: its latest ingest failed and the next pass retries it.
 * Either way the session exists - a view that says "not found" is wrong.
 * Mirrors `SessionRejectionCode` in @agenthropic/shared.
 */
export type SessionRejectionReason = 'quarantined' | 'ingest-failing';

function rejectionOf(
  status: number,
  body: unknown,
  token: string,
): { reason: SessionRejectionReason; rejectionReason: string } | undefined {
  if (status !== 409 || typeof body !== 'object' || body === null) {
    return undefined;
  }
  const { code, reason } = body as Record<string, unknown>;
  if ((code !== 'quarantined' && code !== 'ingest-failing') || typeof reason !== 'string') {
    return undefined;
  }
  return { reason: code, rejectionReason: copiedMessage(reason, token, 'no reason given') };
}

/**
 * What the reader is told when a body arrives intact and unreadable.
 *
 * Views render this as `Could not load <thing>: <message>` (and
 * `SessionCostAnalysis` renders it bare), so it has to complete that sentence
 * while correcting the two wrong conclusions it invites. It states the two facts
 * the reader would otherwise guess away - the server answered, the token was
 * accepted - then says plainly that nothing is shown BECAUSE the alternative was
 * a number this page cannot stand behind.
 */
export const UNREADABLE_BODY_MESSAGE =
  'the server answered and the token was accepted, but this page cannot read the response body - ' +
  'a required field is missing, or a figure is not a number. Nothing is shown rather than a wrong ' +
  'number; this page and the server are probably different versions.';

/**
 * K5 (2026-09-23). What the reader is told when the body never parsed at all.
 *
 * The sentence above used to cover this case too, and of the three failures it
 * was handed it was the one it described wrongly. "A required field is missing,
 * or a figure is not a number" is an accurate account of a body that PARSED and
 * then failed its shape check - the page read fields and found them absent or
 * non-numeric. When `response.json()` itself throws there are no fields: no key
 * was ever looked at, and the closing clause sends the reader to compare
 * versions of a page and a server that may both be current while a proxy, a
 * tunnel or a truncated stream answered in between. This module's sibling
 * `analysisErrorText` states the principle for exactly this mistake - "naming
 * the wrong cause is worse than naming none: it sends the reader to fix a thing
 * that is not broken" - and it was being made one function away.
 *
 * So this one names only what is known, including the limit of what is known:
 * the answer was not JSON, and a non-JSON answer carries nothing that says
 * WHOSE answer it was. `reason` stays `'malformed-body'` for both, because the
 * classification is still right - the transport worked, the token was accepted,
 * the payload cannot be trusted. It is the sentence, not the bucket, that was
 * over-claiming.
 */
export const UNPARSEABLE_BODY_MESSAGE =
  'the server answered and the token was accepted, but the response body is not JSON at all, so ' +
  'this page cannot read it. Nothing is shown rather than a wrong number. A body that never ' +
  'parsed says nothing about where it came from: this page cannot tell a server of another ' +
  'version from an answer cut short, or from something in between answering in its place.';

/**
 * One GET against the same origin. 401 -> `unauthorized`; other non-2xx ->
 * `error` carrying the server's uniform `{error}` message when parseable
 * (never the token); network/parse failures -> `error`. Callers pass an
 * AbortSignal and check `signal.aborted` before applying the result.
 *
 * AMENDED 2026-09-03 (AU-1): "never the token" is now enforced by `redact` on
 * both strings that arrive from outside this function, rather than assumed of
 * the server and of whatever rejected the fetch.
 *
 * AMENDED 2026-09-03 (CA-8/AU-10): `isValid` is new and mandatory - every caller
 * names the predicate that certifies its own body, so no route can be added that
 * silently reverts to a bare cast. `T` is still asserted at the end, but the
 * assertion is now preceded by a check of exactly the fields the views
 * dereference or print; it is NOT a proof of the full contract, and
 * `dto-guards.ts` documents which parts are deliberately left unchecked.
 */
async function getJson<T>(
  path: string,
  token: string,
  isValid: (body: Record<string, unknown>) => boolean,
  signal?: AbortSignal,
): Promise<ApiResult<T>> {
  let response: Response;
  try {
    response = await fetch(path, {
      headers: { Authorization: `Bearer ${token}` },
      signal: signal ?? null,
    });
  } catch (error) {
    return {
      kind: 'error',
      message: copiedMessage(error instanceof Error ? error.message : '', token, 'network error'),
      status: null,
    };
  }
  if (response.status === 401) {
    return { kind: 'unauthorized' };
  }
  if (!response.ok) {
    let message = `request failed (HTTP ${response.status})`;
    let rejection: ReturnType<typeof rejectionOf>;
    try {
      const body: unknown = await response.json();
      const serverError = (body as Record<string, unknown> | null)?.['error'];
      if (typeof serverError === 'string') message = copiedMessage(serverError, token, message);
      rejection = rejectionOf(response.status, body, token);
    } catch {
      // Keep the status-only message; the body is not required to be JSON.
    }
    return rejection === undefined
      ? { kind: 'error', message, status: response.status }
      : { kind: 'error', message, status: response.status, ...rejection };
  }
  let body: unknown;
  try {
    body = await response.json();
  } catch {
    return {
      kind: 'error',
      // K5 (2026-09-23): was UNREADABLE_BODY_MESSAGE. Nothing parsed here, so
      // no field was ever checked and none can be blamed.
      message: UNPARSEABLE_BODY_MESSAGE,
      // The transport succeeded; it is the payload that is wrong, so the status
      // stays as it arrived rather than being laundered into a fake 5xx.
      status: response.status,
      reason: 'malformed-body',
    };
  }
  if (typeof body !== 'object' || body === null) {
    return {
      kind: 'error',
      // K5 (2026-09-23): this arm KEEPS the field-level sentence. A body that
      // parsed to `null`, a number or a string was read, and what the page
      // found was an absence of every field it needed - which is what that
      // sentence says. Only the arm above, where nothing parsed, was describing
      // a check it never got to make.
      message: UNREADABLE_BODY_MESSAGE,
      status: response.status,
      reason: 'malformed-body',
    };
  }
  // An array reaches here (`typeof [] === 'object'`) and is refused a line below
  // by the predicate, which finds none of its keys - no separate arm needed.
  if (!isValid(body as Record<string, unknown>)) {
    return {
      kind: 'error',
      message: UNREADABLE_BODY_MESSAGE,
      status: response.status,
      reason: 'malformed-body',
    };
  }
  // The cast is now the LAST step rather than the only one: `isValid` has just
  // certified every container the views dereference and every leaf they print.
  return { kind: 'ok', data: body as T };
}

/** GET /api/sessions - the summaries backing the live board and session list. */
export function fetchSessions(
  token: string,
  options: {
    readonly limit?: number;
    readonly offset?: number;
    /** UX-12: exact session status; empty means no status filter. */
    readonly status?: string;
    /** UX-12: id / project-slug substring (`q`); empty means no search. */
    readonly search?: string;
    /** SES-1: exact project slug; empty means every project. */
    readonly project?: string;
    /** SES-1: first and last UTC day of the last activity, both inclusive. */
    readonly from?: string;
    readonly to?: string;
    /** SES-1: the order of the list; absent means most recent activity first. */
    readonly sort?: SessionSort;
  } = {},
  signal?: AbortSignal,
): Promise<ApiResult<SessionListDto>> {
  const params = new URLSearchParams();
  if (options.limit !== undefined) params.set('limit', String(options.limit));
  if (options.offset !== undefined) params.set('offset', String(options.offset));
  if (options.status !== undefined && options.status !== '') params.set('status', options.status);
  if (options.search !== undefined && options.search !== '') params.set('q', options.search);
  for (const key of ['project', 'from', 'to', 'sort'] as const) {
    const value = options[key];
    if (value !== undefined && value !== '') params.set(key, value);
  }
  const query = params.size > 0 ? `?${params.toString()}` : '';
  return getJson<SessionListDto>(`/api/sessions${query}`, token, isSessionList, signal);
}

/** GET /api/sessions/:id - the session's totals and its per-model breakdown (SES-2). */
export function fetchSessionDetail(
  token: string,
  sessionId: string,
  signal?: AbortSignal,
): Promise<ApiResult<SessionDetailDto>> {
  return getJson<SessionDetailDto>(
    `/api/sessions/${encodeURIComponent(sessionId)}`,
    token,
    isSessionDetail,
    signal,
  );
}

/**
 * GET /api/sessions/:id/events - one page of the hook events stored for the
 * session, oldest first (SES-3). Liveness signals, never the agent tree.
 */
export function fetchSessionEvents(
  token: string,
  sessionId: string,
  page: { readonly limit: number; readonly offset: number },
  signal?: AbortSignal,
): Promise<ApiResult<SessionEventsDto>> {
  return getJson<SessionEventsDto>(
    `/api/sessions/${encodeURIComponent(sessionId)}/events?limit=${String(page.limit)}&offset=${String(page.offset)}`,
    token,
    isSessionEvents,
    signal,
  );
}

/** GET /api/sessions/:id/tree - the PERSISTED agent tree for one session. */
export function fetchSessionTree(
  token: string,
  sessionId: string,
  signal?: AbortSignal,
): Promise<ApiResult<SessionTreeDto>> {
  return getJson<SessionTreeDto>(
    `/api/sessions/${encodeURIComponent(sessionId)}/tree`,
    token,
    isSessionTree,
    signal,
  );
}

/**
 * GET /api/sessions/:id/throughput (2026-12-22) - one session's tokens over
 * time per agent, with the per-minute peaks. Database-backed like the tree:
 * 404 for an unknown session, 409 for one ingest rejected.
 */
export function fetchSessionThroughput(
  token: string,
  sessionId: string,
  signal?: AbortSignal,
): Promise<ApiResult<SessionThroughputDto>> {
  return getJson<SessionThroughputDto>(
    `/api/sessions/${encodeURIComponent(sessionId)}/throughput`,
    token,
    isSessionThroughput,
    signal,
  );
}

/**
 * GET /api/throughput (LIM-1) - tokens, requests and agents per minute over all
 * sessions, in the last `hours` hours. The server bounds `hours`.
 */
export function fetchThroughput(
  token: string,
  hours: number,
  signal?: AbortSignal,
): Promise<ApiResult<ThroughputDto>> {
  return getJson<ThroughputDto>(
    `/api/throughput?hours=${String(hours)}`,
    token,
    isThroughput,
    signal,
  );
}

/**
 * GET /api/context (LIM-2) - the context each request carried in the last
 * `hours` hours, beside its auto-compact window; `limit` caps the agents and
 * the requests listed. The server bounds both.
 */
export function fetchContext(
  token: string,
  hours: number,
  limit: number,
  signal?: AbortSignal,
): Promise<ApiResult<ContextDto>> {
  return getJson<ContextDto>(
    `/api/context?hours=${String(hours)}&limit=${String(limit)}`,
    token,
    isContext,
    signal,
  );
}

/**
 * GET /api/limits/hits (LIM-3) - every usage limit that refused a request, the
 * most recently reached first; `limit` caps the list and the server bounds it.
 */
export function fetchLimitHits(
  token: string,
  limit: number,
  signal?: AbortSignal,
): Promise<ApiResult<LimitHitsDto>> {
  return getJson<LimitHitsDto>(
    `/api/limits/hits?limit=${String(limit)}`,
    token,
    isLimitHits,
    signal,
  );
}

/** GET /api/limits/windows (LIM-4) - the usage windows open now, and the last `/usage` answer. */
export function fetchLimitWindows(
  token: string,
  signal?: AbortSignal,
): Promise<ApiResult<LimitWindowsDto>> {
  return getJson<LimitWindowsDto>('/api/limits/windows', token, isLimitWindows, signal);
}

/**
 * GET /api/compactions (LIM-5) - the compactions of the last `hours` hours, per
 * session and per agent; `limit` caps both lists. The server bounds both.
 */
export function fetchCompactions(
  token: string,
  hours: number,
  limit: number,
  signal?: AbortSignal,
): Promise<ApiResult<CompactionsDto>> {
  return getJson<CompactionsDto>(
    `/api/compactions?hours=${String(hours)}&limit=${String(limit)}`,
    token,
    isCompactions,
    signal,
  );
}

/** What `fetchHookHealth` reads (HK-1): a period, all of it or one project's part, or one session whole. */
export type HookHealthScope =
  | { readonly kind: 'period'; readonly hours: number; readonly project: string | null }
  | { readonly kind: 'session'; readonly sessionId: string };

function hookScopeQuery(scope: HookHealthScope, limit: number): string {
  const params = new URLSearchParams();
  if (scope.kind === 'session') {
    params.set('session', scope.sessionId);
  } else {
    params.set('hours', String(scope.hours));
    if (scope.project !== null) params.set('project', scope.project);
  }
  params.set('limit', String(limit));
  return params.toString();
}

/**
 * GET /api/hooks/health (HK-1) - how the hooks of that scope ran, per hook, per
 * session and per tool call; `limit` caps each list. The server bounds both.
 */
export function fetchHookHealth(
  token: string,
  scope: HookHealthScope,
  limit: number,
  signal?: AbortSignal,
): Promise<ApiResult<HookHealthDto>> {
  return getJson<HookHealthDto>(
    `/api/hooks/health?${hookScopeQuery(scope, limit)}`,
    token,
    isHookHealth,
    signal,
  );
}

/**
 * GET /api/hooks/delivery (HK-2) - the runs that can be this dashboard's own
 * hooks beside the events it received, in the same scopes. `limit` caps the rows.
 */
export function fetchHookDelivery(
  token: string,
  scope: HookHealthScope,
  limit: number,
  signal?: AbortSignal,
): Promise<ApiResult<HookDeliveryDto>> {
  return getJson<HookDeliveryDto>(
    `/api/hooks/delivery?${hookScopeQuery(scope, limit)}`,
    token,
    isHookDelivery,
    signal,
  );
}

/** What `fetchToolLatency` reads: a period, of every project or of one. */
export interface ToolLatencyScope {
  readonly hours: number;
  readonly project: string | null;
}

/**
 * GET /api/tools/latency (LAT-2) - how long the tool calls of that scope took,
 * per tool, and the slowest; `limit` caps each list. The server bounds both.
 */
export function fetchToolLatency(
  token: string,
  { hours, project }: ToolLatencyScope,
  limit: number,
  signal?: AbortSignal,
): Promise<ApiResult<ToolLatencyDto>> {
  const params = new URLSearchParams({ hours: String(hours) });
  if (project !== null) params.set('project', project);
  params.set('limit', String(limit));
  return getJson<ToolLatencyDto>(
    `/api/tools/latency?${params.toString()}`,
    token,
    isToolLatency,
    signal,
  );
}

/**
 * GET /api/mcp/problems (LAT-8) - the MCP servers recorded as pending or failed
 * in the last `hours`; `limit` caps the list. The server bounds both.
 */
export function fetchMcpProblems(
  token: string,
  hours: number,
  limit: number,
  signal?: AbortSignal,
): Promise<ApiResult<McpProblemsDto>> {
  return getJson<McpProblemsDto>(
    `/api/mcp/problems?hours=${String(hours)}&limit=${String(limit)}`,
    token,
    isMcpProblems,
    signal,
  );
}

/**
 * GET /api/tools/denials (LAT-9) - the tool calls refused in the last `hours`, by
 * refuser and tool, and the latest; `limit` caps each list. The server bounds both.
 */
export function fetchToolDenials(
  token: string,
  hours: number,
  limit: number,
  signal?: AbortSignal,
): Promise<ApiResult<ToolDenialsDto>> {
  return getJson<ToolDenialsDto>(
    `/api/tools/denials?hours=${String(hours)}&limit=${String(limit)}`,
    token,
    isToolDenials,
    signal,
  );
}

/**
 * GET /api/peers (LAT-6) - which sessions sent messages to each other, in the
 * last `hours` or with one session; `limit` caps the list. The server bounds both.
 */
export function fetchPeerSessions(
  token: string,
  scope: { readonly hours: number } | { readonly sessionId: string },
  limit: number,
  signal?: AbortSignal,
): Promise<ApiResult<PeerSessionsDto>> {
  const of =
    'hours' in scope
      ? `hours=${String(scope.hours)}`
      : `session=${encodeURIComponent(scope.sessionId)}`;
  return getJson<PeerSessionsDto>(
    `/api/peers?${of}&limit=${String(limit)}`,
    token,
    isPeerSessions,
    signal,
  );
}

/** What the global DAG can be limited to (DAG-2); an empty string is "not limited". */
export interface GlobalDagQuery {
  readonly q?: string;
  readonly status?: string;
  readonly project?: string;
  readonly session?: string;
  readonly range?: string;
  readonly from?: string;
  readonly to?: string;
}

/**
 * GET /api/dag/global - the cross-session orchestration DAG (node-limited). An
 * empty parameter is not sent: the server reads it as a malformed request.
 */
export function fetchGlobalDag(
  token: string,
  limit?: number,
  signal?: AbortSignal,
  filter: GlobalDagQuery = {},
): Promise<ApiResult<GlobalDagDto>> {
  const params = new URLSearchParams();
  if (limit !== undefined) params.set('limit', String(limit));
  for (const name of ['q', 'status', 'project', 'session', 'range', 'from', 'to'] as const) {
    const value = filter[name];
    if (value !== undefined && value !== '') params.set(name, value);
  }
  const query = params.toString();
  return getJson<GlobalDagDto>(
    `/api/dag/global${query === '' ? '' : `?${query}`}`,
    token,
    isGlobalDag,
    signal,
  );
}

/**
 * GET /api/cost/summary - totals, per-model, per-day, per-project and top-N
 * sessions, optionally inside a window of UTC days and one project (`scope`).
 * An absent bound or project is simply not sent: the server reads a missing
 * parameter as "no limit", and an empty one as a malformed request. `topN` and
 * `branchN` size the session and the branch list; absent, the server's own
 * defaults apply.
 */
export function fetchCostSummary(
  token: string,
  topN?: number,
  signal?: AbortSignal,
  scope: { readonly from?: string; readonly to?: string; readonly project?: string } = {},
  branchN?: number,
): Promise<ApiResult<CostSummaryDto>> {
  const params = new URLSearchParams();
  if (topN !== undefined) params.set('topN', String(topN));
  if (scope.from !== undefined) params.set('from', scope.from);
  if (scope.to !== undefined) params.set('to', scope.to);
  if (scope.project !== undefined) params.set('project', scope.project);
  if (branchN !== undefined) params.set('branchN', String(branchN));
  const query = params.size === 0 ? '' : `?${params.toString()}`;
  return getJson<CostSummaryDto>(`/api/cost/summary${query}`, token, isCostSummary, signal);
}

/**
 * GET /api/cost/delegation-savings (M-9) - the corpus-wide delegation-savings
 * estimate. Database-backed like the summary above, so its failure surface is
 * the narrow one (400/500); an unpriceable session does NOT fail the request,
 * it is reported inside the payload's scope counters.
 *
 * Since 2026-12-24 it takes the summary's `scope` too - the same window of UTC
 * days and project, sent the same way - and echoes what it applied.
 */
export function fetchAggregateSavings(
  token: string,
  signal?: AbortSignal,
  scope: { readonly from?: string; readonly to?: string; readonly project?: string } = {},
): Promise<ApiResult<AggregateDelegationSavingsDto>> {
  const params = new URLSearchParams();
  if (scope.from !== undefined) params.set('from', scope.from);
  if (scope.to !== undefined) params.set('to', scope.to);
  if (scope.project !== undefined) params.set('project', scope.project);
  const query = params.size === 0 ? '' : `?${params.toString()}`;
  return getJson<AggregateDelegationSavingsDto>(
    `/api/cost/delegation-savings${query}`,
    token,
    isAggregateSavings,
    signal,
  );
}

/**
 * GET /api/cost/delegation-leakage (CST-5) - subagent usage that ran on the
 * model of the subagent's parent, in the summary's `scope`, which it echoes.
 */
export function fetchDelegationLeakage(
  token: string,
  signal?: AbortSignal,
  scope: { readonly from?: string; readonly to?: string; readonly project?: string } = {},
): Promise<ApiResult<DelegationLeakageDto>> {
  const params = new URLSearchParams({ ...scope });
  const query = params.size === 0 ? '' : `?${params.toString()}`;
  return getJson<DelegationLeakageDto>(
    `/api/cost/delegation-leakage${query}`,
    token,
    isDelegationLeakage,
    signal,
  );
}

/**
 * GET /api/cost/by-dimension (DIM-5) - the usage of a period split by one
 * recorded label. With no day in `scope` the server reads its default period
 * and echoes it.
 */
export function fetchUsageByDimension(
  token: string,
  dimension: UsageDimension,
  signal?: AbortSignal,
  scope: { readonly from?: string; readonly to?: string; readonly project?: string } = {},
): Promise<ApiResult<UsageByDimensionDto>> {
  const params = new URLSearchParams({ dimension, ...scope });
  return getJson<UsageByDimensionDto>(
    `/api/cost/by-dimension?${params.toString()}`,
    token,
    isUsageByDimension,
    signal,
  );
}

/**
 * GET /api/cost/top-agents (UX-7) - the `topN` agents that burned the most
 * tokens in the summary's `scope`, ranked by the server over every persisted
 * agent. It echoes the scope it applied.
 */
export function fetchTopAgents(
  token: string,
  topN: number,
  signal?: AbortSignal,
  scope: { readonly from?: string; readonly to?: string; readonly project?: string } = {},
): Promise<ApiResult<TopAgentsDto>> {
  const params = new URLSearchParams({ topN: String(topN), ...scope });
  return getJson<TopAgentsDto>(
    `/api/cost/top-agents?${params.toString()}`,
    token,
    isTopAgents,
    signal,
  );
}

/**
 * GET /api/cost/reconciliation (CST-2) - the pricing drift alarm. Whole corpus
 * only: the route takes no window and no project.
 */
export function fetchCostReconciliation(
  token: string,
  signal?: AbortSignal,
): Promise<ApiResult<CostReconciliationDto>> {
  return getJson<CostReconciliationDto>(
    '/api/cost/reconciliation',
    token,
    isCostReconciliation,
    signal,
  );
}

/**
 * GET /api/sessions/:id/cost-analysis (WP-C4 + WP-C5) - compaction repricing
 * and the delegation-savings counterfactual for ONE session.
 *
 * This route reads the raw transcripts, so it has a wider failure surface than
 * the database-backed reads: 503 when corpus access is unavailable (no provider,
 * no corpus root, or an unreadable root), 404 when the corpus holds no transcript
 * for the id, 422 when the transcript cannot be parsed, holds no analysable
 * records, or a model cannot be priced, 500 (detail-free) otherwise.
 * The caller must tell those apart - see `ApiResult`'s `status`.
 */
export function fetchCostAnalysis(
  token: string,
  sessionId: string,
  signal?: AbortSignal,
): Promise<ApiResult<CostAnalysisDto>> {
  return getJson<CostAnalysisDto>(
    `/api/sessions/${encodeURIComponent(sessionId)}/cost-analysis`,
    token,
    isCostAnalysis,
    signal,
  );
}

/**
 * GET /api/changes (WP-U11, D11(a)) - the sessions that changed in the
 * half-open event-time window `(since, until]`. `since` is REQUIRED by the
 * server and has no default there, so this helper has none either: the caller
 * supplies the reader's own lower bound, because a delta whose lower bound was
 * invented answers a different question than the one asked. The server answers
 * a malformed `since` with a 400 whose `{error}` names the problem.
 */
export function fetchChanges(
  token: string,
  since: string,
  options: { readonly limit?: number } = {},
  signal?: AbortSignal,
): Promise<ApiResult<ChangesDto>> {
  const params = new URLSearchParams({ since });
  if (options.limit !== undefined) params.set('limit', String(options.limit));
  return getJson<ChangesDto>(`/api/changes?${params.toString()}`, token, isChanges, signal);
}

/**
 * GET /api/errors (2026-12-22) - the failed API attempts Claude Code recorded,
 * in the cost summary's scope: an optional window of UTC days and one project.
 * Like `fetchCostSummary`, an absent bound or project is simply not sent.
 */
export function fetchApiErrors(
  token: string,
  scope: {
    readonly from?: string;
    readonly to?: string;
    readonly project?: string;
    readonly recentN?: number;
  } = {},
  signal?: AbortSignal,
): Promise<ApiResult<ApiErrorReportDto>> {
  const params = new URLSearchParams();
  if (scope.from !== undefined) params.set('from', scope.from);
  if (scope.to !== undefined) params.set('to', scope.to);
  if (scope.project !== undefined) params.set('project', scope.project);
  if (scope.recentN !== undefined) params.set('recentN', String(scope.recentN));
  const query = params.size === 0 ? '' : `?${params.toString()}`;
  return getJson<ApiErrorReportDto>(`/api/errors${query}`, token, isApiErrorReport, signal);
}

/**
 * GET /api/sessions/:id/tools (2026-12-23) - the tool profile of one session:
 * per agent and per tool, calls and how they ended. A 404 / 409 arrives as the
 * error arm with `reason` set, like the tree's.
 */
export function fetchSessionTools(
  token: string,
  sessionId: string,
  signal?: AbortSignal,
): Promise<ApiResult<SessionToolsDto>> {
  return getJson<SessionToolsDto>(
    `/api/sessions/${encodeURIComponent(sessionId)}/tools`,
    token,
    isSessionTools,
    signal,
  );
}

/**
 * GET /api/sessions/:id/timeline (SES-5) - one page of the session's tool calls
 * by time: the newest ones, or the newest before `before`. A 404 / 409 arrives
 * as the error arm with `reason` set, like the tree's.
 */
export function fetchSessionTimeline(
  token: string,
  sessionId: string,
  before: string | null,
  signal?: AbortSignal,
): Promise<ApiResult<SessionTimelineDto>> {
  const query = before === null ? '' : `?before=${encodeURIComponent(before)}`;
  return getJson<SessionTimelineDto>(
    `/api/sessions/${encodeURIComponent(sessionId)}/timeline${query}`,
    token,
    isSessionTimeline,
    signal,
  );
}

/**
 * GET /api/sessions/:id/workflows (DIM-4) - the session's workflow runs, with
 * the agents of each phase; no runs for most sessions. A 404 / 409 arrives as
 * the error arm with `reason` set, like the tree's.
 */
export function fetchSessionWorkflows(
  token: string,
  sessionId: string,
  signal?: AbortSignal,
): Promise<ApiResult<SessionWorkflowsDto>> {
  return getJson<SessionWorkflowsDto>(
    `/api/sessions/${encodeURIComponent(sessionId)}/workflows`,
    token,
    isSessionWorkflows,
    signal,
  );
}

/**
 * GET /api/sessions/:id/durations (LAT-1) - the session's wall clock and the
 * parts of its work that carry a recorded duration. A 404 / 409 arrives as the
 * error arm with `reason` set, like the tree's.
 */
export function fetchSessionDurations(
  token: string,
  sessionId: string,
  signal?: AbortSignal,
): Promise<ApiResult<SessionDurationsDto>> {
  return getJson<SessionDurationsDto>(
    `/api/sessions/${encodeURIComponent(sessionId)}/durations`,
    token,
    isSessionDurations,
    signal,
  );
}

/**
 * GET /api/sessions/:id/git (DIM-2) - the pull requests linked to the session
 * and the git operations recorded in it. A 404 / 409 arrives as the error arm
 * with `reason` set, like the tree's.
 */
export function fetchSessionGit(
  token: string,
  sessionId: string,
  signal?: AbortSignal,
): Promise<ApiResult<SessionGitDto>> {
  return getJson<SessionGitDto>(
    `/api/sessions/${encodeURIComponent(sessionId)}/git`,
    token,
    isSessionGit,
    signal,
  );
}

/**
 * GET /api/sessions/:id/prompts (LAT-7) - the session's usage per prompt. A
 * 404 / 409 arrives as the error arm with `reason` set, like the tree's.
 */
export function fetchSessionPrompts(
  token: string,
  sessionId: string,
  signal?: AbortSignal,
): Promise<ApiResult<SessionPromptsDto>> {
  return getJson<SessionPromptsDto>(
    `/api/sessions/${encodeURIComponent(sessionId)}/prompts`,
    token,
    isSessionPrompts,
    signal,
  );
}

/**
 * GET /api/sessions/:id/messages (LAT-4) - who messaged whom in the session. A
 * 404 / 409 arrives as the error arm with `reason` set, like the tree's.
 */
export function fetchSessionMessages(
  token: string,
  sessionId: string,
  signal?: AbortSignal,
): Promise<ApiResult<SessionMessagesDto>> {
  return getJson<SessionMessagesDto>(
    `/api/sessions/${encodeURIComponent(sessionId)}/messages`,
    token,
    isSessionMessages,
    signal,
  );
}

/**
 * GET /api/sessions/:id/lineage (LAT-5) - where the session came from. A 404 /
 * 409 arrives as the error arm with `reason` set, like the tree's.
 */
export function fetchSessionLineage(
  token: string,
  sessionId: string,
  signal?: AbortSignal,
): Promise<ApiResult<SessionLineageDto>> {
  return getJson<SessionLineageDto>(
    `/api/sessions/${encodeURIComponent(sessionId)}/lineage`,
    token,
    isSessionLineage,
    signal,
  );
}

/**
 * GET /api/health (SYS-1) - the whole operational report, for the shell's
 * status strip and the System view. Kept apart from `checkHealth`, which
 * answers the two questions the token screen and the connection chip ask and
 * reads nothing else: a server too old for a field below must still unlock.
 */
export function fetchHealthReport(
  token: string,
  signal?: AbortSignal,
): Promise<ApiResult<HealthDto>> {
  return getJson<HealthDto>('/api/health', token, isHealthReport, signal);
}
