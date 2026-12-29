/**
 * What makes the cost tables workable (CST-1, 2026-12-26): column sorting, and
 * the "show more" control of the three tables the server cuts to a top N.
 *
 * Two rules hold for every table. The order a table opens in is the SERVED
 * order, and the third click on a column brings it back - the ranking the
 * server made is never lost. And sorting reorders only the rows the page
 * holds: on a table that lists the top of a longer ranking, the smallest row
 * on screen is not the smallest one there is, so the control below it says so.
 */
import { useState, type ReactNode } from 'react';

/** What a row sorts by. `null` is "nothing readable here" and always goes last. */
export type SortValue = number | string | null;

type SortDirection = 'ascending' | 'descending';

interface SortState<Column extends string> {
  readonly column: Column;
  readonly direction: SortDirection;
}

/** One table's sorting, as its header cells need it. */
export interface TableSort<Column extends string> {
  /** The applied sort, or `null` while the rows are in the served order. */
  readonly state: SortState<Column> | null;
  /** Step a column: its first direction, then the other, then the served order. */
  readonly step: (column: Column, first: SortDirection) => void;
}

/** A value no order can place: absent, blank, or a number that is not finite. */
function isUnsortable(value: SortValue): value is null {
  if (value === null) return true;
  return typeof value === 'number' ? !Number.isFinite(value) : value.trim() === '';
}

/**
 * The rows in one column's order. Equal rows keep their served order (the
 * native sort is stable), and a row without a readable value goes last in BOTH
 * directions: reversing a column must not present an unreadable cost as the
 * largest or the smallest one.
 */
export function sortRows<Row>(
  rows: readonly Row[],
  valueOf: (row: Row) => SortValue,
  direction: SortDirection,
): readonly Row[] {
  const sign = direction === 'ascending' ? 1 : -1;
  return [...rows].sort((left, right) => {
    const a = valueOf(left);
    const b = valueOf(right);
    if (isUnsortable(a) || isUnsortable(b))
      return Number(isUnsortable(a)) - Number(isUnsortable(b));
    // A column holds one type, so the text branch is reached by text only.
    return (
      sign *
      (typeof a === 'number' && typeof b === 'number'
        ? a - b
        : String(a).localeCompare(String(b), 'en'))
    );
  });
}

/**
 * The rows in the reader's order, and the handle the header cells turn.
 *
 * `fallback` is the order of a table the reader has not sorted; null keeps the
 * served order. It is reported in `sort.state` like a chosen one, so the header
 * shows it and no caption claims the served order (CST-4: tokens first).
 */
export function useTableSort<Row, Column extends string>(
  rows: readonly Row[],
  columns: Readonly<Record<Column, (row: Row) => SortValue>>,
  fallback: SortState<NoInfer<Column>> | null = null,
): { readonly sorted: readonly Row[]; readonly sort: TableSort<Column> } {
  const [chosen, setChosen] = useState<SortState<Column> | null>(null);
  const state = chosen ?? fallback;
  const step = (column: Column, first: SortDirection) =>
    setChosen((previous) => {
      const current = previous ?? fallback;
      if (current?.column !== column) return { column, direction: first };
      if (current.direction !== first) return null;
      return { column, direction: first === 'ascending' ? 'descending' : 'ascending' };
    });
  return {
    sorted: state === null ? rows : sortRows(rows, columns[state.column], state.direction),
    sort: { state, step },
  };
}

/**
 * A header cell that sorts its column. The applied direction is `aria-sort` on
 * the cell - which is also what the stylesheet draws the arrow from - so the
 * column keeps its plain name. Numbers open largest first, text A to Z.
 */
export function SortableTh<Column extends string>({
  sort,
  column,
  numeric = false,
  children,
}: {
  readonly sort: TableSort<Column>;
  readonly column: Column;
  readonly numeric?: boolean;
  readonly children: ReactNode;
}) {
  return (
    <th
      className={numeric ? 'num' : undefined}
      aria-sort={sort.state?.column === column ? sort.state.direction : undefined}
    >
      <button
        type="button"
        className="sort-button"
        onClick={() => sort.step(column, numeric ? 'descending' : 'ascending')}
      >
        {children}
      </button>
    </th>
  );
}

/** How many rows of a top-N table the page asks for, and how to ask for others. */
export interface RowBudget {
  /** The size last asked for. */
  readonly requested: number;
  /** Whether that read has not answered yet; the rows on screen are the previous ones. */
  readonly pending: boolean;
  readonly onRequest: (size: number) => void;
}

/**
 * The control under a top-N table. It doubles the size until the whole ranking
 * is listed or the server's own limit is reached, and says which of the two
 * stopped it; "show fewer" goes back to the size the page opens with.
 */
export function ShowMore({
  noun,
  listed,
  total,
  base,
  cap,
  budget,
  sorted,
}: {
  /** The plural the rows are counted in. */
  readonly noun: string;
  readonly listed: number;
  readonly total: number;
  readonly base: number;
  /** The most rows the server returns for this table. */
  readonly cap: number;
  readonly budget: RowBudget;
  /** Whether the reader has sorted the table. */
  readonly sorted: boolean;
}) {
  const hidden = total > listed;
  if (!hidden && listed <= base) return null;
  const next = Math.min(budget.requested * 2, cap);
  return (
    <p className="muted table-more" data-testid={`more-${noun}`}>
      {hidden && budget.requested < cap && (
        <button type="button" onClick={() => budget.onRequest(next)}>
          Show {Math.min(next, total)} of {total} {noun}
        </button>
      )}
      {listed > base && (
        <button type="button" onClick={() => budget.onRequest(base)}>
          Show only the top {base} {noun}
        </button>
      )}
      {budget.pending && <span role="status">Reading the {noun}…</span>}
      {hidden && budget.requested >= cap && !budget.pending && (
        <span>
          The server lists at most {cap} {noun} here.
        </span>
      )}
      {hidden && sorted && (
        <span>
          Sorted within the {listed} {noun} listed, not all {total}.
        </span>
      )}
    </p>
  );
}
