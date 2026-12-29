/**
 * Migration 43: what the label table accepts with nothing known, the values it
 * refuses, and that a row lives exactly as long as the ledger rows it labels.
 */
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createMigratedTempDb, insertSession, type TempDb } from './helpers';

const NAMES = ['skill', 'plugin', 'mcp_server', 'mcp_tool', 'agent_type'];
const SETS = {
  request_source: ['sdk', 'agent:builtin', 'agent:custom'],
  effort: ['low', 'medium', 'high', 'xhigh', 'max'],
};

describe('migration 43 (usage-attribution)', () => {
  let temp: TempDb;

  beforeEach(() => {
    temp = createMigratedTempDb();
    insertSession(temp.db, 's-1');
  });

  afterEach(() => {
    temp.cleanup();
  });

  function label(messageId: string, column = 'effort', value: string | null = null): void {
    temp.db
      .prepare(`INSERT INTO usage_attribution (message_id, ${column}) VALUES (?, ?)`)
      .run(messageId, value);
  }

  function bill(messageId: string, bucket: string): void {
    temp.db
      .prepare(
        `INSERT INTO token_usage (session_id, agent_id, message_id, model, bucket, tokens, occurred_at)
         VALUES ('s-1', 's-1', ?, 'model-x', ?, 5, '2026-12-29T10:00:00.000Z')`,
      )
      .run(messageId, bucket);
  }

  const labelled = (): unknown[] =>
    temp.db.prepare('SELECT message_id FROM usage_attribution ORDER BY message_id').pluck().all();

  it('accepts a row with every label unknown, and one per message', () => {
    label('m-1');
    expect(labelled()).toEqual(['m-1']);
    expect(() => {
      label('m-1');
    }).toThrow(/UNIQUE/);
  });

  it.each(NAMES)('bounds %s', (column) => {
    label('m-1', column, 'a'.repeat(120));
    for (const value of ['', 'a'.repeat(121)]) {
      expect(() => {
        label('m-2', column, value);
      }).toThrow(/CHECK/);
    }
  });

  it.each(Object.entries(SETS))('holds %s to its closed set', (column, values) => {
    for (const value of values) {
      label(`m-${value}`, column, value);
    }
    for (const value of ['', 'other', values[0]!.toUpperCase(), `${values[0]!} `]) {
      expect(() => {
        label('m-other', column, value);
      }).toThrow(/CHECK/);
    }
  });

  it('removes the labels with the last ledger row of the message, and no others', () => {
    for (const messageId of ['m-1', 'm-2']) {
      bill(messageId, 'input');
      bill(messageId, 'output');
      label(messageId, 'effort', 'high');
    }
    temp.db.exec(`DELETE FROM token_usage WHERE message_id = 'm-1' AND bucket = 'input'`);
    expect(labelled()).toEqual(['m-1', 'm-2']);
    temp.db.exec(`DELETE FROM token_usage WHERE message_id = 'm-1'`);
    expect(labelled()).toEqual(['m-2']);
    temp.db.exec(`DELETE FROM token_usage`);
    expect(labelled()).toEqual([]);
  });

  it.each([
    ['skill', "WHERE skill = 'a'", 'idx_usage_attribution_skill'],
    ['server', "WHERE mcp_server = 'a'", 'idx_usage_attribution_mcp'],
    ['server and tool', "WHERE mcp_server = 'a' AND mcp_tool = 'b'", 'idx_usage_attribution_mcp'],
  ])('finds the messages of one %s by an index', (_name, where, index) => {
    const plan = temp.db
      .prepare(`EXPLAIN QUERY PLAN SELECT message_id FROM usage_attribution ${where}`)
      .all() as Array<{ detail: string }>;
    expect(plan.map((step) => step.detail).join()).toContain(index);
  });
});
