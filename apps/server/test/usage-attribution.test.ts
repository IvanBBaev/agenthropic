/**
 * DP-4 - the labels of the usage ledger (migration 43): their writer
 * (`src/db/message-records.ts`), what the normalizer lets through, and that an
 * ingest with them leaves the ledger as an ingest without them does.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  parseSession,
  type ParsedSession,
  type ParsedUsageAttribution,
  type SessionSubstrate,
} from '@agenthropic/core';
import {
  getFixture,
  SESSION_RECORDS_AGENT_ID as CHILD,
  SESSION_RECORDS_SESSION_ID as MAIN,
} from '@agenthropic/test-fixtures';
import { getCostSummary } from '../src/api/queries';
import { openDatabase, type SqliteDatabase } from '../src/db/connection';
import * as messageRecords from '../src/db/message-records';
import { withoutStoredMessageRows, writeMessageRows } from '../src/db/message-records';
import { USAGE_ATTRIBUTION, type UsageAttributionRow } from '../src/db/usage-attribution';
import { ingestSession } from '../src/ingest/ingest-session';
import { normalizeSession } from '../src/ingest/normalize-session';
import { projectSession } from '../src/ingest/project-session';
import { createMigratedTempDb, insertSession, type TempDb } from './helpers';

const AT = '2026-12-29T10:00:00.000Z';
const OPTIONS = { projectSlug: 'p', instance: 'local', hostId: 'h' };

const UNKNOWN: UsageAttributionRow = {
  messageId: 'm-1',
  skill: null,
  plugin: null,
  mcpServer: null,
  mcpTool: null,
  agentType: null,
  requestSource: null,
  effort: null,
};
const KNOWN: UsageAttributionRow = {
  messageId: 'm-1',
  skill: 'kit:sort',
  plugin: 'kit',
  mcpServer: 'store',
  mcpTool: 'list',
  agentType: 'Explore',
  requestSource: 'agent:builtin',
  effort: 'high',
};

const withoutStoredAttribution = (
  db: SqliteDatabase,
  sessionId: string,
  rows: readonly UsageAttributionRow[],
): readonly UsageAttributionRow[] =>
  withoutStoredMessageRows(db, USAGE_ATTRIBUTION, sessionId, rows);
const writeUsageAttribution = (
  db: SqliteDatabase,
  sessionId: string,
  rows: readonly UsageAttributionRow[],
): number => writeMessageRows(db, USAGE_ATTRIBUTION, sessionId, rows);

let temp: TempDb;

beforeEach(() => {
  temp = createMigratedTempDb();
});

afterEach(() => {
  vi.restoreAllMocks();
  temp.cleanup();
});

function all(table: string, order: string): unknown[] {
  return temp.db.prepare(`SELECT * FROM ${table} ORDER BY ${order}`).all();
}

function labels(): unknown[] {
  return temp.db.prepare('SELECT * FROM usage_attribution ORDER BY message_id').raw().all();
}

/** Rows written by `run`, updates included. */
function changes(run: () => void): number {
  const total = temp.db.prepare('SELECT total_changes()').pluck();
  const before = total.get() as number;
  run();
  return (total.get() as number) - before;
}

function bill(messageId: string, sessionId: string): void {
  temp.db
    .prepare(
      `INSERT INTO token_usage (session_id, agent_id, message_id, model, bucket, tokens, occurred_at)
       VALUES (?, ?, ?, 'model-x', 'input', 5, ?)`,
    )
    .run(sessionId, sessionId, messageId, AT);
}

describe('writeUsageAttribution', () => {
  beforeEach(() => {
    insertSession(temp.db, 's-1');
    insertSession(temp.db, 's-2');
    bill('m-1', 's-1');
  });

  const stored = ['m-1', 'kit:sort', 'kit', 'store', 'list', 'Explore', 'agent:builtin', 'high'];

  it('stores the labels of a message once, and writes nothing on an identical replay', () => {
    expect(withoutStoredAttribution(temp.db, 's-1', [KNOWN])).toEqual([KNOWN]);
    expect(writeUsageAttribution(temp.db, 's-1', [KNOWN])).toBe(1);
    expect(labels()).toEqual([stored]);
    expect(changes(() => writeUsageAttribution(temp.db, 's-1', [KNOWN]))).toBe(0);
    expect(withoutStoredAttribution(temp.db, 's-1', [KNOWN])).toEqual([]);
  });

  it('takes a new reading, and takes nothing back when a pass read nothing', () => {
    writeUsageAttribution(temp.db, 's-1', [{ ...UNKNOWN, skill: 'sort' }]);
    const later = { ...UNKNOWN, skill: 'sift', effort: 'max' as const };
    expect(withoutStoredAttribution(temp.db, 's-1', [later])).toEqual([later]);
    expect(writeUsageAttribution(temp.db, 's-1', [later])).toBe(0);
    const merged = ['m-1', 'sift', null, null, null, null, null, 'max'];
    expect(labels()).toEqual([merged]);
    const partial = { ...UNKNOWN, effort: 'max' as const };
    expect(withoutStoredAttribution(temp.db, 's-1', [partial, UNKNOWN])).toEqual([]);
    expect(changes(() => writeUsageAttribution(temp.db, 's-1', [partial, UNKNOWN]))).toBe(0);
    expect(labels()).toEqual([merged]);
  });

  it('keeps no row for a message without a label', () => {
    expect(withoutStoredAttribution(temp.db, 's-1', [UNKNOWN])).toEqual([]);
    expect(writeUsageAttribution(temp.db, 's-1', [UNKNOWN])).toBe(0);
    expect(labels()).toEqual([]);
  });

  it('labels only what the ledger holds under this session', () => {
    const unbilled = { ...KNOWN, messageId: 'm-gone' };
    expect(writeUsageAttribution(temp.db, 's-1', [unbilled])).toBe(0);
    expect(writeUsageAttribution(temp.db, 's-2', [KNOWN])).toBe(0);
    expect(labels()).toEqual([]);
    writeUsageAttribution(temp.db, 's-1', [KNOWN]);
    writeUsageAttribution(temp.db, 's-2', [{ ...KNOWN, skill: 'other' }]);
    expect(labels()).toEqual([stored]);
    // Not dropped before the ledger has decided: s-2 may be about to take it over.
    expect(withoutStoredAttribution(temp.db, 's-2', [KNOWN])).toEqual([KNOWN]);
  });
});

describe('the ownership lookup', () => {
  it.each([
    ['the pre-read', withoutStoredAttribution],
    ['the upsert', writeUsageAttribution],
  ])('finds a message by its id in %s, not through its session', (_name, run) => {
    const prepare = vi.spyOn(temp.db, 'prepare');
    run(temp.db, 's-1', [KNOWN]);
    const statements = prepare.mock.calls
      .map(([sql]) => sql)
      .filter((sql) => sql.includes('token_usage'));
    prepare.mockRestore();
    expect(statements).toHaveLength(1);
    const lookups = temp.db
      .prepare<[object], { detail: string }>(`EXPLAIN QUERY PLAN ${statements[0]!}`)
      .all({
        id: 'm-1',
        sessionId: 's-1',
        skill: null,
        plugin: null,
        mcp_server: null,
        mcp_tool: null,
        agent_type: null,
        request_source: null,
        effort: null,
      })
      .map(({ detail }) => detail)
      .filter((detail) => detail.includes('token_usage'));
    expect(lookups).toHaveLength(1);
    expect(lookups[0]).toMatch(/^SEARCH token_usage .*\(message_id=\?\)$/);
  });
});

describe('normalizeSession', () => {
  const SECRET = `ghp_${'a1B2'.repeat(9)}`;

  function normalized(overrides: Partial<ParsedUsageAttribution>): UsageAttributionRow {
    const parsed = parseSession(getFixture('session-records'));
    return normalizeSession(
      { ...parsed, usageAttribution: [{ ...KNOWN, agentId: null, ...overrides }] },
      OPTIONS,
    ).usageAttribution[0]!;
  }

  it('hands on the labels without the agent, which is the ledger’s', () => {
    expect(normalized({})).toEqual(KNOWN);
  });

  it.each(['skill', 'plugin', 'mcpServer', 'mcpTool', 'agentType'] as const)(
    'stores %s as recorded or not at all',
    (field) => {
      for (const value of [
        SECRET,
        `kit:${SECRET}`,
        SECRET.replace('gh', 'gh\u200b'),
        'sort\u200b',
        'n'.repeat(121),
        '',
      ]) {
        expect(normalized({ [field]: value })).toEqual({ ...KNOWN, [field]: null });
      }
      expect(normalized({ [field]: 'claude.ai Some Name' })[field]).toBe('claude.ai Some Name');
    },
  );

  it('accepts a parse without labels', () => {
    const { usageAttribution, ...rest } = parseSession(getFixture('session-records'));
    expect(usageAttribution).toHaveLength(3);
    expect(normalizeSession(rest, OPTIONS).usageAttribution).toEqual([]);
  });
});

describe('one ingest', () => {
  function ingest(substrate: SessionSubstrate): void {
    const result = ingestSession(substrate, {
      db: temp.db,
      pricing: [],
      instance: 'local',
      hostId: 'test-host',
      projectSlug: 'test-slug',
      now: () => AT,
    });
    expect(result.ok).toBe(true);
  }

  const project = (parsed: ParsedSession): void => {
    projectSession(temp.db, normalizeSession(parsed, OPTIONS), () => AT);
  };

  const FIRST = [
    'msg_synth_records_0001',
    'gadget-kit:sort',
    'gadget-kit',
    'gadget-store',
    'list_gadgets',
    null,
    'sdk',
    'high',
  ];
  const OF_CHILD = [
    'msg_synth_records_child_0001',
    null,
    null,
    null,
    null,
    'general-purpose',
    'agent:builtin',
    'low',
  ];

  it('labels the messages that carry a label, and an unchanged replay writes none', () => {
    ingest(getFixture('session-records'));
    expect(labels()).toEqual([FIRST, OF_CHILD]);
    expect(
      temp.db
        .prepare(
          `SELECT u.agent_id, a.effort, SUM(u.tokens) FROM token_usage u
             LEFT JOIN usage_attribution a USING (message_id)
            GROUP BY u.message_id ORDER BY u.message_id`,
        )
        .raw()
        .all(),
    ).toEqual([
      [MAIN, 'high', 950],
      [MAIN, null, 950],
      [CHILD, 'low', 950],
    ]);
    const before = labels();
    // The replay updates other tables (the session row, for one), so the
    // writes to this table are counted apart.
    temp.db.exec(`
      CREATE TEMP TABLE label_writes (op TEXT);
      CREATE TEMP TRIGGER label_insert AFTER INSERT ON main.usage_attribution
        BEGIN INSERT INTO label_writes VALUES ('insert'); END;
      CREATE TEMP TRIGGER label_update AFTER UPDATE ON main.usage_attribution
        BEGIN INSERT INTO label_writes VALUES ('update'); END;
      CREATE TEMP TRIGGER label_delete AFTER DELETE ON main.usage_attribution
        BEGIN INSERT INTO label_writes VALUES ('delete'); END;`);
    ingest(getFixture('session-records'));
    expect(temp.db.prepare('SELECT op FROM label_writes').pluck().all()).toEqual([]);
    expect(labels()).toEqual(before);
  });

  it('writes every label again when another connection commits after the pre-read', () => {
    ingest(getFixture('session-records'));
    const other = openDatabase(temp.path);
    const read = messageRecords.withoutStoredMessageRows;
    vi.spyOn(messageRecords, 'withoutStoredMessageRows').mockImplementation((...args) => {
      const result = read(...args);
      expect(result).toEqual([]);
      other.prepare(`DELETE FROM ${args[1].table}`).run();
      return result;
    });
    ingest(getFixture('session-records'));
    other.close();
    expect(labels()).toEqual([FIRST, OF_CHILD]);
  });

  it('writes the same ledger with and without the labels', () => {
    const parsed = parseSession(getFixture('session-records'));
    const ledger = (): unknown => [
      all('token_usage', 'id'),
      all('agents', 'id'),
      getCostSummary(temp.db, 10),
    ];
    const { usageAttribution, ...bare } = parsed;
    expect(usageAttribution).not.toEqual([]);
    project(bare);
    const without = ledger();
    expect(labels()).toEqual([]);
    // The labels arrive on a ledger that is already complete, as in an upgrade.
    project(parsed);
    expect(labels()).toEqual([FIRST, OF_CHILD]);
    expect(ledger()).toEqual(without);
    temp.cleanup();
    temp = createMigratedTempDb();
    project(parsed);
    expect(ledger()).toEqual(without);
  });

  it('keeps the labels of a message that another session takes over', () => {
    const parsed = parseSession(getFixture('session-records'));
    const rename = (sessionId: string): ParsedSession => ({
      ...parsed,
      sessionId,
      agents: parsed.agents
        .filter((agent) => agent.id !== CHILD)
        .map((agent) => ({ ...agent, id: sessionId })),
      edges: [],
      usage: parsed.usage.filter((row) => row.agentId === null),
      usageAttribution: parsed.usageAttribution!.filter((row) => row.agentId === null),
    });
    const owner = (): unknown =>
      temp.db
        .prepare('SELECT DISTINCT session_id FROM token_usage WHERE message_id = ?')
        .pluck()
        .all(FIRST[0]);
    project(rename('s-b'));
    expect(labels()).toEqual([FIRST]);
    // The same start: the smaller id owns the message, with the same labels.
    project(rename('s-a'));
    expect(owner()).toEqual(['s-a']);
    expect(labels()).toEqual([FIRST]);
    // The former owner is read again: a copy, which brings nothing.
    const copy = rename('s-b');
    project({
      ...copy,
      usageAttribution: copy.usageAttribution!.map((row) => ({ ...row, skill: 'other' })),
    });
    expect(owner()).toEqual(['s-a']);
    expect(labels()).toEqual([FIRST]);
  });
});
