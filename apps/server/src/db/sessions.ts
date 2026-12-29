/**
 * WP-D4 - upsert path for sessions (the subagent-tree roots).
 *
 * A session is keyed on its session-uuid (parser-spec 6.2), never the project
 * slug. Idempotent: re-applying the same id refreshes the row in place via
 * ON CONFLICT(id) DO UPDATE, so re-parsing a transcript never duplicates a
 * root. Uses a named-parameter prepared statement. `last_activity_at` never
 * moves backwards and `status` moves by the instant of its evidence
 * (`db/status-evidence.ts`).
 */
import type { CredentialKind, FormatCensus, ParsedCostState } from '@agenthropic/core';
import type { AgentStatus } from '@agenthropic/shared';
import type { SqliteDatabase } from './connection';
import { earlierInstantSql, laterInstantSql } from './instant-order';
import { statusEvidenceAssignmentsSql, type StatusEvidence } from './status-evidence';

export interface SessionUpsert {
  readonly id: string;
  readonly projectSlug: string | null;
  readonly startedAt: string | null;
  readonly lastActivityAt: string | null;
  readonly status: string;
  /**
   * Owner decision 1 - why this pass could not read the session whole, or null
   * for a whole read. Omitted means null. Overwritten on every pass: the
   * latest ingest pass is the truth, so a main transcript that comes back
   * under the read cap clears the flag.
   */
  readonly partialReason?: 'main-transcript-oversize' | null;
  /** The skipped main transcript's size in bytes; null when unknown or whole. */
  readonly partialSkippedBytes?: number | null;
  /**
   * Owner decision 2 (NN1) - assistant usage records with no `message.id`,
   * excluded because they cannot be deduplicated. Omitted means 0; overwritten
   * on every pass like the two fields above.
   */
  readonly usageRecordsDropped?: number;
  /**
   * R13 / DAT-11 - the sorted `version` stamps of this pass's transcripts,
   * stored as a JSON array. Omitted means null (not known). Overwritten on
   * every pass.
   */
  readonly claudeCodeVersions?: readonly string[] | null;
  /**
   * R13 - this pass's format-drift census (`FormatCensus` from
   * @agenthropic/core), stored as JSON. Omitted means null (not known).
   * Overwritten on every pass; a partial pass censuses only what it read.
   */
  readonly formatCensus?: FormatCensus | null;
  /**
   * DAT-10 - what this pass read of the main transcript's `cost-state`
   * records (`ParsedCostState` from @agenthropic/core), stored as JSON.
   * Omitted means null. A whole pass overwrites; a partial pass, which did not
   * read the main, keeps the stored value unless it has one of its own.
   */
  readonly costState?: ParsedCostState | null;
  /**
   * The session title from the main transcript's `ai-title` records, already
   * shaped by the label storage rule (`ingest/label.ts`). Omitted means null.
   * Follows the `costState` rule: a whole pass overwrites; a partial pass,
   * which did not read the main, keeps the stored value unless it has one of
   * its own.
   */
  readonly title?: string | null;
  /** The title a person gave the session; same source, shaping and rule as `title`. */
  readonly customTitle?: string | null;
  /** The agent name set for the session; same source, shaping and rule as `title`. */
  readonly agentName?: string | null;
  /**
   * Which kind of credential the main transcript says the session used, never
   * the credential. Omitted or null is stored as `not_recorded`. Follows the
   * `costState` rule.
   */
  readonly credentialKind?: CredentialKind | null;
  /**
   * Where `status` came from and the instant it is about. Omitted means not
   * known: the status then competes on `lastActivityAt` (`db/status-evidence.ts`).
   */
  readonly statusEvidence?: StatusEvidence | null;
}

export function upsertSession(db: SqliteDatabase, row: SessionUpsert): void {
  db.prepare(
    `INSERT INTO sessions (id, project_slug, started_at, last_activity_at, status,
                           partial_reason, partial_skipped_bytes, usage_records_dropped,
                           claude_code_versions, format_census, cost_state, title,
                           credential_kind, status_source, status_at, custom_title, agent_name)
     VALUES (@id, @projectSlug, @startedAt, @lastActivityAt, @status,
             @partialReason, @partialSkippedBytes, @usageRecordsDropped,
             @claudeCodeVersions, @formatCensus, @costState, @title,
             @credentialKind, @statusSource, @statusAt, @customTitle, @agentName)
     ON CONFLICT(id) DO UPDATE SET
       project_slug     = excluded.project_slug,
       -- Honesty facts about THIS pass, not accumulations: overwritten, so a
       -- session read whole again stops claiming to be partial.
       partial_reason        = excluded.partial_reason,
       partial_skipped_bytes = excluded.partial_skipped_bytes,
       -- R13: the census of THIS pass (deterministic JSON, so an identical
       -- replay writes identical bytes).
       claude_code_versions  = excluded.claude_code_versions,
       format_census         = excluded.format_census,
       -- DAT-10: the record lives in the main transcript only. A partial pass
       -- did not read the main, so its NULL is absence of evidence and the
       -- stored value stands; a whole read is the truth and overwrites (a
       -- session whose record vanished reads NULL again).
       cost_state            = CASE
         WHEN excluded.partial_reason IS NOT NULL
           THEN COALESCE(excluded.cost_state, sessions.cost_state)
         ELSE excluded.cost_state
       END,
       -- The title lives in the main transcript only, so it follows the
       -- cost_state rule above for the same reason: a partial pass's NULL is
       -- absence of evidence, a whole read is the truth.
       title                 = CASE
         WHEN excluded.partial_reason IS NOT NULL
           THEN COALESCE(excluded.title, sessions.title)
         ELSE excluded.title
       END,
       -- Both from the main transcript only: the same rule.
       custom_title          = CASE
         WHEN excluded.partial_reason IS NOT NULL
           THEN COALESCE(excluded.custom_title, sessions.custom_title)
         ELSE excluded.custom_title
       END,
       agent_name            = CASE
         WHEN excluded.partial_reason IS NOT NULL
           THEN COALESCE(excluded.agent_name, sessions.agent_name)
         ELSE excluded.agent_name
       END,
       -- Read from the main transcript only, so the same rule again. Here the
       -- word for "no evidence" is 'not_recorded', not NULL.
       credential_kind       = CASE
         WHEN excluded.partial_reason IS NOT NULL AND excluded.credential_kind = 'not_recorded'
           THEN sessions.credential_kind
         ELSE excluded.credential_kind
       END,
       -- One exception to "overwritten". A partial pass did not read the main,
       -- so its count misses the main's id-less records - while the totals
       -- still hold the main's usage from the passes that did read it, with
       -- those records still left out. The count is a lower bound and must not
       -- shrink: a partial pass can only raise it. A whole read is exact and
       -- overwrites as before. (An identical replay writes an identical value.)
       usage_records_dropped = CASE
         WHEN excluded.partial_reason IS NOT NULL
           THEN MAX(sessions.usage_records_dropped, excluded.usage_records_dropped)
         ELSE excluded.usage_records_dropped
       END,
       -- Monotonic non-increasing, the mirror of last_activity_at below: a
       -- pass whose earliest agent starts LATER (compaction evicted the head,
       -- a skipped file, duplicate-slug dedupe picking a copy that starts
       -- later) must not move the session start forward. A NULL is absence
       -- of evidence, so the known side wins. Ordered as instants, not text
       -- (db/instant-order.ts): a legacy offset-spelled row must not misorder.
       started_at       = ${earlierInstantSql('excluded.started_at', 'sessions.started_at')},
       -- Monotonic non-decreasing, never overwrite: the anchor is the MAX
       -- endedAt over the agents a pass emitted, so a pass that reads LESS (a
       -- skipped subagent transcript, or duplicate-slug dedupe picking a
       -- shorter copy) would move it backwards. A regressed anchor misorders
       -- the session lists and, for a row with no status_at, makes the next
       -- unchanged replay read as new activity. A NULL is
       -- absence of evidence, so the known side wins; the pair is ordered as
       -- instants, not text (db/instant-order.ts). Every SET
       -- expression sees the PRE-update row, so the status rule below still
       -- compares against the stored anchor even though this column is
       -- assigned first. An identical replay writes an identical value, which
       -- keeps the P0 byte-identical double-replay proof intact.
       last_activity_at = ${laterInstantSql('excluded.last_activity_at', 'sessions.last_activity_at')},
       ${statusEvidenceAssignmentsSql('sessions', 'last_activity_at')}`,
  ).run({
    id: row.id,
    projectSlug: row.projectSlug,
    startedAt: row.startedAt,
    lastActivityAt: row.lastActivityAt,
    status: row.status,
    partialReason: row.partialReason ?? null,
    partialSkippedBytes: row.partialSkippedBytes ?? null,
    usageRecordsDropped: row.usageRecordsDropped ?? 0,
    claudeCodeVersions:
      row.claudeCodeVersions == null ? null : JSON.stringify([...row.claudeCodeVersions].sort()),
    formatCensus: row.formatCensus == null ? null : JSON.stringify(row.formatCensus),
    costState: row.costState == null ? null : JSON.stringify(row.costState),
    title: row.title ?? null,
    customTitle: row.customTitle ?? null,
    agentName: row.agentName ?? null,
    credentialKind: row.credentialKind ?? 'not_recorded',
    statusSource: row.statusEvidence?.source ?? null,
    statusAt: row.statusEvidence?.at ?? null,
  });
}

/**
 * A session's status mirrors its MAIN agent's status — one rule, one place,
 * used by both the hook applier and the watchdog so the two can never drift.
 * The provenance is mirrored with it: the session's status IS the main agent's,
 * so it came from the same place at the same instant.
 *
 * Deliberately expressed as a single guarded UPDATE: if `agentId` is a
 * subagent (or unknown), the subselect matches nothing and the statement is a
 * no-op. A subagent finishing says nothing about whether its parent session is
 * still working, so it must NOT touch the session row.
 */
export function mirrorMainAgentStatus(
  db: SqliteDatabase,
  agentId: string,
  status: AgentStatus,
  evidence: StatusEvidence | null = null,
): void {
  db.prepare(
    `UPDATE sessions
        SET status = ?, status_source = ?, status_at = ?
      WHERE id = (SELECT session_id FROM agents WHERE id = ? AND type = 'main')`,
  ).run(status, evidence?.source ?? null, evidence?.at ?? null, agentId);
}
