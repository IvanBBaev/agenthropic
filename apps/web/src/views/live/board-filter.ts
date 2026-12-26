/**
 * What the Live board is asked for, and how it says so (LIV-1, 2026-12-26).
 *
 * The board is ONE read of `/api/sessions`. "Show more" asks the next read for
 * more rows instead of appending an offset page: every card then has the same
 * age, and a session that moved between two pages while the stream was running
 * can be neither listed twice nor missed. The server answers at most
 * BOARD_ROWS_MAX rows, so past that a narrower filter is the only way on.
 */
import type { AgentStatus } from '../../dto';
import { STATUS_META } from '../status';

/** Rows of the first read, and what each "show more" adds. */
export const SESSION_LIMIT = 50;

/**
 * The most rows one read can return: the server's MAX_PAGE_LIMIT, mirrored
 * because this bundle takes the shared package type-only (see dto.ts).
 */
export const BOARD_ROWS_MAX = 200;

export interface BoardFilter {
  readonly search: string;
  readonly status: AgentStatus | '';
  /** The exact project slug. */
  readonly project: string;
}

export const NO_BOARD_FILTER: BoardFilter = { search: '', status: '', project: '' };

/** What one read asks the server for. */
export interface BoardQuery {
  readonly filter: BoardFilter;
  readonly limit: number;
}

export const FIRST_BOARD_QUERY: BoardQuery = { filter: NO_BOARD_FILTER, limit: SESSION_LIMIT };

/** The same filter with one more step of rows, up to the server's cap. */
export function moreRows(query: BoardQuery): BoardQuery {
  return { ...query, limit: Math.min(query.limit + SESSION_LIMIT, BOARD_ROWS_MAX) };
}

/** " matching “abc” with status error in project x", ready to follow a noun; '' when unfiltered. */
export function boardFilterText(filter: BoardFilter): string {
  const search = filter.search === '' ? '' : ` matching “${filter.search}”`;
  const status = filter.status === '' ? '' : ` with status ${STATUS_META[filter.status].label}`;
  const project = filter.project === '' ? '' : ` in project ${filter.project}`;
  return search + status + project;
}

/**
 * The line above the cards: how much of what was asked for they are.
 *
 * A2 (2026-09-23). This was a two-way test, and `>` is not a total partition
 * of two served numbers. `dto-guards.ts` checks that `total` is a number, not
 * that it is a sane one, so a `total` that arrives NaN or Infinity fails `>`
 * as quietly as an equal one does - and the else arm is an ASSERTION: "1
 * session, most recent first." says this board holds the corpus. A page of 50
 * rows then presents itself as the whole database while the figure that would
 * have contradicted it is the one that could not be read.
 *
 * `total < rows` is the same contradiction CV-5 states at the foot of the cost
 * table: the server cannot serve more rows than it counts, so a payload that
 * does is disagreeing with itself, and the view says so rather than picking
 * the number it prefers.
 *
 * ST-3: with `waitingFirst` the board opens with the sessions that wait for an
 * answer, so the order it claims says so.
 */
export function boardScopeText(
  rows: number,
  total: number,
  filter: BoardFilter,
  waitingFirst: boolean,
): string {
  const order = waitingFirst
    ? 'waiting for your answer first, then most recent'
    : 'most recent first';
  const sentence = `${order.charAt(0).toUpperCase()}${order.slice(1)}.`;
  const matching = boardFilterText(filter);
  if (!Number.isFinite(total)) {
    const whole = matching === '' ? 'the whole corpus' : `every session${matching}`;
    return `${sentence} The session count served with these rows came back unreadable, so whether this page is ${whole} or a slice of it is unknown.`;
  }
  if (total > rows) {
    return `Showing ${String(rows)} of ${String(total)} sessions${matching} (${order}).`;
  }
  if (total < rows) {
    return `${sentence} These rows outnumber the ${String(total)} sessions${matching} the same read counts, so the served rows and the served count disagree.`;
  }
  return `${String(rows)} session${rows === 1 ? '' : 's'}${matching}, ${order}.`;
}
