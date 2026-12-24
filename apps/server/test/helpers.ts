import { mkdtempSync, rmSync } from 'node:fs';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { openDatabase, type SqliteDatabase } from '../src/db/connection';
import { runMigrations } from '../src/db/migrations';
import type { FastifyInstance } from 'fastify';

export interface TempDb {
  readonly db: SqliteDatabase;
  readonly dir: string;
  readonly path: string;
  cleanup(): void;
}

/** Open a fresh migrated database in a throwaway temp directory. */
export function createMigratedTempDb(): TempDb {
  const dir = mkdtempSync(join(tmpdir(), 'agenthropic-server-test-'));
  const path = join(dir, 'test.db');
  const db = openDatabase(path);
  runMigrations(db);
  return {
    db,
    dir,
    path,
    cleanup(): void {
      try {
        db.close();
      } catch {
        // already closed by the test
      }
      rmSync(dir, { recursive: true, force: true });
    },
  };
}

export const TEST_TOKEN = 'test-token-0123456789abcdef';

export function insertSession(db: SqliteDatabase, id: string): void {
  db.prepare(
    `INSERT INTO sessions (id, project_slug, started_at, last_activity_at, status)
     VALUES (?, 'test-slug', '2026-07-11T00:00:00Z', '2026-07-11T00:00:00Z', 'active')`,
  ).run(id);
}

export function insertAgent(
  db: SqliteDatabase,
  id: string,
  sessionId: string,
  parentAgentId: string | null = null,
  status = 'working',
): void {
  db.prepare(
    `INSERT INTO agents (id, session_id, type, subagent_type, status, parent_agent_id, first_seen_at, last_seen_at)
     VALUES (?, ?, 'subagent', 'explorer', ?, ?, '2026-07-11T00:00:00Z', '2026-07-11T00:00:00Z')`,
  ).run(id, sessionId, status, parentAgentId);
}

/**
 * One projection event (`events_raw` + `events`) for retention tests. The
 * session/agent must already exist (see {@link insertSession},
 * {@link insertAgent}); `occurredAt` is what the age window is measured on.
 */
export function insertProjectionEvent(
  db: SqliteDatabase,
  key: string,
  occurredAt: string,
  sessionId = 's1',
  agentId = 'a1',
): void {
  const raw = db
    .prepare(
      `INSERT INTO events_raw (idempotency_key, source, event_type, payload, received_at)
       VALUES (?, 'hook', 'PreToolUse', '{}', ?)`,
    )
    .run(key, occurredAt);
  db.prepare(
    `INSERT INTO events (raw_event_id, session_id, agent_id, event_type, occurred_at)
     VALUES (?, ?, ?, 'PreToolUse', ?)`,
  ).run(raw.lastInsertRowid, sessionId, agentId, occurredAt);
}

/** One priced `token_usage` row for retention tests (the never-pruned table). */
export function insertTokenUsage(
  db: SqliteDatabase,
  messageId: string,
  occurredAt: string,
  sessionId = 's1',
  agentId = 'a1',
): void {
  db.prepare(
    `INSERT INTO token_usage (session_id, agent_id, message_id, model, bucket, tokens, occurred_at)
     VALUES (?, ?, ?, 'claude-opus-4-8', 'input', 1000, ?)`,
  ).run(sessionId, agentId, messageId, occurredAt);
}

export function countRows(
  db: SqliteDatabase,
  table: 'events' | 'token_usage' | 'events_raw',
): number {
  return (db.prepare(`SELECT COUNT(*) AS n FROM ${table}`).get() as { n: number }).n;
}

/**
 * The IP listener at `index` of `app.addresses()`. Since fastify 5.12 an entry
 * may be a pipe or socket path string; the server only ever listens on an IP,
 * so a string here is a test failure, not a case to handle.
 */
export function networkAddress(app: FastifyInstance, index = 0): AddressInfo {
  const entry = app.addresses()[index];
  if (entry === undefined || typeof entry === 'string') {
    throw new Error(`expected an IP listener at index ${String(index)}, got ${String(entry)}`);
  }
  return entry;
}

/** The one model whose long prompts (over 100k tokens) have rates of their own. */
export const TIERED_MODEL = 'claude-haiku-5-5';

/**
 * The poison for tests that need ingest to REFUSE a session. Price never
 * refuses one: usage without a rate is stored and counted unpriced (R2), and
 * so is a long prompt without a long-prompt rate (migration 38). Two records
 * of one message that name different models are a corrupted transcript, which
 * ingest refuses before any write.
 */
export const REFUSED_REASON = /conflicting model/;

/** `lines` plus a copy of its last usage record that names another model. */
export function poisonLines(lines: readonly string[]): string[] {
  const source = lines.findLast((line) => line.includes('"usage"'));
  if (source === undefined) {
    return [...lines];
  }
  const record = JSON.parse(source) as { message: Record<string, unknown> };
  const copy = {
    ...record,
    uuid: 'ffffffff-0000-4000-8000-00000000dead',
    message: { ...record.message, model: 'synthetic-model-conflict' },
  };
  return [...lines, JSON.stringify(copy)];
}
