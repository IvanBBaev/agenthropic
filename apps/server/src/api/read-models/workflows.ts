/**
 * The workflow runs of one session (DIM-4): `GET /api/sessions/:id/workflows`
 * over `workflow_runs` and `workflow_run_agents`.
 *
 * SHOWN AS STORED. Phases and labels were masked and bounded when they were
 * written. A run's name, status and duration are not stored, so none is served.
 *
 * ORDER. Agents by their position in the run, phases by their first agent, runs
 * by the first activity of their agents. What has no position comes last, and
 * so does the group of agents with no phase.
 *
 * An agent row counts only inside its own session: the journal can name an
 * agent that left no transcript, and that one is listed without a row.
 *
 * No `partial` note: a main transcript that was skipped for its size holds no
 * fact of a run or of its agents.
 *
 * Read-only, uncached: every statement reads one session through an index.
 */
import type {
  CostTotalsDto,
  SessionWorkflowsDto,
  WorkflowAgentDto,
  WorkflowPhaseDto,
  WorkflowRunDto,
} from '@agenthropic/shared';
import type { SqliteDatabase } from '../../db/connection';
import { COST_USD, UNPRICED, canonicalInstant, pricedCte } from './shared';

interface RunRow {
  readonly runId: string;
  readonly journalRecorded: number;
}

interface AgentRow {
  readonly runId: string;
  readonly phase: string | null;
  readonly agentId: string;
  readonly storedId: string | null;
  readonly label: string | null;
  readonly resultRecorded: number | null;
  readonly agentType: WorkflowAgentDto['agentType'];
  readonly subagentType: string | null;
  readonly agentDescription: string | null;
  readonly firstSeenAt: string | null;
  readonly lastSeenAt: string | null;
}

interface UsageRow extends CostTotalsDto {
  readonly agentId: string;
}

/** `rows` is in the order of the run, so a phase stands where its first agent does. */
function toPhases(
  rows: readonly AgentRow[],
  usage: ReadonlyMap<string, CostTotalsDto>,
): WorkflowPhaseDto[] {
  const byPhase = new Map<string | null, WorkflowPhaseDto>();
  for (const row of rows) {
    let group = byPhase.get(row.phase);
    if (group === undefined) {
      group = {
        phase: row.phase,
        usage: { tokens: 0, costUsd: 0, unpricedTokens: 0 },
        agents: [],
      };
      byPhase.set(row.phase, group);
    }
    const used = usage.get(row.agentId);
    if (used !== undefined) {
      group.usage.tokens += used.tokens;
      group.usage.costUsd += used.costUsd;
      group.usage.unpricedTokens += used.unpricedTokens;
    }
    group.agents.push({
      agentId: row.agentId,
      inTree: row.storedId !== null,
      label: row.label,
      resultRecorded: row.resultRecorded === null ? null : row.resultRecorded === 1,
      agentType: row.agentType,
      subagentType: row.subagentType,
      agentDescription: row.agentDescription,
      firstSeenAt: row.firstSeenAt,
      lastSeenAt: row.lastSeenAt,
    });
  }
  const phases = [...byPhase.values()];
  return [
    ...phases.filter((group) => group.phase !== null),
    ...phases.filter((group) => group.phase === null),
  ];
}

/** Undefined when the session has no row; no runs when it ran no workflow. */
export function getSessionWorkflows(
  db: SqliteDatabase,
  sessionId: string,
): SessionWorkflowsDto | undefined {
  const session = db
    .prepare('SELECT credential_kind AS credentialKind FROM sessions WHERE id = ?')
    .get(sessionId) as Pick<SessionWorkflowsDto, 'credentialKind'> | undefined;
  if (session === undefined) return undefined;
  const runs = db
    .prepare(
      `SELECT r.run_id AS runId, r.journal_recorded AS journalRecorded
         FROM workflow_runs r
         LEFT JOIN workflow_run_agents w ON w.session_id = r.session_id AND w.run_id = r.run_id
         LEFT JOIN agents a ON a.id = w.agent_id AND a.session_id = r.session_id
        WHERE r.session_id = ?
        GROUP BY r.run_id
        ORDER BY MIN(${canonicalInstant('a.first_seen_at')}) ASC NULLS LAST, r.run_id ASC`,
    )
    .all(sessionId) as RunRow[];
  if (runs.length === 0) return { sessionId, ...session, runs: [], coverage: {} };

  const agents = db
    .prepare(
      `SELECT w.run_id AS runId, w.phase AS phase, w.agent_id AS agentId, a.id AS storedId,
              w.label AS label, w.result_recorded AS resultRecorded, a.type AS agentType,
              a.subagent_type AS subagentType, a.description AS agentDescription,
              ${canonicalInstant('a.first_seen_at')} AS firstSeenAt,
              ${canonicalInstant('a.last_seen_at')} AS lastSeenAt
         FROM workflow_run_agents w
         LEFT JOIN agents a ON a.id = w.agent_id AND a.session_id = w.session_id
        WHERE w.session_id = ?
        ORDER BY w.position ASC NULLS LAST, w.agent_id ASC`,
    )
    .all(sessionId) as AgentRow[];

  const used = db
    .prepare(
      `WITH ${pricedCte('WHERE tu.session_id = ?')}
       SELECT agent_id AS agentId, SUM(tokens) AS tokens, ${COST_USD} AS costUsd,
              ${UNPRICED} AS unpricedTokens
         FROM priced
        WHERE agent_id IS NOT NULL
        GROUP BY agent_id`,
    )
    .all(sessionId) as UsageRow[];
  const usage = new Map(used.map((row) => [row.agentId, row]));

  return {
    sessionId,
    ...session,
    runs: runs.map((run): WorkflowRunDto => ({
      runId: run.runId,
      journalRecorded: run.journalRecorded === 1,
      phases: toPhases(
        agents.filter((agent) => agent.runId === run.runId),
        usage,
      ),
    })),
    coverage: {},
  };
}
