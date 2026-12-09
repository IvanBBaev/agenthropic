/**
 * The subagent description, read from the `agent-<hex>.meta.json` sidecar. The
 * parser's half of the contract mirrors the session title's: a tolerant,
 * verbatim field read, omitted when there is nothing to report, never shaped.
 * Masking and bounding are the normalizer's (apps/server `ingest/label.ts`).
 */
import { describe, expect, it } from 'vitest';
import { parseSession, type ParsedAgent, type SessionSubstrate } from '../src/index';
import { getFixture } from '@agenthropic/test-fixtures';

const SESSION = 'eeeeeeee-1111-4222-8333-444444444444';
const AGENT_HEX = 'a1b2c3d4e5f60718';
const TOOL_USE_ID = 'toolu_description_0001';

const USER = { type: 'user', sessionId: SESSION, timestamp: '2026-01-01T00:00:00.000Z' };

/** A main transcript that spawns one subagent, plus that subagent's transcript. */
function withSidecar(meta: unknown): SessionSubstrate {
  const files: Array<{ relativePath: string; lines: string[] }> = [
    {
      relativePath: `${SESSION}.jsonl`,
      lines: [
        JSON.stringify(USER),
        JSON.stringify({
          type: 'assistant',
          sessionId: SESSION,
          timestamp: '2026-01-01T00:00:01.000Z',
          message: {
            id: 'msg_description_0001',
            role: 'assistant',
            content: [
              {
                type: 'tool_use',
                id: TOOL_USE_ID,
                name: 'Agent',
                input: { subagent_type: 'Plan' },
              },
            ],
          },
        }),
      ],
    },
    {
      relativePath: `${SESSION}/subagents/agent-${AGENT_HEX}.jsonl`,
      lines: [
        JSON.stringify({ ...USER, agentId: AGENT_HEX, timestamp: '2026-01-01T00:00:02.000Z' }),
      ],
    },
  ];
  if (meta !== undefined) {
    files.push({
      relativePath: `${SESSION}/subagents/agent-${AGENT_HEX}.meta.json`,
      lines: [JSON.stringify(meta)],
    });
  }
  return { files };
}

function subagentOf(substrate: SessionSubstrate): ParsedAgent {
  const agent = parseSession(substrate).agents.find((a) => a.id === AGENT_HEX);
  if (agent === undefined) throw new Error('the subagent was not parsed');
  return agent;
}

describe('parseSession - agent description', () => {
  it('reads the sidecar description verbatim - no trimming, no cap', () => {
    const long = `  ${'x'.repeat(500)}\nsecond line `;
    expect(
      subagentOf(withSidecar({ toolUseId: TOOL_USE_ID, description: 'Plan the migration' }))
        .description,
    ).toBe('Plan the migration');
    expect(subagentOf(withSidecar({ toolUseId: TOOL_USE_ID, description: long })).description).toBe(
      long,
    );
  });

  it('omits the field - not null, not empty - when the sidecar names nothing', () => {
    for (const unusable of [undefined, null, 42, '', '   \n\t', ['a'], { text: 'a' }]) {
      const agent = subagentOf(withSidecar({ toolUseId: TOOL_USE_ID, description: unusable }));
      expect('description' in agent, String(unusable)).toBe(false);
    }
  });

  it('omits the field when the subagent has no sidecar at all', () => {
    expect('description' in subagentOf(withSidecar(undefined))).toBe(false);
  });

  it('never puts a description on the main agent, which has no sidecar', () => {
    const parsed = parseSession(
      withSidecar({ toolUseId: TOOL_USE_ID, description: 'Plan the migration' }),
    );
    const main = parsed.agents.find((a) => a.type === 'main');
    expect(main).toBeDefined();
    expect('description' in (main as ParsedAgent)).toBe(false);
  });

  it('does not read the sidecar model: a requested alias is not the model that ran', () => {
    const agent = subagentOf(
      withSidecar({ toolUseId: TOOL_USE_ID, description: 'Plan the migration', model: 'opus' }),
    );
    expect(Object.keys(agent).sort()).toEqual([
      'description',
      'endedAt',
      'id',
      'parentAgentId',
      'startedAt',
      'subagentType',
      'type',
    ]);
  });

  it('reads the description the shipped flat fixture already carries', () => {
    const parsed = parseSession(getFixture('flat-tool-use'));
    const described = parsed.agents.filter((a) => a.description !== undefined);
    expect(described.map((a) => a.description)).toEqual([
      'Synthetic subagent task: count the widgets.',
    ]);
  });
});
