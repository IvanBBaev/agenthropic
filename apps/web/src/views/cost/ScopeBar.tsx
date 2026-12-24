/**
 * The cost page's scope controls (2026-12-19): the form that picks a window of
 * UTC days and a project, the sentence that states the scope the figures on
 * screen were computed in, and the note that marks a section the scope does
 * not reach.
 *
 * The form holds a DRAFT and applies it on submit, like the session filter:
 * a half-typed custom day must not issue a read. What the page is showing is
 * never read from the draft - see scope.ts.
 */
import { useState, type FormEvent } from 'react';
import type { CostSummaryDto, ProjectCostDto } from '../../dto';
import { formatTokens, formatUsd, projectLabel } from '../../format';
import {
  COST_PERIODS,
  WHOLE_CORPUS,
  customPeriodError,
  isScoped,
  isWindowed,
  scopeNote,
  type CostPeriod,
  type CostScopeChoice,
} from './scope';

function isChoiceScoped(choice: CostScopeChoice): boolean {
  return choice.period !== 'all' || choice.project !== null;
}

/**
 * The scope form. `projects` is the last served `perProject` list - kept by
 * the page across reads, so the form stays usable while one is loading or
 * after one failed.
 */
export function CostScopeForm({
  applied,
  projects,
  onApply,
}: {
  readonly applied: CostScopeChoice;
  readonly projects: readonly ProjectCostDto[];
  readonly onApply: (choice: CostScopeChoice) => void;
}) {
  const [draft, setDraft] = useState(applied);
  const [error, setError] = useState<string | null>(null);
  // The applied choice also changes from OUTSIDE this form - the per-project
  // table narrows the page with one click - and the controls must then show
  // what is applied, not what was last typed here. Re-seeding during render
  // (rather than remounting on a key) keeps focus where the reader left it.
  const [seeded, setSeeded] = useState(applied);
  if (seeded !== applied) {
    setSeeded(applied);
    setDraft(applied);
    setError(null);
  }

  // Only named projects can be asked for: the "no project" group has no slug
  // to send. The chosen project is always offered, also when the last read
  // found no usage for it - otherwise the select would silently show another.
  const named = projects.flatMap((row) =>
    row.projectSlug === null ? [] : [{ slug: row.projectSlug, costUsd: row.costUsd }],
  );
  const chosenIsListed = draft.project === null || named.some((row) => row.slug === draft.project);

  const onSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const custom = draft.period === 'custom';
    const problem = custom ? customPeriodError(draft.customFrom, draft.customTo) : null;
    setError(problem);
    if (problem !== null) return;
    // A custom period with neither bound set is no window at all; filing it
    // as `all` keeps "is a scope applied" a question with one answer.
    const unbounded = custom && draft.customFrom === '' && draft.customTo === '';
    onApply({
      period: unbounded ? 'all' : draft.period,
      customFrom: custom ? draft.customFrom : '',
      customTo: custom ? draft.customTo : '',
      project: draft.project,
    });
  };

  return (
    <form className="cost-scope" aria-label="cost scope" onSubmit={onSubmit}>
      <label>
        Period{' '}
        <select
          value={draft.period}
          onChange={(event) => setDraft({ ...draft, period: event.target.value as CostPeriod })}
        >
          {COST_PERIODS.map((option) => (
            <option key={option.value} value={option.value}>
              {option.label}
            </option>
          ))}
        </select>
      </label>
      {draft.period === 'custom' && (
        <>
          <label>
            First day (UTC){' '}
            <input
              type="date"
              value={draft.customFrom}
              onChange={(event) => setDraft({ ...draft, customFrom: event.target.value })}
            />
          </label>
          <label>
            Last day (UTC){' '}
            <input
              type="date"
              value={draft.customTo}
              onChange={(event) => setDraft({ ...draft, customTo: event.target.value })}
            />
          </label>
        </>
      )}
      <label>
        Project{' '}
        <select
          value={draft.project ?? ''}
          onChange={(event) =>
            setDraft({ ...draft, project: event.target.value === '' ? null : event.target.value })
          }
        >
          <option value="">All projects</option>
          {named.map((row) => (
            <option key={row.slug} value={row.slug}>
              {projectLabel(row.slug)} - {formatUsd(row.costUsd)}
            </option>
          ))}
          {draft.project !== null && !chosenIsListed && (
            <option value={draft.project}>
              {projectLabel(draft.project)} - no usage in the last read
            </option>
          )}
        </select>
      </label>
      <button type="submit">Apply</button>
      {isChoiceScoped(applied) && (
        <button type="button" onClick={() => onApply(WHOLE_CORPUS)}>
          Clear scope
        </button>
      )}
      {error !== null && (
        <p className="empty-state cost-scope-error" role="alert" data-testid="cost-scope-error">
          {error}
        </p>
      )}
    </form>
  );
}

/**
 * The scope the figures on screen were computed in, in words - rendered only
 * when it is narrower than the whole corpus. It also says what a scope cannot
 * do: which sections it does not reach, what a day window leaves out, and why
 * the lower-bound caveats do not shrink with the window.
 */
export function CostScopeNote({
  summary,
  hasCostHonesty,
}: {
  readonly summary: CostSummaryDto;
  readonly hasCostHonesty: boolean;
}) {
  const { scope } = summary;
  if (!isScoped(scope)) return null;
  const windowed = isWindowed(scope);
  const undated = scope.undatedExcluded;
  return (
    <p className="truncation-banner" data-testid="cost-scope">
      Scope: {scopeNote(scope)}.
      {windowed
        ? ' Days are UTC calendar days, and both ends of the window are included. The totals, the cost flow and the per-model, per-day and top-session tables are computed in this scope; the today and last-7-days tiles are left out, because a day window already answers what they ask.'
        : ' The totals, the UTC day tiles, the cost flow and the per-model, per-day and top-session tables are computed in this scope.'}{' '}
      The delegation savings are too, by the rule stated under their heading. The local-time strip
      and the agent burners are not: they cover every project and all time.
      {windowed &&
        undated.tokens > 0 &&
        ` ${formatTokens(undated.tokens)} tokens carry no timestamp, belong to no day and are outside this window (priced at ${formatUsd(undated.costUsd)}; ${formatTokens(undated.unpricedTokens)} of them unpriced).`}
      {windowed &&
        hasCostHonesty &&
        ' The lower-bound caveats below are counted for the project, not for the window: what a partial session or a skipped line is missing cannot be dated.'}
    </p>
  );
}

/**
 * The marker under the heading of a section the scope does not reach, or null
 * for the whole corpus. The scope sentence already says it once; a reader who
 * scrolled past it still meets the fact where it matters.
 */
export function UnscopedNote({
  summary,
  testId,
}: {
  readonly summary: CostSummaryDto;
  readonly testId: string;
}) {
  if (!isScoped(summary.scope)) return null;
  return (
    <p className="muted" data-testid={testId}>
      Not narrowed by the scope chosen above - this section covers every project and all time.
    </p>
  );
}
