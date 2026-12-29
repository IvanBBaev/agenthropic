/**
 * Migration 42: what the new tables and columns accept with nothing known, and
 * the values they refuse.
 */
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  AGENT_SPAWNS,
  GIT_OPERATIONS,
  PULL_REQUESTS,
  WORKFLOW_RUNS,
  WORKFLOW_RUN_AGENTS,
} from '../src/db/identity-records';
import { createMigratedTempDb, insertSession, type TempDb } from './helpers';

const AT = '2026-12-29T10:00:00.000Z';
const LONG = 'a'.repeat(121);

describe('migration 42 (identity-outcomes)', () => {
  let temp: TempDb;

  beforeEach(() => {
    temp = createMigratedTempDb();
    insertSession(temp.db, 's-1');
  });

  afterEach(() => {
    temp.cleanup();
  });

  function insert(table: string, values: Record<string, unknown>): void {
    const names = Object.keys(values);
    temp.db
      .prepare(
        `INSERT INTO ${table} (${names.join(', ')}) VALUES (${names.map(() => '?').join(', ')})`,
      )
      .run(...Object.values(values));
  }

  it.each(['custom_title', 'agent_name'])(
    'bounds sessions.%s, NULL until one is read',
    (column) => {
      expect(temp.db.prepare(`SELECT ${column} FROM sessions`).pluck().get()).toBeNull();
      const set = temp.db.prepare(`UPDATE sessions SET ${column} = ?`);
      expect(() => set.run('a'.repeat(120))).not.toThrow();
      expect(() => set.run(LONG)).toThrow(/CHECK/);
      expect(() => set.run('')).toThrow(/CHECK/);
    },
  );

  it.each([GIT_OPERATIONS, PULL_REQUESTS, AGENT_SPAWNS, WORKFLOW_RUNS, WORKFLOW_RUN_AGENTS])(
    'gives the writer of $table every column',
    ({ table, columns }) => {
      const actual = temp.db.prepare('SELECT name FROM pragma_table_info(?)').pluck().all(table);
      expect([...actual].sort()).toEqual([...columns, 'session_id'].sort());
    },
  );

  it.each([PULL_REQUESTS, AGENT_SPAWNS, WORKFLOW_RUNS, WORKFLOW_RUN_AGENTS])(
    'has a merge rule for every column of $table outside its key, and the key it names',
    ({ table, key, columns, merge }) => {
      const declared = temp.db
        .prepare('SELECT name FROM pragma_table_info(?) WHERE pk > 0 ORDER BY pk')
        .pluck()
        .all(table);
      expect(declared).toEqual(key);
      expect(Object.keys(merge)).toEqual(columns.filter((column) => !key.includes(column)));
    },
  );

  const link = { session_id: 's-1', repository: 'example-org/gadgets', number: 7 };
  const operation = {
    uuid: 'u-1',
    kind: 'push',
    session_id: 's-1',
    agent_id: 's-1',
    occurred_at: AT,
  };
  const spawn = { agent_id: 'a-1', session_id: 's-1', is_fork: 0, worktree_removed: 0 };
  const run = { session_id: 's-1', run_id: 'wf_1', journal_recorded: 0 };
  const member = { session_id: 's-1', run_id: 'wf_1', agent_id: 'a-1' };

  it.each<[string, Record<string, unknown>]>([
    ['session_pull_requests', link],
    ['git_operations', operation],
    ['agent_spawns', spawn],
    ['workflow_runs', run],
    ['workflow_run_agents', member],
  ])('accepts a row of %s with every optional value unknown', (table, values) => {
    expect(() => {
      insert(table, values);
    }).not.toThrow();
  });

  it.each<[string, Record<string, unknown>]>([
    ['session_pull_requests', { ...link, number: 0 }],
    ['session_pull_requests', { ...link, repository: LONG }],
    ['session_pull_requests', { ...link, linked_at: '2026-12-29T10:00:00Z' }],
    ['git_operations', { ...operation, kind: 'merge' }],
    ['git_operations', { ...operation, occurred_at: 'today' }],
    ['git_operations', { ...operation, branch: LONG }],
    ['git_operations', { ...operation, action: '' }],
    ['git_operations', { ...operation, pull_request_number: 0 }],
    ['git_operations', { ...operation, pull_request_repository: LONG }],
    ['agent_spawns', { ...spawn, asked_background: 2 }],
    ['agent_spawns', { ...spawn, ran_background: 2 }],
    ['agent_spawns', { ...spawn, asked_model: LONG }],
    ['agent_spawns', { ...spawn, asked_effort: LONG }],
    ['agent_spawns', { ...spawn, asked_isolation: LONG }],
    ['agent_spawns', { ...spawn, spawn_depth: -1 }],
    ['agent_spawns', { ...spawn, worktree_path: LONG }],
    ['agent_spawns', { ...spawn, worktree_branch: LONG }],
    ['workflow_runs', { ...run, run_id: LONG }],
    ['workflow_run_agents', { ...member, position: -1 }],
    ['workflow_run_agents', { ...member, phase: LONG }],
    ['workflow_run_agents', { ...member, label: LONG }],
    ['workflow_run_agents', { ...member, result_recorded: 2 }],
  ])('refuses a value %s must not hold', (table, values) => {
    expect(() => {
      insert(table, values);
    }).toThrow(/CHECK/);
  });
});
