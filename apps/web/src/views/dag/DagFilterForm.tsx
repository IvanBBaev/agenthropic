/**
 * The global DAG's filter form (DAG-2, 2026-12-26). It holds only the draft:
 * nothing is read until "Filter" is pressed. The view keeps it mounted in every
 * state, because a read that failed or matched nothing is exactly when the
 * reader needs to change the filter.
 */
import { useState } from 'react';
import type { GlobalDagDto } from '../../dto';
import { sessionName } from '../../format';
import { customPeriodError } from '../cost/scope';
import { AGENT_STATUSES, STATUS_META } from '../status';
import { isDagFiltered, NO_DAG_FILTER, type DagFilter } from './dag-filter';

/** The date fields' own refusals, plus a custom range that names no day. */
function rangeError(filter: DagFilter): string | null {
  if (filter.range !== 'custom') return null;
  if (filter.from === '' && filter.to === '') {
    return 'A custom range needs a first or a last day.';
  }
  return customPeriodError(filter.from, filter.to);
}

export function DagFilterForm({
  applied,
  sessions,
  onApply,
}: {
  readonly applied: DagFilter;
  /** The sessions of the drawn agents, offered as suggestions. */
  readonly sessions: GlobalDagDto['sessions'];
  readonly onApply: (filter: DagFilter) => void;
}) {
  const [draft, setDraft] = useState(applied);
  const [error, setError] = useState<string | null>(null);
  return (
    <form
      className="session-filter"
      aria-label="filter the dag"
      onSubmit={(event) => {
        event.preventDefault();
        const refusal = rangeError(draft);
        setError(refusal);
        if (refusal === null) {
          onApply({
            ...draft,
            search: draft.search.trim(),
            project: draft.project.trim(),
            session: draft.session.trim(),
          });
        }
      }}
    >
      <input
        type="search"
        aria-label="search agents by description, type or id"
        placeholder="Agent description, type or id"
        maxLength={256}
        value={draft.search}
        onChange={(event) => setDraft({ ...draft, search: event.target.value })}
      />{' '}
      <select
        aria-label="filter agents by status"
        value={draft.status}
        onChange={(event) =>
          setDraft({ ...draft, status: event.target.value as DagFilter['status'] })
        }
      >
        <option value="">Any status</option>
        {AGENT_STATUSES.map((status) => (
          <option key={status} value={status}>
            {STATUS_META[status].label}
          </option>
        ))}
      </select>{' '}
      <input
        type="text"
        aria-label="filter agents by project"
        placeholder="Exact project"
        maxLength={256}
        value={draft.project}
        onChange={(event) => setDraft({ ...draft, project: event.target.value })}
      />{' '}
      <input
        type="text"
        aria-label="filter agents by session id"
        placeholder="Exact session id"
        list="dag-filter-sessions"
        maxLength={256}
        value={draft.session}
        onChange={(event) => setDraft({ ...draft, session: event.target.value })}
      />
      <datalist id="dag-filter-sessions">
        {sessions.map((session) => (
          <option key={session.id} value={session.id}>
            {sessionName(session)}
          </option>
        ))}
      </datalist>{' '}
      <select
        aria-label="range of last activity"
        value={draft.range}
        onChange={(event) =>
          setDraft({ ...draft, range: event.target.value as DagFilter['range'] })
        }
      >
        <option value="recent">Recent (default)</option>
        <option value="all">All time</option>
        <option value="custom">Custom days</option>
      </select>{' '}
      {draft.range === 'custom' && (
        <>
          <label>
            Active from (UTC){' '}
            <input
              type="date"
              value={draft.from}
              onChange={(event) => setDraft({ ...draft, from: event.target.value })}
            />
          </label>{' '}
          <label>
            to (UTC){' '}
            <input
              type="date"
              value={draft.to}
              onChange={(event) => setDraft({ ...draft, to: event.target.value })}
            />
          </label>{' '}
        </>
      )}
      <button type="submit">Filter</button>
      {isDagFiltered(applied) && (
        <>
          {' '}
          <button
            type="button"
            onClick={() => {
              setDraft(NO_DAG_FILTER);
              setError(null);
              onApply(NO_DAG_FILTER);
            }}
          >
            Clear filter
          </button>
        </>
      )}
      {error !== null && (
        <p role="alert" className="empty-state session-filter-error">
          {error}
        </p>
      )}
    </form>
  );
}
