/**
 * WP-IN10 replay checkpoint store — the persisted half of the tail-follow
 * watcher's change detection.
 *
 * PROBLEM. Replay-on-startup re-reads the WHOLE corpus on every boot: the
 * watcher's fingerprint map lives in process memory, so a restart starts blank
 * and every session is "changed". That is correct and idempotent, but a full
 * cold replay at census scale (141 sessions / 996.4 MiB) is MEASURED at
 * 34.87-39.92 s of boot-time work — paid again on every restart, for sessions
 * whose bytes have not moved in months.
 *
 * FIGURE CORRECTED 2026-09-01. This paragraph used to read "on the measured
 * corpus (12.80 GiB / 1855 sessions) a full cold replay projects to ~137 s".
 * Neither figure was measured. `1855` counts subagent TRANSCRIPTS, not sessions
 * (parser-spec §4.2 census of record: 141 sessions), and the 12.80 GiB carries
 * the same error in different units, which is why it went undetected while the
 * session counts were being corrected: 12.80 GiB / 1855 implies 7.0659 MiB per
 * session, against the measured 996.4 MiB / 141 = 7.0667 MiB — a 0.011%
 * difference, i.e. one clone size multiplied by two different session counts.
 * Corrected, that projection targeted the exact scale since measured, and
 * overstated it by 3.4-3.9x. This store may still be worth its cost against a
 * 35-40 s synchronous stall, but that argument has to be made from the measured
 * figure rather than inherited from the projected one.
 *
 * SHAPE. This store persists exactly what the watcher already computes in
 * memory: sessionId -> {@link fingerprintSession} string. On the next boot the
 * watcher hydrates its map from here, so an unchanged session is not merely
 * ingested-and-ignored — it is never READ from disk at all, because
 * `runCorpusIngest` applies its `sessionFilter` before `buildSessionSubstrate`.
 *
 * A CHECKPOINT MAY CHANGE INGEST WORK, NEVER INGEST RESULTS. Everything here is
 * built to fail in the safe direction — a doubtful checkpoint is dropped and
 * the session is re-ingested:
 *
 *  - SCOPE. Checkpoints are keyed by a sha-256 of the resolved corpus root. A
 *    different root cannot be mistaken for the same corpus, and no absolute
 *    path (which encodes the user's home directory) is ever persisted.
 *  - REVISION. {@link REPLAY_CHECKPOINT_REVISION} stamps the ingest semantics
 *    that produced the projection. Bump it whenever the parser, the cost engine
 *    or the projected schema changes: every checkpoint is invalidated at once
 *    and the corpus is re-read, instead of a code change silently leaving stale
 *    rows in place.
 *  - PROOF OF PROJECTION. A checkpoint is honored only while its session STILL
 *    HAS A ROW in `sessions`. A checkpoint therefore cannot hide a session that
 *    is missing from the database — if the row is gone (restore from an older
 *    backup, a manual delete; retention can never remove `sessions` rows, see
 *    RETENTION_PROTECTED_TABLES), the session re-ingests exactly as it does
 *    today.
 *  - DEGRADE, NEVER CRASH. Every statement is wrapped: an absent, corrupt or
 *    unwritable checkpoint table yields an empty map (a full replay), never an
 *    exception into the ingest loop. The store is a cache, and a cache that
 *    breaks a boot is worse than no cache.
 *
 * What is deliberately NOT trusted: the fingerprint alone. It is written by the
 * watcher only for a session that was successfully ingested in that pass; a
 * failed or quarantined session is never checkpointed, so a restart always
 * reads it again. Its retry budget is not this store's: ARC-5 keeps it in
 * `ingest_failures` (db/ingest-failures.ts), and without that store wired a
 * restart gives the session a fresh budget.
 */
import { createHash } from 'node:crypto';
import type { SqliteDatabase } from './connection';

/**
 * Ingest-semantics stamp carried by every checkpoint row.
 *
 * BUMP THIS whenever a change makes an already-ingested session's projection
 * out of date: parser output, cost attribution, or the shape of the rows the
 * projection writes. Forgetting to bump is the one way this cache can go stale,
 * so it is a constant in code (reviewable in a diff) rather than a value
 * derived at runtime from something that only looks related.
 *
 * HISTORY.
 *  - 1: the first persisted checkpoint.
 *  - 2: migration 21 added `sessions.partial_reason`, `skipped_bytes` and
 *    `usage_records_dropped`, and the parser began counting id-less usage
 *    records and pricing a flat cache-write value. Only an ingest pass writes
 *    those facts, so a revision-1 checkpoint would have kept every finished
 *    session at "not partial, nothing dropped" for good. The bump costs one
 *    full corpus re-read on the first boot after the upgrade.
 *  - 3: R13 / migration 26 added `sessions.claude_code_versions` and
 *    `format_census`, and the parser began skipping (and counting) non-JSON
 *    lines instead of failing the session. A revision-2 checkpoint would leave
 *    every finished session with a NULL census, invisible to /api/health.
 *  - 4: DAT-10 / migration 29 added `sessions.cost_state` and the parser began
 *    reading Claude Code's `cost-state` records. A revision-3 checkpoint would
 *    leave every finished session NULL, outside the reconciliation report.
 *  - 5: migration 31 added `sessions.title` and the parser began reading
 *    Claude Code's `ai-title` records. A revision-4 checkpoint would leave
 *    every finished session without a title for good.
 *  - 6: migration 32 added `agents.description` and the parser began reading
 *    the `description` of the `agent-<hex>.meta.json` sidecar. A revision-5
 *    checkpoint would leave every agent of a finished session unnamed.
 *  - 7: migration 33 added `token_usage.git_branch` and the parser began
 *    reading the `gitBranch` of each usage line. A revision-6 checkpoint would
 *    leave every usage row of a finished session under "no branch recorded".
 *  - 8: migration 34 added the `api_errors` table and the parser began
 *    reading Claude Code's `api_error` records. A revision-7 checkpoint would
 *    leave every finished session with no recorded API error at all.
 *  - 9: migration 35 added the `tool_calls` table and the parser began
 *    reading the `tool_use` / `tool_result` blocks. A revision-8 checkpoint
 *    would leave every finished session with no recorded tool call at all.
 *  - 10: the parser began reading `subagents/model-calls/calls.jsonl.record`,
 *    the compaction calls no transcript carries. A revision-9 checkpoint would
 *    leave their tokens out of every finished session's totals.
 *  - 11: migration 40 added `status_source` and `status_at` to agents and
 *    sessions, and the parser began reading how each run ended (the sidecar's
 *    `finished`, the parent's `task_status` records, the agent's own hand-back).
 *    A revision-10 checkpoint would leave every finished agent 'unknown'.
 *  - 12: migration 41 added `hook_runs`, `limit_refusals`,
 *    `usage_limit_snapshots`, `compactions`, `sessions.credential_kind` and
 *    `tool_calls.result_at`, all read from the transcripts. A revision-11
 *    checkpoint would leave the tables empty and every session 'not_recorded'.
 *  - 13: migration 42 added `session_pull_requests`, `git_operations`,
 *    `agent_spawns`, `workflow_runs`, `workflow_run_agents` and the session's
 *    `custom_title` and `agent_name`. A revision-12 checkpoint would leave all
 *    of them empty.
 *  - 14: migration 43 added `usage_attribution`. A revision-13 checkpoint would
 *    leave the messages of every finished session without a skill, an MCP
 *    server, a request source or an effort level.
 *  - 15: migration 44 added `usage_message_facts`, `prompts`,
 *    `session_durations`, `agent_messages`, `session_lineage`,
 *    `mcp_server_problems` and `tool_denials`. A revision-14 checkpoint would
 *    leave every finished session without a `session_durations` row, which is
 *    what "not recorded" looks like in all seven.
 */
export const REPLAY_CHECKPOINT_REVISION = 15;

export interface ReplayCheckpointStore {
  /**
   * Fingerprints that may be trusted to skip work for `corpusRoot`: current
   * revision, matching scope, and a session row still present. Returns an empty
   * map on ANY problem — the caller then replays the whole corpus.
   */
  load(corpusRoot: string): Map<string, string>;
  /**
   * Record the fingerprints of the sessions that were successfully projected in
   * this pass and drop the rows of sessions that are no longer on disk.
   * Best-effort: a failure here costs a future replay, never the current pass.
   */
  commit(
    corpusRoot: string,
    projected: ReadonlyMap<string, string>,
    present: ReadonlySet<string>,
  ): void;
}

export interface ReplayCheckpointStoreOptions {
  /** Override the semantics stamp (tests drive invalidation with it). */
  readonly revision?: number;
  /** ISO clock for `recorded_at`; defaults to wall time. */
  readonly now?: () => string;
}

/**
 * Stable, path-free identity for a corpus root. sha-256 rather than the raw
 * path: the value is persisted, and an absolute path here would put the user's
 * home directory and project names into the database for no benefit.
 */
export function scopeKeyOf(corpusRoot: string): string {
  return createHash('sha256').update(corpusRoot).digest('hex');
}

export function createReplayCheckpointStore(
  db: SqliteDatabase,
  options: ReplayCheckpointStoreOptions = {},
): ReplayCheckpointStore {
  const revision = options.revision ?? REPLAY_CHECKPOINT_REVISION;
  const now = options.now ?? ((): string => new Date().toISOString());

  function load(corpusRoot: string): Map<string, string> {
    const trusted = new Map<string, string>();
    try {
      const rows = db
        .prepare(
          `SELECT session_id AS sessionId, fingerprint AS fingerprint
             FROM ingest_checkpoints c
            WHERE c.scope = ?
              AND c.ingest_revision = ?
              AND EXISTS (SELECT 1 FROM sessions s WHERE s.id = c.session_id)`,
        )
        .all(scopeKeyOf(corpusRoot), revision) as Array<{
        sessionId: string;
        fingerprint: string;
      }>;
      for (const row of rows) {
        trusted.set(row.sessionId, row.fingerprint);
      }
    } catch {
      // No table, unreadable table, schema drift: forget everything and let the
      // caller do the full, always-correct replay.
      return new Map();
    }
    return trusted;
  }

  function commit(
    corpusRoot: string,
    projected: ReadonlyMap<string, string>,
    present: ReadonlySet<string>,
  ): void {
    const scope = scopeKeyOf(corpusRoot);
    const recordedAt = now();
    try {
      db.transaction((): void => {
        const upsert = db.prepare(
          `INSERT INTO ingest_checkpoints (scope, session_id, fingerprint, ingest_revision, recorded_at)
           VALUES (?, ?, ?, ?, ?)
           ON CONFLICT(scope, session_id) DO UPDATE SET
             fingerprint     = excluded.fingerprint,
             ingest_revision = excluded.ingest_revision,
             recorded_at     = excluded.recorded_at`,
        );
        for (const [sessionId, fingerprint] of projected) {
          upsert.run(scope, sessionId, fingerprint, revision, recordedAt);
        }
        // Prune what is no longer on disk. A vanished session's checkpoint must
        // not survive: were it to reappear byte-identically it would otherwise
        // be skipped on the strength of a stale record.
        const remove = db.prepare(
          'DELETE FROM ingest_checkpoints WHERE scope = ? AND session_id = ?',
        );
        const known = db
          .prepare('SELECT session_id AS sessionId FROM ingest_checkpoints WHERE scope = ?')
          .all(scope) as Array<{ sessionId: string }>;
        for (const row of known) {
          if (!present.has(row.sessionId)) {
            remove.run(scope, row.sessionId);
          }
        }
      }).immediate();
    } catch {
      // Best effort by design (see the module doc): an uncommittable checkpoint
      // means the next boot replays more, which is the safe direction.
    }
  }

  return { load, commit };
}
