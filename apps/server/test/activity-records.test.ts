/**
 * DP-5 - the tables of migration 44: their layouts (`src/db/activity-records.ts`),
 * what the normalizer lets through, and what one ingest of a fixture stores.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  parseSession,
  type ParsedAgentMessage,
  type ParsedSession,
  type SessionSubstrate,
} from '@agenthropic/core';
import {
  getFixture,
  SESSION_RECORDS_AGENT_ID as CHILD,
  SESSION_RECORDS_SESSION_ID as MAIN,
  type FixtureName,
} from '@agenthropic/test-fixtures';
import type { SessionPartialDto } from '@agenthropic/shared';
import { getCostSummary } from '../src/api/queries';
import {
  PROMPTS,
  SESSION_DURATIONS,
  SESSION_LINEAGE,
  USAGE_MESSAGE_FACTS,
  type SessionDurationsRow,
} from '../src/db/activity-records';
import { mergeFacts } from '../src/db/identity-records';
import { withoutStoredMessageRows, writeMessageRows } from '../src/db/message-records';
import { ingestSession } from '../src/ingest/ingest-session';
import { normalizeSession } from '../src/ingest/normalize-session';
import { projectSession } from '../src/ingest/project-session';
import { createMigratedTempDb, type TempDb } from './helpers';

const AT = '2026-12-30T10:00:00.000Z';
const EARLIER = '2026-12-30T09:00:00.000Z';
const OPTIONS = { projectSlug: 'p', instance: 'local', hostId: 'h' };
const TABLES = [
  'session_durations',
  'usage_message_facts',
  'prompts',
  'agent_messages',
  'session_lineage',
  'mcp_server_problems',
  'tool_denials',
];
const NO_DURATIONS: SessionDurationsRow = {
  wallMs: null,
  apiMs: null,
  apiWithoutRetriesMs: null,
  toolMs: null,
};

let temp: TempDb;

beforeEach(() => {
  temp = createMigratedTempDb();
});

afterEach(() => {
  vi.restoreAllMocks();
  temp.cleanup();
});

/** Every row of a table, in an order that only its values decide. */
function all(table: string): Array<Record<string, unknown>> {
  const rows = temp.db.prepare(`SELECT * FROM ${table}`).all() as Array<Record<string, unknown>>;
  return rows.sort((a, b) => (JSON.stringify(a) < JSON.stringify(b) ? -1 : 1));
}

function stored(): unknown[] {
  return TABLES.map(all);
}

/** Rows written by `run`, updates included. */
function changes(run: () => void): number {
  const total = temp.db.prepare('SELECT total_changes()').pluck();
  const before = total.get() as number;
  run();
  return (total.get() as number) - before;
}

describe('the layouts', () => {
  it('keeps the first instant of a prompt, the origin beside it, and its session', () => {
    const at = (submittedAt: string, origin: 'human' | 'peer' | null, sessionId = 's-1'): number =>
      mergeFacts(temp.db, PROMPTS, sessionId, [{ promptId: 'p-1', submittedAt, origin }]);
    expect(at(AT, null)).toBe(1);
    expect(at(EARLIER, 'human')).toBe(0);
    expect(at(AT, null)).toBe(0);
    expect(at(AT, 'peer')).toBe(0);
    expect(at(EARLIER, null)).toBe(0);
    expect(at(EARLIER, 'peer', 's-2')).toBe(0);
    expect(all('prompts')).toEqual([
      { prompt_id: 'p-1', session_id: 's-1', submitted_at: EARLIER, origin: 'human' },
    ]);
  });

  it('marks a session without durations, and takes the figures of one record together', () => {
    const write = (row: SessionDurationsRow): number =>
      mergeFacts(temp.db, SESSION_DURATIONS, 's-1', [row]);
    expect(write(NO_DURATIONS)).toBe(1);
    expect(all('session_durations')).toEqual([
      {
        session_id: 's-1',
        wall_ms: null,
        api_ms: null,
        api_without_retries_ms: null,
        tool_ms: null,
      },
    ]);
    write({ wallMs: 90, apiMs: 50, apiWithoutRetriesMs: 40, toolMs: 0 });
    expect(changes(() => write(NO_DURATIONS))).toBe(0);
    write({ ...NO_DURATIONS, wallMs: 200, apiMs: 120 });
    const known = {
      session_id: 's-1',
      wall_ms: 200,
      api_ms: 120,
      api_without_retries_ms: null,
      tool_ms: null,
    };
    expect(all('session_durations')).toEqual([known]);
    expect(changes(() => write(NO_DURATIONS))).toBe(0);
  });

  it('keeps one lineage row per relation and source, for each session', () => {
    const source = { sourceSessionId: 's-0', relation: 'subprocess' as const };
    const write = (sessionId: string, sourceStartedAt: string | null): number =>
      mergeFacts(temp.db, SESSION_LINEAGE, sessionId, [{ ...source, sourceStartedAt }]);
    expect(write('s-1', null)).toBe(1);
    expect(write('s-1', AT)).toBe(0);
    expect(write('s-1', null)).toBe(0);
    expect(write('s-2', null)).toBe(1);
    expect(all('session_lineage')).toMatchObject([
      { session_id: 's-1', source_started_at: AT },
      { session_id: 's-2', source_started_at: null },
    ]);
  });

  it.each([
    ['the pre-read', withoutStoredMessageRows],
    ['the upsert', writeMessageRows],
  ])('looks a message up by its id in %s, not through its session', (_name, run) => {
    const prepare = vi.spyOn(temp.db, 'prepare');
    run(temp.db, USAGE_MESSAGE_FACTS, 's-1', [{ messageId: 'm-1', promptId: 'p', thinkingMs: 1 }]);
    const [sql] = prepare.mock.calls.map(([text]) => text).filter((s) => s.includes('token_usage'));
    prepare.mockRestore();
    const plan = temp.db
      .prepare<[object], { detail: string }>(`EXPLAIN QUERY PLAN ${sql!}`)
      .all({ id: 'm-1', sessionId: 's-1', prompt_id: null, thinking_ms: null })
      .map(({ detail }) => detail)
      .filter((detail) => detail.includes('token_usage'));
    expect(plan).toHaveLength(1);
    expect(plan[0]).toMatch(/^SEARCH token_usage .*\(message_id=\?\)$/);
  });
});

describe('normalizeSession', () => {
  const SECRET = `ghp_${'a1B2'.repeat(9)}`;
  const parsed = (): ParsedSession => parseSession(getFixture('session-records'));

  it('masks and cuts the name of the other end of a message', () => {
    const [message] = parsed().agentMessages!;
    const named = (peerName: string | null): string | null =>
      normalizeSession(
        { ...parsed(), agentMessages: [{ ...(message as ParsedAgentMessage), peerName }] },
        OPTIONS,
      ).agentMessages[0]!.peerName;
    expect(named(`ask ${SECRET}`)).toBe('ask [REDACTED]');
    expect(named('n'.repeat(200))).toBe('n'.repeat(120));
    expect(named(null)).toBeNull();
  });

  it('stores the name of an MCP server as recorded or not at all, and keeps the observation', () => {
    const [problem] = parsed().mcpProblems!;
    const servers = ['gadget-store', SECRET, 'n'.repeat(121), 'store\u200b', null].map(
      (server) =>
        normalizeSession({ ...parsed(), mcpProblems: [{ ...problem!, server }] }, OPTIONS)
          .mcpProblems[0]!.server,
    );
    expect(servers).toEqual(['gadget-store', null, null, null, null]);
  });

  it('stores the code of a failed server only when the storage rule leaves it as it is', () => {
    const [problem] = parsed().mcpProblems!;
    const codes = ['ECONNREFUSED', `AKIA${'A1B2'.repeat(4)}`, null].map(
      (errorCode) =>
        normalizeSession({ ...parsed(), mcpProblems: [{ ...problem!, errorCode }] }, OPTIONS)
          .mcpProblems[0]!.errorCode,
    );
    expect(codes).toEqual(['ECONNREFUSED', null, null]);
  });

  it('accepts a parse without any of these facts, and still marks the session', () => {
    const {
      messageFacts,
      prompts,
      durations,
      agentMessages,
      lineage,
      mcpProblems,
      toolDenials,
      ...rest
    } = parsed();
    expect([messageFacts, prompts, agentMessages, lineage, mcpProblems, toolDenials]).not.toContain(
      undefined,
    );
    expect(durations ?? null).toBeNull();
    expect(normalizeSession(rest, OPTIONS)).toMatchObject({
      messageFacts: [],
      prompts: [],
      durations: NO_DURATIONS,
      agentMessages: [],
      lineage: [],
      mcpProblems: [],
      toolDenials: [],
    });
  });
});

describe('one ingest', () => {
  const OVERSIZE: SessionPartialDto = { reason: 'main-transcript-oversize', skippedBytes: 1 };

  function ingest(substrate: SessionSubstrate, partial: SessionPartialDto | null = null): void {
    const result = ingestSession(substrate, {
      db: temp.db,
      pricing: [],
      instance: 'local',
      hostId: 'test-host',
      projectSlug: 'test-slug',
      now: () => AT,
      partial,
    });
    expect(result.ok).toBe(true);
  }

  const project = (parsed: ParsedSession): void => {
    projectSession(temp.db, normalizeSession(parsed, OPTIONS), () => AT);
  };

  function withoutMain(name: FixtureName): SessionSubstrate {
    return {
      files: getFixture(name).files.filter((file) => /^subagents\//.test(file.relativePath)),
    };
  }

  it('stores what each message was spent on, and the prompts', () => {
    ingest(getFixture('session-records'));
    const spent = temp.db
      .prepare(
        `SELECT f.message_id, p.origin, p.submitted_at, f.thinking_ms
           FROM usage_message_facts f JOIN prompts p USING (prompt_id) ORDER BY f.message_id`,
      )
      .raw()
      .all();
    const first = '2026-01-22T09:00:01.000Z';
    expect(spent).toEqual([
      ['msg_synth_records_0001', 'human', first, 2_400],
      ['msg_synth_records_0002', 'human', first, null],
      ['msg_synth_records_child_0001', 'human', first, null],
    ]);
    expect(all('prompts')).toMatchObject([
      { session_id: MAIN, origin: 'human' },
      { session_id: MAIN, origin: 'peer' },
    ]);
  });

  it('stores both ends of the messages under the agent they belong to', () => {
    ingest(getFixture('session-records'));
    const ends = temp.db
      .prepare(
        `SELECT direction, kind, agent_id, peer_kind, peer_name, match_key IS NOT NULL, delivered
           FROM agent_messages ORDER BY direction DESC, kind DESC`,
      )
      .raw()
      .all();
    expect(ends).toEqual([
      ['sent', 'message', MAIN, 'name', 'gadget-buyer', 1, 1],
      ['sent', 'handback', CHILD, 'parent', null, 1, null],
      ['received', 'message', MAIN, 'session', 'gadget-buyer', 1, null],
      ['received', 'handback', MAIN, null, 'general-purpose', 1, null],
    ]);
    const keys = temp.db
      .prepare(`SELECT COUNT(DISTINCT match_key) FROM agent_messages WHERE kind = 'handback'`)
      .pluck()
      .get();
    expect(keys).toBe(1);
  });

  it('stores the resume, the servers that were not ready and the refused call', () => {
    ingest(getFixture('session-records'));
    expect(all('session_lineage')).toEqual([
      {
        session_id: MAIN,
        relation: 'resume',
        source_session_id: MAIN,
        source_started_at: null,
      },
    ]);
    expect(all('mcp_server_problems')).toMatchObject([
      { state: 'failed', server: 'gadget-store', error_code: 'ECONNREFUSED', will_retry: 1 },
      { state: 'pending', server: 'gadget-index', error_code: null, will_retry: null },
    ]);
    const denied = temp.db
      .prepare(
        `SELECT d.kind, d.decided_by, d.agent_id, c.tool_name
           FROM tool_denials d JOIN tool_calls c ON c.tool_use_id = d.tool_use_id`,
      )
      .raw()
      .all();
    expect(denied).toEqual([['permission-rule', 'hook', MAIN, 'WebFetch']]);
  });

  it('stores no text, reason, address or error message', () => {
    ingest(getFixture('session-records'));
    const text = JSON.stringify(stored());
    expect(text).not.toMatch(/private|Synthetic|uds:|https?:/);
  });

  it('marks a session that recorded no durations, and fills the row when it did', () => {
    ingest(getFixture('session-records'));
    expect(all('session_durations')).toMatchObject([{ session_id: MAIN, wall_ms: null }]);
    const parsed = parseSession(getFixture('session-records'));
    const durations = { wallMs: 90_000, apiMs: 50_000, apiWithoutRetriesMs: 48_000, toolMs: 0 };
    project({ ...parsed, durations });
    expect(all('session_durations')).toMatchObject([
      { wall_ms: 90_000, api_ms: 50_000, api_without_retries_ms: 48_000, tool_ms: 0 },
    ]);
  });

  it('writes nothing to these tables on an unchanged replay', () => {
    ingest(getFixture('session-records'));
    const before = stored();
    temp.db.exec(
      `CREATE TEMP TABLE writes (op TEXT);${TABLES.flatMap((table) =>
        ['INSERT', 'UPDATE', 'DELETE'].map(
          (op) => `CREATE TEMP TRIGGER ${table}_${op} AFTER ${op} ON main.${table}
                   BEGIN INSERT INTO writes VALUES ('${op} ${table}'); END;`,
        ),
      ).join('\n')}`,
    );
    ingest(getFixture('session-records'));
    expect(temp.db.prepare('SELECT op FROM writes').pluck().all()).toEqual([]);
    expect(stored()).toEqual(before);
  });

  it('loses nothing to a pass without the main transcript', () => {
    ingest(getFixture('session-records'));
    const before = stored();
    ingest(withoutMain('session-records'), OVERSIZE);
    expect(stored()).toEqual(before);
  });

  it('completes a first partial pass, and an upgraded session, without moving its change counter', () => {
    ingest(withoutMain('session-records'), OVERSIZE);
    expect(all('tool_denials')).toEqual([]);
    ingest(getFixture('session-records'));
    const complete = stored();
    expect(all('tool_denials')).toHaveLength(1);
    const seq = temp.db.prepare('SELECT ingest_seq FROM sessions').pluck();
    const stamped = seq.get();
    for (const table of TABLES) temp.db.prepare(`DELETE FROM ${table}`).run();
    ingest(getFixture('session-records'));
    expect(stored()).toEqual(complete);
    expect(seq.get()).toBe(stamped);
  });

  it('leaves the ledger, the agents and the edges as a parse without these facts does', () => {
    const parsed = parseSession(getFixture('session-records'));
    const { messageFacts, prompts, agentMessages, lineage, mcpProblems, toolDenials, ...bare } =
      parsed;
    expect(
      [messageFacts, prompts, agentMessages, lineage, mcpProblems, toolDenials].map(
        (rows) => rows!.length > 0,
      ),
    ).toEqual([true, true, true, true, true, true]);
    const rest = (): unknown => [
      all('token_usage'),
      all('agents'),
      all('orchestration_edges'),
      getCostSummary(temp.db, 10),
    ];
    project(bare);
    const without = rest();
    project(parsed);
    expect(rest()).toEqual(without);
  });

  it('moves a message’s facts with it when another session takes it over', () => {
    const parsed = parseSession(getFixture('session-records'));
    const rename = (sessionId: string): ParsedSession => ({
      ...parsed,
      sessionId,
      agents: parsed.agents
        .filter((agent) => agent.id !== CHILD)
        .map((agent) => ({ ...agent, id: sessionId })),
      edges: [],
      usage: parsed.usage.filter((row) => row.agentId === null),
      messageFacts: parsed.messageFacts!.filter(({ messageId }) => !messageId.includes('child')),
    });
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    project(rename('s-b'));
    const facts = all('usage_message_facts');
    expect(facts).toHaveLength(2);
    // The same start: the smaller id owns the messages and the records.
    project(rename('s-a'));
    expect(all('usage_message_facts')).toEqual(facts);
    for (const table of ['agent_messages', 'mcp_server_problems', 'tool_denials']) {
      expect(new Set(all(table).map((row) => row['session_id']))).toEqual(new Set(['s-a']));
    }
    // Each of the two was read, so each has its mark.
    expect(all('session_durations').map((row) => row['session_id'])).toEqual(['s-a', 's-b']);
    // The former owner is read again: a copy, which brings nothing.
    const copy = rename('s-b');
    project({
      ...copy,
      messageFacts: copy.messageFacts!.map((row) => ({ ...row, thinkingMs: 1 })),
    });
    expect(all('usage_message_facts')).toEqual(facts);
  });
});
