/** ST-2: the open tool call of a working agent, as served. */
import { describe, expect, it } from 'vitest';
import { Value } from '@sinclair/typebox/value';
import { OpenToolCallSchema, type OpenToolCallDto } from '../src/index';

const call: OpenToolCallDto = {
  sessionId: 's1',
  agentId: 'ag1',
  agentType: 'subagent',
  subagentType: 'Explore',
  agentDescription: 'Map the code',
  tool: 'Bash',
  calledAt: '2026-12-26T10:00:00.000Z',
  openCount: 1,
  waitingOnUser: true,
  waitingSince: '2026-12-26T10:00:00.000Z',
};

describe('OpenToolCallSchema', () => {
  it('accepts a full row and one whose optional facts were not recorded', () => {
    expect(Value.Check(OpenToolCallSchema, call)).toBe(true);
    expect(
      Value.Check(OpenToolCallSchema, {
        ...call,
        agentType: null,
        subagentType: null,
        agentDescription: null,
        tool: null,
        calledAt: null,
        waitingSince: null,
      }),
    ).toBe(true);
  });

  it('refuses a count below one, an unknown agent type and any extra field', () => {
    expect(Value.Check(OpenToolCallSchema, { ...call, openCount: 0 })).toBe(false);
    expect(Value.Check(OpenToolCallSchema, { ...call, agentType: 'robot' })).toBe(false);
    expect(Value.Check(OpenToolCallSchema, { ...call, waitingOnUser: null })).toBe(false);
    // Tool input is never stored, so no field may start to carry it.
    expect(Value.Check(OpenToolCallSchema, { ...call, input: 'ls' })).toBe(false);
    expect(Value.Check(OpenToolCallSchema, { ...call, question: 'Which one?' })).toBe(false);
  });
});
