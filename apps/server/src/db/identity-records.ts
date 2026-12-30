/**
 * Write path for the tables of migration 42 (2026-12-29): the pull requests
 * and git operations of a session, how each subagent was spawned, and the
 * workflow runs with their agents.
 *
 * `git_operations` holds one row per transcript record and kind, so it is one
 * more layout for the writer of migration 41 ({@link GIT_OPERATIONS}, written
 * by `insertRecords`), with that writer's ownership rule.
 *
 * The other four hold a fact ABOUT something - a session's pull request, an
 * agent, a run - put together from several files. A pass can fail to read one
 * of them, so their rows are MERGED, not overwritten: a value nobody read this
 * time takes nothing back ({@link mergeFacts}). An identical replay performs
 * zero UPDATEs here as well.
 */
import type { SqliteDatabase } from './connection';
import type { RecordTable } from './session-records';

/** One git operation a tool result reports, shaped for storage by the normalizer. */
export interface GitOperationRow {
  readonly uuid: string;
  readonly kind: 'branch' | 'commit' | 'push' | 'pr';
  /** Resolved: the main agent's id is the session id, never null. */
  readonly agentId: string;
  readonly occurredAt: string;
  readonly action: string | null;
  readonly branch: string | null;
  readonly pullRequestNumber: number | null;
  readonly pullRequestRepository: string | null;
}

/** One pull request linked to the session. */
export interface PullRequestRow {
  readonly repository: string;
  readonly number: number;
  readonly linkedAt: string | null;
}

/** How one subagent was spawned; the columns are explained in migration 42. */
export interface AgentSpawnRow {
  readonly agentId: string;
  readonly askedBackground: boolean | null;
  readonly ranBackground: boolean | null;
  readonly askedModel: string | null;
  readonly askedEffort: string | null;
  readonly askedIsolation: string | null;
  readonly isFork: boolean;
  readonly spawnDepth: number | null;
  readonly worktreePath: string | null;
  readonly worktreeBranch: string | null;
  readonly worktreeRemoved: boolean;
}

export interface WorkflowRunRow {
  readonly runId: string;
  readonly journalRead: boolean;
}

export interface WorkflowRunAgentRow {
  readonly runId: string;
  readonly agentId: string;
  readonly position: number | null;
  readonly phase: string | null;
  readonly label: string | null;
  readonly resultRecorded: boolean | null;
}

export const GIT_OPERATIONS: RecordTable<GitOperationRow> = {
  table: 'git_operations',
  columns: [
    'uuid',
    'kind',
    'agent_id',
    'occurred_at',
    'action',
    'branch',
    'pull_request_number',
    'pull_request_repository',
  ],
  keyLength: 2,
  cells: (row) => [
    row.uuid,
    row.kind,
    row.agentId,
    row.occurredAt,
    row.action,
    row.branch,
    row.pullRequestNumber,
    row.pullRequestRepository,
  ],
};

type Cell = string | number | null;

/**
 * How a stored value and an incoming one become one. Under each rule a NULL
 * gives way to the other side.
 *  - `latest`: the incoming value;
 *  - `least`: the smaller one, for the instant something was first seen;
 *  - `greatest`: the larger one, for a flag that once true stays true.
 *
 * Two rules decide for a row, not for a value, so a NULL can win under them:
 *  - `together`: figures of one record. All such columns come from the incoming
 *    row when it has any of them, and from the stored row when it has none;
 *  - `follows`: the value beside the smaller of the two instants in the NOT NULL
 *    column named. At the same instant a NULL gives way.
 */
type MergeRule = 'latest' | 'least' | 'greatest' | 'together' | { readonly follows: string };

/** The layout of one merged table; `session_id` is the writer's own and not listed. */
export interface FactTable<Row> {
  readonly table: string;
  /** The primary key, as the table declares it. */
  readonly key: readonly string[];
  /** The key columns other than `session_id`, then the merged ones. */
  readonly columns: readonly string[];
  readonly merge: Readonly<Record<string, MergeRule>>;
  readonly cells: (row: Row) => readonly Cell[];
}

function bit(value: boolean): 0 | 1;
function bit(value: boolean | null): 0 | 1 | null;
function bit(value: boolean | null): 0 | 1 | null {
  return value === null ? null : value ? 1 : 0;
}

export const PULL_REQUESTS: FactTable<PullRequestRow> = {
  table: 'session_pull_requests',
  key: ['session_id', 'repository', 'number'],
  columns: ['repository', 'number', 'linked_at'],
  merge: { linked_at: 'least' },
  cells: (row) => [row.repository, row.number, row.linkedAt],
};

export const AGENT_SPAWNS: FactTable<AgentSpawnRow> = {
  table: 'agent_spawns',
  key: ['agent_id'],
  columns: [
    'agent_id',
    'asked_background',
    'ran_background',
    'asked_model',
    'asked_effort',
    'asked_isolation',
    'is_fork',
    'spawn_depth',
    'worktree_path',
    'worktree_branch',
    'worktree_removed',
  ],
  merge: {
    asked_background: 'latest',
    ran_background: 'latest',
    asked_model: 'latest',
    asked_effort: 'latest',
    asked_isolation: 'latest',
    is_fork: 'greatest',
    spawn_depth: 'latest',
    worktree_path: 'latest',
    worktree_branch: 'latest',
    worktree_removed: 'greatest',
  },
  cells: (row) => [
    row.agentId,
    bit(row.askedBackground),
    bit(row.ranBackground),
    row.askedModel,
    row.askedEffort,
    row.askedIsolation,
    bit(row.isFork),
    row.spawnDepth,
    row.worktreePath,
    row.worktreeBranch,
    bit(row.worktreeRemoved),
  ],
};

export const WORKFLOW_RUNS: FactTable<WorkflowRunRow> = {
  table: 'workflow_runs',
  key: ['session_id', 'run_id'],
  columns: ['run_id', 'journal_recorded'],
  merge: { journal_recorded: 'greatest' },
  cells: (row) => [row.runId, bit(row.journalRead)],
};

export const WORKFLOW_RUN_AGENTS: FactTable<WorkflowRunAgentRow> = {
  table: 'workflow_run_agents',
  key: ['session_id', 'run_id', 'agent_id'],
  columns: ['run_id', 'agent_id', 'position', 'phase', 'label', 'result_recorded'],
  merge: { position: 'latest', phase: 'latest', label: 'latest', result_recorded: 'greatest' },
  cells: (row) => [
    row.runId,
    row.agentId,
    row.position,
    row.phase,
    row.label,
    bit(row.resultRecorded),
  ],
};

/** The merged value of one column, as SQL over the stored and the incoming row. */
function mergedSql(table: string, column: string, merge: FactTable<never>['merge']): string {
  const rule = merge[column]!;
  const stored = `${table}.${column}`;
  const incoming = `excluded.${column}`;
  if (rule === 'together') {
    const absent = Object.keys(merge)
      .filter((other) => merge[other] === 'together')
      .map((other) => `excluded.${other} IS NULL`);
    return `CASE WHEN ${absent.join(' AND ')} THEN ${stored} ELSE ${incoming} END`;
  }
  if (typeof rule === 'object') {
    const [storedAt, incomingAt] = [`${table}.${rule.follows}`, `excluded.${rule.follows}`];
    return `CASE WHEN ${incomingAt} < ${storedAt} THEN ${incoming}
                 WHEN ${storedAt} < ${incomingAt} THEN ${stored}
                 ELSE COALESCE(${incoming}, ${stored}) END`;
  }
  if (rule === 'latest') {
    return `COALESCE(${incoming}, ${stored})`;
  }
  // The scalar MIN and MAX are NULL when either side is, hence the fallbacks.
  const pick = rule === 'least' ? 'MIN' : 'MAX';
  return `COALESCE(${pick}(${stored}, ${incoming}), ${incoming}, ${stored})`;
}

/**
 * Merge one session's rows into one table and return how many did not exist
 * before. A row another session already holds is left alone. `session_id` is in
 * every key but two: `agent_spawns`, where it follows the owner of the agent,
 * which `agents` never changes either, and `prompts`, whose id names one session.
 * Should two sessions ever carry one prompt, the first one ingested keeps it.
 */
export function mergeFacts<Row>(
  db: SqliteDatabase,
  { table, key, columns, merge, cells }: FactTable<Row>,
  sessionId: string,
  rows: readonly Row[],
): number {
  if (rows.length === 0) {
    return 0;
  }
  const merged = Object.keys(merge).map(
    (column) => [column, mergedSql(table, column, merge)] as const,
  );
  const names = ['session_id', ...columns];
  const upsert = db.prepare(
    `INSERT INTO ${table} (${names.join(', ')})
     VALUES (${names.map(() => '?').join(', ')})
     ON CONFLICT (${key.join(', ')}) DO UPDATE SET
       ${merged.map(([column, value]) => `${column} = ${value}`).join(', ')}
     WHERE ${table}.session_id = excluded.session_id
       AND (${merged.map(([column, value]) => `${table}.${column} IS NOT ${value}`).join(' OR ')})`,
  );
  const count = db.prepare(`SELECT count(*) FROM ${table} WHERE session_id = ?`).pluck();
  return db.transaction((): number => {
    const before = count.get(sessionId) as number;
    for (const row of rows) {
      upsert.run(sessionId, ...cells(row));
    }
    return (count.get(sessionId) as number) - before;
  })();
}
