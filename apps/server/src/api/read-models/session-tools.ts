/**
 * The tool profile of one session (2026-12-23): `GET /api/sessions/:id/tools`
 * over `tool_calls` (migration 35) - per agent and per tool, how many calls
 * were made and how they ended.
 *
 * NOTHING IS INFERRED. Every counter is a COUNT over stored flags, and each
 * flag a call may lack is counted on both sides: `errors` beside
 * `errorFlagMissing`, `interrupted` beside `interruptFlagRecorded`, `timedOut`
 * beside `detailMissing`. A call with no result is `noResult` and nothing
 * else - it is not counted as an error, an interruption or a timeout. The
 * NULL-safe `IS 1` comparisons keep a NULL flag out of every "true" count
 * without turning it into a "false" one.
 *
 * ONE QUERY, one GROUP BY (agent, tool): the agent and session figures are
 * sums of those groups, so the three levels cannot disagree. The agent's
 * labels come from its `agents` row (a primary-key lookup); a call whose agent
 * has no row in this session keeps its counts and serves its labels as null.
 *
 * Read-only, uncached: one indexed range (`idx_tool_calls_session`) per
 * request, over one session's calls.
 */
import type {
  AgentToolDto,
  AgentToolsDto,
  SessionToolsDto,
  ToolCallCountsDto,
} from '@agenthropic/shared';
import type { SqliteDatabase } from '../../db/connection';
import { toHonesty } from './sessions';

interface GroupRow extends ToolCallCountsDto {
  readonly agentId: string;
  readonly tool: string | null;
  readonly agentType: AgentToolsDto['agentType'];
  readonly subagentType: string | null;
  readonly agentDescription: string | null;
  /** The agent's earliest recorded call instant over ALL its tools; null when none was readable. */
  readonly agentFirstAt: string | null;
}

const COUNT_KEYS = [
  'calls',
  'noResult',
  'errors',
  'errorFlagMissing',
  'interrupted',
  'interruptFlagRecorded',
  'timedOut',
  'detailMissing',
] as const satisfies readonly (keyof ToolCallCountsDto)[];

function zero(): ToolCallCountsDto {
  return {
    calls: 0,
    noResult: 0,
    errors: 0,
    errorFlagMissing: 0,
    interrupted: 0,
    interruptFlagRecorded: 0,
    timedOut: 0,
    detailMissing: 0,
  };
}

function add(into: ToolCallCountsDto, row: ToolCallCountsDto): ToolCallCountsDto {
  const sum = { ...into };
  for (const key of COUNT_KEYS) sum[key] += row[key];
  return sum;
}

function countsOf(row: ToolCallCountsDto): ToolCallCountsDto {
  return add(zero(), row);
}

/**
 * The session's tool profile, or undefined when no session row exists (the
 * route turns that into its 404 / 409). A known session with no call is a
 * profile with empty `agents` and zero totals.
 */
export function getSessionTools(
  db: SqliteDatabase,
  sessionId: string,
):
  | (Omit<SessionToolsDto, 'coverage'> & {
      readonly coverage: Omit<SessionToolsDto['coverage'], 'latestIngestFailed'>;
    })
  | undefined {
  const session = db
    .prepare('SELECT partial_reason, partial_skipped_bytes FROM sessions WHERE id = ?')
    .get(sessionId) as
    | { readonly partial_reason: string | null; readonly partial_skipped_bytes: number | null }
    | undefined;
  if (session === undefined) return undefined;

  // Groups come back in display order: the main agent first, then agents by
  // their first call (an agent with no readable instant last), then by id;
  // within an agent most calls first, then by name, the unnamed group last.
  const groups = db
    .prepare(
      `WITH grouped AS (
         SELECT c.agent_id AS agentId, c.tool_name AS tool,
                COUNT(*) AS calls,
                SUM(c.result_recorded = 0) AS noResult,
                SUM(c.is_error IS 1) AS errors,
                SUM(c.result_recorded = 1 AND c.is_error IS NULL) AS errorFlagMissing,
                SUM(c.interrupted IS 1) AS interrupted,
                SUM(c.interrupted IS NOT NULL) AS interruptFlagRecorded,
                SUM(c.timed_out_after_ms IS NOT NULL) AS timedOut,
                SUM(c.result_recorded = 1 AND c.detail_recorded = 0) AS detailMissing,
                MIN(c.called_at) AS firstAt
           FROM tool_calls c
          WHERE c.session_id = @sessionId
          GROUP BY c.agent_id, c.tool_name
       )
       SELECT g.*, a.type AS agentType, a.subagent_type AS subagentType,
              a.description AS agentDescription,
              MIN(g.firstAt) OVER (PARTITION BY g.agentId) AS agentFirstAt
         FROM grouped g
         LEFT JOIN agents a ON a.id = g.agentId AND a.session_id = @sessionId
        ORDER BY g.agentId = @sessionId DESC, agentFirstAt IS NULL, agentFirstAt, g.agentId,
                 g.calls DESC, g.tool IS NULL, g.tool`,
    )
    .all({ sessionId }) as GroupRow[];

  const agents: AgentToolsDto[] = [];
  const names = new Set<string>();
  let totals = zero();
  let unnamedCalls = 0;
  for (const row of groups) {
    let agent = agents.at(-1);
    if (agent?.agentId !== row.agentId) {
      agent = {
        agentId: row.agentId,
        agentType: row.agentType,
        subagentType: row.subagentType,
        agentDescription: row.agentDescription,
        totals: zero(),
        tools: [],
      };
      agents.push(agent);
    }
    const tool: AgentToolDto = { tool: row.tool, ...countsOf(row) };
    agent.tools.push(tool);
    agent.totals = add(agent.totals, row);
    totals = add(totals, row);
    if (row.tool === null) unnamedCalls += row.calls;
    else names.add(row.tool);
  }

  return {
    sessionId,
    totals,
    toolCount: names.size,
    agents,
    coverage: {
      partial: toHonesty(session.partial_reason, session.partial_skipped_bytes, 0).partial,
      unnamedCalls,
    },
  };
}
