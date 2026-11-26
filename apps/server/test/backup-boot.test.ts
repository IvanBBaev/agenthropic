/**
 * R9 - the boot catch-up backup. The daily timer counts from process start, so
 * a server restarted more often than once a day never reached its first
 * backup. Boot now takes one when the database existed before this boot and
 * the newest backup is missing or at least a day old - without a retention
 * pass, which stays with the daily timer (boot only reports it as a dry run).
 */
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  rmSync,
  utimesSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { BACKUP_INTERVAL_MS, bootBackupDue, scheduleDailyBackups, start } from '../src/index';
import { openDatabase } from '../src/db/connection';
import { runMigrations } from '../src/db/migrations';
import type { RetentionPort } from '../src/retention/port';
import { NO_RETENTION } from '../src/retention/policy';
import {
  countRows,
  createMigratedTempDb,
  insertAgent,
  insertProjectionEvent,
  insertSession,
  TEST_TOKEN,
} from './helpers';

const DATED_BACKUP = /^agenthropic-\d{4}-\d{2}-\d{2}T\d{2}-\d{2}-\d{2}-\d{3}Z\.db$/;
const NOW = new Date('2026-11-26T12:00:00.000Z');
/** Far outside the signed 90-day events window. */
const OLD = '2026-01-15T00:00:00.000Z';

describe('bootBackupDue (R9)', () => {
  it('is never due for a database this boot created', () => {
    expect(bootBackupDue({ databaseExisted: false, lastBackupAt: null, now: NOW })).toBe(false);
  });

  it('is due for an existing database with no backup at all', () => {
    expect(bootBackupDue({ databaseExisted: true, lastBackupAt: null, now: NOW })).toBe(true);
  });

  it('is due from exactly one interval after the newest backup, on the daily default', () => {
    const dayAgo = new Date(NOW.getTime() - BACKUP_INTERVAL_MS);
    const justUnder = new Date(NOW.getTime() - BACKUP_INTERVAL_MS + 1);
    expect(bootBackupDue({ databaseExisted: true, lastBackupAt: dayAgo, now: NOW })).toBe(true);
    expect(bootBackupDue({ databaseExisted: true, lastBackupAt: justUnder, now: NOW })).toBe(false);
  });

  it('honours a custom interval', () => {
    const lastBackupAt = new Date(NOW.getTime() - 60_000);
    expect(
      bootBackupDue({ databaseExisted: true, lastBackupAt, now: NOW, intervalMs: 60_000 }),
    ).toBe(true);
  });

  it('treats a backup stamped in the future (a clock step) as fresh', () => {
    const future = new Date(NOW.getTime() + BACKUP_INTERVAL_MS);
    expect(bootBackupDue({ databaseExisted: true, lastBackupAt: future, now: NOW })).toBe(false);
  });
});

describe('scheduleDailyBackups().runCatchUp (R9)', () => {
  const cleanups: Array<() => void> = [];

  afterEach(() => {
    for (const cleanup of cleanups.splice(0)) {
      cleanup();
    }
  });

  function retentionSpy(): RetentionPort & { runs: number } {
    const port = {
      policy: NO_RETENTION,
      runs: 0,
      run(): never {
        port.runs += 1;
        throw new Error('retention must not run at boot');
      },
    };
    return port;
  }

  it('writes and mirrors one dated backup and runs NO retention pass', async () => {
    const temp = createMigratedTempDb();
    cleanups.push(() => {
      temp.cleanup();
    });
    const directory = join(temp.dir, 'backups');
    const mirrorDirectory = join(temp.dir, 'mirror');
    mkdirSync(mirrorDirectory);
    const retention = retentionSpy();
    const lines: string[] = [];
    const errors: string[] = [];
    const scheduler = scheduleDailyBackups(temp.db, directory, retention, {
      now: () => NOW,
      log: (line) => lines.push(line),
      logError: (line) => errors.push(line),
      mirrorDirectory,
    });
    try {
      await scheduler.runCatchUp();
    } finally {
      scheduler.stop();
    }
    const files = readdirSync(directory);
    expect(files).toHaveLength(1);
    expect(files[0]).toMatch(DATED_BACKUP);
    expect(readdirSync(mirrorDirectory)).toEqual(files);
    expect(retention.runs).toBe(0);
    expect(lines[0]).toMatch(/^database backup at boot: wrote .*\.db\.$/);
    expect(lines[1]).toMatch(/^database backup mirror: wrote /);
    expect(lines).toHaveLength(2);
    expect(errors).toEqual([]);
    expect(scheduler.state()).toEqual({
      lastBackupAt: NOW,
      lastError: null,
      mirror: { lastMirrorAt: NOW, lastError: null },
    });
  });

  it('a failed catch-up is logged as a boot backup failure and reported, never thrown', async () => {
    const temp = createMigratedTempDb();
    cleanups.push(() => {
      temp.cleanup();
    });
    const errors: string[] = [];
    const scheduler = scheduleDailyBackups(temp.db, join(temp.dir, 'backups'), retentionSpy(), {
      backup: () => Promise.reject(new Error('disk full')),
      log: () => undefined,
      logError: (line) => errors.push(line),
    });
    try {
      await expect(scheduler.runCatchUp()).resolves.toBeUndefined();
    } finally {
      scheduler.stop();
    }
    expect(errors).toEqual(['database backup at boot failed: disk full']);
    expect(scheduler.state()).toEqual({ lastBackupAt: null, lastError: 'disk full' });
  });
});

describe('the boot catch-up backup through start() (R9)', () => {
  const dirs: string[] = [];

  afterEach(() => {
    vi.restoreAllMocks();
    for (const dir of dirs.splice(0)) {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  /** A migrated database on disk, closed again, as a previous boot leaves it. */
  function existingDatabase(seedOldEvent = false): { dir: string; dbPath: string } {
    const dir = mkdtempSync(join(tmpdir(), 'agenthropic-boot-backup-'));
    dirs.push(dir);
    const dbPath = join(dir, 'agent.db');
    const db = openDatabase(dbPath);
    runMigrations(db);
    if (seedOldEvent) {
      insertSession(db, 's1');
      insertAgent(db, 'a1', 's1');
      insertProjectionEvent(db, 'old-1', OLD);
    }
    db.close();
    return { dir, dbPath };
  }

  function boot(dbPath: string): ReturnType<typeof start> {
    return start({
      DASHBOARD_TOKEN: TEST_TOKEN,
      DASHBOARD_PORT: '0',
      DASHBOARD_DB_PATH: dbPath,
      DASHBOARD_INGEST: '0',
    });
  }

  it('an existing database with no backup gets one at boot, and no retention pass runs', async () => {
    const log = vi.spyOn(console, 'log').mockImplementation(() => undefined);
    const error = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const { dir, dbPath } = existingDatabase(true);
    const server = await boot(dbPath);
    try {
      await vi.waitFor(() => {
        expect(log).toHaveBeenCalledWith(expect.stringContaining('database backup at boot: wrote'));
      });
      const files = readdirSync(join(dir, 'backups'));
      expect(files).toHaveLength(1);
      expect(files[0]).toMatch(DATED_BACKUP);
      // The event is outside the 90-day window, yet still there: boot prunes nothing.
      expect(countRows(server.db, 'events')).toBe(1);
      expect(log).not.toHaveBeenCalledWith(expect.stringMatching(/^retention: /));
      expect(error).not.toHaveBeenCalled();
    } finally {
      await server.close();
    }
  });

  it('close() right after boot waits for the in-flight catch-up backup', async () => {
    vi.spyOn(console, 'log').mockImplementation(() => undefined);
    const error = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const { dir, dbPath } = existingDatabase();
    const server = await boot(dbPath);
    await server.close();
    // The backup finished before the connection closed: no failure, one file,
    // and no `.partial` left behind.
    expect(error).not.toHaveBeenCalled();
    const files = readdirSync(join(dir, 'backups'));
    expect(files).toHaveLength(1);
    expect(files[0]).toMatch(DATED_BACKUP);
  });

  it('a backup younger than a day means no boot backup', async () => {
    const log = vi.spyOn(console, 'log').mockImplementation(() => undefined);
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const { dir, dbPath } = existingDatabase();
    const backupsDir = join(dir, 'backups');
    mkdirSync(backupsDir);
    const recent = join(backupsDir, 'agenthropic-2026-11-26T00-00-00-000Z.db');
    writeFileSync(recent, 'x');
    const hourAgo = new Date(Date.now() - 60 * 60 * 1000);
    utimesSync(recent, hourAgo, hourAgo);
    const server = await boot(dbPath);
    await server.close();
    expect(readdirSync(backupsDir)).toEqual(['agenthropic-2026-11-26T00-00-00-000Z.db']);
    expect(log).not.toHaveBeenCalledWith(expect.stringContaining('database backup at boot'));
  });

  it('a database this boot created gets no boot backup', async () => {
    const log = vi.spyOn(console, 'log').mockImplementation(() => undefined);
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const dir = mkdtempSync(join(tmpdir(), 'agenthropic-boot-backup-'));
    dirs.push(dir);
    const server = await boot(join(dir, 'data', 'agent.db'));
    await server.close();
    const backupsDir = join(dir, 'data', 'backups');
    expect(existsSync(backupsDir) ? readdirSync(backupsDir) : []).toEqual([]);
    expect(log).not.toHaveBeenCalledWith(expect.stringContaining('database backup at boot'));
  });
});
