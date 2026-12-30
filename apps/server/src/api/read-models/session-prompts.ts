/**
 * The usage of one session per prompt (LAT-7): `GET /api/sessions/:id/prompts`
 * over `token_usage`, `usage_message_facts` and `prompts`.
 *
 * The sum starts from the usage rows and asks each for its prompt, never the
 * other way round, so usage without a prompt stays in it. `token_usage` holds
 * one row per bucket of a message and both joins are on a primary key, so no
 * row is counted twice.
 *
 * Read-only, uncached: re-reading a transcript can change prompts without
 * moving the session's `ingest_seq`.
 */
import type { PromptFiguresDto, SessionPromptDto, SessionPromptsDto } from '@agenthropic/shared';
import type { SqliteDatabase } from '../../db/connection';
import { MAX_SESSION_PROMPTS } from '../../limits';
import { byBinary, getSessionCredentialKind } from './cost';
import { toHonesty } from './sessions';
import { COST_USD, pricedCte, UNPRICED } from './shared';

interface UsageRow {
  readonly prompt_id: string | null;
  readonly model: string;
  readonly agent_id: string | null;
  readonly tokens: number;
  readonly cost_usd: number;
  readonly unpriced_tokens: number;
  readonly messages: number;
}

/**
 * A prompt id with no row in this session is no prompt the page can show, so
 * its usage counts as having none. Exported so a test can pin the plan.
 */
export const SESSION_PROMPT_USAGE_SQL = `
  WITH ${pricedCte('WHERE tu.session_id = ?')}
  SELECT p.prompt_id, priced.model, a.id AS agent_id,
         SUM(priced.tokens) AS tokens, ${COST_USD} AS cost_usd,
         ${UNPRICED} AS unpriced_tokens, COUNT(DISTINCT priced.message_id) AS messages
    FROM priced
    LEFT JOIN usage_message_facts f ON f.message_id = priced.message_id
    LEFT JOIN prompts p ON p.prompt_id = f.prompt_id AND p.session_id = priced.session_id
    LEFT JOIN agents a ON a.id = priced.agent_id AND a.session_id = priced.session_id
   GROUP BY p.prompt_id, priced.model, a.id`;

export const SESSION_PROMPTS_SQL = `
  SELECT prompt_id, submitted_at, origin
    FROM prompts
   WHERE session_id = ?
   ORDER BY submitted_at, prompt_id`;

class Figures {
  private tokens = 0;
  private costUsd = 0;
  private unpricedTokens = 0;
  private messages = 0;
  private readonly agents = new Set<string>();
  private readonly models = new Map<string, { tokens: number; unpricedTokens: number }>();

  add(row: UsageRow): void {
    this.tokens += row.tokens;
    this.costUsd += row.cost_usd;
    this.unpricedTokens += row.unpriced_tokens;
    this.messages += row.messages;
    if (row.agent_id !== null) this.agents.add(row.agent_id);
    const model = this.models.get(row.model) ?? { tokens: 0, unpricedTokens: 0 };
    model.tokens += row.tokens;
    model.unpricedTokens += row.unpriced_tokens;
    this.models.set(row.model, model);
  }

  toDto(): PromptFiguresDto {
    return {
      tokens: this.tokens,
      costUsd: this.costUsd,
      unpricedTokens: this.unpricedTokens,
      messages: this.messages,
      agents: this.agents.size,
      models: [...this.models]
        .map(([model, figures]) => ({ model, ...figures }))
        .sort((a, b) => b.tokens - a.tokens || byBinary(a.model, b.model)),
    };
  }
}

/**
 * What each prompt of the session spent, or undefined when no session row
 * exists (the route turns that into its 404 / 409).
 */
export function getSessionPrompts(
  db: SqliteDatabase,
  sessionId: string,
  maxPrompts: number = MAX_SESSION_PROMPTS,
):
  | (Omit<SessionPromptsDto, 'coverage'> & {
      readonly coverage: Omit<SessionPromptsDto['coverage'], 'latestIngestFailed'>;
    })
  | undefined {
  const session = db
    .prepare(
      `SELECT partial_reason, partial_skipped_bytes, usage_records_dropped,
              EXISTS (SELECT 1 FROM session_durations d WHERE d.session_id = sessions.id) AS recorded
         FROM sessions WHERE id = ?`,
    )
    .get(sessionId) as
    | {
        readonly partial_reason: string | null;
        readonly partial_skipped_bytes: number | null;
        readonly usage_records_dropped: number;
        readonly recorded: number;
      }
    | undefined;
  if (session === undefined) return undefined;

  const stored = db.prepare(SESSION_PROMPTS_SQL).all(sessionId) as {
    readonly prompt_id: string;
    readonly submitted_at: string;
    readonly origin: SessionPromptDto['origin'];
  }[];
  const firstListed = Math.max(0, stored.length - maxPrompts);
  const listed = stored
    .slice(firstListed)
    .map((prompt, index) => ({ prompt, number: firstListed + index + 1, figures: new Figures() }));
  const byId = new Map(listed.map(({ prompt, figures }) => [prompt.prompt_id, figures]));

  const total = new Figures();
  const notRecorded = new Figures();
  const notListed = new Figures();
  for (const row of db.prepare(SESSION_PROMPT_USAGE_SQL).all(sessionId) as UsageRow[]) {
    total.add(row);
    if (row.prompt_id === null) notRecorded.add(row);
    else (byId.get(row.prompt_id) ?? notListed).add(row);
  }

  return {
    sessionId,
    credentialKind: getSessionCredentialKind(db, sessionId),
    total: total.toDto(),
    notRecorded: notRecorded.toDto(),
    notListed: notListed.toDto(),
    prompts: listed
      .map(({ prompt, number, figures }) => ({
        number,
        submittedAt: prompt.submitted_at,
        origin: prompt.origin,
        ...figures.toDto(),
      }))
      .reverse(),
    coverage: {
      ...toHonesty(
        session.partial_reason,
        session.partial_skipped_bytes,
        session.usage_records_dropped,
      ),
      recorded: session.recorded === 1,
      prompts: stored.length,
    },
  };
}
