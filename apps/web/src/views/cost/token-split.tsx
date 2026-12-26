/**
 * The token split columns of the per-model, per-day and per-project tables:
 * input, output, cache write and cache read tokens, and the cache-hit ratio.
 *
 * The ratio is printed as the server computed it. The page's own arithmetic is
 * one sum: the two cache-write buckets differ in lifetime, not in what they
 * are, so they share a column here and stay apart in the CSV files.
 */
import type { ProjectCostDto } from '../../dto';
import { formatTokens } from '../../format';
import { shareText } from './LeakagePanel';
import { SortableTh, type TableSort } from './table-controls';

type SplitRow = Pick<ProjectCostDto, 'tokenSplit' | 'cacheHitRatio'>;

function cacheWrite({ tokenSplit }: SplitRow): number {
  return tokenSplit.cacheWrite5m + tokenSplit.cacheWrite1h;
}

/** The sort values. A row with no ratio goes last whichever way the sort runs. */
export const SPLIT_COLUMNS = {
  input: (row: SplitRow) => row.tokenSplit.input,
  output: (row: SplitRow) => row.tokenSplit.output,
  cacheWrite,
  cacheRead: (row: SplitRow) => row.tokenSplit.cacheRead,
  cacheHit: (row: SplitRow) => row.cacheHitRatio,
};

const HEADINGS = [
  ['input', 'Input'],
  ['output', 'Output'],
  ['cacheWrite', 'Cache write'],
  ['cacheRead', 'Cache read'],
  ['cacheHit', 'Cache hit'],
] as const;

export function SplitHeaders<Column extends string>({
  sort,
}: {
  readonly sort: TableSort<Column | keyof typeof SPLIT_COLUMNS>;
}) {
  return HEADINGS.map(([column, heading]) => (
    <SortableTh key={column} sort={sort} column={column} numeric>
      {heading}
    </SortableTh>
  ));
}

export function SplitCells({ row }: { readonly row: SplitRow }) {
  return (
    <>
      <td className="num">{formatTokens(row.tokenSplit.input)}</td>
      <td className="num">{formatTokens(row.tokenSplit.output)}</td>
      <td className="num">{formatTokens(cacheWrite(row))}</td>
      <td className="num">{formatTokens(row.tokenSplit.cacheRead)}</td>
      {row.cacheHitRatio === null ? (
        <td className="num muted">not available</td>
      ) : (
        <td className="num">{shareText(row.cacheHitRatio, 1)}</td>
      )}
    </>
  );
}

/** What the columns mean, in one line above the first table that has them. */
export function SplitNote() {
  return (
    <p className="muted">
      Tokens = input + output + cache write + cache read. Cache hit = cache read / (input + cache
      write + cache read).
    </p>
  );
}
