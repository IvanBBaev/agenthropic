/**
 * `readSnapshot`: the statements of one request answer from one state of the
 * database, while another connection (the ingest worker) goes on committing.
 */
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { openDatabase, type SqliteDatabase } from '../src/db/connection';
import { readSnapshot } from '../src/db/read-snapshot';
import { createMigratedTempDb, type TempDb } from './helpers';

describe('readSnapshot', () => {
  let temp: TempDb;
  let writer: SqliteDatabase;

  beforeEach(() => {
    temp = createMigratedTempDb();
    writer = openDatabase(temp.path);
  });

  afterEach(() => {
    writer.close();
    temp.cleanup();
  });

  const count = (): number =>
    (temp.db.prepare('SELECT COUNT(*) AS n FROM sessions').get() as { n: number }).n;
  const insert = (id: string): void => {
    writer.prepare(`INSERT INTO sessions (id, project_slug) VALUES (?, 'proj')`).run(id);
  };

  it('hides a commit that lands between two statements, and shows it afterwards', () => {
    const seen = readSnapshot(temp.db, () => {
      const before = count();
      insert('s-1'); // not blocked by the open read
      return [before, count()];
    });
    expect(seen).toEqual([0, 0]);
    expect(count()).toBe(1);
  });

  it('passes the error of the read through and leaves no transaction open', () => {
    expect(() =>
      readSnapshot(temp.db, () => {
        throw new Error('read failed');
      }),
    ).toThrow('read failed');
    expect(temp.db.inTransaction).toBe(false);
  });
});
