/**
 * Migration 40: a status carries where it came from and when it was true. Rows
 * written before it keep the new columns NULL.
 */
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { RUN_ENDINGS, STATUS_SOURCES } from '../src/db/status-evidence';
import { createMigratedTempDb, insertAgent, insertSession, type TempDb } from './helpers';

describe('migration 40 (status-evidence)', () => {
  let temp: TempDb;

  beforeEach(() => {
    temp = createMigratedTempDb();
    insertSession(temp.db, 's-1');
    insertAgent(temp.db, 'a-1', 's-1');
  });

  afterEach(() => {
    temp.cleanup();
  });

  it.each(['agents', 'sessions'])('leaves %s without provenance until it is written', (table) => {
    expect(temp.db.prepare(`SELECT status_source, status_at FROM ${table}`).get()).toEqual({
      status_source: null,
      status_at: null,
    });
  });

  it.each(['agents', 'sessions'])('accepts exactly the known sources on %s', (table) => {
    const set = temp.db.prepare(`UPDATE ${table} SET status_source = ?`);
    for (const source of STATUS_SOURCES) expect(() => set.run(source)).not.toThrow();
    expect(() => set.run('guess')).toThrow(/CHECK/);
  });

  it('accepts exactly the known endings, on agents only', () => {
    expect(temp.db.prepare('SELECT ended_as FROM agents').get()).toEqual({ ended_as: null });
    const set = temp.db.prepare('UPDATE agents SET ended_as = ?');
    for (const ending of RUN_ENDINGS) expect(() => set.run(ending)).not.toThrow();
    expect(() => set.run('error')).toThrow(/CHECK/);
    expect(() => temp.db.prepare('SELECT ended_as FROM sessions')).toThrow(/no such column/);
  });
});
