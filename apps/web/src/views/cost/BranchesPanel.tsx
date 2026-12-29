/**
 * The cost view's "Per branch" table (2026-12-19): the scope's usage by git
 * branch, costliest first.
 *
 * The rows are the server's `branches.top`. A branch there is a fact read off
 * the transcript - each usage record is filed under the branch its own line
 * names - so a session that changed branch is counted under each branch it ran
 * on, with what it spent there. Unlike the per-project list this one IS
 * narrowed by the project filter: it answers "what did the branches of this
 * scope cost". A row's project narrows the page to that project; the server
 * has no branch filter, so its branch does not.
 *
 * `branches: null` is the server withholding the breakdown, and it is rendered
 * as that sentence - never as an empty table, which would say "no branch has
 * usage" about a breakdown nobody could compute.
 */
import type { BranchCostDto, CostSummaryDto } from '../../dto';
import { branchLabel, formatTokens, formatUsd, projectLabel } from '../../format';
import { UsdCell } from '../UsdCell';
import { branchesCsv } from './export';
import { CsvExportControl } from './ExportControls';
import { BasisCell, useLedOrder } from './money';
import { isScoped, scopeNote, totalPhrase } from './scope';
import { COST_ROWS_CAP, TOP_BRANCHES_N, UnpricedCell, USD_EPSILON } from './shared';
import { ShowMore, SortableTh, useTableSort, type RowBudget } from './table-controls';

/** `1 branch` / `2 branches` - `plural` in `shared.tsx` only ever adds an `s`. */
function branchCount(count: number): string {
  return `${String(count)} ${count === 1 ? 'branch' : 'branches'}`;
}

/**
 * A row's React key. The pair is the row's identity, and each half may be
 * null, so both are tagged: a project literally named `none` cannot collide
 * with the absent one, and JSON keeps the two halves apart.
 */
function rowKey(row: BranchCostDto): string {
  return JSON.stringify([row.projectSlug, row.gitBranch]);
}

/**
 * The project half of a row, and the way to narrow the page to it. A missing
 * project cannot be selected, and the selected one has nothing left to narrow.
 */
function ProjectCell({
  project,
  onPick,
}: {
  readonly project: string | null;
  readonly onPick: ((project: string) => void) | undefined;
}) {
  if (project === null || onPick === undefined) return <td>{projectLabel(project)}</td>;
  return (
    <td>
      <button
        type="button"
        className="link-button"
        title="Show only this project"
        onClick={() => onPick(project)}
      >
        {projectLabel(project)}
      </button>
    </td>
  );
}

const BRANCH_COLUMNS = {
  project: (row: BranchCostDto) => row.projectSlug,
  branch: (row: BranchCostDto) => row.gitBranch,
  sessions: (row: BranchCostDto) => row.sessions,
  tokens: (row: BranchCostDto) => row.tokens,
  cost: (row: BranchCostDto) => row.costUsd,
  unpriced: (row: BranchCostDto) => row.unpricedTokens,
};

const NO_BRANCH_ROWS: readonly BranchCostDto[] = [];

export function PerBranchTable({
  summary,
  costHonestyDescribedBy,
  onPickProject,
  budget,
}: {
  readonly summary: CostSummaryDto;
  readonly costHonestyDescribedBy: string | undefined;
  /** Narrow the page to one project. There is no branch filter to narrow to. */
  readonly onPickProject: (project: string) => void;
  readonly budget: RowBudget;
}) {
  const { scope, branches, totals } = summary;
  const { sorted, sort } = useTableSort(
    branches?.top ?? NO_BRANCH_ROWS,
    BRANCH_COLUMNS,
    useLedOrder(),
  );
  if (branches === null) {
    return (
      <>
        <h2>Per branch</h2>
        <p className="status-warn" role="alert" data-testid="perbranch-withheld">
          The per-branch breakdown is withheld. The server keeps usage by branch in a table of its
          own, and that table and the cost rollup do not list the same usage - one of them is wrong,
          so no per-branch figure can be stood behind. Every other figure on this page comes from
          the cost rollup alone and is shown as usual.
        </p>
      </>
    );
  }
  const { top, count, hasMore, withoutBranch } = branches;
  // A withheld breakdown (above) has no file and so no control: the sentence
  // is the reason. See `perBranchCsv` in export.ts.
  const csv = branchesCsv(scope, branches);
  const shownUsd = top.reduce(
    (sum, row) => (Number.isFinite(row.costUsd) ? sum + row.costUsd : sum),
    0,
  );
  const outsideUsd = totals.costUsd - shownUsd;
  return (
    <>
      <h2>Per branch</h2>
      {count === 0 ? (
        <p className="empty-state" data-testid="perbranch-empty">
          {isScoped(scope)
            ? 'No usage in this scope, so there is no branch to list.'
            : 'No usage recorded yet, so there is no branch to list.'}
        </p>
      ) : (
        <>
          <p className="muted" data-testid="perbranch-scope">
            {hasMore
              ? `The ${String(top.length)} costliest of ${branchCount(count)} with usage, ${scopeNote(scope)}. The rows account for ${formatUsd(shownUsd)} of the ${formatUsd(totals.costUsd)} ${totalPhrase(scope)}`
              : `${branchCount(count)} with usage, ${scopeNote(scope)}${sort.state === null ? ', costliest first' : ''}`}
            {hasMore && outsideUsd > USD_EPSILON
              ? `; the other ${formatUsd(outsideUsd)} is on the ${branchCount(count - top.length)} this table does not list.`
              : '.'}{' '}
            A branch is listed per project, and each usage record is filed under the branch its own
            transcript line names - a session that changed branch is counted under each one it ran
            on.
            {(withoutBranch.tokens > 0 || top.some((row) => row.gitBranch === null)) &&
              ` "no branch recorded" is usage whose line names none - ${formatTokens(withoutBranch.tokens)} tokens (${formatUsd(withoutBranch.costUsd)}) in this scope. Usage stored before branches were read is listed there too, and moves to its branch once its transcript is read again.`}
            {top.some((row) => row.gitBranch === 'HEAD') &&
              ' "HEAD" is what git reports for a detached checkout.'}
          </p>
          <table
            className="data-table"
            aria-label="cost per branch"
            aria-describedby={costHonestyDescribedBy}
          >
            <thead>
              <tr>
                <SortableTh sort={sort} column="project">
                  Project
                </SortableTh>
                <SortableTh sort={sort} column="branch">
                  Branch
                </SortableTh>
                <SortableTh sort={sort} column="sessions" numeric>
                  Sessions
                </SortableTh>
                <SortableTh sort={sort} column="tokens" numeric>
                  Tokens
                </SortableTh>
                <SortableTh sort={sort} column="cost" numeric>
                  Cost
                </SortableTh>
                <SortableTh sort={sort} column="unpriced" numeric>
                  Unpriced
                </SortableTh>
                <th scope="col">Basis</th>
              </tr>
            </thead>
            <tbody>
              {sorted.map((row) => (
                <tr key={rowKey(row)}>
                  <ProjectCell
                    project={row.projectSlug}
                    onPick={row.projectSlug === scope.project ? undefined : onPickProject}
                  />
                  <td>
                    {row.gitBranch === null ? (
                      <span className="muted">{branchLabel(null)}</span>
                    ) : (
                      <code>{branchLabel(row.gitBranch)}</code>
                    )}
                  </td>
                  <td className="num">{row.sessions}</td>
                  <td className="num">{formatTokens(row.tokens)}</td>
                  <UsdCell costUsd={row.costUsd} />
                  <UnpricedCell tokens={row.unpricedTokens} />
                  <BasisCell tokens={row.credentialTokens} />
                </tr>
              ))}
            </tbody>
          </table>
          <ShowMore
            noun="branches"
            listed={top.length}
            total={count}
            base={TOP_BRANCHES_N}
            cap={COST_ROWS_CAP}
            budget={budget}
            sorted={sort.state !== null}
          />
          <CsvExportControl table="per-branch" file={csv} testId="export-per-branch" />
        </>
      )}
    </>
  );
}
