/**
 * CSV and JSON export of the cost page (2026-12-22): the files behind the
 * "Download ..." controls, built from the served summary alone. Pure - no DOM,
 * no clock - so every byte of every file is pinned by test/cost-export.test.ts;
 * the one impure step, handing the text to the browser, lives in
 * ExportControls.tsx.
 *
 * What a file is, and why:
 *
 *  - **The JSON file is the summary as served**: `GET /api/cost/summary`'s
 *    body, parsed and written back out pretty-printed. The parsed body is the
 *    payload unchanged (api.ts casts it after the guards and transforms
 *    nothing), so only whitespace and number spelling can differ from the
 *    bytes on the wire. Every qualifier the page prints - the scope, the
 *    population behind each slice, the honesty counts, the coverage - is in
 *    it, which is why it is the export for anyone who needs the whole picture.
 *
 *  - **A CSV file is one table** with a header row, RFC 4180 quoting (a field
 *    holding a comma, a double quote, CR or LF is quoted, inner quotes
 *    doubled) and CRLF line ends, the last line included. UTF-8, no byte order
 *    mark: a BOM helps one spreadsheet and turns the first column name into
 *    `\uFEFFsession_id` for every machine reader.
 *
 *  - **Numbers are machine-readable numbers.** Dollars are decimal USD as
 *    served (`0.0043`, never `<$0.01` or `$1.2k`), counts are integers, and an
 *    exponent JavaScript would print (`1e-7`) is written out (`0.0000001`).
 *    `-0` is `0`. A NEGATIVE figure - impossible for every column here, the
 *    schema says `minimum: 0` - is written as served (`-0.5`): the page prints
 *    such a figure too, and an export that quietly fixed it would hide the
 *    fault the page discloses. A NON-FINITE figure (absent, NaN, infinite -
 *    reachable only through a client-side fault, as JSON has no NaN) is the
 *    word `unreadable`, the page's own wording for such a count: never an
 *    empty cell, which would read as "no figure recorded", and never `0`.
 *
 *  - **null is an empty cell**, and where the page shows a qualifier for a
 *    null the file has an explicit column, because an empty cell cannot tell
 *    null from a blank string: `project_recorded` ("project unknown"),
 *    `branch_recorded` ("no branch recorded"), `day_kind` (`utc-day`,
 *    `undated` for the server's `unknown` day, `unreadable` for a day string
 *    that is not a date - written as served, so it can be quoted back), and
 *    the per-session `partial` / `usage_records_dropped` badges.
 *    `unpriced_tokens` sits beside every `cost_usd`, as on the page: the
 *    dollars do not include those tokens.
 *
 *  - **The token split follows the figures it splits** in the
 *    per-model, per-day and per-project files. The two cache-write buckets are
 *    two columns, and `cache_hit_ratio` is the served fraction (0 to 1), empty
 *    where the page says "not available".
 *
 *  - **`cost_basis` is the last column of every CSV file**: what the row's
 *    dollars are, in the page's own labels (`API bill`, `API-equivalent`,
 *    `payment not recorded`, `mixed, not a bill`). Empty for a row with no
 *    tokens, which has no dollars to label.
 *
 *  - **Formula injection is guarded.** Session titles, branch names, model
 *    names and project slugs are free text read off transcripts, and a
 *    spreadsheet runs a cell that starts with `=`, `+`, `-` or `@` (or a tab
 *    or CR, which some strip before looking) as a formula. Such a TEXT cell
 *    gets a leading `'`. That includes every real project slug - Claude Code
 *    names a project directory `-Users-...` - so a slug cell reads
 *    `'-Users-...`: the cost of the guard, paid in the open. Numbers are not
 *    text and are never prefixed, so `-0.5` stays a number.
 *
 *  - **A slice says so in its file name.** Top sessions and the per-branch
 *    breakdown are the costliest N of a population, and when the server says
 *    there are more (`hasMore`) the name carries `top-5-of-51` and so does the
 *    control's label. Considered and rejected: a trailing note row (it breaks
 *    every parser and is the row a sort moves first) and a `notes` column (the
 *    same sentence on every row, carried along by filters and sorts as if it
 *    were data). The name is the one place a spreadsheet shows before the
 *    first cell, it travels with the file, and it leaves every row a row. A
 *    whole table has no slice part - `sessions`, not `top-sessions`, so a
 *    complete list is not named like a slice.
 *
 *  - **The scope is in every file name** - the UTC day window and, where the
 *    table is narrowed by it, the project - sanitised to `[A-Za-z0-9._-]`.
 *    The per-project table is NOT narrowed by the project filter (it is the
 *    list a project is picked from), so its name carries the window only: a
 *    name ending in a project would claim the other projects' rows are that
 *    project's. Nothing in a file comes from anywhere but the summary, so the
 *    access token cannot reach one.
 *
 * A table the page does not render has nothing to export: no rows means no
 * control (the page's own sentence says why), and a withheld branch breakdown
 * (`branches: null`) yields no file at all.
 */
import type {
  BranchBreakdownDto,
  BranchCostDto,
  CostScopeDto,
  CostSummaryDto,
  DailyCostDto,
  ModelUsageCostDto,
  ProjectCostDto,
  SessionCostDto,
} from '../../dto';
import { isReadableDay } from '../cost-windows';
import { BASIS_LABEL, basisOfKind, basisOfTokens } from './money-basis';

/** One cell before it is written: text is guarded, a number is formatted. */
export type CsvValue = string | number | boolean | null;

/** A file the page offers for download. */
export interface ExportFile {
  readonly fileName: string;
  readonly mimeType: string;
  readonly content: string;
}

/**
 * A table's CSV, with what its control needs to say about it: how many rows
 * it holds and, for a slice, the population they were cut from.
 */
export interface CsvExport extends ExportFile {
  readonly rows: number;
  /** Non-null only when the server says the table is a slice (`hasMore`). */
  readonly sliceOf: number | null;
}

export const CSV_MIME = 'text/csv;charset=utf-8';
export const JSON_MIME = 'application/json;charset=utf-8';

/** What a non-finite number is written as - see the module header. */
export const UNREADABLE_CELL = 'unreadable';

/** The prefix every export's file name starts with. */
const FILE_PREFIX = 'agenthropic-cost';

/** Characters a spreadsheet may read as the start of a formula. */
const FORMULA_LEAD = /^[=+\-@\t\r]/;

/** Characters that force RFC 4180 quoting. */
const NEEDS_QUOTES = /[",\r\n]/;

/**
 * Writes out the exponent of an exponent-notation number. JavaScript's own
 * `String` is the shortest round-trip spelling and is kept whenever it has no
 * exponent; the formatter only ever sees a figure below 1e-6 or from 1e21 up.
 */
const PLAIN = new Intl.NumberFormat('en-US', { useGrouping: false, maximumFractionDigits: 100 });

/**
 * A number as a spreadsheet and a parser both read it. Below 1e-100 the
 * exponent stays (`5e-324`): a hundred decimals is the formatter's limit, and
 * rounding a non-zero figure to `0` would be the one wrong answer.
 */
export function plainNumber(value: number): string {
  if (!Number.isFinite(value)) return UNREADABLE_CELL;
  const text = String(value);
  if (!text.includes('e') || Math.abs(value) < 1e-100) return text;
  return PLAIN.format(value);
}

/** One field, guarded and quoted - see the module header. */
export function csvCell(value: CsvValue): string {
  if (value === null) return '';
  if (typeof value === 'number') return plainNumber(value);
  if (typeof value === 'boolean') return value ? 'true' : 'false';
  const guarded = FORMULA_LEAD.test(value) ? `'${value}` : value;
  return NEEDS_QUOTES.test(guarded) ? `"${guarded.replaceAll('"', '""')}"` : guarded;
}

/** A whole CSV document: the header, then one line per row, CRLF throughout. */
export function toCsv(header: readonly string[], rows: readonly (readonly CsvValue[])[]): string {
  return [header, ...rows].map((row) => `${row.map(csvCell).join(',')}\r\n`).join('');
}

/** A part of a file name: only `[A-Za-z0-9._-]`, no leading or trailing `.`/`-`. */
export function fileNamePart(raw: string): string {
  return raw
    .replace(/[^A-Za-z0-9._-]+/g, '-')
    .replace(/-{2,}/g, '-')
    .slice(0, 60)
    .replace(/^[.-]+|[.-]+$/g, '');
}

/**
 * The day window as a file-name part: `all-time`, one day, `from_to`, or an
 * open end named as such.
 */
function windowPart(scope: CostScopeDto): string {
  const { from, to } = scope;
  if (from === null && to === null) return 'all-time';
  if (from === null) return `to-${String(to)}`;
  if (to === null) return `from-${from}`;
  return from === to ? from : `${from}_${to}`;
}

/**
 * The scope part of a file name. `withProject` is false for the per-project
 * table, which the project filter does not narrow. A slug that sanitises to
 * nothing is still named, so a chosen project never vanishes from the name.
 */
export function scopePart(scope: CostScopeDto, withProject: boolean): string {
  const window = fileNamePart(windowPart(scope));
  if (!withProject || scope.project === null) return window;
  return `${window}-${fileNamePart(scope.project) || 'project'}`;
}

function fileName(table: string, slice: string | null, scope: string, extension: string): string {
  return `${[FILE_PREFIX, table, slice, scope].filter((part) => part !== null).join('-')}.${extension}`;
}

function csvExport(
  table: string,
  scope: string,
  header: readonly string[],
  rows: readonly (readonly CsvValue[])[],
  slice: { readonly hasMore: boolean; readonly count: number },
): CsvExport {
  const sliceOf = slice.hasMore ? slice.count : null;
  return {
    fileName: fileName(
      table,
      sliceOf === null ? null : `top-${String(rows.length)}-of-${String(sliceOf)}`,
      scope,
      'csv',
    ),
    mimeType: CSV_MIME,
    content: toCsv(header, rows),
    rows: rows.length,
    sliceOf,
  };
}

const WHOLE = { hasMore: false, count: 0 } as const;

export const SESSION_COLUMNS = [
  'session_id',
  'title',
  'custom_title',
  'project_slug',
  'project_recorded',
  'tokens',
  'cost_usd',
  'unpriced_tokens',
  'partial',
  'partial_skipped_bytes',
  'usage_records_dropped',
  'cost_basis',
] as const;

function sessionRow(row: SessionCostDto): CsvValue[] {
  return [
    row.sessionId,
    row.title,
    row.customTitle,
    row.projectSlug,
    row.projectSlug !== null,
    row.tokens,
    row.costUsd,
    row.unpricedTokens,
    row.partial === null ? null : row.partial.reason,
    row.partial === null ? null : row.partial.skippedBytes,
    row.usageRecordsDropped,
    BASIS_LABEL[basisOfKind(row.credentialKind)],
  ];
}

/** The "Top sessions" table: a slice whenever the server says `hasMore`. */
export function topSessionsCsv(summary: CostSummaryDto): CsvExport {
  return csvExport(
    'sessions',
    scopePart(summary.scope, true),
    SESSION_COLUMNS,
    summary.topSessions.map(sessionRow),
    { hasMore: summary.hasMore, count: summary.sessionCount },
  );
}

/** The token columns of the per-model, per-day and per-project files. */
const SPLIT_COLUMNS = [
  'input_tokens',
  'output_tokens',
  'cache_write_5m_tokens',
  'cache_write_1h_tokens',
  'cache_read_tokens',
  'cache_hit_ratio',
] as const;

function splitCells({
  tokenSplit,
  cacheHitRatio,
}: Pick<ModelUsageCostDto, 'tokenSplit' | 'cacheHitRatio'>): CsvValue[] {
  return [
    tokenSplit.input,
    tokenSplit.output,
    tokenSplit.cacheWrite5m,
    tokenSplit.cacheWrite1h,
    tokenSplit.cacheRead,
    cacheHitRatio,
  ];
}

function basisCell({ credentialTokens }: Pick<ModelUsageCostDto, 'credentialTokens'>): string {
  return BASIS_LABEL[basisOfTokens(credentialTokens)];
}

export const PROJECT_COLUMNS = [
  'project_slug',
  'project_recorded',
  'sessions',
  'tokens',
  'cost_usd',
  'unpriced_tokens',
  ...SPLIT_COLUMNS,
  'cost_basis',
] as const;

function projectRow(row: ProjectCostDto): CsvValue[] {
  return [
    row.projectSlug,
    row.projectSlug !== null,
    row.sessions,
    row.tokens,
    row.costUsd,
    row.unpricedTokens,
    ...splitCells(row),
    basisCell(row),
  ];
}

/** The "Per project" table: every project in the window, whatever the project filter. */
export function perProjectCsv(summary: CostSummaryDto): CsvExport {
  return csvExport(
    'per-project',
    scopePart(summary.scope, false),
    PROJECT_COLUMNS,
    summary.perProject.map(projectRow),
    WHOLE,
  );
}

export const BRANCH_COLUMNS = [
  'project_slug',
  'project_recorded',
  'git_branch',
  'branch_recorded',
  'sessions',
  'tokens',
  'cost_usd',
  'unpriced_tokens',
  'cost_basis',
] as const;

function branchRow(row: BranchCostDto): CsvValue[] {
  return [
    row.projectSlug,
    row.projectSlug !== null,
    row.gitBranch,
    row.gitBranch !== null,
    row.sessions,
    row.tokens,
    row.costUsd,
    row.unpricedTokens,
    basisCell(row),
  ];
}

/** The "Per branch" table of a breakdown the server did serve. */
export function branchesCsv(scope: CostScopeDto, branches: BranchBreakdownDto): CsvExport {
  return csvExport(
    'per-branch',
    scopePart(scope, true),
    BRANCH_COLUMNS,
    branches.top.map(branchRow),
    branches,
  );
}

/** The "Per branch" table, or null when the server withheld the breakdown. */
export function perBranchCsv(summary: CostSummaryDto): CsvExport | null {
  return summary.branches === null ? null : branchesCsv(summary.scope, summary.branches);
}

export const DAY_COLUMNS = [
  'day',
  'day_kind',
  'tokens',
  'cost_usd',
  'unpriced_tokens',
  ...SPLIT_COLUMNS,
  'cost_basis',
] as const;

/** The server's day for usage with no timestamp - see `DailyCostSchema`. */
const UNDATED_DAY = 'unknown';

function dayRow(row: DailyCostDto): CsvValue[] {
  const kind =
    row.day === UNDATED_DAY ? 'undated' : isReadableDay(row.day) ? 'utc-day' : 'unreadable';
  return [
    kind === 'undated' ? null : row.day,
    kind,
    row.tokens,
    row.costUsd,
    row.unpricedTokens,
    ...splitCells(row),
    basisCell(row),
  ];
}

/** The "Per day" table: UTC calendar days, plus the undated row when there is one. */
export function perDayCsv(summary: CostSummaryDto): CsvExport {
  return csvExport(
    'per-day',
    scopePart(summary.scope, true),
    DAY_COLUMNS,
    summary.perDay.map(dayRow),
    WHOLE,
  );
}

export const MODEL_COLUMNS = [
  'model',
  'tokens',
  'cost_usd',
  'unpriced_tokens',
  ...SPLIT_COLUMNS,
  'cost_basis',
] as const;

function modelRow(row: ModelUsageCostDto): CsvValue[] {
  return [
    row.model,
    row.tokens,
    row.costUsd,
    row.unpricedTokens,
    ...splitCells(row),
    basisCell(row),
  ];
}

/** The "Per model" table. */
export function perModelCsv(summary: CostSummaryDto): CsvExport {
  return csvExport(
    'per-model',
    scopePart(summary.scope, true),
    MODEL_COLUMNS,
    summary.perModel.map(modelRow),
    WHOLE,
  );
}

/** The whole summary, as served, pretty-printed - see the module header. */
export function summaryJson(summary: CostSummaryDto): ExportFile {
  return {
    fileName: fileName('summary', null, scopePart(summary.scope, true), 'json'),
    mimeType: JSON_MIME,
    content: `${JSON.stringify(summary, null, 2)}\n`,
  };
}

/**
 * A CSV control's label: the table, and for a slice the part of the
 * population it holds - the same `top-N-of-M` the file name carries.
 */
export function csvLabel(table: string, file: CsvExport): string {
  return file.sliceOf === null
    ? `Download ${table} CSV`
    : `Download ${table} CSV (top ${String(file.rows)} of ${String(file.sliceOf)})`;
}
