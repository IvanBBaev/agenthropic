/**
 * Tests for the pure read-side reconstruction parser (WP-IN8 core).
 *
 * Coverage strategy:
 * - Every shipped fixture is parsed and its agents / edges / deduped usage
 *   asserted field-by-field against the four structural join paths.
 * - A hand-built depth-2 substrate proves the self-referential parent: a
 *   grandchild's parent is the depth-1 agent, NOT the main root (gate #4).
 * - Negative substrates prove each loud `SubstrateError` (and the propagated
 *   `UsageConflictError`), while unknown record types and non-JSON-object
 *   lines are tolerated and non-JSON lines are skipped and counted (DAT-7).
 */
import { describe, expect, it } from 'vitest';
import {
  LEGACY_EXPLORE_EDGE_SOURCE,
  parseSession,
  PROMPT_ID_EDGE_SOURCE,
  UsageConflictError,
  type ParsedEdge,
  type ParsedSession,
  type SessionSubstrate,
} from '../src/index';
import {
  DUPLICATED_MESSAGE_ID,
  EVICTED_TOOL_USE_ID,
  INTERRUPT_TOOL_USE_ID,
  LEGACY_CHILD_HEX,
  LEGACY_DECOY_HEX,
  QUEUED_TOOL_USE_ID,
  TERMINATED_EARLY_AGENT_ID,
  TERMINATED_TOOL_USE_ID,
  USER_INTERRUPT_AGENT_ID,
  getFixture,
  listFixtures,
} from '@agenthropic/test-fixtures';

// --- helpers ----------------------------------------------------------------

/** JSON-encode a record as one JSONL line (mirrors the fixtures' `jsonLine`). */
function jline(record: Record<string, unknown>): string {
  return JSON.stringify(record);
}

/** Build a `SessionSubstrate` from an array of { path, lines } file specs. */
function substrate(files: Array<{ path: string; lines: string[] }>): SessionSubstrate {
  return { files: files.map((f) => ({ relativePath: f.path, lines: f.lines })) };
}

function agentById(result: ParsedSession, id: string) {
  return result.agents.find((a) => a.id === id);
}

function edgeForChild(result: ParsedSession, childId: string): ParsedEdge | undefined {
  return result.edges.find((e) => e.childAgentId === childId);
}

function usageFor(result: ParsedSession, messageId: string) {
  return result.usage.find((u) => u.messageId === messageId);
}

// --- fixture: flat-tool-use (join path 1) -----------------------------------

describe('parseSession — flat-tool-use fixture (tool_use join)', () => {
  const SESSION = '11111111-2222-4333-8444-555555555555';
  const HEX = '3fa9c2d1';
  const TOOL_USE_ID = 'toolu_01SynthFlatSpawn0001';
  const result = parseSession(getFixture('flat-tool-use'));

  it('derives the session id from the records', () => {
    expect(result.sessionId).toBe(SESSION);
  });

  it('emits the main agent node from the top-level transcript', () => {
    const main = agentById(result, SESSION);
    expect(main).toEqual({
      id: SESSION,
      type: 'main',
      subagentType: null,
      parentAgentId: null,
      startedAt: '2026-01-15T10:00:00.000Z',
      endedAt: '2026-01-15T10:00:05.000Z',
    });
  });

  it('resolves the subagent parent via tool_use with its subagent_type', () => {
    const child = agentById(result, HEX);
    expect(child).toEqual({
      id: HEX,
      type: 'subagent',
      subagentType: 'general-purpose',
      parentAgentId: SESSION,
      startedAt: '2026-01-15T10:00:06.000Z',
      endedAt: '2026-01-15T10:00:09.000Z',
      description: 'Synthetic subagent task: count the widgets.',
    });
  });

  it('emits exactly one edge, anchored by tool_use id position not prose substring (gate #5)', () => {
    expect(result.edges).toHaveLength(1);
    expect(result.edges[0]).toEqual({
      sessionId: SESSION,
      parentAgentId: SESSION,
      childAgentId: HEX,
      source: 'tool_use',
      toolUseId: TOOL_USE_ID,
    });
  });

  it('dedupes usage and attributes each row to its transcript owner', () => {
    expect(result.usage).toHaveLength(2);
    expect(usageFor(result, 'msg_synth_flat_parent_0001')).toEqual({
      messageId: 'msg_synth_flat_parent_0001',
      model: 'synthetic-model-a',
      timestamp: '2026-01-15T10:00:05.000Z',
      usage: { input: 42, output: 87, cacheRead: 1200, cacheWrite5m: 0, cacheWrite1h: 0 },
      agentId: null,
    });
    expect(usageFor(result, 'msg_synth_flat_child_0001')).toEqual({
      messageId: 'msg_synth_flat_child_0001',
      model: 'synthetic-model-a',
      timestamp: '2026-01-15T10:00:09.000Z',
      usage: { input: 15, output: 22, cacheRead: 0, cacheWrite5m: 300, cacheWrite1h: 0 },
      agentId: HEX,
    });
  });
});

// --- fixture: nested-workflow (join path 2) ---------------------------------

describe('parseSession — nested-workflow fixture (directory join)', () => {
  const SESSION = '22222222-3333-4444-8555-666666666666';
  const result = parseSession(getFixture('nested-workflow'));

  it('anchors both siblings to the workflow dispatcher (the main agent)', () => {
    for (const hex of ['deadbe01', 'deadbe02']) {
      const child = agentById(result, hex);
      expect(child?.parentAgentId).toBe(SESSION);
      expect(child?.subagentType).toBe('general-purpose');
      const edge = edgeForChild(result, hex);
      expect(edge).toEqual({
        sessionId: SESSION,
        parentAgentId: SESSION,
        childAgentId: hex,
        source: 'directory',
        toolUseId: null,
      });
    }
  });

  it('records per-sibling timespans from the nested transcripts', () => {
    expect(agentById(result, 'deadbe01')?.startedAt).toBe('2026-01-16T09:00:05.001Z');
    expect(agentById(result, 'deadbe02')?.startedAt).toBe('2026-01-16T09:00:05.003Z');
  });

  it('dedupes usage across main + two nested agents (ignoring the journal)', () => {
    expect(result.usage).toHaveLength(3);
    expect(usageFor(result, 'msg_synth_wf_parent_0001')?.agentId).toBeNull();
    expect(usageFor(result, 'msg_synth_wf_child_a_0001')?.agentId).toBe('deadbe01');
    expect(usageFor(result, 'msg_synth_wf_child_b_0001')).toEqual({
      messageId: 'msg_synth_wf_child_b_0001',
      model: 'synthetic-model-b',
      timestamp: '2026-01-16T09:00:08.000Z',
      usage: { input: 11, output: 40, cacheRead: 900, cacheWrite5m: 150, cacheWrite1h: 0 },
      agentId: 'deadbe02',
    });
  });
});

// --- fixture: task-notification-recovery (join path N1) ---------------------

describe('parseSession — task-notification-recovery fixture', () => {
  const SESSION = '33333333-4444-4555-8666-777777777777';
  const HEX = 'c0ffee42';
  const result = parseSession(getFixture('task-notification-recovery'));

  it('recovers the evicted parent edge via the child <task-notification>', () => {
    expect(agentById(result, HEX)?.parentAgentId).toBe(SESSION);
    expect(edgeForChild(result, HEX)).toEqual({
      sessionId: SESSION,
      parentAgentId: SESSION,
      childAgentId: HEX,
      source: 'task_notification',
      toolUseId: EVICTED_TOOL_USE_ID,
    });
  });

  it('tolerates the compact_boundary system record and emits a main node', () => {
    expect(agentById(result, SESSION)).toMatchObject({
      type: 'main',
      startedAt: '2026-01-17T14:00:00.000Z',
      endedAt: '2026-01-17T14:00:01.000Z',
    });
  });

  it('attributes the surviving usage to the recovered subagent', () => {
    expect(result.usage).toHaveLength(1);
    expect(usageFor(result, 'msg_synth_recover_child_0001')).toMatchObject({
      agentId: HEX,
      usage: { input: 19, output: 64, cacheRead: 3100, cacheWrite5m: 0, cacheWrite1h: 0 },
    });
  });
});

// --- fixture: queue-operation (join path N2) --------------------------------

describe('parseSession — queue-operation fixture', () => {
  const SESSION = '44444444-5555-4666-8777-888888888888';
  const HEX = 'ba5eba11';
  const result = parseSession(getFixture('queue-operation'));

  it('joins the backgrounded subagent via the queue-operation record', () => {
    expect(agentById(result, HEX)?.parentAgentId).toBe(SESSION);
    expect(edgeForChild(result, HEX)).toEqual({
      sessionId: SESSION,
      parentAgentId: SESSION,
      childAgentId: HEX,
      source: 'queue_operation',
      toolUseId: QUEUED_TOOL_USE_ID,
    });
  });

  it('extracts one usage row for the background agent', () => {
    expect(result.usage).toHaveLength(1);
    expect(usageFor(result, 'msg_synth_queue_child_0001')).toMatchObject({
      agentId: HEX,
      usage: { input: 27, output: 73, cacheRead: 0, cacheWrite5m: 500, cacheWrite1h: 0 },
    });
  });
});

// --- fixture: usage-dedup (gate N3) -----------------------------------------

describe('parseSession — usage-dedup fixture (lone subagent, no main)', () => {
  const HEX = 'facade07';
  const result = parseSession(getFixture('usage-dedup'));

  it('emits no main node and no edge for a lone orphan transcript', () => {
    expect(result.sessionId).toBe('55555555-6666-4777-8888-999999999999');
    expect(result.agents).toHaveLength(1);
    expect(agentById(result, HEX)).toEqual({
      id: HEX,
      type: 'subagent',
      subagentType: null,
      parentAgentId: null,
      startedAt: '2026-01-19T11:00:01.000Z',
      endedAt: '2026-01-19T11:00:12.000Z',
    });
    expect(result.edges).toHaveLength(0);
  });

  it('collapses 6 usage lines to 4 messages, keeping the first-seen timestamp and breakdown buckets', () => {
    expect(result.usage).toHaveLength(4);
    expect(usageFor(result, DUPLICATED_MESSAGE_ID)).toEqual({
      messageId: DUPLICATED_MESSAGE_ID,
      model: 'synthetic-model-a',
      timestamp: '2026-01-19T11:00:01.000Z',
      usage: { input: 8, output: 310, cacheRead: 52000, cacheWrite5m: 0, cacheWrite1h: 0 },
      agentId: HEX,
    });
    expect(usageFor(result, 'msg_synth_uniq_0003')?.usage).toEqual({
      input: 640,
      output: 210,
      cacheRead: 0,
      cacheWrite5m: 15000,
      cacheWrite1h: 0,
    });
  });
});

// --- fixture: legacy-bare-explore (gate #7 legacy fallback) ------------------

describe('parseSession — legacy-bare-explore fixture (legacy_explore join)', () => {
  const SESSION = '99999999-aaaa-4bbb-8ccc-dddddddddddd';
  const result = parseSession(getFixture('legacy-bare-explore'));

  it('anchors the flat legacy child to the main agent instead of orphaning it', () => {
    expect(agentById(result, LEGACY_CHILD_HEX)).toEqual({
      id: LEGACY_CHILD_HEX,
      type: 'subagent',
      subagentType: 'Explore',
      parentAgentId: SESSION,
      startedAt: '2026-01-18T10:00:07.000Z',
      endedAt: '2026-01-18T10:00:10.000Z',
    });
  });

  it('emits exactly one edge with the DISTINCT legacy_explore provenance and no tool-use id', () => {
    expect(result.edges).toHaveLength(1);
    expect(result.edges[0]).toEqual({
      sessionId: SESSION,
      parentAgentId: SESSION,
      childAgentId: LEGACY_CHILD_HEX,
      source: LEGACY_EXPLORE_EDGE_SOURCE,
      toolUseId: null,
    });
    // The literal itself is asserted so a rename of the exported constant can
    // never silently change the provenance value persisted downstream.
    expect(result.edges[0]?.source).toBe('legacy_explore');
  });

  it('never indexes the nested data.agentId decoy as an agent or an edge endpoint', () => {
    expect(agentById(result, LEGACY_DECOY_HEX)).toBeUndefined();
    const touchesDecoy = result.edges.some(
      (edge) => edge.childAgentId === LEGACY_DECOY_HEX || edge.parentAgentId === LEGACY_DECOY_HEX,
    );
    expect(touchesDecoy).toBe(false);
  });

  it('ignores the child transcript self-agentId progress line (no self-spawn)', () => {
    // If the own-agentId guard failed, the child transcript's progress record
    // would overwrite the join index and the parent would become the child hex.
    expect(edgeForChild(result, LEGACY_CHILD_HEX)?.parentAgentId).toBe(SESSION);
  });

  it('dedupes usage and attributes each row to its transcript owner', () => {
    expect(result.usage).toHaveLength(2);
    expect(usageFor(result, 'msg_synth_legacy_parent_0001')).toEqual({
      messageId: 'msg_synth_legacy_parent_0001',
      model: 'synthetic-model-a',
      timestamp: '2026-01-18T10:00:04.000Z',
      usage: { input: 40, output: 55, cacheRead: 900, cacheWrite5m: 0, cacheWrite1h: 0 },
      agentId: null,
    });
    expect(usageFor(result, 'msg_synth_legacy_child_0001')).toEqual({
      messageId: 'msg_synth_legacy_child_0001',
      model: 'synthetic-model-a',
      timestamp: '2026-01-18T10:00:10.000Z',
      usage: { input: 12, output: 30, cacheRead: 0, cacheWrite5m: 250, cacheWrite1h: 0 },
      agentId: LEGACY_CHILD_HEX,
    });
  });
});

// --- every fixture parses without throwing ----------------------------------

describe('parseSession — all fixtures', () => {
  it('parses every shipped fixture into a consistent shape', () => {
    for (const name of listFixtures()) {
      const result = parseSession(getFixture(name));
      expect(result.sessionId).toBeTruthy();
      expect(result.agents.length).toBeGreaterThan(0);
      // Every edge's endpoints must be real agent ids in the session.
      const ids = new Set(result.agents.map((a) => a.id));
      for (const edge of result.edges) {
        expect(ids.has(edge.parentAgentId)).toBe(true);
        expect(ids.has(edge.childAgentId)).toBe(true);
      }
    }
  });

  it('does not mutate the input substrate', () => {
    const fixture = getFixture('flat-tool-use');
    const before = JSON.stringify(fixture);
    parseSession(fixture);
    expect(JSON.stringify(fixture)).toBe(before);
  });
});

// --- self-referential depth-2 tree ------------------------------------------

describe('parseSession — depth-2 self-referential parent', () => {
  const SESSION = 'aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee';
  const DEPTH1 = 'aaaa1111';
  const DEPTH2 = 'bbbb2222';

  const input = substrate([
    {
      path: `${SESSION}.jsonl`,
      lines: [
        jline({
          sessionId: SESSION,
          type: 'user',
          timestamp: '2026-04-01T00:00:00.000Z',
          message: { role: 'user', content: 'dispatch depth-1' },
        }),
        jline({
          sessionId: SESSION,
          type: 'assistant',
          timestamp: '2026-04-01T00:00:01.000Z',
          message: {
            id: 'm_main',
            model: 'm',
            content: [
              {
                type: 'tool_use',
                id: 'toolu_depth1',
                name: 'Agent',
                input: { subagent_type: 'depth1-agent', prompt: 'p' },
              },
            ],
            usage: { input_tokens: 1 },
          },
        }),
      ],
    },
    {
      // The depth-1 agent transcript CONTAINS the depth-2 spawn block.
      path: `subagents/agent-${DEPTH1}.jsonl`,
      lines: [
        jline({
          sessionId: SESSION,
          agentId: DEPTH1,
          type: 'user',
          timestamp: '2026-04-01T00:00:02.000Z',
          message: { role: 'user', content: 'child task' },
        }),
        jline({
          sessionId: SESSION,
          agentId: DEPTH1,
          type: 'assistant',
          timestamp: '2026-04-01T00:00:03.000Z',
          message: {
            id: 'm_d1',
            model: 'm',
            content: [
              {
                type: 'tool_use',
                id: 'toolu_depth2',
                name: 'Agent',
                input: { subagent_type: 'grandchild-agent', prompt: 'p2' },
              },
            ],
            usage: { input_tokens: 2 },
          },
        }),
      ],
    },
    {
      path: `subagents/agent-${DEPTH2}.jsonl`,
      lines: [
        jline({
          sessionId: SESSION,
          agentId: DEPTH2,
          type: 'user',
          timestamp: '2026-04-01T00:00:04.000Z',
          message: { role: 'user', content: 'grandchild task' },
        }),
        jline({
          sessionId: SESSION,
          agentId: DEPTH2,
          type: 'assistant',
          timestamp: '2026-04-01T00:00:05.000Z',
          message: {
            id: 'm_d2',
            model: 'm',
            content: [{ type: 'text', text: 'done' }],
            usage: { input_tokens: 3 },
          },
        }),
      ],
    },
    // Real sidecars anchor each child hex to its parent spawn block by toolUseId.
    {
      path: `subagents/agent-${DEPTH1}.meta.json`,
      lines: [
        JSON.stringify({ toolUseId: 'toolu_depth1', agentType: 'depth1-agent', spawnDepth: 1 }),
      ],
    },
    {
      path: `subagents/agent-${DEPTH2}.meta.json`,
      lines: [
        JSON.stringify({ toolUseId: 'toolu_depth2', agentType: 'grandchild-agent', spawnDepth: 2 }),
      ],
    },
  ]);

  const result = parseSession(input);

  it("attributes the grandchild's parent to the depth-1 agent, not the main root", () => {
    const grandchild = agentById(result, DEPTH2);
    expect(grandchild?.parentAgentId).toBe(DEPTH1);
    expect(grandchild?.parentAgentId).not.toBe(SESSION);
    expect(grandchild?.subagentType).toBe('grandchild-agent');

    const edge = edgeForChild(result, DEPTH2);
    expect(edge).toEqual({
      sessionId: SESSION,
      parentAgentId: DEPTH1,
      childAgentId: DEPTH2,
      source: 'tool_use',
      toolUseId: 'toolu_depth2',
    });
  });

  it('still anchors the depth-1 agent to the main root', () => {
    expect(agentById(result, DEPTH1)?.parentAgentId).toBe(SESSION);
    expect(edgeForChild(result, DEPTH1)?.parentAgentId).toBe(SESSION);
    expect(result.edges).toHaveLength(2);
  });

  it('attributes usage down the whole chain', () => {
    expect(usageFor(result, 'm_main')?.agentId).toBeNull();
    expect(usageFor(result, 'm_d1')?.agentId).toBe(DEPTH1);
    expect(usageFor(result, 'm_d2')?.agentId).toBe(DEPTH2);
  });
});

// --- fixture: depth-2-sync (self-referential parent via sidecar anchors) -----

describe('parseSession — depth-2-sync fixture (self-referential parent, sidecar anchors)', () => {
  const SESSION = '66666666-7777-4888-8999-aaaaaaaaaaaa';
  const DEPTH1 = 'd1d1a001';
  const DEPTH2 = 'd2d2b002';
  const TOOL_USE_D1 = 'toolu_01SynthDepth1Spawn';
  const TOOL_USE_D2 = 'toolu_01SynthDepth2Spawn';
  const result = parseSession(getFixture('depth-2-sync'));

  it('emits three agents (main + depth-1 + depth-2) and two spawn edges', () => {
    expect(new Set(result.agents.map((a) => a.id))).toEqual(new Set([SESSION, DEPTH1, DEPTH2]));
    expect(result.edges).toHaveLength(2);
  });

  it('anchors the depth-1 agent to the main session via its sidecar toolUseId', () => {
    const depth1 = agentById(result, DEPTH1);
    expect(depth1?.parentAgentId).toBe(SESSION);
    expect(depth1?.subagentType).toBe('depth1-agent');
    expect(edgeForChild(result, DEPTH1)).toEqual({
      sessionId: SESSION,
      parentAgentId: SESSION,
      childAgentId: DEPTH1,
      source: 'tool_use',
      toolUseId: TOOL_USE_D1,
    });
  });

  it("attributes the grandchild's parent to the depth-1 agent, not the main root", () => {
    const depth2 = agentById(result, DEPTH2);
    expect(depth2?.parentAgentId).toBe(DEPTH1);
    expect(depth2?.parentAgentId).not.toBe(SESSION);
    expect(depth2?.subagentType).toBe('grandchild-agent');
    expect(edgeForChild(result, DEPTH2)).toEqual({
      sessionId: SESSION,
      parentAgentId: DEPTH1,
      childAgentId: DEPTH2,
      source: 'tool_use',
      toolUseId: TOOL_USE_D2,
    });
  });

  it('attributes usage down the whole chain', () => {
    expect(usageFor(result, 'msg_synth_d2sync_main_0001')?.agentId).toBeNull();
    expect(usageFor(result, 'msg_synth_d2sync_d1_0001')?.agentId).toBe(DEPTH1);
    expect(usageFor(result, 'msg_synth_d2sync_d2_0001')?.agentId).toBe(DEPTH2);
  });
});

// --- directory join with an unknown workflow (dispatcher-miss fallback) ------

describe('parseSession — nested agent under an unknown workflow', () => {
  const SESSION = 'ffffffff-0000-4000-8000-000000000abc';
  const HEX = 'cccc3333';

  const result = parseSession(
    substrate([
      {
        path: `${SESSION}.jsonl`,
        lines: [
          jline({
            sessionId: SESSION,
            type: 'user',
            timestamp: '2026-05-01T00:00:00.000Z',
            message: { role: 'user', content: 'go' },
          }),
        ],
      },
      {
        path: `workflows/wf_orphanwave/agent-${HEX}.jsonl`,
        lines: [
          jline({
            sessionId: SESSION,
            agentId: HEX,
            type: 'user',
            timestamp: '2026-05-01T00:00:01.000Z',
            message: { role: 'user', content: 'nested' },
          }),
          jline({
            sessionId: SESSION,
            agentId: HEX,
            type: 'assistant',
            timestamp: '2026-05-01T00:00:02.000Z',
            message: {
              id: 'm_c',
              model: 'm',
              content: [{ type: 'text', text: 'x' }],
              usage: { input_tokens: 1 },
            },
          }),
        ],
      },
    ]),
  );

  it('falls back to the main agent when the wf_<id> dispatcher is unknown', () => {
    expect(agentById(result, HEX)?.parentAgentId).toBe(SESSION);
    expect(edgeForChild(result, HEX)).toEqual({
      sessionId: SESSION,
      parentAgentId: SESSION,
      childAgentId: HEX,
      source: 'directory',
      toolUseId: null,
    });
  });
});

// --- usage bucket + row edge cases ------------------------------------------

describe('parseSession — usage bucket and row edge cases', () => {
  const SESSION = 'dddddddd-0000-4000-8000-000000000abc';

  const result = parseSession(
    substrate([
      {
        path: `${SESSION}.jsonl`,
        lines: [
          jline({
            sessionId: SESSION,
            type: 'user',
            timestamp: '2026-02-01T00:00:00.000Z',
            message: { role: 'user', content: 'go' },
          }),
          // Only input present, no cache_creation object -> all other buckets 0.
          jline({
            sessionId: SESSION,
            type: 'assistant',
            timestamp: '2026-02-01T00:00:01.000Z',
            message: { id: 'm_sparse_1', model: 'm', usage: { input_tokens: 5 } },
          }),
          // Empty cache_creation breakdown -> ephemeral buckets default to 0.
          jline({
            sessionId: SESSION,
            type: 'assistant',
            timestamp: '2026-02-01T00:00:02.000Z',
            message: { id: 'm_sparse_2', model: 'm', usage: { cache_creation: {} } },
          }),
          // No model and no timestamp -> both default to the empty string.
          jline({
            sessionId: SESSION,
            type: 'assistant',
            message: { id: 'm_sparse_3', usage: { input_tokens: 1 } },
          }),
          // No message id -> the usage row is skipped.
          jline({
            sessionId: SESSION,
            type: 'assistant',
            timestamp: '2026-02-01T00:00:04.000Z',
            message: { model: 'm', usage: { input_tokens: 9 } },
          }),
          // Assistant record with no usage block -> skipped.
          jline({
            sessionId: SESSION,
            type: 'assistant',
            timestamp: '2026-02-01T00:00:05.000Z',
            message: { id: 'm_sparse_5', model: 'm', content: [{ type: 'text', text: 'x' }] },
          }),
        ],
      },
    ]),
  );

  it('defaults missing buckets, model and timestamp; skips rows without usage or id', () => {
    expect(result.usage).toHaveLength(3);
    expect(usageFor(result, 'm_sparse_1')?.usage).toEqual({
      input: 5,
      output: 0,
      cacheRead: 0,
      cacheWrite5m: 0,
      cacheWrite1h: 0,
    });
    expect(usageFor(result, 'm_sparse_2')?.usage).toEqual({
      input: 0,
      output: 0,
      cacheRead: 0,
      cacheWrite5m: 0,
      cacheWrite1h: 0,
    });
    const sparse3 = usageFor(result, 'm_sparse_3');
    expect(sparse3?.model).toBe('');
    expect(sparse3?.timestamp).toBe('');
    expect(usageFor(result, 'm_sparse_5')).toBeUndefined();
  });

  it('spans the main transcript from its first to its last timestamped record', () => {
    expect(agentById(result, SESSION)).toMatchObject({
      startedAt: '2026-02-01T00:00:00.000Z',
      endedAt: '2026-02-01T00:00:05.000Z',
    });
  });
});

// --- tool_use index tolerance -----------------------------------------------

describe('parseSession — tool_use index tolerance', () => {
  const SESSION = 'eeeeeeee-0000-4000-8000-000000000abc';

  it('ignores non-object blocks, non-spawn tools, and id-less / input-less spawn blocks', () => {
    const result = parseSession(
      substrate([
        {
          path: `${SESSION}.jsonl`,
          lines: [
            jline({
              sessionId: SESSION,
              type: 'user',
              timestamp: '2026-06-01T00:00:00.000Z',
              message: { role: 'user', content: 'go' },
            }),
            jline({
              sessionId: SESSION,
              type: 'assistant',
              timestamp: '2026-06-01T00:00:01.000Z',
              message: {
                id: 'm_idx',
                model: 'm',
                usage: { input_tokens: 1 },
                content: [
                  42, // non-object content block
                  { type: 'text', text: 'hi' }, // non-tool block
                  { type: 'tool_use', name: 'Agent', input: { subagent_type: 'x' } }, // no id
                  {
                    type: 'tool_use',
                    id: 'toolu_wf_noid',
                    name: 'Workflow',
                    input: { prompt: 'p' },
                  }, // no workflow_id
                  { type: 'tool_use', id: 'toolu_noinput', name: 'Agent' }, // no input
                  { type: 'tool_use', id: 'toolu_read', name: 'Read', input: {} }, // non-spawn tool
                ],
              },
            }),
          ],
        },
      ]),
    );
    // No subagent transcripts exist, so none of these blocks forge an edge.
    expect(result.agents).toHaveLength(1);
    expect(result.edges).toHaveLength(0);
    expect(result.usage).toHaveLength(1);
  });
});

// --- orphan with plain-string content (no task-notification) ----------------

describe('parseSession — orphan subagent with plain-string content', () => {
  const HEX = '0badf00d';

  it('leaves the subagent parentless when no join path matches', () => {
    const result = parseSession(
      substrate([
        {
          path: `subagents/agent-${HEX}.jsonl`,
          lines: [
            jline({
              sessionId: 'orphan-session-uuid',
              agentId: HEX,
              type: 'user',
              timestamp: '2026-07-01T00:00:00.000Z',
              message: { role: 'user', content: 'plain string with no notification tag' },
            }),
            jline({
              sessionId: 'orphan-session-uuid',
              agentId: HEX,
              type: 'assistant',
              timestamp: '2026-07-01T00:00:01.000Z',
              message: {
                id: 'm_orphan',
                model: 'm',
                content: [{ type: 'text', text: 'x' }],
                usage: { input_tokens: 1 },
              },
            }),
          ],
        },
      ]),
    );
    expect(agentById(result, HEX)?.parentAgentId).toBeNull();
    expect(result.edges).toHaveLength(0);
    expect(usageFor(result, 'm_orphan')?.agentId).toBe(HEX);
  });
});

// --- legacy <task-notification> recovery is structural, never substring ------
// parser-spec gate #5: the child-side fallback only reads a `<tool-use-id>` that
// sits INSIDE a closed `<task-notification>` element which OPENS the content.
// Prose that merely mentions the tags must never fabricate a parent edge.

describe('parseSession — legacy task-notification recovery requires structural position', () => {
  const HEX = '0dd5ca1e';

  function parseChildWithContent(content: string): ParsedSession {
    return parseSession(
      substrate([
        {
          path: `subagents/agent-${HEX}.jsonl`,
          lines: [
            jline({
              sessionId: 'structural-session-uuid',
              agentId: HEX,
              type: 'user',
              timestamp: '2026-07-02T00:00:00.000Z',
              message: { role: 'user', content },
            }),
            jline({
              sessionId: 'structural-session-uuid',
              agentId: HEX,
              type: 'assistant',
              timestamp: '2026-07-02T00:00:01.000Z',
              message: {
                id: 'm_structural',
                model: 'm',
                content: [{ type: 'text', text: 'x' }],
                usage: { input_tokens: 1 },
              },
            }),
          ],
        },
      ]),
    );
  }

  it('does not fabricate an edge from prose that mentions the tags', () => {
    const result = parseChildWithContent(
      'Explain this log line: "<task-notification>" and also the tag ' +
        '<tool-use-id>toolu_made_up</tool-use-id> from the docs.',
    );
    expect(agentById(result, HEX)?.parentAgentId).toBeNull();
    expect(result.edges).toHaveLength(0);
  });

  it('recovers the edge from a well-formed leading element (leading whitespace allowed)', () => {
    const result = parseChildWithContent(
      '  \n<task-notification><task-id>t1</task-id>' +
        '<tool-use-id>toolu_real</tool-use-id></task-notification>Task body.',
    );
    expect(agentById(result, HEX)?.parentAgentId).toBe('structural-session-uuid');
    expect(edgeForChild(result, HEX)).toEqual({
      sessionId: 'structural-session-uuid',
      parentAgentId: 'structural-session-uuid',
      childAgentId: HEX,
      source: 'task_notification',
      toolUseId: 'toolu_real',
    });
  });

  it('ignores a <tool-use-id> that sits outside the element', () => {
    const result = parseChildWithContent(
      '<task-notification><task-id>t1</task-id></task-notification>' +
        'See <tool-use-id>toolu_outside</tool-use-id> for details.',
    );
    expect(agentById(result, HEX)?.parentAgentId).toBeNull();
    expect(result.edges).toHaveLength(0);
  });

  it('ignores an unclosed element', () => {
    const result = parseChildWithContent(
      '<task-notification><tool-use-id>toolu_unclosed</tool-use-id> and nothing closes it',
    );
    expect(agentById(result, HEX)?.parentAgentId).toBeNull();
    expect(result.edges).toHaveLength(0);
  });
});

// --- tolerance: unknown record types, blank + non-object lines, sidecars -----

describe('parseSession — tolerates unknown records and non-transcript files', () => {
  const SESSION = 'abcdef00-0000-4000-8000-000000000abc';

  it('ignores unknown record types, blank/non-object lines and "other" files', () => {
    const result = parseSession(
      substrate([
        {
          path: `${SESSION}.jsonl`,
          lines: [
            jline({
              sessionId: SESSION,
              type: 'user',
              timestamp: '2026-03-01T00:00:00.000Z',
              message: { role: 'user', content: 'hi' },
            }),
            '', // blank line, skipped
            '42', // valid JSON but not an object, ignored everywhere
            jline({
              sessionId: SESSION,
              type: 'totally-unknown-event',
              // Its timestamp is a real instant: every timestamp is a span
              // candidate (C-3), so junk here would fail the transcript.
              timestamp: '2026-03-01T00:00:01.000Z',
              foo: 'bar',
            }),
            jline({
              sessionId: SESSION,
              type: 'assistant',
              timestamp: '2026-03-01T00:00:02.000Z',
              message: {
                id: 'm_unknown',
                model: 'm',
                content: [{ type: 'text', text: 'x' }],
                usage: {
                  input_tokens: 1,
                  output_tokens: 2,
                  cache_read_input_tokens: 3,
                  cache_creation_input_tokens: 4,
                },
              },
            }),
          ],
        },
        // "other" files (with a slash / non-.jsonl name) are classified out and
        // carry no sessionId, so they neither contribute nor contradict.
        { path: 'sidecar/data.json', lines: [jline({ note: 'x' })] },
        { path: 'config.json', lines: [jline({ a: 1 })] },
      ]),
    );

    expect(result.agents).toHaveLength(1);
    expect(agentById(result, SESSION)).toMatchObject({
      startedAt: '2026-03-01T00:00:00.000Z',
      endedAt: '2026-03-01T00:00:02.000Z',
    });
    expect(usageFor(result, 'm_unknown')?.usage).toEqual({
      input: 1,
      output: 2,
      cacheRead: 3,
      cacheWrite5m: 4,
      cacheWrite1h: 0,
    });
  });
});

// --- loud failures ----------------------------------------------------------

describe('parseSession — loud SubstrateError failures', () => {
  it('throws when an agent file has no sessionId on any record', () => {
    const input = substrate([
      {
        path: 'session.jsonl',
        lines: [jline({ type: 'user', timestamp: '2026-01-01T00:00:00.000Z', message: {} })],
      },
    ]);
    expect(() => parseSession(input)).toThrow(/no sessionId/);
  });

  it('throws on a sessionId contradiction across records', () => {
    const input = substrate([
      {
        path: 'session.jsonl',
        lines: [
          jline({ sessionId: 'A', type: 'user', timestamp: '2026-01-01T00:00:00.000Z' }),
          jline({ sessionId: 'B', type: 'user', timestamp: '2026-01-01T00:00:01.000Z' }),
        ],
      },
    ]);
    expect(() => parseSession(input)).toThrow(/sessionId contradiction/);
  });

  it('throws when an inline agentId disagrees with the filename hex', () => {
    const input = substrate([
      {
        path: 'subagents/agent-abcd1234.jsonl',
        lines: [
          jline({
            sessionId: 's',
            agentId: 'wronghex',
            type: 'user',
            timestamp: '2026-01-01T00:00:00.000Z',
          }),
        ],
      },
    ]);
    expect(() => parseSession(input)).toThrow(/does not equal filename hex/);
  });

  it('throws when two agent files share a hex', () => {
    const input = substrate([
      {
        path: 'subagents/agent-abcd1234.jsonl',
        lines: [jline({ sessionId: 's', type: 'user', timestamp: '2026-01-01T00:00:00.000Z' })],
      },
      {
        path: 'other/agent-abcd1234.jsonl',
        lines: [jline({ sessionId: 's', type: 'user', timestamp: '2026-01-01T00:00:01.000Z' })],
      },
    ]);
    expect(() => parseSession(input)).toThrow(/share hex/);
  });

  it('throws when a transcript carries no timestamped record', () => {
    const input = substrate([
      {
        path: 'session.jsonl',
        lines: [jline({ sessionId: 's', type: 'user', timestamp: '2026-01-01T00:00:00.000Z' })],
      },
      { path: 'subagents/agent-abcd1234.jsonl', lines: [''] },
    ]);
    expect(() => parseSession(input)).toThrow(/no timestamped record/);
  });

  it('propagates UsageConflictError when a shared message id carries a conflicting model', () => {
    // Streamed partials of one message never disagree on model; a model
    // collision on a shared message.id is a corrupted/colliding substrate
    // (parser-spec 5.3: message ids are per-agent-disjoint) and must be loud.
    // Divergent token counts alone no longer throw — they collapse to the
    // per-bucket maximum (the final streamed usage).
    const input = substrate([
      {
        path: 'session.jsonl',
        lines: [
          jline({ sessionId: 's', type: 'user', timestamp: '2026-01-01T00:00:00.000Z' }),
          jline({
            sessionId: 's',
            type: 'assistant',
            timestamp: '2026-01-01T00:00:01.000Z',
            message: { id: 'm_conflict', model: 'm', usage: { input_tokens: 10 } },
          }),
          jline({
            sessionId: 's',
            type: 'assistant',
            timestamp: '2026-01-01T00:00:02.000Z',
            message: { id: 'm_conflict', model: 'm2', usage: { input_tokens: 20 } },
          }),
        ],
      },
    ]);
    expect(() => parseSession(input)).toThrow(UsageConflictError);
  });
});

// --- diagnostics: the reported line is the FILE's line (review L-6) ----------
// Blank lines are dropped while parsing, so a record's index in the array is
// not its line in the file. Every `file:line` in a SubstrateError must point at
// the line a human sees when they open that file, or the diagnostic sends them
// to the wrong record.

describe('parseSession — SubstrateError line numbers survive blank lines', () => {
  it('reports the real file line of a sessionId contradiction', () => {
    const input = substrate([
      {
        path: 'session.jsonl',
        lines: [
          '', // 1
          jline({ sessionId: 'A', type: 'user', timestamp: '2026-01-01T00:00:00.000Z' }), // 2
          '', // 3
          '', // 4
          jline({ sessionId: 'B', type: 'user', timestamp: '2026-01-01T00:00:01.000Z' }), // 5
        ],
      },
    ]);
    // The contradicting record is the 2nd RECORD but the 5th LINE.
    expect(() => parseSession(input)).toThrow('session.jsonl:5: sessionId contradiction');
  });

  it('reports the real file line of an inline agentId / filename hex disagreement', () => {
    const input = substrate([
      {
        path: 'subagents/agent-abcd1234.jsonl',
        lines: [
          jline({
            sessionId: 's',
            agentId: 'abcd1234',
            type: 'user',
            timestamp: '2026-01-01T00:00:00.000Z',
          }), // 1
          '', // 2
          '   ', // 3 (whitespace-only counts as blank)
          jline({
            sessionId: 's',
            agentId: 'wronghex',
            type: 'user',
            timestamp: '2026-01-01T00:00:01.000Z',
          }), // 4
        ],
      },
    ]);
    // The offending record is the 2nd RECORD but the 4th LINE.
    expect(() => parseSession(input)).toThrow(
      'subagents/agent-abcd1234.jsonl:4: inline agentId "wronghex" does not equal filename hex "abcd1234"',
    );
  });

  it('keeps the real file line of a later record when a non-JSON line precedes it', () => {
    const input = substrate([
      {
        path: 'session.jsonl',
        lines: [
          jline({ sessionId: 'sess-a', type: 'user', timestamp: '2026-01-01T00:00:00Z' }),
          'not json {',
          '',
          jline({ sessionId: 'sess-b', type: 'user', timestamp: '2026-01-01T00:00:01Z' }),
        ],
      },
    ]);
    expect(() => parseSession(input)).toThrow('session.jsonl:4');
  });
});

// --- additional real join-path branches -------------------------------------
// The four documented resolution paths below have no coverage from the shipped
// fixtures (a workflow dispatched BY a subagent, the parent-side async
// toolUseResult anchor, a sidecar anchor whose block was evicted, and an empty
// sidecar). They exercise real parser behavior, not synthetic edge cases.

describe('parseSession — workflow dispatched by a subagent (dispatcher hit)', () => {
  const SESSION = 'a0a0a0a0-1111-4222-8333-444444444444';
  const D1 = 'a1a1a1a1';
  const WFC = 'b2b2b2b2';

  const result = parseSession(
    substrate([
      {
        path: `${SESSION}.jsonl`,
        lines: [
          jline({
            sessionId: SESSION,
            type: 'user',
            timestamp: '2026-08-01T00:00:00.000Z',
            message: { role: 'user', content: 'dispatch an orchestrator' },
          }),
          jline({
            sessionId: SESSION,
            type: 'assistant',
            timestamp: '2026-08-01T00:00:01.000Z',
            message: {
              id: 'm_wfh_main',
              model: 'm',
              usage: { input_tokens: 1 },
              content: [
                {
                  type: 'tool_use',
                  id: 'toolu_spawn_d1',
                  name: 'Agent',
                  input: { subagent_type: 'orchestrator', prompt: 'p' },
                },
              ],
            },
          }),
        ],
      },
      {
        // The depth-1 orchestrator transcript CONTAINS the Workflow dispatch, so
        // the dispatcher owner is D1 — not the main session.
        path: `subagents/agent-${D1}.jsonl`,
        lines: [
          jline({
            sessionId: SESSION,
            agentId: D1,
            type: 'user',
            timestamp: '2026-08-01T00:00:02.000Z',
            message: { role: 'user', content: 'orchestrate' },
          }),
          jline({
            sessionId: SESSION,
            agentId: D1,
            type: 'assistant',
            timestamp: '2026-08-01T00:00:03.000Z',
            message: {
              id: 'm_wfh_d1',
              model: 'm',
              usage: { input_tokens: 1 },
              content: [
                {
                  type: 'tool_use',
                  id: 'toolu_wf_known',
                  name: 'Workflow',
                  input: { workflow_id: 'wf_known', prompt: 'run the workflow' },
                },
              ],
            },
          }),
        ],
      },
      {
        path: `subagents/agent-${D1}.meta.json`,
        lines: [
          JSON.stringify({ toolUseId: 'toolu_spawn_d1', agentType: 'orchestrator', spawnDepth: 1 }),
        ],
      },
      {
        // The workflow subagent is joined by directory to the dispatcher (D1).
        path: `workflows/wf_known/agent-${WFC}.jsonl`,
        lines: [
          jline({
            sessionId: SESSION,
            agentId: WFC,
            type: 'user',
            timestamp: '2026-08-01T00:00:04.000Z',
            message: { role: 'user', content: 'workflow child task' },
          }),
          jline({
            sessionId: SESSION,
            agentId: WFC,
            type: 'assistant',
            timestamp: '2026-08-01T00:00:05.000Z',
            message: {
              id: 'm_wfh_wfc',
              model: 'm',
              usage: { input_tokens: 1 },
              content: [{ type: 'text', text: 'x' }],
            },
          }),
        ],
      },
    ]),
  );

  it('anchors the nested workflow agent to the dispatching subagent, not the main root', () => {
    expect(agentById(result, D1)?.parentAgentId).toBe(SESSION);
    expect(agentById(result, WFC)?.parentAgentId).toBe(D1);
    expect(edgeForChild(result, WFC)).toEqual({
      sessionId: SESSION,
      parentAgentId: D1,
      childAgentId: WFC,
      source: 'directory',
      toolUseId: null,
    });
  });
});

describe('parseSession — async toolUseResult join (sidecar without a toolUseId)', () => {
  const SESSION = 'c3c30000-1111-4222-8333-444444444444';
  const CHILD = 'c3c3c3c3';

  const result = parseSession(
    substrate([
      {
        path: `${SESSION}.jsonl`,
        lines: [
          jline({
            sessionId: SESSION,
            type: 'user',
            timestamp: '2026-08-02T00:00:00.000Z',
            message: { role: 'user', content: 'spawn async worker' },
          }),
          jline({
            sessionId: SESSION,
            type: 'assistant',
            timestamp: '2026-08-02T00:00:01.000Z',
            message: {
              id: 'm_async_main',
              model: 'm',
              usage: { input_tokens: 1 },
              content: [
                {
                  type: 'tool_use',
                  id: 'toolu_async_spawn',
                  name: 'Agent',
                  input: { subagent_type: 'async-worker', prompt: 'p' },
                },
              ],
            },
          }),
          // Parent-side async result: toolUseResult.agentId names the child hex,
          // and a sibling tool_result block's tool_use_id is the parent block.
          jline({
            sessionId: SESSION,
            type: 'user',
            timestamp: '2026-08-02T00:00:02.000Z',
            toolUseResult: { agentId: CHILD },
            message: {
              role: 'user',
              content: [
                { type: 'text', text: 'ignored non-tool_result block' },
                { type: 'tool_result', tool_use_id: 'toolu_async_spawn', content: 'ok' },
              ],
            },
          }),
        ],
      },
      {
        path: `subagents/agent-${CHILD}.jsonl`,
        lines: [
          jline({
            sessionId: SESSION,
            agentId: CHILD,
            type: 'user',
            timestamp: '2026-08-02T00:00:03.000Z',
            message: { role: 'user', content: 'async task' },
          }),
          jline({
            sessionId: SESSION,
            agentId: CHILD,
            type: 'assistant',
            timestamp: '2026-08-02T00:00:04.000Z',
            message: {
              id: 'm_async_child',
              model: 'm',
              usage: { input_tokens: 1 },
              content: [{ type: 'text', text: 'x' }],
            },
          }),
        ],
      },
      {
        // Sidecar carries NO toolUseId, forcing the async-toolUseResult anchor.
        path: `subagents/agent-${CHILD}.meta.json`,
        lines: [JSON.stringify({ agentType: 'async-worker', spawnDepth: 1 })],
      },
    ]),
  );

  it('anchors the child to the parent spawn block via the async toolUseResult', () => {
    expect(agentById(result, CHILD)?.parentAgentId).toBe(SESSION);
    expect(agentById(result, CHILD)?.subagentType).toBe('async-worker');
    expect(edgeForChild(result, CHILD)).toEqual({
      sessionId: SESSION,
      parentAgentId: SESSION,
      childAgentId: CHILD,
      source: 'tool_use',
      toolUseId: 'toolu_async_spawn',
    });
  });
});

describe('parseSession — sidecar anchor whose parent block was evicted (re-anchor to main)', () => {
  const SESSION = 'd4d40000-1111-4222-8333-444444444444';
  const CHILD = 'd4d4d4d4';

  const result = parseSession(
    substrate([
      {
        path: `${SESSION}.jsonl`,
        lines: [
          jline({
            sessionId: SESSION,
            type: 'user',
            timestamp: '2026-08-03T00:00:00.000Z',
            message: { role: 'user', content: 'go' },
          }),
        ],
      },
      {
        path: `subagents/agent-${CHILD}.jsonl`,
        lines: [
          jline({
            sessionId: SESSION,
            agentId: CHILD,
            type: 'user',
            timestamp: '2026-08-03T00:00:01.000Z',
            message: { role: 'user', content: 'orphaned-anchor task' },
          }),
          jline({
            sessionId: SESSION,
            agentId: CHILD,
            type: 'assistant',
            timestamp: '2026-08-03T00:00:02.000Z',
            message: {
              id: 'm_ghost_child',
              model: 'm',
              usage: { input_tokens: 1 },
              content: [{ type: 'text', text: 'x' }],
            },
          }),
        ],
      },
      {
        // The sidecar's toolUseId matches no materialized tool_use or queue-op,
        // so the anchor is known but its parent block is gone -> re-anchor main.
        path: `subagents/agent-${CHILD}.meta.json`,
        lines: [JSON.stringify({ toolUseId: 'toolu_ghost', agentType: 'ghosted', spawnDepth: 1 })],
      },
    ]),
  );

  it('re-anchors to the main agent via task_notification when the anchor block is gone', () => {
    expect(agentById(result, CHILD)?.parentAgentId).toBe(SESSION);
    expect(agentById(result, CHILD)?.subagentType).toBe('ghosted');
    expect(edgeForChild(result, CHILD)).toEqual({
      sessionId: SESSION,
      parentAgentId: SESSION,
      childAgentId: CHILD,
      source: 'task_notification',
      toolUseId: 'toolu_ghost',
    });
  });
});

describe('parseSession — non-object lines before the first record of a transcript', () => {
  const SESSION = 'f0f00000-1111-4222-8333-444444444444';
  const CHILD = 'f0f0f0f0';
  const RECOVERED_TOOL_USE_ID = 'toolu_legacy_notify';

  const result = parseSession(
    substrate([
      {
        path: `${SESSION}.jsonl`,
        lines: [
          jline({
            sessionId: SESSION,
            type: 'user',
            timestamp: '2026-08-05T00:00:00.000Z',
            message: { role: 'user', content: 'go' },
          }),
        ],
      },
      {
        path: `subagents/agent-${CHILD}.jsonl`,
        lines: [
          // JSONL noise ahead of the real first record: a bare null and a bare
          // array are valid JSON but carry no fields, so the legacy
          // <task-notification> scan must look past them, not give up on line 1.
          'null',
          '[1, 2]',
          jline({
            sessionId: SESSION,
            agentId: CHILD,
            type: 'user',
            timestamp: '2026-08-05T00:00:01.000Z',
            message: {
              role: 'user',
              content:
                '<task-notification>' +
                `<tool-use-id>${RECOVERED_TOOL_USE_ID}</tool-use-id>` +
                '</task-notification>',
            },
          }),
          jline({
            sessionId: SESSION,
            agentId: CHILD,
            type: 'assistant',
            timestamp: '2026-08-05T00:00:02.000Z',
            message: {
              id: 'm_leading_noise_child',
              model: 'm',
              usage: { input_tokens: 7 },
              content: [{ type: 'text', text: 'x' }],
            },
          }),
        ],
      },
    ]),
  );

  it('skips leading non-object lines and still recovers the legacy task_notification edge', () => {
    expect(agentById(result, CHILD)?.parentAgentId).toBe(SESSION);
    expect(edgeForChild(result, CHILD)).toEqual({
      sessionId: SESSION,
      parentAgentId: SESSION,
      childAgentId: CHILD,
      source: 'task_notification',
      toolUseId: RECOVERED_TOOL_USE_ID,
    });
  });

  it('keeps the timespan and the usage row of the noisy transcript intact', () => {
    expect(agentById(result, CHILD)).toMatchObject({
      startedAt: '2026-08-05T00:00:01.000Z',
      endedAt: '2026-08-05T00:00:02.000Z',
    });
    expect(usageFor(result, 'm_leading_noise_child')).toMatchObject({
      agentId: CHILD,
      usage: { input: 7, output: 0, cacheRead: 0, cacheWrite5m: 0, cacheWrite1h: 0 },
    });
  });
});

describe('parseSession — malformed queue-operation records build no queue index', () => {
  const SESSION = 'c9c90000-1111-4222-8333-444444444444';
  const CHILD = 'c9c9c9c9';

  const result = parseSession(
    substrate([
      {
        path: `${SESSION}.jsonl`,
        lines: [
          jline({
            sessionId: SESSION,
            type: 'user',
            timestamp: '2026-08-06T00:00:00.000Z',
            message: { role: 'user', content: 'go' },
          }),
          // `content` is not a string at all -> nothing to scan for tags.
          jline({
            sessionId: SESSION,
            type: 'queue-operation',
            operation: 'enqueue',
            timestamp: '2026-08-06T00:00:01.000Z',
            content: { taskId: CHILD, toolUseId: 'toolu_never_indexed' },
          }),
          // A string, but with no <tool-use-id> tag: the record names a task but
          // no parent block, so it must not enter the queue index either.
          jline({
            sessionId: SESSION,
            type: 'queue-operation',
            operation: 'enqueue',
            timestamp: '2026-08-06T00:00:02.000Z',
            content: `<task-notification><task-id>${CHILD}</task-id></task-notification>`,
          }),
        ],
      },
      {
        path: `subagents/agent-${CHILD}.jsonl`,
        lines: [
          jline({
            sessionId: SESSION,
            agentId: CHILD,
            type: 'user',
            timestamp: '2026-08-06T00:00:03.000Z',
            message: { role: 'user', content: 'backgrounded task with no usable queue record' },
          }),
          jline({
            sessionId: SESSION,
            agentId: CHILD,
            type: 'assistant',
            timestamp: '2026-08-06T00:00:04.000Z',
            message: {
              id: 'm_bad_queue_child',
              model: 'm',
              usage: { input_tokens: 3, output_tokens: 4 },
              content: [{ type: 'text', text: 'x' }],
            },
          }),
        ],
      },
    ]),
  );

  it('leaves the backgrounded child an orphan rather than fabricating a parent', () => {
    expect(agentById(result, CHILD)?.parentAgentId).toBeNull();
    expect(agentById(result, CHILD)?.subagentType).toBeNull();
    expect(result.edges).toHaveLength(0);
  });

  it('still emits the child agent and its ground-truth usage (no data is dropped)', () => {
    expect(result.agents.map((a) => a.id).sort()).toEqual([SESSION, CHILD].sort());
    expect(usageFor(result, 'm_bad_queue_child')).toMatchObject({
      agentId: CHILD,
      usage: { input: 3, output: 4, cacheRead: 0, cacheWrite5m: 0, cacheWrite1h: 0 },
    });
  });
});

describe('parseSession — queue-operation with a tool-use-id but no task-id', () => {
  const SESSION = 'b8b80000-1111-4222-8333-444444444444';
  const CHILD = 'b8b8b8b8';
  const QUEUED_ID = 'toolu_bg_no_task_id';

  const result = parseSession(
    substrate([
      {
        path: `${SESSION}.jsonl`,
        lines: [
          jline({
            sessionId: SESSION,
            type: 'user',
            timestamp: '2026-08-07T00:00:00.000Z',
            message: { role: 'user', content: 'go' },
          }),
          // The record names the parent spawn block but not the queued child, so
          // it can own an anchor supplied from elsewhere (here: the sidecar) yet
          // contributes no child-hex -> tool-use-id join of its own.
          jline({
            sessionId: SESSION,
            type: 'queue-operation',
            operation: 'enqueue',
            timestamp: '2026-08-07T00:00:01.000Z',
            content: `<task-notification><tool-use-id>${QUEUED_ID}</tool-use-id></task-notification>`,
          }),
        ],
      },
      {
        path: `subagents/agent-${CHILD}.jsonl`,
        lines: [
          jline({
            sessionId: SESSION,
            agentId: CHILD,
            type: 'user',
            timestamp: '2026-08-07T00:00:02.000Z',
            message: { role: 'user', content: 'backgrounded task' },
          }),
          jline({
            sessionId: SESSION,
            agentId: CHILD,
            type: 'assistant',
            timestamp: '2026-08-07T00:00:03.000Z',
            message: {
              id: 'm_queue_no_task_id',
              model: 'm',
              usage: { input_tokens: 2 },
              content: [{ type: 'text', text: 'x' }],
            },
          }),
        ],
      },
      // Sidecar supplies the anchor but knows no agentType.
      {
        path: `subagents/agent-${CHILD}.meta.json`,
        lines: [JSON.stringify({ toolUseId: QUEUED_ID, spawnDepth: 1 })],
      },
    ]),
  );

  it('resolves the sidecar anchor through the queue-operation owner', () => {
    expect(agentById(result, CHILD)?.parentAgentId).toBe(SESSION);
    expect(edgeForChild(result, CHILD)).toEqual({
      sessionId: SESSION,
      parentAgentId: SESSION,
      childAgentId: CHILD,
      source: 'queue_operation',
      toolUseId: QUEUED_ID,
    });
  });

  it('leaves the subagent type null instead of guessing one', () => {
    expect(agentById(result, CHILD)?.subagentType).toBeNull();
  });
});

describe('parseSession — async toolUseResult whose message content is not a block array', () => {
  const SESSION = 'dada0000-1111-4222-8333-444444444444';
  const CHILD = 'dadadada';

  const result = parseSession(
    substrate([
      {
        path: `${SESSION}.jsonl`,
        lines: [
          jline({
            sessionId: SESSION,
            type: 'user',
            timestamp: '2026-08-08T00:00:00.000Z',
            message: { role: 'user', content: 'go' },
          }),
          jline({
            sessionId: SESSION,
            type: 'assistant',
            timestamp: '2026-08-08T00:00:01.000Z',
            message: {
              id: 'm_async_str_main',
              model: 'm',
              usage: { input_tokens: 1 },
              content: [
                {
                  type: 'tool_use',
                  id: 'toolu_async_str',
                  name: 'Agent',
                  input: { subagent_type: 'async-worker', prompt: 'p' },
                },
              ],
            },
          }),
          // `toolUseResult.agentId` names the child, but the record's content is
          // a plain string: there is no tool_result block to read a parent block
          // id from, so this record must forge nothing.
          jline({
            sessionId: SESSION,
            type: 'user',
            timestamp: '2026-08-08T00:00:02.000Z',
            toolUseResult: { agentId: CHILD },
            message: { role: 'user', content: 'agent finished' },
          }),
        ],
      },
      {
        path: `subagents/agent-${CHILD}.jsonl`,
        lines: [
          jline({
            sessionId: SESSION,
            agentId: CHILD,
            type: 'user',
            timestamp: '2026-08-08T00:00:03.000Z',
            message: { role: 'user', content: 'async task' },
          }),
          jline({
            sessionId: SESSION,
            agentId: CHILD,
            type: 'assistant',
            timestamp: '2026-08-08T00:00:04.000Z',
            message: {
              id: 'm_async_str_child',
              model: 'm',
              usage: { input_tokens: 1 },
              content: [{ type: 'text', text: 'x' }],
            },
          }),
        ],
      },
    ]),
  );

  it('does not anchor the child from a toolUseResult carrying no tool_result block', () => {
    expect(agentById(result, CHILD)?.parentAgentId).toBeNull();
    expect(result.edges).toHaveLength(0);
  });

  it('keeps the unjoined subagent and its usage visible', () => {
    expect(agentById(result, CHILD)?.type).toBe('subagent');
    expect(usageFor(result, 'm_async_str_child')?.agentId).toBe(CHILD);
  });
});

describe('parseSession — async toolUseResult with an id-less tool_result block first', () => {
  const SESSION = 'ebeb0000-1111-4222-8333-444444444444';
  const CHILD = 'ebebebeb';

  const result = parseSession(
    substrate([
      {
        path: `${SESSION}.jsonl`,
        lines: [
          jline({
            sessionId: SESSION,
            type: 'user',
            timestamp: '2026-08-09T00:00:00.000Z',
            message: { role: 'user', content: 'go' },
          }),
          jline({
            sessionId: SESSION,
            type: 'assistant',
            timestamp: '2026-08-09T00:00:01.000Z',
            message: {
              id: 'm_idless_main',
              model: 'm',
              usage: { input_tokens: 1 },
              content: [
                {
                  type: 'tool_use',
                  id: 'toolu_real_block',
                  name: 'Agent',
                  input: { subagent_type: 'async-worker', prompt: 'p' },
                },
              ],
            },
          }),
          jline({
            sessionId: SESSION,
            type: 'user',
            timestamp: '2026-08-09T00:00:02.000Z',
            toolUseResult: { agentId: CHILD },
            message: {
              role: 'user',
              content: [
                // A tool_result with no `tool_use_id` must be skipped, not taken
                // as "no anchor exists" — the scan continues to the next block.
                { type: 'tool_result', content: 'malformed, no tool_use_id' },
                { type: 'tool_result', tool_use_id: 'toolu_real_block', content: 'ok' },
              ],
            },
          }),
        ],
      },
      {
        path: `subagents/agent-${CHILD}.jsonl`,
        lines: [
          jline({
            sessionId: SESSION,
            agentId: CHILD,
            type: 'user',
            timestamp: '2026-08-09T00:00:03.000Z',
            message: { role: 'user', content: 'async task' },
          }),
          jline({
            sessionId: SESSION,
            agentId: CHILD,
            type: 'assistant',
            timestamp: '2026-08-09T00:00:04.000Z',
            message: {
              id: 'm_idless_child',
              model: 'm',
              usage: { input_tokens: 1 },
              content: [{ type: 'text', text: 'x' }],
            },
          }),
        ],
      },
    ]),
  );

  it('skips the id-less tool_result and anchors on the next well-formed one', () => {
    expect(agentById(result, CHILD)?.parentAgentId).toBe(SESSION);
    expect(edgeForChild(result, CHILD)).toEqual({
      sessionId: SESSION,
      parentAgentId: SESSION,
      childAgentId: CHILD,
      source: 'tool_use',
      toolUseId: 'toolu_real_block',
    });
    expect(agentById(result, CHILD)?.subagentType).toBe('async-worker');
  });
});

describe('parseSession — spawn block without a subagent_type', () => {
  const SESSION = 'f6f60000-1111-4222-8333-444444444444';
  const CHILD_A = 'f6f6aaaa';
  const CHILD_B = 'f6f6bbbb';

  const childTranscript = (hex: string, second: number, messageId: string) => ({
    path: `subagents/agent-${hex}.jsonl`,
    lines: [
      jline({
        sessionId: SESSION,
        agentId: hex,
        type: 'user',
        timestamp: `2026-08-10T00:00:0${second}.000Z`,
        message: { role: 'user', content: 'task' },
      }),
      jline({
        sessionId: SESSION,
        agentId: hex,
        type: 'assistant',
        timestamp: `2026-08-10T00:00:0${second + 1}.000Z`,
        message: {
          id: messageId,
          model: 'm',
          usage: { input_tokens: 1 },
          content: [{ type: 'text', text: 'x' }],
        },
      }),
    ],
  });

  const result = parseSession(
    substrate([
      {
        path: `${SESSION}.jsonl`,
        lines: [
          jline({
            sessionId: SESSION,
            type: 'user',
            timestamp: '2026-08-10T00:00:00.000Z',
            message: { role: 'user', content: 'go' },
          }),
          jline({
            sessionId: SESSION,
            type: 'assistant',
            timestamp: '2026-08-10T00:00:01.000Z',
            message: {
              id: 'm_no_type_main',
              model: 'm',
              usage: { input_tokens: 1 },
              content: [
                // Neither spawn block declares `subagent_type` in its input.
                { type: 'tool_use', id: 'toolu_no_type_a', name: 'Agent', input: { prompt: 'p' } },
                { type: 'tool_use', id: 'toolu_no_type_b', name: 'Agent', input: { prompt: 'p' } },
              ],
            },
          }),
        ],
      },
      childTranscript(CHILD_A, 2, 'm_no_type_child_a'),
      {
        path: `subagents/agent-${CHILD_A}.meta.json`,
        lines: [
          JSON.stringify({ toolUseId: 'toolu_no_type_a', agentType: 'Explore', spawnDepth: 1 }),
        ],
      },
      childTranscript(CHILD_B, 4, 'm_no_type_child_b'),
      // No `agentType` anywhere for B: neither the block nor the sidecar knows it.
      {
        path: `subagents/agent-${CHILD_B}.meta.json`,
        lines: [JSON.stringify({ toolUseId: 'toolu_no_type_b', spawnDepth: 1 })],
      },
    ]),
  );

  it('recovers the subagent type from the sidecar when the spawn block omits it', () => {
    expect(agentById(result, CHILD_A)?.subagentType).toBe('Explore');
    expect(edgeForChild(result, CHILD_A)).toEqual({
      sessionId: SESSION,
      parentAgentId: SESSION,
      childAgentId: CHILD_A,
      source: 'tool_use',
      toolUseId: 'toolu_no_type_a',
    });
  });

  it('leaves the subagent type null when neither the block nor the sidecar knows it', () => {
    expect(agentById(result, CHILD_B)?.subagentType).toBeNull();
    // The edge itself is unaffected — an unknown type never costs a real edge.
    expect(edgeForChild(result, CHILD_B)).toEqual({
      sessionId: SESSION,
      parentAgentId: SESSION,
      childAgentId: CHILD_B,
      source: 'tool_use',
      toolUseId: 'toolu_no_type_b',
    });
  });
});

describe('parseSession — evicted anchor with a type-less sidecar', () => {
  const SESSION = 'a7a70000-1111-4222-8333-444444444444';
  const CHILD = 'a7a7a7a7';

  const result = parseSession(
    substrate([
      {
        path: `${SESSION}.jsonl`,
        lines: [
          jline({
            sessionId: SESSION,
            type: 'user',
            timestamp: '2026-08-11T00:00:00.000Z',
            message: { role: 'user', content: 'go' },
          }),
        ],
      },
      {
        path: `subagents/agent-${CHILD}.jsonl`,
        lines: [
          jline({
            sessionId: SESSION,
            agentId: CHILD,
            type: 'user',
            timestamp: '2026-08-11T00:00:01.000Z',
            message: { role: 'user', content: 'task with an evicted parent block' },
          }),
          jline({
            sessionId: SESSION,
            agentId: CHILD,
            type: 'assistant',
            timestamp: '2026-08-11T00:00:02.000Z',
            message: {
              id: 'm_evicted_typeless',
              model: 'm',
              usage: { input_tokens: 1 },
              content: [{ type: 'text', text: 'x' }],
            },
          }),
        ],
      },
      // The anchor is known but its block is gone, and the sidecar records no
      // agentType — the edge is still recoverable, the type honestly is not.
      {
        path: `subagents/agent-${CHILD}.meta.json`,
        lines: [JSON.stringify({ toolUseId: 'toolu_evicted_typeless', spawnDepth: 1 })],
      },
    ]),
  );

  it('re-anchors to main via task_notification while keeping the type unknown', () => {
    expect(agentById(result, CHILD)?.subagentType).toBeNull();
    expect(edgeForChild(result, CHILD)).toEqual({
      sessionId: SESSION,
      parentAgentId: SESSION,
      childAgentId: CHILD,
      source: 'task_notification',
      toolUseId: 'toolu_evicted_typeless',
    });
  });
});

describe('parseSession — tolerates an empty .meta.json sidecar', () => {
  const SESSION = 'e5e50000-1111-4222-8333-444444444444';
  const CHILD = 'e5e5e5e5';

  const result = parseSession(
    substrate([
      {
        path: `${SESSION}.jsonl`,
        lines: [
          jline({
            sessionId: SESSION,
            type: 'user',
            timestamp: '2026-08-04T00:00:00.000Z',
            message: { role: 'user', content: 'go' },
          }),
        ],
      },
      {
        path: `subagents/agent-${CHILD}.jsonl`,
        lines: [
          jline({
            sessionId: SESSION,
            agentId: CHILD,
            type: 'user',
            timestamp: '2026-08-04T00:00:01.000Z',
            message: { role: 'user', content: 'no-sidecar-data task' },
          }),
          jline({
            sessionId: SESSION,
            agentId: CHILD,
            type: 'assistant',
            timestamp: '2026-08-04T00:00:02.000Z',
            message: {
              id: 'm_empty_meta_child',
              model: 'm',
              usage: { input_tokens: 1 },
              content: [{ type: 'text', text: 'x' }],
            },
          }),
        ],
      },
      // A blank sidecar (no JSON object record) must be tolerated, not fatal.
      { path: `subagents/agent-${CHILD}.meta.json`, lines: [''] },
    ]),
  );

  it('does not crash and leaves the agent an orphan (no sidecar anchor)', () => {
    expect(agentById(result, CHILD)?.parentAgentId).toBeNull();
    expect(agentById(result, CHILD)?.subagentType).toBeNull();
    expect(edgeForChild(result, CHILD)).toBeUndefined();
  });
});

// --- gate #7 narrowness: near-legacy shapes must stay orphans ----------------
//
// The legacy fallback is DEFENSIVE and key-presence based; each substrate here
// is exactly one detail away from the true legacy shape. If any of them ever
// produced an edge, the fallback would have widened beyond the narrowest
// honest reading of phase0-probe and could forge parents on modern sessions
// whose real anchor merely got lost.

describe('parseSession — gate #7 narrowness (near-legacy shapes stay orphans)', () => {
  const SESSION = '10ac1e70-0000-4000-8000-000000000000';
  const HEX = 'fa11bac0';

  /**
   * Builds the legacy layout with a pluggable sidecar record and main-transcript
   * progress payload; the child transcript itself never carries an anchor.
   */
  function nearLegacy(options: {
    sidecar?: Record<string, unknown>;
    progress?: Record<string, unknown>;
  }): ParsedSession {
    const mainLines = [
      jline({
        sessionId: SESSION,
        type: 'user',
        timestamp: '2026-08-01T00:00:00.000Z',
        message: { role: 'user', content: 'go' },
      }),
    ];
    if (options.progress !== undefined) {
      mainLines.push(
        jline({
          sessionId: SESSION,
          type: 'progress',
          timestamp: '2026-08-01T00:00:01.000Z',
          ...options.progress,
        }),
      );
    }
    const files: Array<{ path: string; lines: string[] }> = [
      { path: `${SESSION}.jsonl`, lines: mainLines },
      {
        path: `subagents/agent-${HEX}.jsonl`,
        lines: [
          jline({
            sessionId: SESSION,
            agentId: HEX,
            type: 'user',
            timestamp: '2026-08-01T00:00:02.000Z',
            message: { role: 'user', content: 'near-legacy task with no anchors' },
          }),
        ],
      },
    ];
    if (options.sidecar !== undefined) {
      files.push({ path: `subagents/agent-${HEX}.meta.json`, lines: [jline(options.sidecar)] });
    }
    return parseSession(substrate(files));
  }

  function expectOrphan(result: ParsedSession): void {
    expect(agentById(result, HEX)?.parentAgentId).toBeNull();
    expect(result.edges).toHaveLength(0);
  }

  it('joins when the shape IS the bare legacy one (control for the negatives below)', () => {
    const result = nearLegacy({ sidecar: { agentType: 'Explore' }, progress: { agentId: HEX } });
    expect(agentById(result, HEX)?.parentAgentId).toBe(SESSION);
    expect(agentById(result, HEX)?.subagentType).toBe('Explore');
    expect(edgeForChild(result, HEX)?.source).toBe(LEGACY_EXPLORE_EDGE_SOURCE);
  });

  it('never joins via a nested data.agentId — only the structural top-level field is a key', () => {
    expectOrphan(
      nearLegacy({ sidecar: { agentType: 'Explore' }, progress: { data: { agentId: HEX } } }),
    );
  });

  it('treats a toolUseId KEY (even with a malformed value) as modern, never legacy', () => {
    // A broken-modern sidecar must fail loudly-visibly as an orphan, not get
    // silently adopted by the weaker legacy inference.
    expectOrphan(
      nearLegacy({
        sidecar: { agentType: 'Explore', toolUseId: 123 },
        progress: { agentId: HEX },
      }),
    );
  });

  it('treats a spawnDepth KEY as modern, never legacy', () => {
    expectOrphan(
      nearLegacy({
        sidecar: { agentType: 'Explore', spawnDepth: 0 },
        progress: { agentId: HEX },
      }),
    );
  });

  it('keeps a bare sidecar of any OTHER agentType an orphan (only Explore is attested)', () => {
    const result = nearLegacy({ sidecar: { agentType: 'Plan' }, progress: { agentId: HEX } });
    expect(agentById(result, HEX)?.subagentType).toBe('Plan');
    expectOrphan(result);
  });

  it('keeps a bare Explore sidecar an orphan when no progress line names the child', () => {
    const result = nearLegacy({ sidecar: { agentType: 'Explore' } });
    expect(agentById(result, HEX)?.subagentType).toBe('Explore');
    expectOrphan(result);
  });

  it('ignores a progress record that carries no top-level agentId at all', () => {
    expectOrphan(nearLegacy({ sidecar: { agentType: 'Explore' }, progress: {} }));
  });
});

// --- observed agent outcomes (errored parent-side spawn results) ------------
//
// The outcome rule has two STRUCTURAL halves and both are exercised here. The
// error must answer a `tool_use_id` that names a materialized `Agent`/
// `Workflow` spawn block — an `is_error` on any other tool (862 of 2552 real
// files carry one) can never enter — and the outcome is emitted only for a
// child that actually materialized a transcript anchored on that same block,
// so a refused spawn describes nothing. The message texts below are the
// literal ones the corpus carried.

describe('parseSession — observed agent outcomes from errored spawn results', () => {
  const SESSION = '0c0c0000-1111-4222-8333-444444444444';
  const CHILD = '0c0c0c0c';
  const INTERRUPTED_ID = 'toolu_outcome_interrupted';
  const REFUSED_ID = 'toolu_outcome_refused';
  const GREP_ID = 'toolu_outcome_failed_grep';

  const result = parseSession(
    substrate([
      {
        path: `${SESSION}.jsonl`,
        lines: [
          jline({
            sessionId: SESSION,
            type: 'user',
            timestamp: '2026-08-20T00:00:00.000Z',
            message: { role: 'user', content: 'go' },
          }),
          jline({
            sessionId: SESSION,
            type: 'assistant',
            timestamp: '2026-08-20T00:00:01.000Z',
            message: {
              id: 'm_outcome_main',
              model: 'm',
              usage: { input_tokens: 3 },
              content: [
                {
                  type: 'tool_use',
                  id: INTERRUPTED_ID,
                  name: 'Agent',
                  input: { subagent_type: 'general-purpose', prompt: 'p' },
                },
                // A second spawn block that was refused outright: no transcript
                // will ever exist for it.
                {
                  type: 'tool_use',
                  id: REFUSED_ID,
                  name: 'Agent',
                  input: { subagent_type: 'general-purpose', prompt: 'p' },
                },
                // The forbidden heuristic's bait: a non-spawn tool that also
                // errored, in the same message, keyed the same way.
                { type: 'tool_use', id: GREP_ID, name: 'Grep', input: { pattern: 'x' } },
              ],
            },
          }),
          jline({
            sessionId: SESSION,
            type: 'user',
            timestamp: '2026-08-20T00:00:02.000Z',
            message: {
              role: 'user',
              content: [
                {
                  type: 'tool_result',
                  tool_use_id: INTERRUPTED_ID,
                  is_error: true,
                  content: '[Request interrupted by user for tool use]',
                },
                {
                  type: 'tool_result',
                  tool_use_id: REFUSED_ID,
                  is_error: true,
                  content:
                    'Concurrent subagent limit reached. You can run 20 subagents at once. ' +
                    'Do not retry.',
                },
                {
                  type: 'tool_result',
                  tool_use_id: GREP_ID,
                  is_error: true,
                  content: 'No files found',
                },
              ],
            },
          }),
        ],
      },
      {
        path: `subagents/agent-${CHILD}.jsonl`,
        lines: [
          jline({
            sessionId: SESSION,
            agentId: CHILD,
            type: 'user',
            timestamp: '2026-08-20T00:00:03.000Z',
            message: { role: 'user', content: 'interrupted task' },
          }),
          jline({
            sessionId: SESSION,
            agentId: CHILD,
            type: 'assistant',
            timestamp: '2026-08-20T00:00:04.000Z',
            message: {
              id: 'm_outcome_child',
              model: 'm',
              usage: { input_tokens: 1 },
              content: [{ type: 'text', text: 'x' }],
            },
          }),
        ],
      },
      {
        path: `subagents/agent-${CHILD}.meta.json`,
        lines: [jline({ toolUseId: INTERRUPTED_ID, agentType: 'general-purpose', spawnDepth: 1 })],
      },
    ]),
  );

  it('emits exactly one outcome, for the child whose anchor block errored', () => {
    expect(result.outcomes).toEqual([
      { agentId: CHILD, cause: 'user_interrupt', toolUseId: INTERRUPTED_ID },
    ]);
  });

  it('invents nothing for the refused spawn — no agent existed to describe', () => {
    // `concurrency_limit` is 19 of the 33 real error results and every one of
    // them names a spawn that never materialized; a row here would be fiction.
    expect(agentById(result, REFUSED_ID)).toBeUndefined();
    expect(result.outcomes?.map((o) => o.toolUseId)).not.toContain(REFUSED_ID);
  });

  it('never admits an errored NON-spawn tool (the forbidden any-tool heuristic)', () => {
    // The Grep result carries `is_error: true` in the same record, so only the
    // `toolUseOwner` membership test keeps it out.
    expect(result.outcomes?.map((o) => o.toolUseId)).not.toContain(GREP_ID);
  });

  it('leaves resolution untouched — the outcome rides the edge it was joined by', () => {
    expect(edgeForChild(result, CHILD)).toEqual({
      sessionId: SESSION,
      parentAgentId: SESSION,
      childAgentId: CHILD,
      source: 'tool_use',
      toolUseId: INTERRUPTED_ID,
    });
    // A `user_interrupt` resolves to a REAL transcript; the parser still takes
    // no position on status (that mapping is the normalizer's).
    expect(agentById(result, CHILD)).not.toHaveProperty('status');
  });
});

// --- the same two guards, with a materialized child behind each -------------
//
// The block above NAMES both structural halves but holds only one of them. Its
// `never admits an errored NON-spawn tool` case asserts on `outcomes`, and the
// emission site already refuses that id on a SECOND, independent ground: a
// child is reached only by walking `agentFiles`, and no child anchors on the
// Grep block. So the membership test that case credits can be deleted outright
// and the assertion stays green — it pins the outcome, not the guard.
//
// A guard is only load-bearing in a test when the test puts something BEHIND
// it that would otherwise come through. Both cases below do exactly that.

describe('parseSession — the outcome guards, with a child behind each', () => {
  const SESSION = '9a9a0000-1111-4222-8333-444444444444';

  it('refuses an errored NON-spawn tool even when a child names it as its anchor', () => {
    // The forbidden any-tool heuristic, at the only place it can actually be
    // observed: a materialized transcript whose `.meta.json` anchors on a
    // `Bash` block that failed. Every other structural filter passes this
    // child through — it has a real transcript, a real anchor, and a real
    // `is_error: true` answering that anchor. The ONE thing keeping a failed
    // shell command from being reported as a failed agent is that the anchor
    // is absent from `toolUseOwner`. `Exit code 1` is not a dead subagent.
    const CHILD = '9a9a1111';
    const BASH_ID = 'toolu_guard_failed_bash';
    const result = parseSession(
      substrate([
        {
          path: `${SESSION}.jsonl`,
          lines: [
            jline({
              sessionId: SESSION,
              type: 'assistant',
              timestamp: '2026-08-21T00:00:00.000Z',
              message: {
                id: 'm_guard_bash',
                model: 'm',
                usage: { input_tokens: 1 },
                content: [
                  { type: 'tool_use', id: BASH_ID, name: 'Bash', input: { command: 'false' } },
                ],
              },
            }),
            jline({
              sessionId: SESSION,
              type: 'user',
              timestamp: '2026-08-21T00:00:01.000Z',
              message: {
                role: 'user',
                content: [
                  {
                    type: 'tool_result',
                    tool_use_id: BASH_ID,
                    is_error: true,
                    content: 'Error: Exit code 1',
                  },
                ],
              },
            }),
          ],
        },
        {
          path: `subagents/agent-${CHILD}.jsonl`,
          lines: [
            jline({
              sessionId: SESSION,
              agentId: CHILD,
              type: 'assistant',
              timestamp: '2026-08-21T00:00:02.000Z',
              message: {
                id: 'm_guard_bash_child',
                model: 'm',
                usage: { input_tokens: 1 },
                content: [{ type: 'text', text: 'x' }],
              },
            }),
          ],
        },
        {
          path: `subagents/agent-${CHILD}.meta.json`,
          lines: [jline({ toolUseId: BASH_ID, agentType: 'general-purpose', spawnDepth: 1 })],
        },
      ]),
    );

    // Anti-vacuity: the child is REAL. Without this the case would pass just
    // as well if the parser had dropped the transcript on the floor.
    expect(agentById(result, CHILD)).toBeDefined();
    expect(result.outcomes).toEqual([]);
  });

  it('emits no outcome for a spawn whose result did NOT error', () => {
    // The `is_error !== true` filter, likewise with a child behind it. A
    // successful spawn is 1421 of the 1454 real spawn results; without this
    // guard every one of them acquires an `outcome_cause`, and the whole
    // signal — 33 errors picked out of 1454 answers — collapses into "every
    // agent has an outcome", which is the same as no signal at all.
    const CHILD = '9a9a2222';
    const OK_ID = 'toolu_guard_successful_spawn';
    const result = parseSession(
      substrate([
        {
          path: `${SESSION}.jsonl`,
          lines: [
            jline({
              sessionId: SESSION,
              type: 'assistant',
              timestamp: '2026-08-21T00:01:00.000Z',
              message: {
                id: 'm_guard_ok',
                model: 'm',
                usage: { input_tokens: 1 },
                content: [
                  {
                    type: 'tool_use',
                    id: OK_ID,
                    name: 'Agent',
                    input: { subagent_type: 'general-purpose', prompt: 'p' },
                  },
                ],
              },
            }),
            jline({
              sessionId: SESSION,
              type: 'user',
              timestamp: '2026-08-21T00:01:01.000Z',
              message: {
                role: 'user',
                content: [
                  {
                    type: 'tool_result',
                    tool_use_id: OK_ID,
                    content: 'Done. Wrote the file and the tests pass.',
                  },
                ],
              },
            }),
          ],
        },
        {
          path: `subagents/agent-${CHILD}.jsonl`,
          lines: [
            jline({
              sessionId: SESSION,
              agentId: CHILD,
              type: 'assistant',
              timestamp: '2026-08-21T00:01:02.000Z',
              message: {
                id: 'm_guard_ok_child',
                model: 'm',
                usage: { input_tokens: 1 },
                content: [{ type: 'text', text: 'x' }],
              },
            }),
          ],
        },
        {
          path: `subagents/agent-${CHILD}.meta.json`,
          lines: [jline({ toolUseId: OK_ID, agentType: 'general-purpose', spawnDepth: 1 })],
        },
      ]),
    );

    expect(agentById(result, CHILD)).toBeDefined();
    expect(edgeForChild(result, CHILD)?.toolUseId).toBe(OK_ID);
    expect(result.outcomes).toEqual([]);
  });
});

describe('parseSession — malformed error results record evidence without a cause', () => {
  const SESSION = '1de10000-1111-4222-8333-444444444444';
  const CHILD = '1de11a11';
  const SPAWN_ID = 'toolu_outcome_odd_content';

  const result = parseSession(
    substrate([
      {
        path: `${SESSION}.jsonl`,
        lines: [
          jline({
            sessionId: SESSION,
            type: 'user',
            timestamp: '2026-08-21T00:00:00.000Z',
            message: { role: 'user', content: 'go' },
          }),
          jline({
            sessionId: SESSION,
            type: 'assistant',
            timestamp: '2026-08-21T00:00:01.000Z',
            message: {
              id: 'm_odd_main',
              model: 'm',
              usage: { input_tokens: 2 },
              content: [
                {
                  type: 'tool_use',
                  id: SPAWN_ID,
                  name: 'Agent',
                  input: { subagent_type: 'general-purpose', prompt: 'p' },
                },
              ],
            },
          }),
          jline({
            sessionId: SESSION,
            type: 'user',
            timestamp: '2026-08-21T00:00:02.000Z',
            message: {
              role: 'user',
              content: [
                // An errored result naming no block answers nothing: there is
                // no id to key it by, so it is dropped rather than guessed at.
                {
                  type: 'tool_result',
                  is_error: true,
                  content: 'Tool permission request failed: no tool_use_id on this block',
                },
                // Every real error result carried a plain string; a block shape
                // reads as the empty message, which classifies as
                // `unclassified` — the evidence survives, the cause is not
                // invented.
                {
                  type: 'tool_result',
                  tool_use_id: SPAWN_ID,
                  is_error: true,
                  content: [{ type: 'text', text: '[Request interrupted by user for tool use]' }],
                },
              ],
            },
          }),
        ],
      },
      {
        path: `subagents/agent-${CHILD}.jsonl`,
        lines: [
          jline({
            sessionId: SESSION,
            agentId: CHILD,
            type: 'user',
            timestamp: '2026-08-21T00:00:03.000Z',
            message: { role: 'user', content: 'task' },
          }),
          jline({
            sessionId: SESSION,
            agentId: CHILD,
            type: 'assistant',
            timestamp: '2026-08-21T00:00:04.000Z',
            message: {
              id: 'm_odd_child',
              model: 'm',
              usage: { input_tokens: 1 },
              content: [{ type: 'text', text: 'x' }],
            },
          }),
        ],
      },
      {
        path: `subagents/agent-${CHILD}.meta.json`,
        lines: [jline({ toolUseId: SPAWN_ID, spawnDepth: 1 })],
      },
    ]),
  );

  it('classifies a non-string error content as unclassified, never by its nested text', () => {
    expect(result.outcomes).toEqual([
      { agentId: CHILD, cause: 'unclassified', toolUseId: SPAWN_ID },
    ]);
  });

  it('drops an id-less errored tool_result instead of attributing it to a neighbour', () => {
    expect(result.outcomes).toHaveLength(1);
  });
});

describe('parseSession — outcomes on a clean session', () => {
  it('is always present and empty when nothing errored', () => {
    // `outcomes` is optional on the type only so that adding it stayed additive
    // for synthesized session-shaped values; `parseSession` always produces it,
    // so absent may never be read as "the parser found none".
    //
    // `agent-outcome-errors` is excluded: it is the one fixture built
    // specifically to carry errored spawns (WP-U10), asserted below instead.
    for (const name of listFixtures()) {
      if (name === 'agent-outcome-errors') continue;
      expect(parseSession(getFixture(name)).outcomes).toEqual([]);
    }
  });
});

describe('parseSession — outcomes on agent-outcome-errors (WP-U10)', () => {
  it('emits one outcome per errored spawn, in document order', () => {
    const result = parseSession(getFixture('agent-outcome-errors'));
    expect(result.outcomes).toEqual([
      {
        agentId: TERMINATED_EARLY_AGENT_ID,
        cause: 'terminated_early',
        toolUseId: TERMINATED_TOOL_USE_ID,
      },
      {
        agentId: USER_INTERRUPT_AGENT_ID,
        cause: 'user_interrupt',
        toolUseId: INTERRUPT_TOOL_USE_ID,
      },
    ]);
  });
});

// --- parser-gate #10: Claude Code version detection (provenance only) -------

describe('parseSession — Claude Code version detection (parser-gate #10)', () => {
  // Added 2026-09-26. The gate had counted #10 green on its "branch on directory
  // shape" half alone; the "detect the version for provenance" half read nothing.

  it('reports the version a fixture was written by', () => {
    expect(parseSession(getFixture('flat-tool-use')).claudeCodeVersions).toEqual(['2.0.0']);
    expect(parseSession(getFixture('legacy-bare-explore')).claudeCodeVersions).toEqual(['2.1.70']);
  });

  it('collects every distinct version across main and subagent transcripts, sorted', () => {
    const SESSION = 'cccccccc-dddd-4eee-8fff-000000000000';
    const line = (timestamp: string, version: unknown) =>
      jline({
        sessionId: SESSION,
        type: 'user',
        timestamp,
        version,
        message: { role: 'user', content: 'x' },
      });
    const result = parseSession(
      substrate([
        {
          path: `${SESSION}.jsonl`,
          lines: [
            line('2026-04-01T00:00:00.000Z', '2.1.199'),
            line('2026-04-01T00:00:01.000Z', '2.1.198'),
            // Duplicates collapse; a non-string or empty value is not a version.
            line('2026-04-01T00:00:02.000Z', '2.1.199'),
            line('2026-04-01T00:00:03.000Z', 7),
            line('2026-04-01T00:00:04.000Z', ''),
          ],
        },
        {
          path: `${SESSION}/subagents/agent-dddd4444.jsonl`,
          lines: [line('2026-04-01T00:00:05.000Z', '2.1.200')],
        },
      ]),
    );
    expect(result.claudeCodeVersions).toEqual(['2.1.198', '2.1.199', '2.1.200']);
  });

  it('reports an empty list, not a guess, when no record carries a version', () => {
    const SESSION = 'dddddddd-eeee-4fff-8000-111111111111';
    const result = parseSession(
      substrate([
        {
          path: `${SESSION}.jsonl`,
          lines: [
            jline({
              sessionId: SESSION,
              type: 'user',
              timestamp: '2026-04-01T00:00:00.000Z',
              message: { role: 'user', content: 'x' },
            }),
          ],
        },
      ]),
    );
    expect(result.claudeCodeVersions).toEqual([]);
  });
});

// --- fork inheritance: a fork's copy of the parent's spawning message --------
// A forked subagent's transcript opens with a `fork-context-ref` record and then
// repeats the parent's assistant message that spawned it (same message.id,
// `parentUuid: null`, the fork's agentId). The tokens were spent once, by the
// parent, so the copy is not a usage row (parser-spec 5.3, amended 2026-10-31).

describe('parseSession — fork transcripts inherit the spawning message', () => {
  const SESSION = 'f04c0000-1111-4222-8333-444444444444';
  const FORK = 'f04cf04c';

  const forkRef = (extra: Record<string, unknown> = {}) =>
    jline({
      type: 'fork-context-ref',
      agentId: FORK,
      contextLength: 2,
      parentLastUuid: 'u-main-2',
      parentSessionId: SESSION,
      ...extra,
    });

  const mainSpawn = jline({
    sessionId: SESSION,
    type: 'assistant',
    uuid: 'u-main-2',
    parentUuid: 'u-main-1',
    timestamp: '2026-10-30T10:00:01.000Z',
    message: { id: 'msg_spawn', model: 'claude-opus-5-5', usage: { input_tokens: 100 } },
  });

  const mainFile = {
    path: `${SESSION}.jsonl`,
    lines: [
      jline({
        sessionId: SESSION,
        type: 'user',
        uuid: 'u-main-1',
        timestamp: '2026-10-30T10:00:00.000Z',
        message: { role: 'user', content: 'go' },
      }),
      mainSpawn,
    ],
  };

  const forkCopy = (messageId: string, parentUuid: string | null) =>
    jline({
      sessionId: SESSION,
      agentId: FORK,
      isSidechain: true,
      type: 'assistant',
      uuid: `u-fork-${messageId}`,
      parentUuid,
      timestamp: '2026-10-30T10:00:02.000Z',
      message: { id: messageId, model: 'claude-opus-5-5', usage: { input_tokens: 100 } },
    });

  const forkOwn = jline({
    sessionId: SESSION,
    agentId: FORK,
    isSidechain: true,
    type: 'assistant',
    uuid: 'u-fork-own',
    parentUuid: 'u-fork-msg_spawn',
    timestamp: '2026-10-30T10:00:03.000Z',
    message: { id: 'msg_fork_own', model: 'claude-opus-5-5', usage: { input_tokens: 7 } },
  });

  it('attributes the copied message to the parent once and keeps the fork’s own rows', () => {
    const result = parseSession(
      substrate([
        mainFile,
        {
          path: `subagents/agent-${FORK}.jsonl`,
          lines: [forkRef(), forkCopy('msg_spawn', null), forkOwn],
        },
      ]),
    );
    expect(result.usage.filter((u) => u.messageId === 'msg_spawn')).toHaveLength(1);
    expect(usageFor(result, 'msg_spawn')?.agentId).toBeNull();
    expect(usageFor(result, 'msg_fork_own')?.agentId).toBe(FORK);
  });

  it('looks past non-object lines to find the fork-context-ref record', () => {
    const result = parseSession(
      substrate([
        mainFile,
        {
          path: `subagents/agent-${FORK}.jsonl`,
          lines: ['null', forkRef(), forkCopy('msg_spawn', null)],
        },
      ]),
    );
    expect(usageFor(result, 'msg_spawn')?.agentId).toBeNull();
  });

  it('keeps a parent-less fork record whose message lives on no other transcript', () => {
    const result = parseSession(
      substrate([
        mainFile,
        {
          path: `subagents/agent-${FORK}.jsonl`,
          lines: [forkRef(), forkCopy('msg_only_fork', null)],
        },
      ]),
    );
    expect(usageFor(result, 'msg_only_fork')?.agentId).toBe(FORK);
  });

  it('stays loud when the same shape appears without a fork-context-ref', () => {
    const input = substrate([
      mainFile,
      { path: `subagents/agent-${FORK}.jsonl`, lines: [forkCopy('msg_spawn', null)] },
    ]);
    expect(() => parseSession(input)).toThrow(UsageConflictError);
  });

  it('stays loud when the fork record sharing the id has a parent', () => {
    const input = substrate([
      mainFile,
      {
        path: `subagents/agent-${FORK}.jsonl`,
        lines: [forkRef(), forkCopy('msg_spawn', 'u-fork-elsewhere')],
      },
    ]);
    expect(() => parseSession(input)).toThrow(UsageConflictError);
  });
});

// --- inline forks (Claude Code 2.1.319+) -------------------------------------
// A fork whose sidecar says `isFork: true` carries no `fork-context-ref`. It
// opens with a VERBATIM copy of its parent's records - usage rows and spawn
// blocks included - then a re-uuid'd copy of the spawning message. The copies
// must neither steal the parent's tokens (parser-spec 5.3, amended 2026-11-14)
// nor make the fork the owner of its own spawn block (parser-spec 4).

describe('parseSession — inline forks copy their parent’s records', () => {
  const SESSION = 'f0a10000-1111-4222-8333-444444444444';
  const PARENT = 'a0a0a0a0';
  const FORK = 'f1f1f1f1';
  const SIBLING = 'f2f2f2f2';
  const GRANDCHILD = 'c3c3c3c3';
  const T_PARENT = 'toolu_parent';
  const T_FORK = 'toolu_fork';
  const T_SIBLING = 'toolu_sibling';
  const T_GRANDCHILD = 'toolu_grandchild';

  const agentSpawn = (ids: readonly string[]) =>
    ids.map((id) => ({ type: 'tool_use', id, name: 'Agent', input: { subagent_type: 'fork' } }));

  const mainFile = {
    path: `${SESSION}.jsonl`,
    lines: [
      jline({
        sessionId: SESSION,
        type: 'assistant',
        uuid: 'u-main-1',
        parentUuid: null,
        timestamp: '2026-11-14T10:00:00.000Z',
        message: {
          id: 'msg_main',
          model: 'claude-opus-5-5',
          usage: { input_tokens: 1 },
          content: [
            {
              type: 'tool_use',
              id: T_PARENT,
              name: 'Agent',
              input: { subagent_type: 'general-purpose' },
            },
          ],
        },
      }),
    ],
  };

  const parentRecords = (owner: string) => [
    jline({
      sessionId: SESSION,
      agentId: owner,
      type: 'assistant',
      uuid: 'u-p-1',
      parentUuid: null,
      timestamp: '2026-11-14T10:00:01.000Z',
      message: { id: 'msg_p_work', model: 'claude-opus-5-5', usage: { input_tokens: 10 } },
    }),
  ];

  const spawnRecord = (owner: string, uuid: string, parentUuid: string) =>
    jline({
      sessionId: SESSION,
      agentId: owner,
      type: 'assistant',
      uuid,
      parentUuid,
      timestamp: '2026-11-14T10:00:02.000Z',
      message: {
        id: 'msg_p_spawn',
        model: 'claude-opus-5-5',
        usage: { input_tokens: 20 },
        content: agentSpawn([T_FORK, T_SIBLING]),
      },
    });

  const parentFile = {
    path: `subagents/agent-${PARENT}.jsonl`,
    lines: [...parentRecords(PARENT), spawnRecord(PARENT, 'u-p-2', 'u-p-1')],
  };

  const forkOwn = (owner: string, messageId: string, content: unknown[] = []) =>
    jline({
      sessionId: SESSION,
      agentId: owner,
      type: 'assistant',
      uuid: `u-${owner}-own`,
      parentUuid: `u-${owner}-spawn`,
      timestamp: '2026-11-14T10:00:03.000Z',
      message: { id: messageId, model: 'claude-opus-5-5', usage: { input_tokens: 3 }, content },
    });

  const forkFile = (owner: string, ownContent: unknown[] = []) => ({
    path: `subagents/agent-${owner}.jsonl`,
    lines: [
      ...parentRecords(owner),
      spawnRecord(owner, `u-${owner}-spawn`, 'u-p-1'),
      forkOwn(owner, `msg_${owner}_own`, ownContent),
    ],
  });

  const meta = (hex: string, record: Record<string, unknown>) => ({
    path: `subagents/agent-${hex}.meta.json`,
    lines: [jline(record)],
  });

  const parentMeta = meta(PARENT, {
    agentType: 'general-purpose',
    toolUseId: T_PARENT,
    spawnDepth: 1,
  });
  const forkMeta = (hex: string, toolUseId: string | undefined) =>
    meta(hex, {
      agentType: 'fork',
      isFork: true,
      ...(toolUseId === undefined ? {} : { toolUseId }),
      spawnDepth: 2,
    });

  for (const order of ['parent first', 'forks first'] as const) {
    it(`resolves each fork to the parent's original spawn block (${order})`, () => {
      const agentFiles = [parentFile, forkFile(FORK), forkFile(SIBLING)];
      const result = parseSession(
        substrate([
          mainFile,
          ...(order === 'parent first' ? agentFiles : [...agentFiles].reverse()),
          parentMeta,
          forkMeta(FORK, T_FORK),
          forkMeta(SIBLING, T_SIBLING),
        ]),
      );
      for (const [hex, toolUseId] of [
        [FORK, T_FORK],
        [SIBLING, T_SIBLING],
      ] as const) {
        expect(agentById(result, hex)?.parentAgentId).toBe(PARENT);
        expect(edgeForChild(result, hex)).toMatchObject({
          parentAgentId: PARENT,
          source: 'tool_use',
          toolUseId,
        });
      }
    });
  }

  it('attributes the copied rows to the parent once and keeps each fork’s own rows', () => {
    const result = parseSession(
      substrate([
        mainFile,
        forkFile(FORK),
        parentFile,
        forkFile(SIBLING),
        parentMeta,
        forkMeta(FORK, T_FORK),
        forkMeta(SIBLING, T_SIBLING),
      ]),
    );
    for (const messageId of ['msg_p_work', 'msg_p_spawn']) {
      expect(result.usage.filter((u) => u.messageId === messageId)).toHaveLength(1);
      expect(usageFor(result, messageId)?.agentId).toBe(PARENT);
    }
    expect(usageFor(result, `msg_${FORK}_own`)?.agentId).toBe(FORK);
    expect(usageFor(result, `msg_${SIBLING}_own`)?.agentId).toBe(SIBLING);
  });

  it('lets a fork own the spawn blocks only it carries', () => {
    const result = parseSession(
      substrate([
        mainFile,
        parentFile,
        forkFile(FORK, agentSpawn([T_GRANDCHILD])),
        {
          path: `subagents/agent-${GRANDCHILD}.jsonl`,
          lines: [forkOwn(GRANDCHILD, 'msg_grandchild')],
        },
        parentMeta,
        forkMeta(FORK, T_FORK),
        meta(GRANDCHILD, { agentType: 'Explore', toolUseId: T_GRANDCHILD, spawnDepth: 3 }),
      ]),
    );
    expect(agentById(result, GRANDCHILD)?.parentAgentId).toBe(FORK);
    expect(edgeForChild(result, GRANDCHILD)?.source).toBe('tool_use');
  });

  it('keeps an unresolved fork’s rows on the fork and stays loud on a shared id', () => {
    // No anchor at all: the fork is an orphan, so no parent can claim its rows -
    // and the copied ids it shares with the real parent conflict loudly.
    const input = substrate([
      mainFile,
      parentFile,
      forkFile(FORK),
      parentMeta,
      forkMeta(FORK, undefined),
    ]);
    expect(() => parseSession(input)).toThrow(UsageConflictError);
  });

  it('keeps an orphan fork’s unique rows on the fork', () => {
    const result = parseSession(
      substrate([
        mainFile,
        { path: `subagents/agent-${FORK}.jsonl`, lines: [forkOwn(FORK, 'msg_orphan_fork')] },
        forkMeta(FORK, undefined),
      ]),
    );
    expect(agentById(result, FORK)?.parentAgentId).toBeNull();
    expect(usageFor(result, 'msg_orphan_fork')?.agentId).toBe(FORK);
  });

  it('stays loud when an isFork transcript shares an id with a NON-parent transcript', () => {
    const input = substrate([
      mainFile,
      parentFile,
      {
        path: `subagents/agent-${FORK}.jsonl`,
        lines: [
          jline({
            sessionId: SESSION,
            agentId: FORK,
            type: 'assistant',
            uuid: 'u-f-main-copy',
            parentUuid: null,
            timestamp: '2026-11-14T10:00:04.000Z',
            message: { id: 'msg_main', model: 'claude-opus-5-5', usage: { input_tokens: 1 } },
          }),
        ],
      },
      parentMeta,
      forkMeta(FORK, T_FORK),
    ]);
    // FORK's resolved parent is PARENT (via the block on parentFile), not main.
    expect(() => parseSession(input)).toThrow(UsageConflictError);
  });
});

describe('parseSession — anchorless forked skills join through their user turn (prompt_id)', () => {
  const SESSION = 'b0a10000-1111-4222-8333-444444444444';
  const SKILL = 'd1d1d1d1';
  const SIBLING = 'e2e2e2e2';
  const FORK = 'f3f3f3f3';
  const PROMPT = 'prompt-turn-1';

  const userTurn = (owner: string | undefined, uuid: string, promptId: string | undefined) =>
    jline({
      sessionId: SESSION,
      ...(owner === undefined ? {} : { agentId: owner }),
      type: 'user',
      uuid,
      parentUuid: null,
      timestamp: '2026-11-14T11:00:00.000Z',
      ...(promptId === undefined ? {} : { promptId }),
      message: { role: 'user', content: 'run the skill' },
    });

  const mainFile = (
    promptId: string | undefined = PROMPT,
    type: 'user' | 'assistant' = 'user',
  ) => ({
    path: `${SESSION}.jsonl`,
    lines: [
      type === 'user'
        ? userTurn(undefined, 'u-main-1', promptId)
        : jline({
            sessionId: SESSION,
            type: 'assistant',
            uuid: 'u-main-1',
            parentUuid: null,
            timestamp: '2026-11-14T11:00:00.000Z',
            promptId,
            message: { id: 'msg_main', model: 'claude-opus-5-5', usage: { input_tokens: 1 } },
          }),
    ],
  });

  const agentFile = (hex: string, promptId: string | null = PROMPT) => ({
    path: `subagents/agent-${hex}.jsonl`,
    lines: [userTurn(hex, `u-${hex}-1`, promptId ?? undefined)],
  });

  const meta = (hex: string, record: Record<string, unknown>) => ({
    path: `subagents/agent-${hex}.meta.json`,
    lines: [jline({ agentType: 'skill-runner', ...record })],
  });

  const parse = (files: Array<{ path: string; lines: string[] }>) => parseSession(substrate(files));

  it('joins a depth-1 skill to the main transcript that carries its turn', () => {
    const result = parse([mainFile(), agentFile(SKILL), meta(SKILL, { spawnDepth: 1 })]);
    expect(agentById(result, SKILL)).toMatchObject({
      parentAgentId: SESSION,
      subagentType: 'skill-runner',
    });
    expect(edgeForChild(result, SKILL)).toEqual({
      sessionId: SESSION,
      parentAgentId: SESSION,
      childAgentId: SKILL,
      source: PROMPT_ID_EDGE_SOURCE,
      toolUseId: null,
    });
    expect(PROMPT_ID_EDGE_SOURCE).toBe('prompt_id');
  });

  it('joins a skill with no depth and no sidecar when its turn has one foreign carrier', () => {
    const result = parse([mainFile(), agentFile(SKILL)]);
    expect(edgeForChild(result, SKILL)).toMatchObject({
      parentAgentId: SESSION,
      source: 'prompt_id',
    });
    expect(agentById(result, SKILL)?.subagentType).toBeNull();
  });

  it('stays an orphan when the turn has several carriers and no depth narrows them', () => {
    const result = parse([mainFile(), agentFile(SKILL), agentFile(SIBLING), meta(SKILL, {})]);
    expect(agentById(result, SKILL)?.parentAgentId).toBeNull();
    expect(edgeForChild(result, SKILL)).toBeUndefined();
  });

  it('depth 1 admits only the main transcript among several carriers', () => {
    const result = parse([
      mainFile(),
      agentFile(SKILL),
      agentFile(SIBLING),
      meta(SKILL, { spawnDepth: 1 }),
    ]);
    expect(edgeForChild(result, SKILL)?.parentAgentId).toBe(SESSION);
  });

  it('a deeper depth admits only subagent carriers', () => {
    const result = parse([
      mainFile(),
      agentFile(SKILL),
      agentFile(SIBLING),
      meta(SKILL, { spawnDepth: 2 }),
    ]);
    expect(edgeForChild(result, SKILL)).toMatchObject({
      parentAgentId: SIBLING,
      source: 'prompt_id',
    });
  });

  it('a deeper depth never falls back to main', () => {
    const result = parse([mainFile(), agentFile(SKILL), meta(SKILL, { spawnDepth: 2 })]);
    expect(agentById(result, SKILL)?.parentAgentId).toBeNull();
    expect(edgeForChild(result, SKILL)).toBeUndefined();
  });

  it('an original carrier wins over an inline fork that copied the turn', () => {
    const result = parse([
      mainFile(),
      agentFile(SKILL),
      agentFile(FORK),
      meta(FORK, { isFork: true, toolUseId: 'toolu_missing', spawnDepth: 1 }),
    ]);
    expect(edgeForChild(result, SKILL)?.parentAgentId).toBe(SESSION);
  });

  it('a fork is the parent when it is the only carrier left', () => {
    const result = parse([
      mainFile(),
      agentFile(SKILL),
      agentFile(FORK),
      meta(FORK, { isFork: true, toolUseId: 'toolu_missing', spawnDepth: 1 }),
      meta(SKILL, { spawnDepth: 2 }),
    ]);
    expect(edgeForChild(result, SKILL)?.parentAgentId).toBe(FORK);
  });

  it('counts only user records as carriers', () => {
    const result = parse([mainFile(PROMPT, 'assistant'), agentFile(SKILL)]);
    expect(agentById(result, SKILL)?.parentAgentId).toBeNull();
  });

  it('stays an orphan when nothing else carries the turn, or the child names none', () => {
    const unknownTurn = parse([mainFile('another-turn'), agentFile(SKILL)]);
    expect(agentById(unknownTurn, SKILL)?.parentAgentId).toBeNull();
    const noTurn = parse([mainFile(), agentFile(SKILL, null)]);
    expect(agentById(noTurn, SKILL)?.parentAgentId).toBeNull();
    // A turn id seen on no user record anywhere (the child opens on an
    // assistant record) has no carrier set at all.
    const uncarried = parse([
      mainFile('another-turn'),
      {
        path: `subagents/agent-${SKILL}.jsonl`,
        lines: [
          jline({
            sessionId: SESSION,
            agentId: SKILL,
            type: 'assistant',
            uuid: 'u-skill-1',
            parentUuid: null,
            timestamp: '2026-11-14T11:00:00.000Z',
            promptId: PROMPT,
            message: { id: 'msg_skill', model: 'claude-opus-5-5', usage: { input_tokens: 1 } },
          }),
        ],
      },
    ]);
    expect(agentById(uncarried, SKILL)?.parentAgentId).toBeNull();
  });

  it('never outranks a structural anchor', () => {
    const result = parse([
      {
        path: `${SESSION}.jsonl`,
        lines: [
          userTurn(undefined, 'u-main-1', PROMPT),
          jline({
            sessionId: SESSION,
            type: 'assistant',
            uuid: 'u-main-2',
            parentUuid: 'u-main-1',
            timestamp: '2026-11-14T11:00:01.000Z',
            message: {
              id: 'msg_spawn',
              model: 'claude-opus-5-5',
              usage: { input_tokens: 1 },
              content: [{ type: 'tool_use', id: 'toolu_skill', name: 'Agent', input: {} }],
            },
          }),
        ],
      },
      agentFile(SKILL),
      meta(SKILL, { toolUseId: 'toolu_skill', spawnDepth: 1 }),
    ]);
    expect(edgeForChild(result, SKILL)).toMatchObject({
      source: 'tool_use',
      toolUseId: 'toolu_skill',
    });
  });
});

// --- how each run ended (DP-1) ----------------------------------------------

describe('parseSession — statusEvidence', () => {
  it('resolves one entry per agent, main agent first', () => {
    const result = parseSession(getFixture('agent-outcome-errors'));
    expect(result.statusEvidence?.map((run) => run.agentId)).toEqual(
      result.agents.map((agent) => agent.id),
    );
    expect(result.statusEvidence?.find((run) => run.agentId === TERMINATED_EARLY_AGENT_ID)).toEqual(
      {
        agentId: TERMINATED_EARLY_AGENT_ID,
        verdict: 'failed',
        source: 'parent_transcript',
        at: '2026-01-20T10:00:08.000Z',
      },
    );
    expect(
      result.statusEvidence?.find((run) => run.agentId === USER_INTERRUPT_AGENT_ID)?.verdict,
    ).toBe('active');
  });

  it("reads the sidecar's finished flag, only when it is true and the agent is at rest", () => {
    const fixture = getFixture('agent-outcome-errors');
    const verdictWith = (finished: unknown, stopReason = 'end_turn') => {
      const path = `subagents/agent-${USER_INTERRUPT_AGENT_ID}.meta.json`;
      const lastMessage = jline({
        type: 'assistant',
        isSidechain: true,
        agentId: USER_INTERRUPT_AGENT_ID,
        timestamp: '2026-01-20T11:00:00.000Z',
        message: { role: 'assistant', stop_reason: stopReason, content: [] },
      });
      const files = fixture.files.map((file) =>
        file.relativePath === path
          ? {
              ...file,
              lines: file.lines.map((line) =>
                jline({ ...(JSON.parse(line) as Record<string, unknown>), finished }),
              ),
            }
          : file.relativePath === path.replace('.meta.json', '.jsonl')
            ? { ...file, lines: [...file.lines, lastMessage] }
            : file,
      );
      return parseSession({ files }).statusEvidence?.find(
        (run) => run.agentId === USER_INTERRUPT_AGENT_ID,
      );
    };
    expect(verdictWith(true)).toMatchObject({ verdict: 'completed', source: 'sidecar' });
    expect(verdictWith(true, 'tool_use')?.verdict).toBe('active');
    expect(verdictWith('true')?.verdict).toBe('active');
    expect(verdictWith(false)?.verdict).toBe('active');
  });
});
