/**
 * The cost view's "Per branch" table (2026-12-19): the scope's usage by git
 * branch, costliest first.
 *
 * The rows are the server's `branches.top`. A branch there is a fact read off
 * the transcript - each usage record is filed under the branch its own line
 * names - so a session that changed branch is counted under each branch it ran
 * on, with what it spent there. Unlike the per-project list this one IS
 * narrowed by the project filter: it answers "what did the branches of this
 * scope cost", and has no selecting to do.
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
import { isScoped, scopeNote, totalPhrase } from './scope';
import { UnpricedCell, USD_EPSILON } from './shared';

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

export function PerBranchTable({
  summary,
  costHonestyDescribedBy,
}: {
  readonly summary: CostSummaryDto;
  readonly costHonestyDescribedBy: string | undefined;
}) {
  const { scope, branches, totals } = summary;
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
              : `${branchCount(count)} with usage, ${scopeNote(scope)}, costliest first`}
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
                <th>Project</th>
                <th>Branch</th>
                <th className="num">Sessions</th>
                <th className="num">Tokens</th>
                <th className="num">Cost</th>
                <th className="num">Unpriced</th>
              </tr>
            </thead>
            <tbody>
              {top.map((row) => (
                <tr key={rowKey(row)}>
                  <td>{projectLabel(row.projectSlug)}</td>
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
                </tr>
              ))}
            </tbody>
          </table>
          <CsvExportControl table="per-branch" file={csv} testId="export-per-branch" />
        </>
      )}
    </>
  );
}
