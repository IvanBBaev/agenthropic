/**
 * Migration 41: what the new tables and columns hold before anything is
 * written, and the values they refuse.
 */
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  COMPACTIONS,
  HOOK_RUNS,
  LIMIT_REFUSALS,
  USAGE_LIMIT_SNAPSHOTS,
} from '../src/db/session-records';
import { createMigratedTempDb, insertSession, type TempDb } from './helpers';

const AT = '2026-12-26T10:00:00.000Z';

describe('migration 41 (session-records)', () => {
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

  it('calls the credential kind of an unread session not recorded, and accepts only three words', () => {
    const read = temp.db.prepare('SELECT credential_kind FROM sessions').pluck();
    expect(read.get()).toBe('not_recorded');
    const set = temp.db.prepare('UPDATE sessions SET credential_kind = ?');
    expect(() => set.run('subscription_login')).not.toThrow();
    expect(() => set.run('api_key')).not.toThrow();
    expect(() => set.run('login')).toThrow(/CHECK/);
    expect(() => set.run(null)).toThrow(/NOT NULL/);
  });

  it.each([HOOK_RUNS, LIMIT_REFUSALS, USAGE_LIMIT_SNAPSHOTS, COMPACTIONS])(
    'gives the writer of $table every column',
    ({ table, columns }) => {
      const actual = temp.db.prepare('SELECT name FROM pragma_table_info(?)').pluck().all(table);
      expect([...actual].sort()).toEqual([...columns, 'session_id'].sort());
    },
  );

  const own = { uuid: 'u-1', session_id: 's-1', agent_id: 's-1' };
  const run = { ...own, recorded_at: AT, is_async: 0 };
  const limit = { ...own, ordinal: 0, recorded_at: AT, limit_kind: 'session', percent: 140.5 };

  it.each<[string, Record<string, unknown>]>([
    ['hook_runs', run],
    ['limit_refusals', { ...own, occurred_at: AT }],
    ['usage_limit_snapshots', limit],
    ['compactions', { ...own, recorded_at: AT }],
  ])('accepts a row of %s with every optional value unknown', (table, values) => {
    expect(() => {
      insert(table, values);
    }).not.toThrow();
  });

  it.each<[string, Record<string, unknown>]>([
    ['hook_runs', { ...run, recorded_at: '2026-12-26T10:00:00Z' }],
    ['hook_runs', { ...run, outcome: 'blocked' }],
    ['hook_runs', { ...run, label: 'a'.repeat(121) }],
    ['hook_runs', { ...run, duration_ms: -1 }],
    ['limit_refusals', { ...own, occurred_at: AT, resets_at: 'tomorrow' }],
    ['limit_refusals', { ...own, occurred_at: AT, limit_window: '' }],
    ['usage_limit_snapshots', { ...limit, percent: -1 }],
    ['usage_limit_snapshots', { ...limit, limit_kind: '' }],
    ['compactions', { ...own, recorded_at: AT, tokens_before: -1 }],
  ])('refuses a value %s must not hold', (table, values) => {
    expect(() => {
      insert(table, values);
    }).toThrow(/CHECK/);
  });
});
