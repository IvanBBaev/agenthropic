/**
 * What the global DAG is asked for, and how the answer's own scope reads
 * (DAG-2, 2026-12-26). The filter is what the reader set; the scope is what the
 * server says it applied. The prose is written from the scope only, so a
 * default the reader never chose is still named.
 */
import type { AgentStatus, GlobalDagDto } from '../../dto';
import type { GlobalDagQuery } from '../../api';
import { plural } from '../cost/shared';

/** The ranges the form offers. `custom` is the one that shows the date fields. */
export type DagRangeChoice = 'recent' | 'all' | 'custom';

export interface DagFilter {
  readonly search: string;
  readonly status: AgentStatus | '';
  /** The exact project slug. */
  readonly project: string;
  /** The exact session id. */
  readonly session: string;
  readonly range: DagRangeChoice;
  /** First and last UTC day, both inclusive; read only for a custom range. */
  readonly from: string;
  readonly to: string;
}

export const NO_DAG_FILTER: DagFilter = {
  search: '',
  status: '',
  project: '',
  session: '',
  range: 'recent',
  from: '',
  to: '',
};

/** The parameters a filter means. The default range is not sent: it is the server's. */
export function dagQueryOf(filter: DagFilter): GlobalDagQuery {
  const custom = filter.range === 'custom';
  return {
    q: filter.search,
    status: filter.status,
    project: filter.project,
    session: filter.session,
    range: filter.range === 'all' ? 'all' : '',
    from: custom ? filter.from : '',
    to: custom ? filter.to : '',
  };
}

export function isDagFiltered(filter: DagFilter): boolean {
  return Object.values(dagQueryOf(filter)).some((value) => value !== '');
}

type DagScope = GlobalDagDto['scope'];

function rangeText(scope: DagScope): string {
  if (scope.range === 'all') return 'all recorded time';
  if (scope.range === 'recent') {
    return scope.from === null
      ? 'the default range, with no day to end on because no such agent has a date'
      : `the default range, the last active days ${scope.from} to ${String(scope.to)} (UTC)`;
  }
  const from = scope.from === null ? '' : ` from ${scope.from}`;
  const to = scope.to === null ? '' : ` up to ${scope.to}`;
  return `last active${from}${to} (UTC)`;
}

/** "agents named like “plan” in project x; all recorded time" - the scope as served. */
export function dagScopeText(scope: DagScope): string {
  const parts = ['agents'];
  if (scope.q !== null) parts.push(`named like “${scope.q}”`);
  if (scope.status !== null) parts.push(`with status ${scope.status}`);
  if (scope.project !== null) parts.push(`in project ${scope.project}`);
  if (scope.session !== null) parts.push(`of session ${scope.session}`);
  return `${parts.join(' ')}; ${rangeText(scope)}`;
}

/**
 * What the scope left out of the picture, as sentences. The parent count is of
 * the drawn agents and covers the node limit too: whatever kept the parent out,
 * the agent is drawn without that edge.
 */
export function dagScopeGaps(dag: GlobalDagDto): string {
  const drawn = new Set(dag.nodes.map((node) => node.id));
  const parted = dag.nodes.filter(
    (node) => node.parentAgentId !== null && !drawn.has(node.parentAgentId),
  ).length;
  const across = dag.counts.edgesAcrossScope;
  const sentences: string[] = [];
  if (across > 0) {
    sentences.push(
      `${plural(across, 'edge')} to agents outside this scope ${across === 1 ? 'is' : 'are'} not drawn.`,
    );
  }
  if (parted > 0) {
    sentences.push(
      `${plural(parted, 'drawn agent')} ${parted === 1 ? 'has a parent' : 'have parents'} that ${parted === 1 ? 'is' : 'are'} not in the picture, and no other agent is shown in that place.`,
    );
  }
  return sentences.join(' ');
}
