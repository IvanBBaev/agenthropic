/**
 * DP-1 - which of two pieces of status evidence wins (the rules in
 * `src/db/status-evidence.ts`), and what each source stores end to end.
 */
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { PricingEntry, SessionSubstrate } from '@agenthropic/core';
import type { AgentStatus } from '@agenthropic/shared';
import { getFixture, TERMINATED_EARLY_AGENT_ID } from '@agenthropic/test-fixtures';
import {
  applyAgentStatus,
  reconcileAgentStatus,
  setAgentStatus,
  upsertAgent,
} from '../src/db/agents';
import { upsertSession } from '../src/db/sessions';
import type { RunEnding, StatusEvidence, StatusSource } from '../src/db/status-evidence';
import { applyHookLiveness } from '../src/hooks/liveness-status';
import { ingestSession } from '../src/ingest/ingest-session';
import { runWatchdogSweep } from '../src/ingest/watchdog';
import { createMigratedTempDb, type TempDb } from './helpers';

const SESSION_ID = '11111111-2222-4333-8444-555555555555';
const SUBAGENT_ID = '3fa9c2d1';
const EARLY = '2026-03-01T10:00:00.000Z';
const MID = '2026-03-01T10:00:10.000Z';
const LATE = '2026-03-01T10:00:20.000Z';

const PRICING: readonly PricingEntry[] = ['synthetic-model-a', 'synthetic-model-b'].flatMap(
  (model): PricingEntry[] =>
    (['input', 'output', 'cache_read', 'cache_write_5m', 'cache_write_1h'] as const).map(
      (bucket) => ({ model, bucket, usdPerMtok: 1, effectiveFrom: '2020-01-01' }),
    ),
);

const own = 'own_transcript';
const parent = 'parent_transcript';

interface Stored {
  status: string | null;
  source: string | null;
  at: string | null;
}

let temp: TempDb;

beforeEach(() => {
  temp = createMigratedTempDb();
});

afterEach(() => {
  temp.cleanup();
});

function stored(table: 'agents' | 'sessions', id: string): Stored {
  return temp.db
    .prepare(`SELECT status, status_source AS source, status_at AS at FROM ${table} WHERE id = ?`)
    .get(id) as Stored;
}

function endedAs(id: string): string | null {
  const row = temp.db.prepare('SELECT ended_as AS endedAs FROM agents WHERE id = ?').get(id);
  return (row as { endedAs: string | null }).endedAs;
}

describe('the stored evidence against the incoming one', () => {
  const from = (source: StatusSource, at: string | null): StatusEvidence => ({ source, at });

  function writeAgent(status: AgentStatus, evidence: StatusEvidence | null, anchor: string): void {
    upsertAgent(temp.db, {
      id: 'a1',
      sessionId: 's1',
      type: 'subagent',
      subagentType: null,
      status,
      statusEvidence: evidence,
      parentAgentId: null,
      firstSeenAt: EARLY,
      lastSeenAt: anchor,
      outcomeCause: null,
    });
  }

  function writeSession(status: AgentStatus, evidence: StatusEvidence | null, at: string): void {
    upsertSession(temp.db, {
      id: 's1',
      projectSlug: 'test-slug',
      startedAt: EARLY,
      lastActivityAt: at,
      status,
      statusEvidence: evidence,
    });
  }

  it.each<
    [string, [AgentStatus, StatusSource | null, string], [AgentStatus, StatusSource, string], 0 | 1]
  >([
    ['later activity beats an ending', ['completed', 'hook', MID], ['working', own, LATE], 1],
    ['later activity beats a failure', ['error', parent, MID], ['working', own, LATE], 1],
    [
      'older activity does not undo an ending',
      ['completed', 'hook', MID],
      ['working', own, EARLY],
      0,
    ],
    [
      'an ending beats activity at its instant',
      ['working', own, MID],
      ['completed', 'sidecar', MID],
      1,
    ],
    [
      'activity never beats an ending at its instant',
      ['completed', 'sidecar', MID],
      ['working', own, MID],
      0,
    ],
    [
      'an ending older than activity is old news',
      ['working', own, LATE],
      ['completed', parent, MID],
      0,
    ],
    ['an idle turn beats activity at its instant', ['working', own, MID], ['waiting', own, MID], 1],
    [
      'an ending beats an idle turn at its instant',
      ['waiting', own, MID],
      ['completed', parent, MID],
      1,
    ],
    [
      'any ending replaces the watchdog',
      ['unknown', 'watchdog', LATE],
      ['completed', 'sidecar', MID],
      1,
    ],
    ['the same silence does not', ['unknown', 'watchdog', MID], ['working', own, MID], 0],
    ['activity after the silence does', ['unknown', 'watchdog', MID], ['working', own, LATE], 1],
    ['of two endings the later stands', ['completed', 'sidecar', MID], ['error', parent, LATE], 1],
    [
      'the earlier of two endings yields nothing',
      ['error', parent, LATE],
      ['completed', 'sidecar', MID],
      0,
    ],
    [
      'at one instant the stored ending stands',
      ['error', parent, MID],
      ['completed', 'sidecar', MID],
      0,
    ],
    [
      'a row without provenance takes the ending',
      ['unknown', null, LATE],
      ['completed', 'sidecar', MID],
      1,
    ],
    [
      'a row without provenance learns its source',
      ['completed', null, MID],
      ['completed', parent, MID],
      1,
    ],
    [
      'a legacy ending holds against its own activity',
      ['completed', null, MID],
      ['working', own, MID],
      0,
    ],
  ])('%s', (_rule, before, after, winner) => {
    const old = { status: before[0], source: before[1], at: before[1] === null ? null : before[2] };
    const incoming = { status: after[0], source: after[1], at: after[2] };
    const expected = winner === 1 ? incoming : old;
    const oldEvidence = before[1] === null ? null : from(before[1], before[2]);

    writeSession(before[0], oldEvidence, before[2]);
    writeSession(after[0], from(after[1], after[2]), after[2]);
    expect(stored('sessions', 's1')).toEqual(expected);

    writeAgent(before[0], oldEvidence, before[2]);
    writeAgent(after[0], from(after[1], after[2]), after[2]);
    expect(stored('agents', 'a1')).toEqual(expected);
  });

  it('takes any dated evidence over a stored status with no instant at all', () => {
    writeSession('working', null, EARLY);
    writeAgent('unknown', from('watchdog', null), EARLY);
    temp.db.exec('UPDATE agents SET last_seen_at = NULL');
    writeAgent('working', from(own, EARLY), EARLY);
    expect(stored('agents', 'a1')).toEqual({ status: 'working', source: own, at: EARLY });
  });

  it('refreshes the instant when a hook confirms the stored status', () => {
    writeSession('working', null, EARLY);
    writeAgent('completed', from('sidecar', EARLY), EARLY);
    expect(applyAgentStatus(temp.db, 'a1', 'completed', 's1', from('hook', LATE))).toBeNull();
    expect(stored('agents', 'a1')).toEqual({ status: 'completed', source: 'hook', at: LATE });
  });

  it('moves the ending with the status and never without it', () => {
    const killed: StatusEvidence = { source: parent, at: MID, killed: true };
    writeSession('working', null, EARLY);
    writeAgent('completed', killed, MID);
    expect(endedAs('a1')).toBe('killed');
    // Losing evidence leaves both.
    writeAgent('completed', from('sidecar', EARLY), MID);
    expect(endedAs('a1')).toBe('killed');
    // A resume clears it.
    writeAgent('working', from(own, LATE), LATE);
    expect(endedAs('a1')).toBeNull();

    setAgentStatus(temp.db, 'a1', 'error', from(parent, LATE));
    expect(endedAs('a1')).toBe('failed');
    setAgentStatus(temp.db, 'a1', 'completed');
    expect(endedAs('a1')).toBeNull();
    applyAgentStatus(temp.db, 'a1', 'completed', 's1', from('hook', LATE));
    expect(endedAs('a1')).toBe('completed');
  });

  it('does not reconcile an old hook onto a later activity', () => {
    writeSession('working', null, EARLY);
    writeAgent('working', from(own, MID), MID);
    expect(reconcileAgentStatus(temp.db, 'a1', 'completed', 's1', from('hook', EARLY))).toBeNull();
    expect(stored('agents', 'a1').status).toBe('working');
    expect(
      reconcileAgentStatus(temp.db, 'a1', 'completed', 's1', from('hook', LATE)),
    ).not.toBeNull();
    expect(stored('agents', 'a1')).toEqual({ status: 'completed', source: 'hook', at: LATE });
  });
});

describe('each source, end to end', () => {
  function ingest(substrate: SessionSubstrate): void {
    const outcome = ingestSession(substrate, {
      db: temp.db,
      pricing: PRICING,
      instance: 'local',
      hostId: 'test-host',
      projectSlug: 'test-slug',
      now: () => LATE,
    });
    expect(outcome.ok).toBe(true);
  }

  const base = getFixture('flat-tool-use');

  function append(
    path: RegExp,
    records: readonly object[],
    onto: SessionSubstrate = base,
  ): SessionSubstrate {
    return {
      files: onto.files.map((file) =>
        path.test(file.relativePath)
          ? { ...file, lines: [...file.lines, ...records.map((r) => JSON.stringify(r))] }
          : file,
      ),
    };
  }

  const MAIN_FILE = new RegExp(`^${SESSION_ID}\\.jsonl$`);
  const CHILD_FILE = new RegExp(`agent-${SUBAGENT_ID}\\.jsonl$`);
  const AT = '2026-01-15T11:00:00.000Z';

  const childMessage = (
    type: 'user' | 'assistant',
    timestamp: string,
    message: object,
  ): object => ({
    type,
    isSidechain: true,
    sessionId: SESSION_ID,
    agentId: SUBAGENT_ID,
    timestamp,
    message: { role: type, content: [], ...message },
  });
  const RESTED = '2026-01-15T10:30:00.000Z';
  const atRest = append(CHILD_FILE, [
    childMessage('assistant', RESTED, { stop_reason: 'end_turn' }),
  ]);
  const withSidecar: SessionSubstrate = {
    files: atRest.files.map((file) =>
      file.relativePath.endsWith('.meta.json')
        ? {
            ...file,
            lines: file.lines.map((line) =>
              JSON.stringify({ ...(JSON.parse(line) as object), finished: true }),
            ),
          }
        : file,
    ),
  };
  const queuedNotice = (status: string): object => ({
    type: 'attachment',
    sessionId: SESSION_ID,
    timestamp: AT,
    attachment: {
      type: 'queued_command',
      commandMode: 'task-notification',
      prompt: `<task-notification>\n<task-id>${SUBAGENT_ID}</task-id>\n<status>${status}</status>\n</task-notification>`,
    },
  });
  const staleSidecar = append(
    CHILD_FILE,
    [childMessage('user', AT, { content: 'synthetic follow-up' })],
    withSidecar,
  );
  const parentRecord = (status: string): SessionSubstrate =>
    append(MAIN_FILE, [
      {
        type: 'attachment',
        sessionId: SESSION_ID,
        timestamp: AT,
        attachment: { type: 'task_status', taskType: 'local_agent', taskId: SUBAGENT_ID, status },
      },
    ]);
  const handback = append(CHILD_FILE, [
    childMessage('assistant', AT, {
      content: [{ type: 'tool_use', id: 'tu-hb', name: 'SubagentHandback', input: {} }],
    }),
    childMessage('user', AT, { content: [{ type: 'tool_result', tool_use_id: 'tu-hb' }] }),
  ]);
  const turnEnded = append(MAIN_FILE, [
    {
      type: 'assistant',
      sessionId: SESSION_ID,
      timestamp: AT,
      message: { role: 'assistant', stop_reason: 'end_turn', content: [] },
    },
  ]);
  const dump = (): unknown[] => [
    temp.db.prepare('SELECT * FROM agents ORDER BY id').all(),
    temp.db.prepare('SELECT * FROM sessions ORDER BY id').all(),
  ];

  it.each<[string, SessionSubstrate, string, string, StatusSource, RunEnding | null]>([
    ['the sidecar', withSidecar, SUBAGENT_ID, 'completed', 'sidecar', 'completed'],
    [
      'the parent: completed',
      parentRecord('completed'),
      SUBAGENT_ID,
      'completed',
      'parent_transcript',
      'completed',
    ],
    ['the parent: failed', parentRecord('failed'), SUBAGENT_ID, 'error', parent, 'failed'],
    ['the parent: killed', parentRecord('killed'), SUBAGENT_ID, 'completed', parent, 'killed'],
    [
      'a queued failure notice over the finished flag',
      append(MAIN_FILE, [queuedNotice('failed')], withSidecar),
      SUBAGENT_ID,
      'error',
      parent,
      'failed',
    ],
    ['activity after the finished flag', staleSidecar, SUBAGENT_ID, 'working', own, null],
    ['the agent itself', handback, SUBAGENT_ID, 'completed', own, 'completed'],
    ['the main agent', turnEnded, SESSION_ID, 'waiting', own, null],
    [
      'the errored spawn result',
      getFixture('agent-outcome-errors'),
      TERMINATED_EARLY_AGENT_ID,
      'error',
      parent,
      'failed',
    ],
  ])('%s, and a second replay changes nothing', (_name, substrate, id, status, source, ending) => {
    ingest(substrate);
    const row = stored('agents', id);
    expect(row).toMatchObject({ status, source });
    expect(row.at).not.toBeNull();
    expect(endedAs(id)).toBe(ending);
    if (id === SESSION_ID) expect(stored('sessions', id)).toEqual(row);

    const before = dump();
    ingest(substrate);
    expect(dump()).toEqual(before);
  });

  it('a hook stores the instant it was received, on the agent and its session', () => {
    ingest(base);
    applyHookLiveness(temp.db, 'Stop', { session_id: SESSION_ID }, AT);
    const expected = { status: 'waiting', source: 'hook', at: AT };
    expect(stored('agents', SESSION_ID)).toEqual(expected);
    expect(stored('sessions', SESSION_ID)).toEqual(expected);
  });

  it('a replay keeps what a hook set after the last record, twice', () => {
    ingest(base);
    applyHookLiveness(
      temp.db,
      'SubagentStop',
      { session_id: SESSION_ID, agent_id: SUBAGENT_ID },
      AT,
    );
    applyHookLiveness(temp.db, 'Stop', { session_id: SESSION_ID }, AT);
    const before = dump();
    expect(stored('agents', SUBAGENT_ID)).toEqual({ status: 'completed', source: 'hook', at: AT });
    expect(endedAs(SUBAGENT_ID)).toBe('completed');

    ingest(base);
    expect(dump()).toEqual(before);
    ingest(base);
    expect(dump()).toEqual(before);
  });

  it('a replay with an ending replaces what the watchdog guessed, and then stands', () => {
    ingest(base);
    runWatchdogSweep(temp.db, Date.parse(LATE), 600_000);
    expect(stored('agents', SUBAGENT_ID)).toMatchObject({ status: 'unknown', source: 'watchdog' });
    // Read again without new evidence, the guess stays.
    const aged = dump();
    ingest(base);
    expect(dump()).toEqual(aged);

    ingest(parentRecord('killed'));
    expect(stored('agents', SUBAGENT_ID)).toEqual({ status: 'completed', source: parent, at: AT });
    expect(endedAs(SUBAGENT_ID)).toBe('killed');
    const before = dump();
    ingest(parentRecord('killed'));
    expect(dump()).toEqual(before);
    // An ended agent is no longer the watchdog's.
    runWatchdogSweep(temp.db, Date.parse(LATE), 600_000);
    expect(stored('agents', SUBAGENT_ID).status).toBe('completed');
  });

  it('the watchdog stores the start of the silence and passes over an ended agent', () => {
    ingest(withSidecar);
    const { lastSeenAt } = temp.db
      .prepare('SELECT last_seen_at AS lastSeenAt FROM agents WHERE id = ?')
      .get(SESSION_ID) as { lastSeenAt: string };
    runWatchdogSweep(temp.db, Date.parse(LATE), 600_000);

    const expected = { status: 'unknown', source: 'watchdog', at: lastSeenAt };
    expect(stored('agents', SESSION_ID)).toEqual(expected);
    expect(stored('sessions', SESSION_ID)).toEqual(expected);
    expect(stored('agents', SUBAGENT_ID)).toMatchObject({ status: 'completed', source: 'sidecar' });
  });
});
