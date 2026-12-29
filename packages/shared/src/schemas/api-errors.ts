/**
 * `GET /api/errors` - the failed API attempts Claude Code recorded in the
 * transcripts (2026-12-22).
 *
 * Not to be confused with `ApiErrorSchema` in `common.ts`, which is the
 * uniform `{ error }` body of THIS server's non-2xx answers. The names here
 * all carry `ApiErrorReport`/`ApiErrorKind`/... so the two never meet.
 *
 * WHAT A ROW IS. Claude Code appends a `type: 'system'`, `subtype: 'api_error'`
 * record to the transcript each time a request to the model API fails, before
 * it retries. So every figure below counts FAILED ATTEMPTS, not failed
 * requests: one request that failed three times and then went through is three
 * attempts. `basis` says so in the payload itself.
 *
 * WHAT IS NOT HERE. No message text: the record's `error.message` and friends
 * are never stored. Only the enumerated fields - the HTTP status, the
 * connection error word, the network-down flag, the retry source word and the
 * retry counters - each null when the record did not carry it.
 */
import { Type, type Static } from '@sinclair/typebox';
import { nullable } from './common';
import { CostCoverageSchema } from './cost';

/** Caps for the `recent` list (`recentN`). */
export const DEFAULT_API_ERROR_RECENT_N = 20;
export const MAX_API_ERROR_RECENT_N = 100;

/** Cap on `kinds`: the most frequent first; `kindCount` is the uncut population. */
export const MAX_API_ERROR_KINDS = 50;

/**
 * Cap on `perHour`, in hours that HAVE an attempt: 93 days of a failing hour
 * every hour. The newest hours are kept; `perHourTruncated` says when the
 * series was cut, and a dashboard that asks for a week never meets the cap.
 */
export const MAX_API_ERROR_HOURS = 2232;

/**
 * The scope the report was asked for and answered in, echoed like the cost
 * summary's: UTC calendar days, both inclusive, null for no bound; an exact
 * project slug, null for every project.
 */
export const ApiErrorScopeSchema = Type.Object(
  {
    from: nullable(Type.String()),
    to: nullable(Type.String()),
    project: nullable(Type.String()),
  },
  { additionalProperties: false },
);

export type ApiErrorScopeDto = Static<typeof ApiErrorScopeSchema>;

/**
 * Attempts split by what the API said, for a timeline that can tell "the API
 * pushed back" from "the machine was offline".
 *
 * - `http429`: HTTP 429, which the Claude API answers when a rate limit is hit.
 * - `http529`: HTTP 529, which it answers when it is overloaded.
 * - `httpOther`: any other HTTP status.
 * - `connection`: no HTTP status, a connection error word recorded instead
 *   (the request never got an answer: DNS, a refused or reset socket, ...).
 * - `unclassified`: neither was recorded.
 *
 * The five always add up to the attempts they split.
 */
export const ApiErrorClassCountsSchema = Type.Object(
  {
    http429: Type.Integer({ minimum: 0 }),
    http529: Type.Integer({ minimum: 0 }),
    httpOther: Type.Integer({ minimum: 0 }),
    connection: Type.Integer({ minimum: 0 }),
    unclassified: Type.Integer({ minimum: 0 }),
  },
  { additionalProperties: false },
);

export type ApiErrorClassCountsDto = Static<typeof ApiErrorClassCountsSchema>;

export const ApiErrorTotalsSchema = Type.Object(
  {
    /** Failed attempts in scope. */
    attempts: Type.Integer({ minimum: 0 }),
    /** Sessions with at least one failed attempt in scope. */
    sessions: Type.Integer({ minimum: 0 }),
    /** Earliest and latest attempt in scope (canonical instants); null when there is none. */
    firstAt: nullable(Type.String()),
    lastAt: nullable(Type.String()),
  },
  { additionalProperties: false },
);

export type ApiErrorTotalsDto = Static<typeof ApiErrorTotalsSchema>;

/** One kind of failure: a recorded (status, connection word) pair. */
export const ApiErrorKindSchema = Type.Object(
  {
    /** The HTTP status; null when the attempt got no HTTP answer recorded. */
    status: nullable(Type.Integer()),
    /** The connection error word; null when none was recorded. */
    connectionCode: nullable(Type.String()),
    attempts: Type.Integer({ minimum: 0 }),
    /** Of those, the attempts Claude Code itself flagged as "network down". */
    networkDown: Type.Integer({ minimum: 0 }),
    /** The latest attempt of this kind in scope. */
    lastAt: Type.String(),
  },
  { additionalProperties: false },
);

export type ApiErrorKindDto = Static<typeof ApiErrorKindSchema>;

/** One UTC hour with at least one failed attempt. Hours with none are not listed. */
export const ApiErrorHourSchema = Type.Object(
  {
    /** Start of the UTC hour, `YYYY-MM-DDTHH:00:00.000Z`. */
    hour: Type.String(),
    attempts: Type.Integer({ minimum: 0 }),
    ...ApiErrorClassCountsSchema.properties,
  },
  { additionalProperties: false },
);

export type ApiErrorHourDto = Static<typeof ApiErrorHourSchema>;

/** One failed attempt, newest first in `recent`. */
export const ApiErrorEventSchema = Type.Object(
  {
    /** The transcript record's `uuid`. */
    id: Type.String(),
    occurredAt: Type.String(),
    sessionId: Type.String(),
    /** The session's title, or null - see `SessionTitleSchema`. */
    sessionTitle: nullable(Type.String()),
    /** The title the person gave it, or null - see `SessionCustomTitleSchema`. */
    sessionCustomTitle: nullable(Type.String()),
    projectSlug: nullable(Type.String()),
    /** The agent whose transcript recorded it; the session id for the main agent. */
    agentId: Type.String(),
    /** The agent row's `type` / `subagent_type` / description; null when not recorded. */
    agentType: nullable(Type.String()),
    subagentType: nullable(Type.String()),
    agentDescription: nullable(Type.String()),
    status: nullable(Type.Integer()),
    connectionCode: nullable(Type.String()),
    networkDown: nullable(Type.Boolean()),
    /** The retry source word Claude Code recorded (e.g. which retry loop logged it). */
    source: nullable(Type.String()),
    retryAttempt: nullable(Type.Integer({ minimum: 0 })),
    maxRetries: nullable(Type.Integer({ minimum: 0 })),
    retryInMs: nullable(Type.Integer({ minimum: 0 })),
  },
  { additionalProperties: false },
);

export type ApiErrorEventDto = Static<typeof ApiErrorEventSchema>;

/** `GET /api/errors` response. */
export const ApiErrorReportSchema = Type.Object(
  {
    /** Every figure counts failed attempts, never requests (see the module doc). */
    basis: Type.Literal('failed-attempts'),
    scope: ApiErrorScopeSchema,
    totals: ApiErrorTotalsSchema,
    /** `totals.attempts` split by class; adds up to it. */
    classes: ApiErrorClassCountsSchema,
    /** The `MAX_API_ERROR_KINDS` most frequent kinds in scope - a slice when `kindCount` is larger. */
    kinds: Type.Array(ApiErrorKindSchema),
    kindCount: Type.Integer({ minimum: 0 }),
    /** Every UTC hour in scope with an attempt, oldest first (capped, newest kept). */
    perHour: Type.Array(ApiErrorHourSchema),
    perHourTruncated: Type.Boolean(),
    /** The `recentN` newest attempts in scope. */
    recent: Type.Array(ApiErrorEventSchema),
    /**
     * Sessions the ingest could not read (or read only at an older extent), as
     * on the cost summary: their failed attempts are missing or out of date
     * here. Always corpus-wide; omitted when the server has no ingest seam.
     */
    coverage: Type.Optional(CostCoverageSchema),
  },
  { additionalProperties: false },
);

export type ApiErrorReportDto = Static<typeof ApiErrorReportSchema>;
