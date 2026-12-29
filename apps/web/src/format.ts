/**
 * Pure display formatters shared by the dashboard views (WP-U6..U9). All are
 * deterministic (fixed locale, injected clock) so the visual vocabulary is
 * unit-testable. Dollar figures always come from server-side ground truth;
 * these helpers only shape digits, they never estimate.
 */
import type { OpenToolCallDto } from './dto';

/**
 * A token count that is not a number at all - the counterpart of
 * `UNREADABLE_USD` below, worded the same way so the two gaps read as one
 * vocabulary.
 */
export const UNREADABLE_TOKENS = 'tokens unreadable';

/**
 * Token counts: compact from 10k up (`56.8k`, `1.2M`, `3.4B`), grouped digits
 * below.
 *
 * AMENDED 2026-09-02 (F-5): the non-finite guard is new, and the type
 * annotation is not the reason it can be dropped. Every payload reaches these
 * formatters through `body as T` in `api.ts` - an unchecked cast, with no
 * runtime schema anywhere in this app - so `tokens` is whatever the server
 * actually sent. A renamed or newly-absent field made this function throw
 * `Cannot read properties of undefined (reading 'toLocaleString')`, and with no
 * error boundary in the tree that took the WHOLE page down. `NaN` and
 * `Infinity` were the quieter half of the same hole: they did not throw, they
 * rendered - `NaN` and `InfinityM` - as if they were counts.
 *
 * `Number.isFinite` is the one predicate that covers all four (absent, null,
 * NaN, infinite) without a separate arm per shape, which matters here because
 * an arm that cannot be reached from a test is an arm this repo's coverage gate
 * rejects.
 */
export function formatTokens(tokens: number): string {
  if (!Number.isFinite(tokens)) return UNREADABLE_TOKENS;
  // PP4: `-0` is a zero, and `toLocaleString` would render it as "-0".
  const count = tokens === 0 ? 0 : tokens;
  if (count >= 10_000) return compactTokens(count);
  return count.toLocaleString('en-US');
}

/** The compact units below the top tier, smallest first. */
const PROMOTABLE_TOKEN_UNITS = [
  { divisor: 1_000, suffix: 'k' },
  { divisor: 1_000_000, suffix: 'M' },
] as const;

/**
 * Round first, then pick the unit (PP3). Choosing the unit from the raw value
 * and rounding afterwards let a count just under a boundary round UP across it
 * - 999_950 rendered as `1000.0k`, 999_950_000 as `1000.0M`. A unit is used
 * only if its ROUNDED figure stays below 1000; otherwise the count is promoted
 * to the next unit, and `B` is the top tier, which keeps counting past 1000.
 */
function compactTokens(count: number): string {
  for (const { divisor, suffix } of PROMOTABLE_TOKEN_UNITS) {
    const scaled = (count / divisor).toFixed(1);
    if (Number(scaled) < 1000) return `${scaled}${suffix}`;
  }
  return `${(count / 1_000_000_000).toFixed(1)}B`;
}

/**
 * A figure that is not a number at all. `toFixed` would happily render `NaN`
 * and `Infinity` into a currency string, and `$NaN` in one cell of a table of
 * twenty correct ones scrolls past unnoticed. Worded like the other gap
 * markers in this module - subject, then state - so it cannot be mistaken for
 * an amount.
 */
export const UNREADABLE_USD = 'cost unreadable';

/**
 * USD amounts: cents precision normally, four decimals for sub-cent amounts
 * so a real-but-tiny cost never rounds to a misleading `$0.00`. An exact zero
 * renders as `$0.00` - genuinely nothing priced, not a rounding artifact - and
 * an amount below the four-decimal floor renders as `<$0.0001` (or `>-$0.0001`)
 * so it can never round DOWN to the same string as that honest zero.
 *
 * The floor guard used to read `costUsd > 0 &&`, which protected one side of
 * zero only: `-0.00004` came out as `$-0.0000`, a non-zero amount wearing four
 * zeros and a minus sign, which reads as "essentially nothing" - precisely the
 * misreading the arm exists to prevent, arriving from the direction nobody
 * checked. The same one-sidedness sent every negative through the sub-cent arm,
 * so a -$12.50 bill printed as `$-12.5000`. Negative bills are not
 * hypothetical: the server is documented to serve them with HTTP 200 rather
 * than hide them. Branching on MAGNITUDE makes the two sides of zero symmetric,
 * which is the only way the reader can trust the shape of either.
 */
export function formatUsd(costUsd: number): string {
  if (!Number.isFinite(costUsd)) return UNREADABLE_USD;
  if (costUsd === 0) return '$0.00';
  const magnitude = Math.abs(costUsd);
  if (magnitude < 0.0001) return costUsd > 0 ? '<$0.0001' : '>-$0.0001';
  if (magnitude < 0.01) return `$${costUsd.toFixed(4)}`;
  return `$${costUsd.toFixed(2)}`;
}

/**
 * UX-19 - USD amounts in a dense table column: always cents, so the decimal
 * points of a column line up (`$0.0043` above `$1.41` does not). A non-zero
 * sub-cent amount renders as `<$0.01` (or `>-$0.01`), as ux0 specifies -
 * never `$0.00`, which stays reserved for the honest zero, and never `$0.01`,
 * which would round a tiny cost UP into a claim. The precise figure is not
 * lost: a cell that shows this shorthand carries `formatUsd` in its title
 * (see `UsdCell`). KPIs and prose keep `formatUsd`, where a single figure has
 * no column to align with.
 */
export function formatUsdDense(costUsd: number): string {
  if (!Number.isFinite(costUsd)) return UNREADABLE_USD;
  if (costUsd === 0) return '$0.00';
  if (Math.abs(costUsd) < 0.01) return costUsd > 0 ? '<$0.01' : '>-$0.01';
  return `$${costUsd.toFixed(2)}`;
}

/**
 * How far ahead of this machine's clock a timestamp may sit and still be read
 * as jitter rather than as a fault. Deliberately the same 90 s as the "just
 * now" window below, so the two sides of `nowMs` are one symmetric band
 * instead of a bounded past and an unbounded future.
 */
export const FUTURE_SKEW_TOLERANCE_MS = 90_000;

/** A timestamp further ahead of this clock than skew can explain. */
export const AHEAD_OF_CLOCK = 'ahead of this clock';

/**
 * A timestamp the server did record and this build cannot read - worded like
 * the other gap markers here, subject then state.
 *
 * Added 2026-09-23 (B2). `formatRelativeTime` answered `null` for BOTH "no
 * activity was ever recorded for this row" and "the recorded activity is a
 * string this build cannot parse", and its only caller renders `null` as the
 * words `no timestamp`. That is the server's silence spoken over the server's
 * own data: the one row in a corpus whose timestamp is corrupt reads exactly
 * like a session that has never run, and it reads that way in the column the
 * reader uses to judge freshness. The value is reachable - `isSessionList`
 * checks shape, not sanity, so any string the server sends arrives here, and
 * `live-model.ts` deliberately leaves an unreadable `lastActivityAt` in place
 * rather than overwrite it. `null` now means "nothing recorded" and nothing
 * else.
 */
export const UNREADABLE_TIMESTAMP = 'timestamp unreadable';

/**
 * Relative recency for an ISO timestamp against an injected clock. `null` in,
 * or an unparseable value, -> `null` (the caller renders the honest "no
 * timestamp" copy instead of inventing one). Small negative skew reads as
 * `just now`.
 *
 * "Small" is now enforced. The guard below is `seconds < 90` with no lower
 * bound, which meant ALL negative skew read as `just now` - ninety seconds,
 * ninety minutes or ninety days. A timestamp the app cannot reconcile with its
 * own clock was rendered as the single most reassuring answer available, which
 * is the `?? 0` mistake in the time domain. It compounds: `sortSessionsByRecency`
 * orders on the raw parse, so the row with the most corrupt timestamp floats to
 * the TOP of the live board and is labelled the freshest thing in the system.
 * This function fixes the label only - the ordering is a separate decision,
 * and an anomaly sitting at the top of the board while correctly named is not
 * obviously the wrong outcome.
 *
 * AMENDED 2026-09-23 (B2). The first paragraph described the unparseable case
 * as returning `null` "(the caller renders the honest 'no timestamp' copy
 * instead of inventing one)". That copy is honest for `iso === null` only; for
 * a value that exists and cannot be read it reports an absence the server never
 * claimed. The unparseable case returns `UNREADABLE_TIMESTAMP` now, which the
 * caller renders as-is because it is not `null`, and `null` is left meaning
 * exactly one thing.
 */
export function formatRelativeTime(iso: string | null, nowMs: number): string | null {
  if (iso === null) return null;
  const timestamp = Date.parse(iso);
  if (Number.isNaN(timestamp)) return UNREADABLE_TIMESTAMP;
  return formatRelativeMs(timestamp, nowMs);
}

/**
 * The same wording for a timestamp the caller already holds as a number - a
 * moment this app itself observed (a fetch landing), which cannot fail to
 * parse and therefore has no honest `null` to return.
 *
 * Split out so a caller with a real instant is not forced through an ISO
 * round-trip and then made to handle a `null` that cannot occur: the branch
 * would be untestable, and an untestable branch is where a wrong default goes
 * to hide.
 */
export function formatRelativeMs(timestampMs: number, nowMs: number): string {
  if (timestampMs - nowMs > FUTURE_SKEW_TOLERANCE_MS) return AHEAD_OF_CLOCK;
  const seconds = Math.floor((nowMs - timestampMs) / 1000);
  if (seconds < 90) return 'just now';
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return `${minutes}m ago`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours}h ago`;
  return `${Math.floor(hours / 24)}d ago`;
}

/**
 * True when a served string carries something a reader can actually see.
 *
 * Whitespace counts as nothing on purpose: a name of three spaces renders
 * pixel-identical to a name of none, so the two cannot be told apart on screen
 * and must not be told apart here either.
 */
export function hasVisibleText(value: string): boolean {
  return value.trim() !== '';
}

/**
 * The quoted form of a raw value this build is reporting back rather than
 * interpreting (2026-09-23, lane-P). One implementation of the punctuation,
 * because `status.ts`, `SessionsView` and `CostView` all report unrecognised
 * or unnameable values and a second module re-typing the quotes would be a
 * second source of truth for one convention.
 *
 * Note what it is NOT for. A parenthetical that states a CONDITION this build
 * wrote itself - `ABSENT_STATUS_REASON`'s "no status word sent" - must stay
 * unquoted: the quotes are what tell the reader "these are the server's own
 * bytes", and putting them round our own prose would be a small lie in the
 * one place whose job is to say where a value came from.
 */
export function quoteRawValue(raw: string): string {
  return `"${raw}"`;
}

/**
 * A served NAME, or an explicit marker when the server sent nothing visible.
 *
 * The raw value is quoted rather than paraphrased away, for the reason lane O
 * gave `unreadableDayLabel` the same shape: `""` reads as the empty string it
 * is, `"   "` shows its spaces, and a reader who has to go and ask the server
 * what it sent needs to be able to quote it back. One string rather than two
 * arms, so a caller cannot render the marker without the evidence for it.
 */
export function nameOrBlank(raw: string, subject: string): string {
  return hasVisibleText(raw) ? raw : `blank ${subject} (${quoteRawValue(raw)})`;
}

/** Session ids are UUID-ish; eight leading chars identify one on screen. */
/**
 * AMENDED 2026-09-23 (lane-P). "Eight leading chars identify one on screen"
 * was the whole contract, and it was silent about the case where there are no
 * chars to lead with. Every call site puts this string inside a `<code>`
 * element that holds nothing else, so an id of `''` - contract-valid, since
 * `dto-guards.ts` checks containers and load-bearing numbers and deliberately
 * NOT strings - rendered an empty `<code></code>`: a row whose identity column
 * is blank, beside token counts and dollar figures that are real. The reader
 * cannot tell an id the server omitted from one this page failed to print.
 */
export function shortId(id: string): string {
  if (!hasVisibleText(id)) return nameOrBlank(id, 'id');
  return id.length > 10 ? `${id.slice(0, 8)}…` : id;
}

/**
 * A session's recorded title when it holds something a reader can see, else
 * null. The DTO guards deliberately do not check strings, and a server older
 * than the field sends none, so this is the one place that decides whether
 * there is a title to print: anything but a visible string is "no title", and
 * the caller falls back to the id it always has.
 */
export function sessionTitle(title: string | null | undefined): string | null {
  return typeof title === 'string' && hasVisibleText(title) ? title : null;
}

/** The titles an answer carries for a session; an older server sends no custom one. */
export interface SessionTitles {
  /** The title Claude Code generated. */
  readonly title: string | null | undefined;
  /** The last title the person set in Claude Code. */
  readonly customTitle?: string | null | undefined;
}

/**
 * The one rule for what a session is called on every page: the title the
 * person set, else the generated one, else null, and the caller then has the
 * id alone. The server's `sessionName` is the same rule for the CLI.
 */
export function sessionName({ title, customTitle }: SessionTitles): string | null {
  return sessionTitle(customTitle) ?? sessionTitle(title);
}

/**
 * The generated title when `sessionName` shows another one in its place, else
 * null: there is nothing to add when it is already the name on screen.
 */
export function replacedTitle(titles: SessionTitles): string | null {
  const generated = sessionTitle(titles.title);
  return generated === sessionName(titles) ? null : generated;
}

/**
 * The agent name to print beside a session's name, or null when none is
 * recorded or it only repeats the name.
 */
export function sessionAgentName(
  titles: SessionTitles,
  agentName: string | null | undefined,
): string | null {
  const name = sessionTitle(agentName);
  return name === sessionName(titles) ? null : name;
}

/**
 * An agent's recorded description when it holds something a reader can see,
 * else null - the agent-node twin of `sessionTitle`, under the same rule: the
 * DTO guards do not check strings and a server older than the field sends
 * none, so anything but a visible string is "no description" and the caller
 * falls back to the type and id it always has.
 */
export function agentDescription(description: string | null | undefined): string | null {
  return typeof description === 'string' && hasVisibleText(description) ? description : null;
}

/**
 * The models an agent's usage rows name, exactly as served and in the server's
 * order (most tokens first). Anything but an array is "no model named" - the
 * DTO guards do not hold this list, and a server older than the field sends
 * none - and an entry a reader could not see is not a model name.
 */
export function agentModels(models: unknown): readonly string[] {
  if (!Array.isArray(models)) return [];
  return models.filter(
    (model): model is string => typeof model === 'string' && hasVisibleText(model),
  );
}

/** `a, b` for the models an agent ran on, or null when its usage names none. */
export function agentModelsText(models: unknown): string | null {
  const named = agentModels(models);
  return named.length === 0 ? null : named.join(', ');
}

/**
 * The description and model parts of an agent node's hover title, each led by
 * the ` - ` the title's other parts use, and each absent when there is nothing
 * to say. One implementation, because the session tree and the global DAG
 * print the same two facts about the same node.
 */
export function agentDescriptionTitlePart(description: string | null | undefined): string {
  const text = agentDescription(description);
  return text === null ? '' : ` - ${text}`;
}

export function agentModelsTitlePart(models: unknown): string {
  const text = agentModelsText(models);
  return text === null ? '' : ` - ran on ${text}`;
}

/**
 * `text` in at most `max` characters, the last one an ellipsis when it was
 * cut. Counted in code points, so a cut never lands inside a surrogate pair.
 * For a label drawn in a fixed-width slot only: wherever the full text has
 * room (a title, a list row) it is printed whole.
 */
export function truncateLabel(text: string, max: number): string {
  const points = [...text];
  if (points.length <= max) return text;
  return `${points
    .slice(0, Math.max(max - 1, 0))
    .join('')
    .trimEnd()}…`;
}

/**
 * A session with no persisted project slug is a RECORDING GAP, not a session
 * that belongs to no project - the copy says so instead of asserting absence.
 *
 * AMENDED 2026-09-23 (lane-P). The gap marker was reached through `??`, which
 * catches `null` and nothing else. A slug that is PRESENT and says nothing -
 * `''` or whitespace - passed straight through to a project column that then
 * rendered empty, which is the one outcome this function was written to
 * prevent, arrived at by a different route. Both absences are now named, and
 * they keep different words: `project unknown` is "no slug was recorded",
 * `blank project slug ("")` is "a slug was recorded and it says nothing".
 */
export function projectLabel(slug: string | null): string {
  return slug === null ? 'project unknown' : nameOrBlank(slug, 'project slug');
}

/**
 * A git branch as a reader should see it. Null is the server's statement that
 * no branch was recorded for the usage - a fact with a name, never a blank
 * cell. A recorded name passes through as written (`HEAD` included: it is what
 * git reports for a detached checkout), under the same visible-text rule as
 * `projectLabel`.
 */
export function branchLabel(gitBranch: string | null): string {
  return gitBranch === null ? 'no branch recorded' : nameOrBlank(gitBranch, 'branch name');
}

/**
 * Agent identity in one word: the subagent type when the ingest recorded one,
 * otherwise the agent type, otherwise an explicit gap marker. Never the bare
 * word "agent", which would read as a recorded fact rather than a hole.
 *
 * AMENDED 2026-09-23 (lane-P). Same `??` blindness as `projectLabel`, with a
 * second failure on top of it: a blank `subagentType` not only rendered as
 * nothing, it also SHADOWED a perfectly good `type` in the next field, turning
 * a recorded fact into a hole. The preference order is now over values a
 * reader can see, and the marker is reached only when neither field holds one.
 */
export function agentTypeLabel(subagentType: string | null, type: string | null): string {
  const named = [subagentType, type].find(
    (value): value is string => value !== null && hasVisibleText(value),
  );
  if (named !== undefined) return named;
  const raw = subagentType ?? type;
  return raw === null ? 'type unrecorded' : nameOrBlank(raw, 'type');
}

/**
 * WEB-4 / WEB-5 / WEB-7 (2026-10-10): a COUNT no real read can produce. The
 * DTO guards check that a load-bearing field is a number and nothing more, so
 * `NaN`, an infinity and a negative all reach the views as numbers - and every
 * `count > 0` gate in them is false of all three exactly as it is of a measured
 * zero. A page that keys its banner on `> 0` then renders an unreadable count
 * as "nothing to report". The two helpers give such a count one test and one
 * wording, so each view names it instead of staying silent.
 */
export function isImpossibleCount(count: number): boolean {
  return !Number.isFinite(count) || count < 0;
}

/** The words for a count {@link isImpossibleCount} rejects: `unreadable`, or the figure and why. */
export function impossibleCountText(count: number): string {
  return Number.isFinite(count) ? `${String(count)}, a count that cannot be right` : 'unreadable';
}

/*
 * R21 (UX-6, UX-8): local wall-clock helpers. Every other time on these pages
 * is relative ("5m ago") or an explicit UTC day; a reader recognising "the
 * session I ran after lunch" needs the browser's own clock. Formatted by hand
 * rather than through `toLocaleString`, so the output shape does not move with
 * the browser locale - only the values move with its timezone, which is the
 * point.
 */

/** Three letters per entry, indexed by `Date#getMonth` / `Date#getDay`. */
const MONTHS = 'JanFebMarAprMayJunJulAugSepOctNovDec';
const WEEKDAYS = 'SunMonTueWedThuFriSat';

function pad2(value: number): string {
  return String(value).padStart(2, '0');
}

/** `09:05` - the local wall-clock time of an instant. */
export function formatLocalClock(timestampMs: number): string {
  const date = new Date(timestampMs);
  return `${pad2(date.getHours())}:${pad2(date.getMinutes())}`;
}

/** Local midnight `daysBack` days before the local day holding `nowMs`. */
export function localMidnightMs(nowMs: number, daysBack = 0): number {
  const date = new Date(nowMs);
  return new Date(date.getFullYear(), date.getMonth(), date.getDate() - daysBack).getTime();
}

/**
 * A heading for the local day holding `timestampMs`: `Today`, `Yesterday`, or
 * `Fri 14 Nov 2026`. Measured in local calendar days, not 24-hour spans.
 */
export function localDayLabel(timestampMs: number, nowMs: number): string {
  const day = localMidnightMs(timestampMs);
  if (day === localMidnightMs(nowMs)) return 'Today';
  if (day === localMidnightMs(nowMs, 1)) return 'Yesterday';
  const date = new Date(timestampMs);
  const weekday = WEEKDAYS.slice(date.getDay() * 3, date.getDay() * 3 + 3);
  const month = MONTHS.slice(date.getMonth() * 3, date.getMonth() * 3 + 3);
  return `${weekday} ${String(date.getDate())} ${month} ${String(date.getFullYear())}`;
}

/** `under 1m`, `42m`, `3h 05m`, `2d 4h` - a span of elapsed time. */
export function formatDuration(spanMs: number): string {
  const minutes = Math.floor(spanMs / 60_000);
  if (minutes < 1) return 'under 1m';
  if (minutes < 60) return `${String(minutes)}m`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${String(hours)}h ${pad2(minutes % 60)}m`;
  return `${String(Math.floor(hours / 24))}d ${String(hours % 24)}h`;
}

/**
 * The "when" of a session or of one agent as one phrase: local start time, the
 * last recorded activity and the time between them, e.g. `started 09:05 · last
 * seen 09:47 · ran 42m`. "Last seen", not "ended": the instant is the last
 * record that named it, and a working agent has one too. A start on another
 * local day than `nowMs` carries that day, and so does an end on another day
 * than its start. `null` when the start is not recorded; an unreadable start
 * says so; a missing, unreadable or earlier-than-start last activity drops the
 * end and the duration rather than inventing them.
 */
export function sessionWhenText(
  startedAt: string | null,
  lastActivityAt: string | null,
  nowMs: number,
): string | null {
  if (startedAt === null) return null;
  const start = Date.parse(startedAt);
  if (Number.isNaN(start)) return `start ${UNREADABLE_TIMESTAMP}`;
  const day = localDayLabel(start, nowMs);
  const started = `started ${day === 'Today' ? '' : `${day} `}${formatLocalClock(start)}`;
  const last = lastActivityAt === null ? Number.NaN : Date.parse(lastActivityAt);
  if (Number.isNaN(last) || last < start) return started;
  const lastDay = localDayLabel(last, nowMs);
  const seen = `last seen ${lastDay === day ? '' : `${lastDay} `}${formatLocalClock(last)}`;
  return `${started} · ${seen} · ran ${formatDuration(last - start)}`;
}

/** The tool of an open call as a reader should see it. */
export function openCallTool(tool: string | null): string {
  return tool === null ? 'an unnamed tool' : nameOrBlank(tool, 'tool name');
}

/**
 * How long an open call has been unanswered, or `null` when its instant is
 * missing, unreadable or later than this clock: none of those is a duration.
 */
export function openCallElapsed(calledAt: string | null, nowMs: number): string | null {
  const start = calledAt === null ? Number.NaN : Date.parse(calledAt);
  return start <= nowMs ? formatDuration(nowMs - start) : null;
}

/**
 * ST-2: what a working agent is inside, e.g. `in Bash since 10:03 (4m)`. An
 * agent with several unanswered calls names the latest and counts the rest. A
 * call without a usable instant says so instead of dropping the "since".
 *
 * ST-3: an agent with an open question to the user says that instead, with the
 * question's own instant, whichever call is the latest.
 */
export function openCallText(
  call: Pick<OpenToolCallDto, 'tool' | 'calledAt' | 'openCount' | 'waitingOnUser' | 'waitingSince'>,
  nowMs: number,
): string {
  const calledAt = call.waitingOnUser ? call.waitingSince : call.calledAt;
  const start = calledAt === null ? Number.NaN : Date.parse(calledAt);
  const elapsed = openCallElapsed(calledAt, nowMs);
  const day = Number.isNaN(start) ? '' : localDayLabel(start, nowMs);
  const since = Number.isNaN(start)
    ? `, call ${calledAt === null ? 'time not recorded' : UNREADABLE_TIMESTAMP}`
    : ` since ${day === 'Today' ? '' : `${day} `}${formatLocalClock(start)}`;
  const others = call.openCount - 1;
  const what = call.waitingOnUser ? 'waiting for your answer' : `in ${openCallTool(call.tool)}`;
  return `${what}${since}${elapsed === null ? '' : ` (${elapsed})`}${
    others > 0 ? `, and ${String(others)} more open call${others === 1 ? '' : 's'}` : ''
  }`;
}
