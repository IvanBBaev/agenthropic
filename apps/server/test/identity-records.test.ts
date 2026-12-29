/**
 * DP-3 - the tables of migration 42: their writer (`src/db/identity-records.ts`),
 * what the normalizer lets through, and what one ingest of a fixture stores.
 */
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  parseSession,
  type ParsedAgentSpawn,
  type ParsedSession,
  type PricingEntry,
  type SessionSubstrate,
} from '@agenthropic/core';
import {
  getFixture,
  SESSION_RECORDS_AGENT_ID,
  SESSION_RECORDS_SESSION_ID,
  type FixtureName,
} from '@agenthropic/test-fixtures';
import type { SessionPartialDto } from '@agenthropic/shared';
import { getCostSummary } from '../src/api/queries';
import {
  AGENT_SPAWNS,
  mergeFacts,
  PULL_REQUESTS,
  WORKFLOW_RUN_AGENTS,
  type AgentSpawnRow,
} from '../src/db/identity-records';
import { ingestSession } from '../src/ingest/ingest-session';
import { normalizeSession } from '../src/ingest/normalize-session';
import { projectSession } from '../src/ingest/project-session';
import { createMigratedTempDb, type TempDb } from './helpers';

const AT = '2026-12-29T10:00:00.000Z';
const EARLIER = '2026-12-29T09:00:00.000Z';
const TABLES = [
  'session_pull_requests',
  'git_operations',
  'agent_spawns',
  'workflow_runs',
  'workflow_run_agents',
];

let temp: TempDb;

beforeEach(() => {
  temp = createMigratedTempDb();
});

afterEach(() => {
  temp.cleanup();
});

/** Every row of a table, in an order that only its values decide. */
function all(table: string): Array<Record<string, unknown>> {
  const rows = temp.db.prepare(`SELECT * FROM ${table}`).all() as Array<Record<string, unknown>>;
  return rows.sort((a, b) => (JSON.stringify(a) < JSON.stringify(b) ? -1 : 1));
}

/** Rows written by `run`, updates included. */
function changes(run: () => void): number {
  const total = temp.db.prepare('SELECT total_changes()').pluck();
  const before = total.get() as number;
  run();
  return (total.get() as number) - before;
}

const NOTHING_KNOWN: AgentSpawnRow = {
  agentId: 'a-1',
  askedBackground: null,
  ranBackground: null,
  askedModel: null,
  askedEffort: null,
  askedIsolation: null,
  isFork: false,
  spawnDepth: null,
  worktreePath: null,
  worktreeBranch: null,
  worktreeRemoved: false,
};

describe('mergeFacts', () => {
  it('writes nothing for no rows, and nothing on an identical replay', () => {
    expect(mergeFacts(temp.db, AGENT_SPAWNS, 's-1', [])).toBe(0);
    const rows = [{ ...NOTHING_KNOWN, askedModel: 'haiku' }];
    expect(mergeFacts(temp.db, AGENT_SPAWNS, 's-1', rows)).toBe(1);
    expect(changes(() => mergeFacts(temp.db, AGENT_SPAWNS, 's-1', rows))).toBe(0);
  });

  it('takes a new reading, and takes nothing back when a pass read nothing', () => {
    const known: AgentSpawnRow = {
      ...NOTHING_KNOWN,
      askedBackground: true,
      ranBackground: false,
      askedModel: 'haiku',
      isFork: true,
      spawnDepth: 1,
      worktreePath: '/tmp/w',
      worktreeRemoved: true,
    };
    mergeFacts(temp.db, AGENT_SPAWNS, 's-1', [known]);
    const stored = all('agent_spawns');
    expect(mergeFacts(temp.db, AGENT_SPAWNS, 's-1', [NOTHING_KNOWN])).toBe(0);
    expect(all('agent_spawns')).toEqual(stored);
    mergeFacts(temp.db, AGENT_SPAWNS, 's-1', [{ ...known, askedModel: 'opus', spawnDepth: 2 }]);
    expect(all('agent_spawns')).toMatchObject([
      { asked_background: 1, ran_background: 0, asked_model: 'opus', spawn_depth: 2 },
    ]);
  });

  it('leaves the facts of an agent another session holds alone', () => {
    mergeFacts(temp.db, AGENT_SPAWNS, 's-1', [NOTHING_KNOWN]);
    const other = [{ ...NOTHING_KNOWN, askedModel: 'opus' }];
    expect(mergeFacts(temp.db, AGENT_SPAWNS, 's-2', other)).toBe(0);
    expect(all('agent_spawns')).toMatchObject([{ session_id: 's-1', asked_model: null }]);
  });

  it('keeps the first known instant of a pull request link, and one row per session', () => {
    const link = { repository: 'example-org/gadgets', number: 7 };
    const linkedAt = (): unknown => all('session_pull_requests').map((row) => row['linked_at']);
    for (const [instant, expected] of [
      [null, null],
      [AT, AT],
      [EARLIER, EARLIER],
      [AT, EARLIER],
      [null, EARLIER],
    ]) {
      mergeFacts(temp.db, PULL_REQUESTS, 's-1', [{ ...link, linkedAt: instant! }]);
      expect(linkedAt()).toEqual([expected]);
    }
    expect(mergeFacts(temp.db, PULL_REQUESTS, 's-2', [{ ...link, linkedAt: null }])).toBe(1);
  });

  it('never unlearns that a workflow agent left a result', () => {
    const member = { runId: 'wf_1', agentId: 'a-1', position: 0, phase: 'Review', label: 'one' };
    for (const [resultRecorded, expected] of [
      [null, null],
      [false, 0],
      [true, 1],
      [false, 1],
      [null, 1],
    ] as const) {
      mergeFacts(temp.db, WORKFLOW_RUN_AGENTS, 's-1', [{ ...member, resultRecorded }]);
      expect(all('workflow_run_agents')).toMatchObject([{ result_recorded: expected }]);
    }
  });
});

describe('normalizeSession', () => {
  const SECRET = `ghp_${'a1B2'.repeat(9)}`;
  const LONG = `feat/${'x'.repeat(130)}`;

  function normalized(overrides: Partial<ParsedSession>) {
    return normalizeSession(
      { ...parseSession(getFixture('session-records')), ...overrides },
      { projectSlug: 'p', instance: 'local', hostId: 'h' },
    );
  }

  const spawn: ParsedAgentSpawn = { ...NOTHING_KNOWN };

  it('masks and cuts a title or name a person typed', () => {
    const { session } = normalized({ customTitle: `use ${SECRET}`, agentName: 'n'.repeat(200) });
    expect(session.customTitle).not.toContain(SECRET);
    expect(session.customTitle).toMatch(/^use /);
    expect(session.agentName).toBe('n'.repeat(120));
  });

  it('stores a repository, branch or path as recorded or not at all', () => {
    const operation = {
      uuid: 'u-1',
      kind: 'push' as const,
      agentId: null,
      occurredAt: AT,
      action: null,
      branch: LONG,
      pullRequestNumber: null,
      pullRequestRepository: `example-org/${SECRET}`,
    };
    const result = normalized({
      pullRequests: [
        { repository: `example-org/${SECRET}`, number: 1, linkedAt: AT },
        { repository: 'example-org/gadgets', number: 2, linkedAt: AT },
      ],
      gitOperations: [operation, { ...operation, uuid: 'u-2', branch: 'feat/ok' }],
      agentSpawns: [
        {
          ...spawn,
          askedModel: LONG,
          askedEffort: LONG,
          askedIsolation: LONG,
          // The cut would fall on the space: a cut path that looks whole.
          worktreePath: `/${'p'.repeat(118)} and more`,
          worktreeBranch: `feat/${SECRET}`,
        },
      ],
    });
    expect(result.pullRequests).toEqual([
      { repository: 'example-org/gadgets', number: 2, linkedAt: AT },
    ]);
    expect(result.gitOperations).toMatchObject([
      { agentId: SESSION_RECORDS_SESSION_ID, branch: null, pullRequestRepository: null },
      { branch: 'feat/ok' },
    ]);
    expect(result.agentSpawns).toEqual([spawn]);
  });

  /** The secret with an invisible character inside its prefix. */
  const SPLIT = SECRET.replace('gh', 'gh\u200b');

  it('masks a token split by an invisible character in a title, a name and a workflow label', () => {
    const { session, workflowRunAgents } = normalized({
      customTitle: `use ${SPLIT}`,
      agentName: SPLIT,
      workflowRuns: [
        {
          runId: 'wf_1',
          journalRead: true,
          agents: [
            {
              agentId: 'a-1',
              position: 0,
              phase: SPLIT,
              label: `l ${SPLIT}`,
              resultRecorded: null,
            },
          ],
        },
      ],
    });
    expect(session).toMatchObject({ customTitle: 'use [REDACTED]', agentName: '[REDACTED]' });
    expect(workflowRunAgents).toMatchObject([{ phase: '[REDACTED]', label: 'l [REDACTED]' }]);
  });

  it.each([
    ['a split token', SPLIT, false],
    ['a token split by a variation selector', SECRET.replace('gh', 'gh\ufe0f'), false],
    ['an invisible character alone', 'feat/a\u200bb', false],
    ['a token after an underscore', `fix_${SECRET}`, false],
    ['a token after a letter', `x${SECRET}`, false],
    ['a GitLab token', ['glpat', 'a1B2'.repeat(5)].join('-'), false],
    ['an npm token', ['npm', 'a1B2'.repeat(9)].join('_'), false],
    ['a Google key', `AIza${'a1B2'.repeat(8)}a1B`, false],
    ['a temporary AWS key id', `ASIA${'A1B2'.repeat(4)}`, false],
    ['the password of a URL', 'https://u:hunter2@h/a', false],
    ['Cyrillic', 'feature/ж-кирилица', true],
    ['a combining mark', 'feature/cafe\u0301', true],
  ])('decides %s the same way in every column that is exact or NULL', (_name, value, kept) => {
    const result = normalized({
      pullRequests: [{ repository: value, number: 1, linkedAt: AT }],
      gitOperations: [
        {
          uuid: 'u-1',
          kind: 'push',
          agentId: null,
          occurredAt: AT,
          action: null,
          branch: value,
          pullRequestNumber: null,
          pullRequestRepository: value,
        },
      ],
      agentSpawns: [
        {
          ...spawn,
          askedModel: value,
          askedEffort: value,
          askedIsolation: value,
          worktreePath: value,
          worktreeBranch: value,
        },
      ],
    });
    const stored = kept ? value : null;
    expect(result.pullRequests).toHaveLength(kept ? 1 : 0);
    expect(result.gitOperations).toMatchObject([{ branch: stored, pullRequestRepository: stored }]);
    expect(result.agentSpawns).toMatchObject([
      {
        askedModel: stored,
        askedEffort: stored,
        askedIsolation: stored,
        worktreePath: stored,
        worktreeBranch: stored,
      },
    ]);
  });

  it.each([
    [0, 0],
    [3, 3],
    [-1, null],
    [1.5, null],
    [null, null],
  ])('reads a spawn depth of %s as %s', (spawnDepth, expected) => {
    const { agentSpawns } = normalized({ agentSpawns: [{ ...spawn, spawnDepth }] });
    expect(agentSpawns[0]!.spawnDepth).toBe(expected);
  });

  it('leaves out a directory that is not a workflow run, with its agents', () => {
    const agents = [
      { agentId: 'a-1', position: 0, phase: SECRET, label: 'l', resultRecorded: false },
    ];
    const result = normalized({
      workflowRuns: ['wf_1', 'wf_', `wf_${'x'.repeat(65)}`, 'wf_a b', 'notes'].map((runId) => ({
        runId,
        journalRead: true,
        agents,
      })),
    });
    expect(result.workflowRuns).toEqual([{ runId: 'wf_1', journalRead: true }]);
    expect(result.workflowRunAgents).toHaveLength(1);
    expect(result.workflowRunAgents[0]!.phase).not.toContain(SECRET);
  });

  it('accepts a parse without any of these facts', () => {
    const { pullRequests, gitOperations, agentSpawns, workflowRuns, ...rest } = parseSession(
      getFixture('session-records'),
    );
    expect([pullRequests, gitOperations, agentSpawns, workflowRuns]).not.toContain(undefined);
    expect(
      normalizeSession(rest, { projectSlug: 'p', instance: 'local', hostId: 'h' }),
    ).toMatchObject({
      pullRequests: [],
      gitOperations: [],
      agentSpawns: [],
      workflowRuns: [],
      workflowRunAgents: [],
    });
  });
});

describe('one ingest', () => {
  const pricing: PricingEntry[] = ['synthetic-model-a', 'synthetic-model-b'].flatMap((model) =>
    (['input', 'output', 'cache_read', 'cache_write_5m', 'cache_write_1h'] as const).map(
      (bucket) => ({ model, bucket, usdPerMtok: 1, effectiveFrom: '2020-01-01' }),
    ),
  );
  const MAIN = SESSION_RECORDS_SESSION_ID;
  const CHILD = SESSION_RECORDS_AGENT_ID;
  const OVERSIZE: SessionPartialDto = { reason: 'main-transcript-oversize', skippedBytes: 1 };

  function ingest(substrate: SessionSubstrate, partial: SessionPartialDto | null = null): void {
    const result = ingestSession(substrate, {
      db: temp.db,
      pricing,
      instance: 'local',
      hostId: 'test-host',
      projectSlug: 'test-slug',
      now: () => AT,
      partial,
    });
    expect(result.ok).toBe(true);
  }

  function withoutMain(name: FixtureName): SessionSubstrate {
    return {
      files: getFixture(name).files.filter((file) => /^subagents\//.test(file.relativePath)),
    };
  }

  function names(): unknown {
    return temp.db.prepare('SELECT custom_title, agent_name FROM sessions').raw().get();
  }

  function everything(): Record<string, unknown[]> {
    const tables = temp.db
      .prepare("SELECT name FROM sqlite_master WHERE type = 'table' ORDER BY name")
      .pluck()
      .all() as string[];
    return Object.fromEntries(tables.map((name) => [name, all(name)]));
  }

  it('fills the session, its pull request, its git operations and the spawn', () => {
    ingest(getFixture('session-records'));
    expect(names()).toEqual(['Gadget sorting, second try', 'gadget-sorter']);
    expect(all('session_pull_requests')).toEqual([
      {
        session_id: MAIN,
        repository: 'example-org/gadgets',
        number: 7,
        linked_at: '2026-01-22T09:00:10.000Z',
      },
    ]);
    const operations = temp.db
      .prepare(
        `SELECT kind, agent_id, branch, pull_request_number, pull_request_repository
           FROM git_operations ORDER BY kind`,
      )
      .raw()
      .all();
    expect(operations).toEqual([
      ['commit', MAIN, 'feat/gadgets', null, null],
      ['pr', MAIN, null, 7, 'example-org/gadgets'],
      ['push', CHILD, 'agent/sort', null, null],
    ]);
    expect(all('agent_spawns')).toMatchObject([
      {
        agent_id: CHILD,
        asked_background: 1,
        ran_background: 0,
        asked_model: 'haiku',
        asked_effort: 'high',
        asked_isolation: 'worktree',
        is_fork: 0,
        worktree_path: '/tmp/synthetic-worktrees/sort',
        worktree_branch: 'agent/sort',
        worktree_removed: 0,
      },
    ]);
  });

  it('fills the workflow run and its agents, and stores no answer', () => {
    ingest(getFixture('nested-workflow'));
    expect(all('workflow_runs')).toMatchObject([
      { run_id: 'wf_9f8e7d6c5b4a', journal_recorded: 1 },
    ]);
    const members = temp.db
      .prepare(
        'SELECT position, phase, label, result_recorded FROM workflow_run_agents ORDER BY position',
      )
      .raw()
      .all();
    expect(members).toEqual([
      [0, 'Review', 'review:gadgets', 1],
      [1, null, null, 0],
    ]);
    expect(JSON.stringify(everything())).not.toContain('private');
  });

  it.each<FixtureName>(['session-records', 'nested-workflow'])(
    'changes nothing on a second pass over %s, nor on a pass without the main transcript',
    (name) => {
      ingest(getFixture(name));
      const before = everything();
      ingest(getFixture(name));
      expect(everything()).toEqual(before);
      const facts = TABLES.map(all);
      const named = names();
      ingest(withoutMain(name), OVERSIZE);
      expect(TABLES.map(all)).toEqual(facts);
      expect(names()).toEqual(named);
    },
  );

  it('completes the facts of a first partial pass, and moves no change counter for them', () => {
    ingest(withoutMain('session-records'), OVERSIZE);
    expect(names()).toEqual([null, null]);
    expect(all('agent_spawns')).toMatchObject([{ asked_model: null, ran_background: 0 }]);
    ingest(getFixture('session-records'));
    expect(all('agent_spawns')).toMatchObject([{ asked_model: 'haiku', ran_background: 0 }]);

    const seq = temp.db.prepare('SELECT ingest_seq FROM sessions').pluck();
    const stamped = seq.get();
    const facts = [names(), ...TABLES.map(all)];
    // What an upgrade finds: every other row in place, these never read.
    temp.db.prepare('UPDATE sessions SET custom_title = NULL, agent_name = NULL').run();
    for (const table of TABLES) temp.db.prepare(`DELETE FROM ${table}`).run();
    ingest(getFixture('session-records'));
    expect([names(), ...TABLES.map(all)]).toEqual(facts);
    expect(seq.get()).toBe(stamped);
  });

  it('stores the spawn of an agent two sessions carry once, under the session that owns it', () => {
    const options = { projectSlug: 'p', instance: 'local', hostId: 'h' };
    const owner = normalizeSession(parseSession(getFixture('session-records')), options);
    projectSession(temp.db, { ...owner, agentSpawns: [] }, () => AT);
    const other = 'other-session';
    projectSession(
      temp.db,
      {
        ...owner,
        sessionId: other,
        session: { ...owner.session, id: other },
        agents: [],
        edges: [],
        usage: [],
      },
      () => AT,
    );
    expect(all('agent_spawns')).toEqual([]);
  });

  it.each<FixtureName>(['session-records', 'nested-workflow'])(
    'changes no token, no cost and no parent of %s',
    (name) => {
      const parsed = parseSession(getFixture(name));
      const options = { projectSlug: 'p', instance: 'local', hostId: 'h' };
      const full = normalizeSession(parsed, options);
      const session = { ...full.session, customTitle: null, agentName: null };
      expect(full.agentSpawns.length).toBeGreaterThan(0);
      // A summary names its sessions: the names may differ, no figure may.
      const costs = (): unknown => {
        const summary = getCostSummary(temp.db, 10);
        const topSessions = summary.topSessions.map((row) => ({ ...row, customTitle: null }));
        return { ...summary, topSessions };
      };
      const read = (): unknown => [
        all('token_usage'),
        costs(),
        temp.db.prepare('SELECT id, parent_agent_id, type FROM agents ORDER BY id').all(),
        all('orchestration_edges').length,
        all('sessions').map((row) => ({ ...row, custom_title: null, agent_name: null })),
      ];
      projectSession(
        temp.db,
        {
          ...full,
          session,
          pullRequests: [],
          gitOperations: [],
          agentSpawns: [],
          workflowRuns: [],
          workflowRunAgents: [],
        },
        () => AT,
      );
      const without = read();
      expect(all('agent_spawns')).toEqual([]);
      projectSession(temp.db, full, () => AT);
      expect(all('agent_spawns').length).toBeGreaterThan(0);
      expect(read()).toEqual(without);
    },
  );
});
