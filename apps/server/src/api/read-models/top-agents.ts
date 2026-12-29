/**
 * UX-7: the agents that burned the most tokens inside a day window and a
 * project.
 *
 * Re-exported by `api/queries.ts`; the cost and honesty rules that govern
 * every read here are documented at the top of that file.
 *
 * Two steps, because pricing is the expensive half: a plain token sum ranks
 * every agent, and only the agents that can still reach the list are priced.
 */
import type { CredentialKindDto, TopAgentsDto } from '@agenthropic/shared';
import type { SqliteDatabase } from '../../db/connection';
import { byBinary, type CostSummaryFilter } from './cost';
import { type AgentNodeRow, toAgentNode } from './sessions';
import { COST_USD, UNPRICED, datedInWindowSql, pricedCte } from './shared';

interface RankedRow {
  readonly session_id: string;
  readonly agent_id: string;
  readonly tokens: number;
}

interface RankedAgentRow extends AgentNodeRow {
  readonly credential_kind: CredentialKindDto | null;
}

type AgentRow = Omit<RankedAgentRow, 'total_tokens' | 'cost_usd' | 'unpriced_tokens'>;

/** Most tokens first, then the higher cost, then the agent id in byte order. */
function byBurn(a: AgentNodeRow, b: AgentNodeRow): number {
  return b.total_tokens - a.total_tokens || b.cost_usd - a.cost_usd || byBinary(a.id, b.id);
}

/** The `topN` heaviest agents of `filter`, and what the list leaves out. */
export function getTopAgents(
  db: SqliteDatabase,
  filter: CostSummaryFilter,
  topN: number,
): TopAgentsDto {
  const { project } = filter;
  const windowed = filter.from !== undefined || filter.to !== undefined;
  // Without a window an undated row counts: it is usage, only unpriced.
  const dated = windowed ? datedInWindowSql(filter) : { sql: '1 = 1', params: [] };
  const inProject =
    project === undefined ? '' : 'JOIN sessions s ON s.id = a.session_id AND s.project_slug = ?';
  const projectParams = project === undefined ? [] : [project];

  // An agent id is only the agent's own inside its own session: the same id on
  // another session's row is that session's unattributed usage.
  const ranked = db
    .prepare(
      `SELECT u.session_id AS session_id, u.agent_id AS agent_id, u.tokens AS tokens
       FROM (
         SELECT session_id, agent_id, SUM(tokens) AS tokens
         FROM token_usage
         WHERE agent_id IS NOT NULL AND ${dated.sql}
         GROUP BY session_id, agent_id
         HAVING SUM(tokens) > 0
       ) u
       JOIN agents a ON a.id = u.agent_id AND a.session_id = u.session_id
       ${inProject}
       ORDER BY u.tokens DESC`,
    )
    .all(...dated.params, ...projectParams) as RankedRow[];

  // Every agent level with the last listed one stays a candidate, so the cost
  // tie-break is decided on prices and not on the order the rows came back in.
  const cutoff = ranked[topN - 1]?.tokens ?? 0;
  const candidates = ranked.filter((row) => row.tokens >= cutoff);

  const agentRow = db.prepare(
    `SELECT id, session_id, type, subagent_type, description, status, status_source,
            status_at, ended_as, outcome_cause, parent_agent_id, first_seen_at, last_seen_at,
            (SELECT credential_kind FROM sessions WHERE id = agents.session_id) AS credential_kind
     FROM agents WHERE id = ? AND session_id = ?`,
  );
  const cost = db.prepare(
    `WITH ${pricedCte(`WHERE tu.session_id = ? AND tu.agent_id = ? AND ${dated.sql}`)}
     SELECT ${COST_USD} AS cost_usd, ${UNPRICED} AS unpriced_tokens FROM priced`,
  );
  const models = db.prepare(
    `SELECT model FROM token_usage
     WHERE session_id = ? AND agent_id = ? AND ${dated.sql}
     GROUP BY model
     HAVING SUM(tokens) > 0
     ORDER BY SUM(tokens) DESC, model ASC`,
  );

  const entries = candidates
    .map((row): RankedAgentRow => {
      const agent = agentRow.get(row.agent_id, row.session_id) as AgentRow;
      const figures = cost.get(row.session_id, row.agent_id, ...dated.params) as Pick<
        AgentNodeRow,
        'cost_usd' | 'unpriced_tokens'
      >;
      return { ...agent, ...figures, total_tokens: row.tokens };
    })
    .sort(byBurn)
    .slice(0, topN)
    .map((row) => {
      const ran = models.all(row.session_id, row.id, ...dated.params) as Array<{ model: string }>;
      const agent = toAgentNode(
        row,
        ran.map((entry) => entry.model),
      );
      return { ...agent, credentialKind: row.credential_kind ?? 'not_recorded' };
    });

  const agents = db
    .prepare(`SELECT COUNT(*) AS n FROM agents a ${inProject}`)
    .get(...projectParams) as { n: number };

  const undated = windowed
    ? (db
        .prepare(
          `SELECT COALESCE(SUM(tu.tokens), 0) AS tokens
           FROM token_usage tu
           JOIN agents a ON a.id = tu.agent_id AND a.session_id = tu.session_id
           ${inProject}
           WHERE tu.occurred_at IS NULL`,
        )
        .get(...projectParams) as { tokens: number })
    : { tokens: 0 };

  return {
    entries,
    rankedCount: ranked.length,
    zeroUsageCount: agents.n - ranked.length,
    scope: {
      from: filter.from ?? null,
      to: filter.to ?? null,
      project: project ?? null,
      undatedExcluded: { tokens: undated.tokens, costUsd: 0, unpricedTokens: undated.tokens },
    },
  };
}
