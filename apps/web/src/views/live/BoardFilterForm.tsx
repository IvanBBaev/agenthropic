/**
 * The Live board's filter form (LIV-1, 2026-12-26). It holds only the draft:
 * nothing is read until "Filter" is pressed, so typing never re-reads the
 * board. The board keeps it mounted in every state, because a read that failed
 * or matched nothing is exactly when the reader needs to change the filter.
 */
import { useState } from 'react';
import { AGENT_STATUSES, STATUS_META } from '../status';
import { boardFilterText, NO_BOARD_FILTER, type BoardFilter } from './board-filter';

export function BoardFilterForm({
  applied,
  projects,
  onApply,
}: {
  readonly applied: BoardFilter;
  /** The slugs of the cards on screen, offered as suggestions. */
  readonly projects: readonly string[];
  readonly onApply: (filter: BoardFilter) => void;
}) {
  const [draft, setDraft] = useState(applied);
  return (
    <form
      className="session-filter"
      aria-label="filter the board"
      onSubmit={(event) => {
        event.preventDefault();
        onApply({ ...draft, search: draft.search.trim(), project: draft.project.trim() });
      }}
    >
      <input
        type="search"
        aria-label="search the board by session id, title or project"
        placeholder="Session id, title or project"
        maxLength={256}
        value={draft.search}
        onChange={(event) => setDraft({ ...draft, search: event.target.value })}
      />{' '}
      <select
        aria-label="filter the board by session status"
        value={draft.status}
        onChange={(event) =>
          setDraft({ ...draft, status: event.target.value as BoardFilter['status'] })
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
        aria-label="filter the board by project"
        placeholder="Exact project"
        list="board-filter-projects"
        maxLength={256}
        value={draft.project}
        onChange={(event) => setDraft({ ...draft, project: event.target.value })}
      />
      <datalist id="board-filter-projects">
        {projects.map((slug) => (
          <option key={slug} value={slug} />
        ))}
      </datalist>{' '}
      <button type="submit">Filter</button>
      {boardFilterText(applied) !== '' && (
        <>
          {' '}
          <button
            type="button"
            onClick={() => {
              setDraft(NO_BOARD_FILTER);
              onApply(NO_BOARD_FILTER);
            }}
          >
            Clear filter
          </button>
        </>
      )}
    </form>
  );
}
