/**
 * WP-IN7 — the projection: write one {@link NormalizedSession} to storage
 * inside a single transaction.
 *
 * This is the impure half of the WP-IN6/IN7 pair. Everything it does is a
 * consequence of a decision already taken by the pure normalizer — the row
 * shapes, the agent insertion order, the nulled-but-not-lost parents. The only
 * judgement left here is the one that genuinely cannot be made without the
 * outside world: the wall-clock stamp on each edge.
 *
 * TRANSACTION BOUNDARY. All of it commits or none of it does. `now()` is called
 * INSIDE the transaction, per edge, deliberately: a clock that throws mid-write
 * must roll the partial session back rather than leave a half-projected graph
 * (`test/ingest-session.test.ts` drives exactly that).
 *
 * SHORT WRITE LOCK. SQLite has one writer, and a hook, a backup or a retention
 * run on another connection blocks its whole thread while it waits. A live
 * session is re-read in full on every pass and nearly all of it is stored
 * already, so what is stored is read BEFORE the transaction and only the rest is
 * written inside it. If another connection committed in between, that read is no
 * longer trusted and everything is written: slower, never different.
 *
 * NOT A HALT GATE. Pricing must already have succeeded before this is called —
 * see `ingest-session.ts`. Nothing here validates the substrate; by this point
 * the decision to write has been made.
 */
import {
  AGENT_MESSAGES,
  MCP_SERVER_PROBLEMS,
  PROMPTS,
  SESSION_DURATIONS,
  SESSION_LINEAGE,
  TOOL_DENIALS,
  USAGE_MESSAGE_FACTS,
} from '../db/activity-records';
import { upsertAgent } from '../db/agents';
import { insertApiErrors } from '../db/api-errors';
import type { SqliteDatabase } from '../db/connection';
import { insertOrchestrationEdge } from '../db/edges';
import {
  AGENT_SPAWNS,
  GIT_OPERATIONS,
  PULL_REQUESTS,
  WORKFLOW_RUNS,
  WORKFLOW_RUN_AGENTS,
  mergeFacts,
  type FactTable,
} from '../db/identity-records';
import { withoutStoredMessageRows, writeMessageRows } from '../db/message-records';
import {
  COMPACTIONS,
  HOOK_RUNS,
  LIMIT_REFUSALS,
  USAGE_LIMIT_SNAPSHOTS,
  insertRecords,
  withoutStoredRecords,
  type RecordTable,
} from '../db/session-records';
import { upsertSession } from '../db/sessions';
import { insertToolCalls, withoutStoredToolCalls } from '../db/tool-calls';
import { insertTokenUsageRows, withoutStoredUsage } from '../db/token-usage';
import { USAGE_ATTRIBUTION } from '../db/usage-attribution';
import { reconcilePendingSubagentStops } from '../hooks/liveness-status';
import type { AgentStatusChangedEvent } from './ingest-events';
import type { NormalizedSession } from './normalize-session';

/** What the projection actually changed. */
export interface ProjectionCounts {
  readonly agentsUpserted: number;
  readonly edgesInserted: number;
  readonly usageRowsInserted: number;
  /**
   * Messages another session also carries, skipped or taken over by the M-12 /
   * DAT-15 ownership rule.
   */
  readonly crossSessionUsageCollisions: number;
  /** The skipped ones' message ids, so the integrator prices only what this session owns (PAR-3). */
  readonly crossSessionUsageMessageIds: readonly string[];
  /** `api_errors` rows genuinely inserted (migration 34); 0 on an unchanged replay. */
  readonly apiErrorsInserted: number;
  /** `tool_calls` rows genuinely inserted (migration 35); 0 on an unchanged replay. */
  readonly toolCallsInserted: number;
  /** Rows genuinely inserted into the tables of migrations 41 to 44; 0 on an unchanged replay. */
  readonly sessionRecordsInserted: number;
  /**
   * Status transitions produced by replaying stored SubagentStop hooks onto
   * agents FIRST INSERTED by this projection (M-13). Returned rather than
   * published: the projection has no realtime hub, so the caller decides what
   * to do with them — the same seam shape `applyHookLiveness` uses.
   */
  readonly statusReconciliations: readonly AgentStatusChangedEvent[];
}

/**
 * Persist a normalized session. Idempotent: sessions and agents upsert in
 * place, edges and usage rows are INSERT-OR-IGNORE / converge against their
 * UNIQUE logical keys, so a replay of unchanged input reports
 * `edgesInserted === 0` and `usageRowsInserted === 0`.
 */
export function projectSession(
  db: SqliteDatabase,
  normalized: NormalizedSession,
  now: () => string,
): ProjectionCounts {
  let edgesInserted = 0;
  let usageRowsInserted = 0;
  let crossSessionUsageCollisions = 0;
  let crossSessionUsageMessageIds: readonly string[] = [];
  let apiErrorsInserted = 0;
  let toolCallsInserted = 0;
  let sessionRecordsInserted = 0;
  let statusReconciliations: readonly AgentStatusChangedEvent[] = [];

  const versionBeforeRead = dataVersion(db);
  const newUsage = withoutStoredUsage(db, normalized.sessionId, normalized.usage);
  const newAttribution = withoutStoredMessageRows(
    db,
    USAGE_ATTRIBUTION,
    normalized.sessionId,
    normalized.usageAttribution,
  );
  const newMessageFacts = withoutStoredMessageRows(
    db,
    USAGE_MESSAGE_FACTS,
    normalized.sessionId,
    normalized.messageFacts,
  );
  const newHookRuns = withoutStoredRecords(
    db,
    HOOK_RUNS,
    normalized.sessionId,
    normalized.hookRuns,
  );
  const newCompactions = withoutStoredRecords(
    db,
    COMPACTIONS,
    normalized.sessionId,
    normalized.compactions,
  );
  const newToolCalls = withoutStoredToolCalls(db, normalized.sessionId, normalized.toolCalls);

  db.transaction((): void => {
    const readIsCurrent = dataVersion(db) === versionBeforeRead;
    upsertSession(db, normalized.session);

    // Order is load-bearing, and it was fixed by the normalizer: a parent is
    // never referenced before its own row exists (agents.parent_agent_id is a
    // self-FK).
    const newAgentIds = new Set<string>();
    for (const agent of normalized.agents) {
      if (upsertAgent(db, agent).inserted) {
        newAgentIds.add(agent.id);
      }
    }

    // M-13: an agent that JUST got its first row may already have a stored
    // SubagentStop verdict waiting — the hook fired before its transcript was
    // ever parsed. Replay it inside the same transaction, so a fast subagent
    // commits as 'completed', never as watchdog-fodder ending 'unknown'.
    statusReconciliations = reconcilePendingSubagentStops(db, normalized.sessionId, newAgentIds);

    for (const edge of normalized.edges) {
      const { inserted } = insertOrchestrationEdge(db, { ...edge, createdAt: now() });
      if (inserted) {
        edgesInserted += 1;
      }
    }

    const usageResult = insertTokenUsageRows(
      db,
      normalized.sessionId,
      readIsCurrent ? newUsage : normalized.usage,
    );
    usageRowsInserted = usageResult.inserted;
    crossSessionUsageCollisions = usageResult.crossSessionCollisions;
    crossSessionUsageMessageIds = usageResult.crossSessionMessageIds;
    // After the ledger, which decides whose message each one is.
    const messageRowsInserted =
      writeMessageRows(
        db,
        USAGE_ATTRIBUTION,
        normalized.sessionId,
        readIsCurrent ? newAttribution : normalized.usageAttribution,
      ) +
      writeMessageRows(
        db,
        USAGE_MESSAGE_FACTS,
        normalized.sessionId,
        readIsCurrent ? newMessageFacts : normalized.messageFacts,
      );

    // Written where the usage rows are, in the same transaction, after the
    // session row the ownership rule reads its start from.
    apiErrorsInserted = insertApiErrors(db, normalized.sessionId, normalized.apiErrors).inserted;
    toolCallsInserted = insertToolCalls(
      db,
      normalized.sessionId,
      readIsCurrent ? newToolCalls : normalized.toolCalls,
    ).inserted;

    // The others hold few rows in a whole corpus: written as they are, not
    // pre-read.
    const insertedInto = <Row>(table: RecordTable<Row>, rows: readonly Row[]): number =>
      insertRecords(db, table, normalized.sessionId, rows).inserted;
    const mergedInto = <Row>(table: FactTable<Row>, rows: readonly Row[]): number =>
      mergeFacts(db, table, normalized.sessionId, rows);
    sessionRecordsInserted =
      messageRowsInserted +
      insertedInto(HOOK_RUNS, readIsCurrent ? newHookRuns : normalized.hookRuns) +
      insertedInto(COMPACTIONS, readIsCurrent ? newCompactions : normalized.compactions) +
      insertedInto(LIMIT_REFUSALS, normalized.limitRefusals) +
      insertedInto(USAGE_LIMIT_SNAPSHOTS, normalized.usageLimitSnapshots) +
      insertedInto(GIT_OPERATIONS, normalized.gitOperations) +
      mergedInto(PULL_REQUESTS, normalized.pullRequests) +
      mergedInto(AGENT_SPAWNS, ownSpawns(db, normalized)) +
      mergedInto(WORKFLOW_RUNS, normalized.workflowRuns) +
      mergedInto(WORKFLOW_RUN_AGENTS, normalized.workflowRunAgents) +
      mergedInto(SESSION_DURATIONS, [normalized.durations]) +
      mergedInto(PROMPTS, normalized.prompts) +
      mergedInto(SESSION_LINEAGE, normalized.lineage) +
      insertedInto(AGENT_MESSAGES, normalized.agentMessages) +
      insertedInto(MCP_SERVER_PROBLEMS, normalized.mcpProblems) +
      insertedInto(TOOL_DENIALS, normalized.toolDenials);
  }).immediate();

  return {
    agentsUpserted: normalized.agents.length,
    edgesInserted,
    usageRowsInserted,
    crossSessionUsageCollisions,
    crossSessionUsageMessageIds,
    apiErrorsInserted,
    toolCallsInserted,
    sessionRecordsInserted,
    statusReconciliations,
  };
}

/**
 * The spawn facts of agents this session owns. An agent id two sessions carry
 * belongs to the one stored first, and so do the facts about it.
 */
function ownSpawns(
  db: SqliteDatabase,
  { sessionId, agentSpawns }: NormalizedSession,
): NormalizedSession['agentSpawns'] {
  const owned = db.prepare('SELECT 1 FROM agents WHERE id = ? AND session_id = ?');
  return agentSpawns.filter(({ agentId }) => owned.get(agentId, sessionId) !== undefined);
}

/** Changes when, and only when, another connection has committed to the database. */
function dataVersion(db: SqliteDatabase): unknown {
  return db.pragma('data_version', { simple: true });
}
