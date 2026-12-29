/**
 * The cost view's "Per project" table (2026-12-19): usage by project inside
 * the day window, and the place a reader narrows the page to one of them.
 *
 * The rows are the server's `perProject`, which is deliberately not narrowed
 * by the project filter - the list has to keep naming the other projects while
 * one is selected, or there would be nothing to switch to.
 */
import type { CostSummaryDto, ProjectCostDto } from '../../dto';
import { formatTokens, projectLabel } from '../../format';
import { UsdCell } from '../UsdCell';
import { perProjectCsv } from './export';
import { CsvExportControl } from './ExportControls';
import { BasisCell, useLedOrder } from './money';
import { isWindowed, windowText } from './scope';
import { UnpricedCell, plural } from './shared';
import { SortableTh, useTableSort } from './table-controls';
import { SPLIT_COLUMNS, SplitCells, SplitHeaders } from './token-split';

const PROJECT_COLUMNS = {
  project: (row: ProjectCostDto) => row.projectSlug,
  sessions: (row: ProjectCostDto) => row.sessions,
  tokens: (row: ProjectCostDto) => row.tokens,
  cost: (row: ProjectCostDto) => row.costUsd,
  unpriced: (row: ProjectCostDto) => row.unpricedTokens,
  ...SPLIT_COLUMNS,
};

export function PerProjectTable({
  summary,
  costHonestyDescribedBy,
  onPick,
}: {
  readonly summary: CostSummaryDto;
  readonly costHonestyDescribedBy: string | undefined;
  /** Narrow the page to one project, or back to all with `null`. */
  readonly onPick: (project: string | null) => void;
}) {
  const { scope, perProject } = summary;
  const window = windowText(scope);
  const { sorted, sort } = useTableSort(perProject, PROJECT_COLUMNS, useLedOrder());
  return (
    <>
      <h2>Per project</h2>
      {perProject.length === 0 ? (
        <p className="empty-state" data-testid="perproject-empty">
          {isWindowed(scope)
            ? `No usage is dated ${window}.`
            : 'No usage recorded yet, so there is no project to list.'}
        </p>
      ) : (
        <>
          <p className="muted" data-testid="perproject-scope">
            {plural(perProject.length, 'project')} with usage, {window}
            {sort.state === null ? ', costliest first' : ''}. The project filter does not narrow
            this list, so the others stay listed while one is selected.
            {perProject.some((row) => row.projectSlug === null) &&
              ' "project unknown" gathers usage whose session carries no project; it cannot be selected.'}
          </p>
          <div className="table-scroll">
            <table
              className="data-table"
              aria-label="cost per project"
              aria-describedby={costHonestyDescribedBy}
            >
              <thead>
                <tr>
                  <SortableTh sort={sort} column="project">
                    Project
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
                  <SplitHeaders sort={sort} />
                  <th>Scope</th>
                </tr>
              </thead>
              <tbody>
                {sorted.map((row) => {
                  const selected = row.projectSlug !== null && row.projectSlug === scope.project;
                  return (
                    // A null slug is unique in the list (the server groups by
                    // slug), so the literal key cannot collide with a named one
                    // that happens to be spelled the same: slugs are keyed "s:".
                    <tr key={row.projectSlug === null ? 'none' : `s:${row.projectSlug}`}>
                      <td>{projectLabel(row.projectSlug)}</td>
                      <td className="num">{row.sessions}</td>
                      <td className="num">{formatTokens(row.tokens)}</td>
                      <UsdCell costUsd={row.costUsd} />
                      <UnpricedCell tokens={row.unpricedTokens} />
                      <BasisCell tokens={row.credentialTokens} />
                      <SplitCells row={row} />
                      <td>
                        {row.projectSlug === null ? (
                          <span className="muted">not selectable</span>
                        ) : selected ? (
                          <button type="button" onClick={() => onPick(null)}>
                            Show all projects
                          </button>
                        ) : (
                          <button type="button" onClick={() => onPick(row.projectSlug)}>
                            Show only this
                          </button>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          <CsvExportControl
            table="per-project"
            file={perProjectCsv(summary)}
            testId="export-per-project"
          />
        </>
      )}
    </>
  );
}
