/**
 * DIM-5, DIM-6: the usage of a day window, split by one label Claude Code wrote on
 * the messages (`usage_attribution`).
 *
 * The read starts from the ledger and LEFT JOINs the labels, one row per
 * message id, so it neither drops nor repeats a token: a message without a
 * label row, or with NULL in the column, lands in `notRecorded`, and the parts
 * add up to the ledger's own sum for the scope.
 *
 * Two dimensions need more than a column. An MCP tool is named together with its
 * server. An agent's type is on the message only for a built-in or a plugin
 * agent; for a user-defined one it is the type stored for the agent, and the
 * main agent, which has none, gets a name of its own. So `notRecorded` keeps
 * only messages whose fact is stored nowhere.
 *
 * No figure is a count or a duration of runs. A label marks messages; it marks
 * neither a start nor an end, a subagent's messages can carry the label its
 * parent worked under, and a stretch of messages can span hours of waiting.
 */
import {
  DEFAULT_DIMENSION_DAYS,
  MAIN_AGENT_VALUE,
  MAX_DIMENSION_VALUES,
  type CredentialKindDto,
  type UsageByDimensionDto,
  type UsageDimension,
  type UsageDimensionFiguresDto,
} from '@agenthropic/shared';
import type { SqliteDatabase } from '../../db/connection';
import { byBinary, CREDENTIAL_FIELD, emptyCredentials, type CostSummaryFilter } from './cost';
import { COST_USD, UNPRICED, datedInWindowSql, pricedCte } from './shared';

const DAY_MS = 86_400_000;

/** The label behind each dimension: with VALUE_SQL, all that is put into the SQL. */
const LABEL_SQL: Record<UsageDimension, string> = {
  skill: 'ua.skill',
  agent_type: 'ua.agent_type',
  request_source: 'ua.request_source',
  effort: 'ua.effort',
  mcp_server: 'ua.mcp_server',
  // NULL without a tool. A tool without its server keeps the slash in front.
  mcp_tool: `COALESCE(ua.mcp_server, '') || '/' || ua.mcp_tool`,
};

/** The name in the answer, where it is not the label alone. Read after the grouping. */
const VALUE_SQL: Partial<Record<UsageDimension, string>> = {
  agent_type: `COALESCE(g.label, CASE a.type WHEN 'main' THEN '${MAIN_AGENT_VALUE}' ELSE a.subagent_type END)`,
};

/** What one agent of one session spent under one label on one model. */
interface GroupRow {
  readonly value: string | null;
  readonly model: string;
  readonly session_id: string;
  /** NULL when the ledger row names no agent of its own session. */
  readonly agent_id: string | null;
  readonly credential_kind: CredentialKindDto | null;
  readonly tokens: number;
  readonly cost_usd: number;
  readonly unpriced_tokens: number;
  readonly messages: number;
  readonly last_at: string;
}

/**
 * The ledger's rows of the scope. The `+` keeps a project from pulling the
 * read onto the session index: the window bounds the work, a project does not.
 */
const IN_PROJECT = '+tu.session_id IN (SELECT id FROM sessions WHERE project_slug = ?)';

/** Exported for the test that pins its query plan. */
export function usageByDimensionSql(
  dimension: UsageDimension,
  dated: string,
  inProject: boolean,
): string {
  return `
    WITH ${pricedCte(`WHERE ${dated}${inProject ? ` AND ${IN_PROJECT}` : ''}`)},
    grouped AS (
      SELECT
        ${LABEL_SQL[dimension]} AS label,
        priced.model AS model,
        priced.session_id AS session_id,
        priced.agent_id AS agent_id,
        SUM(tokens) AS tokens,
        ${COST_USD} AS cost_usd,
        ${UNPRICED} AS unpriced_tokens,
        COUNT(DISTINCT priced.message_id) AS messages,
        MAX(priced.occurred_at) AS last_at
      FROM priced
      LEFT JOIN usage_attribution ua ON ua.message_id = priced.message_id
      GROUP BY 1, 2, 3, 4
    )
    SELECT ${VALUE_SQL[dimension] ?? 'g.label'} AS value, g.model, g.session_id, a.id AS agent_id, s.credential_kind,
           g.tokens, g.cost_usd, g.unpriced_tokens, g.messages, g.last_at
    FROM grouped g
    LEFT JOIN sessions s ON s.id = g.session_id
    LEFT JOIN agents a ON a.id = g.agent_id AND a.session_id = g.session_id`;
}

/** Figures being added up; the sets keep a session or an agent counted once. */
class Figures {
  private readonly sum = {
    tokens: 0,
    costUsd: 0,
    unpricedTokens: 0,
    credentialTokens: emptyCredentials(),
    messages: 0,
  };
  private readonly sessions = new Set<string>();
  private readonly agents = new Set<string>();
  private readonly models = new Map<string, { tokens: number; messages: number }>();
  private lastAt: string | null = null;

  add(row: GroupRow): void {
    this.sum.tokens += row.tokens;
    this.sum.costUsd += row.cost_usd;
    this.sum.unpricedTokens += row.unpriced_tokens;
    this.sum.credentialTokens[CREDENTIAL_FIELD[row.credential_kind ?? 'not_recorded']] +=
      row.tokens;
    this.sum.messages += row.messages;
    this.sessions.add(row.session_id);
    if (row.agent_id !== null) this.agents.add(row.agent_id);
    const model = this.models.get(row.model) ?? { tokens: 0, messages: 0 };
    this.models.set(row.model, model);
    model.tokens += row.tokens;
    model.messages += row.messages;
    if (this.lastAt === null || row.last_at > this.lastAt) this.lastAt = row.last_at;
  }

  toDto(): UsageDimensionFiguresDto {
    return {
      ...this.sum,
      sessions: this.sessions.size,
      agents: this.agents.size,
      lastAt: this.lastAt,
      models: [...this.models]
        .map(([model, spent]) => ({ model, ...spent }))
        .sort((a, b) => b.tokens - a.tokens || byBinary(a.model, b.model)),
    };
  }
}

/**
 * The usage of `filter` by `dimension`. Without a day in the filter it reads
 * the last DEFAULT_DIMENSION_DAYS UTC days up to `nowMs`, and says so in the
 * scope: the work grows with the window, so the whole ledger is only read for
 * a caller that asked for it.
 */
export function getUsageByDimension(
  db: SqliteDatabase,
  dimension: UsageDimension,
  filter: CostSummaryFilter,
  nowMs: number,
): UsageByDimensionDto {
  const { project } = filter;
  const defaultWindow = filter.from === undefined && filter.to === undefined;
  const from = defaultWindow
    ? new Date(nowMs - (DEFAULT_DIMENSION_DAYS - 1) * DAY_MS).toISOString().slice(0, 10)
    : filter.from;
  const to = defaultWindow ? new Date(nowMs).toISOString().slice(0, 10) : filter.to;
  const dated = datedInWindowSql({
    ...(from === undefined ? {} : { from }),
    ...(to === undefined ? {} : { to }),
  });
  const projectParams = project === undefined ? [] : [project];
  const rows = db
    .prepare(usageByDimensionSql(dimension, dated.sql, project !== undefined))
    .all(...dated.params, ...projectParams) as GroupRow[];

  const total = new Figures();
  const notRecorded = new Figures();
  const byValue = new Map<string, Figures>();
  for (const row of rows) {
    total.add(row);
    if (row.value === null) {
      notRecorded.add(row);
      continue;
    }
    const figures = byValue.get(row.value) ?? new Figures();
    byValue.set(row.value, figures);
    figures.add(row);
  }

  const undated = db
    .prepare(
      `SELECT COALESCE(SUM(tu.tokens), 0) AS tokens FROM token_usage tu
       WHERE tu.occurred_at IS NULL${project === undefined ? '' : ` AND ${IN_PROJECT}`}`,
    )
    .get(...projectParams) as { tokens: number };

  return {
    dimension,
    total: total.toDto(),
    notRecorded: notRecorded.toDto(),
    values: [...byValue]
      .map(([value, figures]) => ({ value, ...figures.toDto() }))
      .sort((a, b) => b.tokens - a.tokens || byBinary(a.value, b.value))
      .slice(0, MAX_DIMENSION_VALUES),
    valueCount: byValue.size,
    scope: {
      from: from ?? null,
      to: to ?? null,
      project: project ?? null,
      undatedExcluded: { tokens: undated.tokens, costUsd: 0, unpricedTokens: undated.tokens },
    },
  };
}
