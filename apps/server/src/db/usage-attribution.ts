/**
 * Write path for `usage_attribution` (migration 43, 2026-12-29): under which
 * skill, for which MCP server and tool, by which agent type, from which request
 * source and at which effort level the tokens of one message were spent.
 *
 * It never writes `token_usage`. The ledger decides which session owns a
 * message, and a label is stored only for a message the ledger holds under the
 * session being written: the INSERT reads its row from there. A copy the
 * ownership rule skipped (see `db/token-usage.ts`) therefore brings no label,
 * and a message taken over has lost its old row to the table's trigger before
 * the new owner's is written.
 *
 * Rows are MERGED: a label read this time replaces the stored one, and a label
 * nobody read this time takes nothing back. An identical replay performs zero
 * UPDATEs.
 */
import type { SqliteDatabase } from './connection';

/** The labels of one message, shaped for storage by the normalizer. */
export interface UsageAttributionRow {
  readonly messageId: string;
  readonly skill: string | null;
  readonly plugin: string | null;
  readonly mcpServer: string | null;
  readonly mcpTool: string | null;
  readonly agentType: string | null;
  readonly requestSource: 'sdk' | 'agent:builtin' | 'agent:custom' | null;
  readonly effort: 'low' | 'medium' | 'high' | 'xhigh' | 'max' | null;
}

const COLUMNS = [
  'skill',
  'plugin',
  'mcp_server',
  'mcp_tool',
  'agent_type',
  'request_source',
  'effort',
] as const;

/**
 * Whether the session owns the message. The `+` keeps SQLite off the session
 * index: with it, the lookup goes through the unique (message_id, bucket) index
 * and reads at most the few rows of one message. Without it, SQLite picks the
 * session index and walks all rows of the session for every message, which
 * makes a session's cost quadratic in its size.
 */
const OWNED =
  'EXISTS (SELECT 1 FROM token_usage WHERE message_id = @id AND +session_id = @sessionId)';

function labelsOf(row: UsageAttributionRow): readonly (string | null)[] {
  return [
    row.skill,
    row.plugin,
    row.mcpServer,
    row.mcpTool,
    row.agentType,
    row.requestSource,
    row.effort,
  ];
}

/**
 * The rows whose write would change something: those with a label that is not
 * stored, value for value, for a message this session owns. A caller can read
 * this before it takes the write lock and hold the lock only for what is new.
 * A message another session owns stays in even when its labels are the same:
 * if the ledger writer takes it over, the stored row goes with the old owner.
 * A row without any label is left out here and by the writer: the table holds
 * none.
 */
export function withoutStoredAttribution(
  db: SqliteDatabase,
  sessionId: string,
  rows: readonly UsageAttributionRow[],
): readonly UsageAttributionRow[] {
  const stored = db
    .prepare(
      `SELECT ${COLUMNS.join(', ')} FROM usage_attribution
        WHERE message_id = @id
          AND ${OWNED}`,
    )
    .raw();
  return rows.filter((row) => {
    const labels = labelsOf(row);
    if (labels.every((label) => label === null)) {
      return false;
    }
    const known = stored.get({ id: row.messageId, sessionId }) as (string | null)[] | undefined;
    return known === undefined || labels.some((label, at) => label !== null && label !== known[at]);
  });
}

/**
 * Merge the labels of one session's messages and return how many messages had
 * none before. Call it after `insertTokenUsageRows`, in the same transaction.
 */
export function writeUsageAttribution(
  db: SqliteDatabase,
  sessionId: string,
  rows: readonly UsageAttributionRow[],
): number {
  const upsert = db.prepare(
    `INSERT INTO usage_attribution (message_id, ${COLUMNS.join(', ')})
     SELECT @id, ${COLUMNS.map((column) => `@${column}`).join(', ')}
      WHERE ${OWNED}
     ON CONFLICT (message_id) DO UPDATE SET
       ${COLUMNS.map((c) => `${c} = COALESCE(excluded.${c}, ${c})`).join(', ')}
     WHERE ${COLUMNS.map((c) => `COALESCE(excluded.${c}, usage_attribution.${c}) IS NOT usage_attribution.${c}`).join(' OR ')}`,
  );
  const known = db.prepare('SELECT 1 FROM usage_attribution WHERE message_id = ?');
  let inserted = 0;
  for (const row of rows) {
    const labels = labelsOf(row);
    if (labels.every((label) => label === null)) {
      continue;
    }
    const isNew = known.get(row.messageId) === undefined;
    const { changes } = upsert.run({
      id: row.messageId,
      sessionId,
      ...Object.fromEntries(COLUMNS.map((column, at) => [column, labels[at]])),
    });
    inserted += isNew ? changes : 0;
  }
  return inserted;
}
