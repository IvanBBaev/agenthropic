/**
 * The records about a session, end to end through `parseSession` on the
 * `session-records` fixture: every reader is wired, attributes to the agent
 * whose transcript holds the record, and hands on no command line, output or
 * message. The readers' own rules are tested beside them.
 */
import { describe, expect, it } from 'vitest';
import {
  getFixture,
  SESSION_RECORDS_AGENT_ID as CHILD,
  type FixtureFile,
} from '@agenthropic/test-fixtures';
import { parseSession } from '../src/index';

const fixture = getFixture('session-records');
const RESET = '2026-01-22T13:00:00.000Z';

describe('parseSession - session records', () => {
  const parsed = parseSession(fixture);

  it('reads the hook runs of both agents', () => {
    expect(
      parsed.hookRuns!.map((run) => [
        run.agentId,
        run.event,
        run.label,
        run.isAsync,
        run.outcome,
        run.timedOut,
        run.exitCode,
        run.durationMs,
      ]),
    ).toEqual([
      [null, 'PreToolUse', 'guard.mjs', false, 'success', null, 0, 41],
      [null, 'PostToolUse', null, true, 'success', null, 0, null],
      [CHILD, 'Stop', 'slow-check.sh', false, 'cancelled', true, null, 60_000],
    ]);
  });

  it('reads one refusal per refused request, both naming the same reset', () => {
    expect(parsed.limitRefusals!.map((r) => [r.agentId, r.window, r.resetsAt])).toEqual([
      [null, 'five_hour', RESET],
      [CHILD, 'five_hour', RESET],
    ]);
  });

  it('reads the percentages of a /usage answer', () => {
    expect(parsed.usageSnapshots!.map((s) => s.limits)).toEqual([
      [
        { group: 'session', kind: 'session', percent: 100, resetsAt: RESET, scopeModel: null },
        {
          group: 'weekly',
          kind: 'weekly_scoped',
          percent: 41.5,
          resetsAt: '2026-01-26T07:00:00.000Z',
          scopeModel: 'Synthetic Model',
        },
      ],
    ]);
  });

  it('reads the labels of every billed message, in the order of the ledger', () => {
    const none = { skill: null, plugin: null, mcpServer: null, mcpTool: null };
    expect(parsed.usageAttribution).toEqual([
      {
        messageId: 'msg_synth_records_0001',
        agentId: null,
        skill: 'gadget-kit:sort',
        plugin: 'gadget-kit',
        mcpServer: 'gadget-store',
        mcpTool: 'list_gadgets',
        agentType: null,
        requestSource: 'sdk',
        effort: 'high',
      },
      {
        messageId: 'msg_synth_records_0002',
        agentId: null,
        ...none,
        agentType: null,
        requestSource: null,
        effort: null,
      },
      {
        messageId: 'msg_synth_records_child_0001',
        agentId: CHILD,
        ...none,
        agentType: 'general-purpose',
        requestSource: 'agent:builtin',
        effort: 'low',
      },
    ]);
    expect(parsed.usageAttribution!.map((entry) => entry.messageId)).toEqual(
      parsed.usage.map((row) => row.messageId),
    );
  });

  it('reads the compactions of both agents', () => {
    expect(
      parsed.compactions!.map((c) => [c.agentId, c.trigger, c.tokensBefore, c.tokensAfter]),
    ).toEqual([
      [null, 'manual', 150_000, 18_000],
      [CHILD, 'auto', 167_000, 21_000],
    ]);
  });

  it('reads the names a person gave, the linked pull request and the git operations', () => {
    expect(parsed).toMatchObject({
      customTitle: 'Gadget sorting, second try',
      agentName: 'gadget-sorter',
      pullRequests: [
        { repository: 'example-org/gadgets', number: 7, linkedAt: '2026-01-22T09:00:10.000Z' },
      ],
    });
    expect(
      parsed.gitOperations!.map((op) => [op.agentId, op.kind, op.branch, op.pullRequestNumber]),
    ).toEqual([
      [null, 'commit', 'feat/gadgets', null],
      [null, 'pr', null, 7],
      [CHILD, 'push', 'agent/sort', null],
    ]);
  });

  it('joins the spawn call to the agent and keeps asked and ran apart', () => {
    expect(parsed.agentSpawns).toEqual([
      {
        agentId: CHILD,
        askedBackground: true,
        ranBackground: false,
        askedModel: 'haiku',
        askedEffort: 'high',
        askedIsolation: 'worktree',
        isFork: false,
        spawnDepth: 1,
        worktreePath: '/tmp/synthetic-worktrees/sort',
        worktreeBranch: 'agent/sort',
        worktreeRemoved: false,
      },
    ]);
  });

  it('reads the prompts and what each billed message was spent on', () => {
    const [PROMPT, PEER_PROMPT] = [1, 2].map((n) => `d2d2d2d8-0000-4000-8000-00000000000${n}`);
    expect(parsed.prompts).toEqual([
      { promptId: PROMPT, submittedAt: '2026-01-22T09:00:01.000Z', origin: 'human' },
      { promptId: PEER_PROMPT, submittedAt: '2026-01-22T09:00:14.000Z', origin: 'peer' },
    ]);
    expect(parsed.messageFacts).toEqual([
      { messageId: 'msg_synth_records_0001', promptId: PROMPT, thinkingMs: 2_400 },
      { messageId: 'msg_synth_records_0002', promptId: PROMPT, thinkingMs: null },
      { messageId: 'msg_synth_records_child_0001', promptId: PROMPT, thinkingMs: null },
    ]);
  });

  it('reads both ends of the messages and makes no agent and no edge of them', () => {
    expect(
      parsed.agentMessages!.map((m) => [m.direction, m.kind, m.agentId, m.peerKind, m.peerName]),
    ).toEqual([
      ['sent', 'message', null, 'name', 'gadget-buyer'],
      ['sent', 'handback', CHILD, 'parent', null],
      ['received', 'handback', null, null, 'general-purpose'],
      ['received', 'message', null, 'session', 'gadget-buyer'],
    ]);
    expect(parsed.agentMessages![2]!.matchKey).toBe(parsed.agentMessages![1]!.matchKey);
    expect(parsed.agents).toHaveLength(2);
    expect(parsed.edges).toHaveLength(1);
  });

  it('reads the resume, the servers that were not ready and the refused call', () => {
    expect(parsed.lineage).toEqual([
      { sourceSessionId: parsed.sessionId, relation: 'resume', sourceStartedAt: null },
    ]);
    expect(parsed.mcpProblems!.map((p) => [p.state, p.server, p.errorCode, p.willRetry])).toEqual([
      ['pending', 'gadget-index', null, null],
      ['failed', 'gadget-store', 'ECONNREFUSED', true],
    ]);
    expect(parsed.toolDenials).toMatchObject([
      { agentId: null, kind: 'permission-rule', decidedBy: 'hook' },
    ]);
  });

  it('knows no durations without a cost record, and reads them from one', () => {
    expect(parsed.durations).toBeNull();
    const [main, ...rest] = fixture.files;
    const line = JSON.stringify({ type: 'cost-state', totalDuration: 90_000 });
    expect(
      parseSession({ files: [{ ...main!, lines: [...main!.lines, line] }, ...rest] }).durations,
    ).toEqual({ wallMs: 90_000, apiMs: null, apiWithoutRetriesMs: null, toolMs: null });
  });

  it('hands on no command line, output or message', () => {
    expect(JSON.stringify(parsed)).not.toContain('private');
  });

  it('counts the records it could not key, per kind', () => {
    const withoutUuid = (file: FixtureFile): FixtureFile => ({
      ...file,
      lines: file.lines.map((line) => {
        const record = JSON.parse(line) as Record<string, unknown>;
        delete record['uuid'];
        return JSON.stringify(record);
      }),
    });
    const torn = parseSession({ files: fixture.files.map(withoutUuid) });
    expect(torn).toMatchObject({
      hookRuns: [],
      hookRunRecordsUnreadable: 3,
      limitRefusals: [],
      usageSnapshots: [],
      usageLimitRecordsUnreadable: 3,
      compactions: [],
      compactionRecordsUnreadable: 2,
      gitOperations: [],
      identityRecordsUnreadable: 3,
      mcpProblems: [],
      toolDenials: [],
      sideRecordsUnreadable: 4,
    });
    expect(parsed).toMatchObject({
      hookRunRecordsUnreadable: 0,
      usageLimitRecordsUnreadable: 0,
      compactionRecordsUnreadable: 0,
      identityRecordsUnreadable: 0,
      spawnCallsUnreadable: 0,
      workflowRecordsUnreadable: 0,
      sideRecordsUnreadable: 0,
    });
  });
});

describe('parseSession - spawn evidence with a part missing', () => {
  const without = (drop: (path: string) => boolean) =>
    parseSession({ files: fixture.files.filter((file) => !drop(file.relativePath)) });

  it('keeps what the sidecar says when the call was not read', () => {
    const [spawn] = without((path) => !path.includes('/')).agentSpawns!;
    expect(spawn).toMatchObject({ askedBackground: null, askedModel: null, ranBackground: false });
  });

  it('leaves out an agent with neither a call nor a sidecar', () => {
    expect(without((path) => path.endsWith('.meta.json')).agentSpawns).toEqual([]);
  });

  it('keeps what the call says when a recovered agent has no sidecar', () => {
    const { agentSpawns } = parseSession(getFixture('flat-tool-use'));
    expect(agentSpawns!.every((spawn) => spawn.isFork === false)).toBe(true);
  });
});

describe('parseSession - workflow runs', () => {
  const nested = getFixture('nested-workflow');
  const RUN = 'wf_9f8e7d6c5b4a';

  it('places each agent in its run with phase, label and result', () => {
    const parsed = parseSession(nested);
    expect(parsed.workflowRuns).toEqual([
      {
        runId: RUN,
        journalRead: true,
        agents: [
          {
            agentId: 'deadbe01',
            position: 0,
            phase: 'Review',
            label: 'review:gadgets',
            resultRecorded: true,
          },
          { agentId: 'deadbe02', position: 1, phase: null, label: null, resultRecorded: false },
        ],
      },
    ]);
    expect(JSON.stringify(parsed)).not.toContain('private answer');
  });

  it('places the agents of a run without a journal by their directory', () => {
    const files = nested.files.filter((file) => !file.relativePath.endsWith('journal.jsonl'));
    const unnamed = { position: null, phase: null, label: null, resultRecorded: null };
    expect(parseSession({ files }).workflowRuns).toEqual([
      {
        runId: RUN,
        journalRead: false,
        agents: [
          { agentId: 'deadbe01', ...unnamed },
          { agentId: 'deadbe02', ...unnamed },
        ],
      },
    ]);
  });

  it('names no run for a journal outside a run directory', () => {
    const files = nested.files.map((file) =>
      file.relativePath.endsWith('journal.jsonl')
        ? { ...file, relativePath: 'subagents/journal.jsonl' }
        : file,
    );
    expect(parseSession({ files }).workflowRuns).toMatchObject([{ journalRead: false }]);
  });
});
