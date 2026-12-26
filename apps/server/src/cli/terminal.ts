/**
 * Served values as terminal text. Figures are printed as served; nothing here
 * adds, estimates or rounds a figure into another meaning.
 */

/**
 * `text` with every character removed that could move the cursor, recolor the
 * terminal or reorder the line. The API already serves labels under the label
 * storage rule (`ingest/label.ts`); a project slug, a model or a session id has
 * no such rule, and this is the last step before the terminal.
 */
export function plainText(text: string): string {
  return text.replace(/[\p{Cc}\p{Zl}\p{Zp}]+/gu, ' ').replace(/\p{Cf}+/gu, '');
}

/** `value` as JSON with the same characters escaped: the data is whole, the terminal is safe. */
export function jsonLines(value: unknown): string[] {
  return JSON.stringify(value, null, 2)
    .replace(/[\u007f-\u009f\p{Cf}\p{Zl}\p{Zp}]/gu, (character) =>
      character
        .split('')
        .map((unit) => `\\u${unit.charCodeAt(0).toString(16).padStart(4, '0')}`)
        .join(''),
    )
    .split('\n');
}

export function formatCount(count: number): string {
  return count.toLocaleString('en-US');
}

/** Cents, or four decimals below a cent, so that a small cost never reads as `$0.00`. */
function formatUsd(costUsd: number): string {
  if (costUsd > 0 && costUsd < 0.0001) {
    return '<$0.0001';
  }
  const digits = costUsd > 0 && costUsd < 0.01 ? 4 : 2;
  return `$${costUsd.toLocaleString('en-US', { minimumFractionDigits: digits, maximumFractionDigits: digits })}`;
}

export interface Usage {
  readonly tokens: number;
  readonly costUsd: number;
  readonly unpricedTokens: number;
  /** Usage is known to be missing from the figures, so the real ones are higher. */
  readonly incomplete: boolean;
}

export function tokensCell({ tokens, incomplete }: Usage): string {
  return `${incomplete ? '>=' : ''}${formatCount(tokens)}`;
}

/** Tokens without a price carry no dollars, so a cost beside them is a lower bound too. */
export function costCell({ costUsd, unpricedTokens, incomplete }: Usage): string {
  if (unpricedTokens > 0 && costUsd === 0) {
    return 'no price';
  }
  return `${incomplete || unpricedTokens > 0 ? '>=' : ''}${formatUsd(costUsd)}`;
}

/** The legend for the marks the two cells above can print; empty when none was. */
export function usageLegend(rows: readonly Usage[]): string[] {
  return [
    ...(rows.some((row) => row.incomplete || (row.unpricedTokens > 0 && row.costUsd > 0))
      ? ['>= the real figure is higher: usage is missing from it, or some tokens have no price']
      : []),
    ...(rows.some((row) => row.unpricedTokens > 0 && row.costUsd === 0)
      ? ['no price: no price is known for the tokens, so no cost is given']
      : []),
  ];
}

export interface Column {
  readonly title: string;
  readonly align?: 'right';
}

/** Rows under their column titles, in the given order. A missing value is `-`. */
export function table(
  columns: readonly Column[],
  rows: readonly (readonly (string | null)[])[],
): string[] {
  const cells = [
    columns.map(({ title }) => title),
    ...rows.map((row) => row.map((cell) => (cell === null ? '-' : plainText(cell)))),
  ];
  const widths = columns.map((_, index) => Math.max(...cells.map((row) => row[index]!.length)));
  return cells.map((row) =>
    columns
      .map(({ align }, index) =>
        align === 'right'
          ? row[index]!.padStart(widths[index]!)
          : row[index]!.padEnd(widths[index]!),
      )
      .join('  ')
      .trimEnd(),
  );
}
