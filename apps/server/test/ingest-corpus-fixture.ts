/** A throwaway corpus and a migrated database for the ingest host suites. */
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { getFixture } from '@agenthropic/test-fixtures';
import { openDatabase, runMigrations } from '../src/index';
import type { IngestSettings } from '../src/ingest/ingest-host';

const SLUG = '-tmp-project';

export interface TempCorpus {
  readonly dir: string;
  readonly sessionId: string;
  readonly settings: IngestSettings;
  /** Write the fixture session, its lines passed through `edit` first. */
  writeSession(edit?: (lines: readonly string[]) => string[]): void;
  /** Write the same main transcript again as another session, as a fork does. */
  writeCopy(sessionId: string): void;
  countSessions(): number;
  cleanup(): void;
}

export function createTempCorpus(overrides: Partial<IngestSettings> = {}): TempCorpus {
  const dir = mkdtempSync(join(tmpdir(), 'agenthropic-ingest-host-'));
  const dbPath = join(dir, 'agent.db');
  const corpusRoot = join(dir, 'projects');
  mkdirSync(corpusRoot);
  const migrated = openDatabase(dbPath);
  runMigrations(migrated);
  migrated.close();

  const { files } = getFixture('flat-tool-use');
  const main = files.find((file) => !file.relativePath.includes('/'));
  if (main === undefined) {
    throw new Error('the fixture has no main transcript');
  }
  const sessionId = main.relativePath.slice(0, -'.jsonl'.length);

  return {
    dir,
    sessionId,
    settings: {
      dbPath,
      corpusRoot,
      instance: undefined,
      maxFileBytes: 1024 * 1024,
      intervalMs: 20,
      watchdogThresholdMs: 600_000,
      ...overrides,
    },
    writeSession: (edit = (lines) => [...lines]) => {
      for (const file of files) {
        const path = file === main ? [file.relativePath] : [sessionId, file.relativePath];
        const target = join(corpusRoot, SLUG, ...path);
        mkdirSync(dirname(target), { recursive: true });
        writeFileSync(target, edit(file.lines).join('\n') + '\n');
      }
    },
    writeCopy: (copyId) => {
      const lines = main.lines.map((line) => line.replaceAll(sessionId, copyId));
      writeFileSync(join(corpusRoot, SLUG, `${copyId}.jsonl`), lines.join('\n') + '\n');
    },
    countSessions: () => {
      const db = openDatabase(dbPath);
      try {
        return (db.prepare('SELECT COUNT(*) AS n FROM sessions').get() as { n: number }).n;
      } finally {
        db.close();
      }
    },
    cleanup: () => {
      rmSync(dir, { recursive: true, force: true });
    },
  };
}
