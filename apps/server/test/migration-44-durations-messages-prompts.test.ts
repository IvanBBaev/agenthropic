/**
 * Migration 44: what each table accepts with nothing known, the values it
 * refuses, that a message's facts live as long as its ledger rows, and that a
 * read by session or by instant uses an index.
 */
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createMigratedTempDb, insertSession, type TempDb } from './helpers';

const AT = '2026-12-30T10:00:00.000Z';

/** The least each table accepts: every column that may be NULL is left out. */
const LEAST: Readonly<Record<string, Readonly<Record<string, string | number>>>> = {
  session_durations: { session_id: 's-1' },
  usage_message_facts: { message_id: 'm-1' },
  prompts: { prompt_id: 'p-1', session_id: 's-1', submitted_at: AT },
  agent_messages: {
    id: 'e-1',
    session_id: 's-1',
    agent_id: 's-1',
    direction: 'sent',
    kind: 'message',
    occurred_at: AT,
  },
  session_lineage: { session_id: 's-1', relation: 'resume', source_session_id: 's-1' },
  mcp_server_problems: {
    uuid: 'u-1',
    state: 'failed',
    ordinal: 0,
    session_id: 's-1',
    agent_id: 's-1',
    recorded_at: AT,
  },
  tool_denials: {
    uuid: 'u-1',
    session_id: 's-1',
    agent_id: 's-1',
    denied_at: AT,
    kind: 'other',
  },
};

const SETS: ReadonlyArray<readonly [table: string, column: string, values: readonly string[]]> = [
  [
    'prompts',
    'origin',
    [
      'human',
      'peer',
      'task-notification',
      'coordinator',
      'auto-continuation',
      'unclassified',
      'other',
    ],
  ],
  ['agent_messages', 'direction', ['sent', 'received']],
  ['agent_messages', 'kind', ['message', 'handback']],
  ['agent_messages', 'peer_kind', ['agent', 'name', 'session', 'main', 'parent']],
  ['session_lineage', 'relation', ['resume', 'compact', 'subprocess', 'other']],
  ['mcp_server_problems', 'state', ['pending', 'failed']],
  [
    'tool_denials',
    'kind',
    [
      'automode-blocked',
      'automode-unavailable',
      'permission-rule',
      'user-rejected',
      'interrupted',
      'cancelled',
      'other',
    ],
  ],
  ['tool_denials', 'decided_by', ['config', 'hook']],
];

const LENGTHS: ReadonlyArray<readonly [table: string, column: string, limit: number]> = [
  ['usage_message_facts', 'prompt_id', 128],
  ['prompts', 'prompt_id', 128],
  ['agent_messages', 'id', 128],
  ['agent_messages', 'peer_agent_id', 128],
  ['agent_messages', 'peer_name', 120],
  ['agent_messages', 'match_key', 128],
  ['session_lineage', 'source_session_id', 128],
  ['mcp_server_problems', 'server', 120],
  ['mcp_server_problems', 'error_code', 64],
  ['tool_denials', 'tool_use_id', 128],
];

const NUMBERS: ReadonlyArray<readonly [table: string, column: string, refused: number]> = [
  ['session_durations', 'wall_ms', -1],
  ['session_durations', 'api_ms', -1],
  ['session_durations', 'api_without_retries_ms', -1],
  ['session_durations', 'tool_ms', -1],
  ['usage_message_facts', 'thinking_ms', -1],
  ['agent_messages', 'delivered', 2],
  ['mcp_server_problems', 'ordinal', -1],
  ['mcp_server_problems', 'will_retry', 2],
];

const INSTANTS: ReadonlyArray<readonly [table: string, column: string]> = [
  ['prompts', 'submitted_at'],
  ['agent_messages', 'occurred_at'],
  ['session_lineage', 'source_started_at'],
  ['mcp_server_problems', 'recorded_at'],
  ['tool_denials', 'denied_at'],
];

describe('migration 44 (durations-messages-prompts)', () => {
  let temp: TempDb;

  beforeEach(() => {
    temp = createMigratedTempDb();
    insertSession(temp.db, 's-1');
  });

  afterEach(() => {
    temp.cleanup();
  });

  function insert(table: string, overrides: Readonly<Record<string, string | number>> = {}): void {
    const row = { ...LEAST[table], ...overrides };
    const columns = Object.keys(row);
    temp.db
      .prepare(
        `INSERT INTO ${table} (${columns.join(', ')}) VALUES (${columns.map(() => '?').join(', ')})`,
      )
      .run(...Object.values(row));
  }

  function refuses(table: string, column: string, value: string | number): void {
    expect(() => {
      insert(table, { [column]: value });
    }).toThrow(/CHECK/);
  }

  it.each(Object.keys(LEAST))('accepts a %s row with everything unknown, once', (table) => {
    insert(table);
    expect(() => {
      insert(table);
    }).toThrow(/UNIQUE/);
  });

  it.each(SETS)('holds %s.%s to its closed set', (table, column, values) => {
    for (const value of ['', 'nobody', values[0]!.toUpperCase(), `${values[0]!} `]) {
      refuses(table, column, value);
    }
    for (const value of values) {
      insert(table, { [column]: value });
      temp.db.exec(`DELETE FROM ${table}`);
    }
  });

  it.each(LENGTHS)('bounds %s.%s at %i characters', (table, column, limit) => {
    refuses(table, column, '');
    refuses(table, column, 'a'.repeat(limit + 1));
    insert(table, { [column]: 'a'.repeat(limit) });
  });

  it.each(NUMBERS)('refuses %s.%s = %i, and takes a zero', (table, column, refused) => {
    refuses(table, column, refused);
    insert(table, { [column]: 0 });
  });

  it.each(INSTANTS)('accepts %s.%s only as a canonical instant', (table, column) => {
    for (const value of ['2026-12-30T10:00:00Z', '2026-12-30', AT.replace('Z', '+02:00')]) {
      refuses(table, column, value);
    }
    insert(table, { [column]: AT });
  });

  it('removes the facts with the last ledger row of the message, and no others', () => {
    const bill = temp.db.prepare(
      `INSERT INTO token_usage (session_id, agent_id, message_id, model, bucket, tokens, occurred_at)
       VALUES ('s-1', 's-1', ?, 'model-x', ?, 5, ?)`,
    );
    for (const messageId of ['m-1', 'm-2']) {
      bill.run(messageId, 'input', AT);
      bill.run(messageId, 'output', AT);
      insert('usage_message_facts', { message_id: messageId, thinking_ms: 5 });
    }
    const left = temp.db
      .prepare('SELECT message_id FROM usage_message_facts ORDER BY message_id')
      .pluck();
    temp.db.exec(`DELETE FROM token_usage WHERE message_id = 'm-1' AND bucket = 'input'`);
    expect(left.all()).toEqual(['m-1', 'm-2']);
    temp.db.exec(`DELETE FROM token_usage WHERE message_id = 'm-1'`);
    expect(left.all()).toEqual(['m-2']);
  });

  it.each([
    ['prompts', 'session_id', 'idx_prompts_session'],
    ['prompts', 'submitted_at', 'idx_prompts_submitted_at'],
    ['usage_message_facts', 'prompt_id', 'idx_usage_message_facts_prompt'],
    ['agent_messages', 'session_id', 'idx_agent_messages_session'],
    ['agent_messages', 'occurred_at', 'idx_agent_messages_occurred_at'],
    ['agent_messages', 'match_key', 'idx_agent_messages_match_key'],
    ['session_lineage', 'source_session_id', 'idx_session_lineage_source'],
    ['mcp_server_problems', 'session_id', 'idx_mcp_server_problems_session'],
    ['mcp_server_problems', 'recorded_at', 'idx_mcp_server_problems_recorded_at'],
    ['tool_denials', 'session_id', 'idx_tool_denials_session'],
    ['tool_denials', 'denied_at', 'idx_tool_denials_denied_at'],
  ])('finds %s by %s through an index', (table, column, index) => {
    const comparison = column.endsWith('_at') ? '>=' : '=';
    const plan = temp.db
      .prepare(`EXPLAIN QUERY PLAN SELECT * FROM ${table} WHERE ${column} ${comparison} 'x'`)
      .all() as Array<{ detail: string }>;
    expect(plan.map(({ detail }) => detail).join()).toContain(`${index} (`);
  });
});
