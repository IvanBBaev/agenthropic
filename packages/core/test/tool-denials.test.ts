/**
 * Refused tool calls (2026-12-30): the kind of the refusal, what decided it and
 * the call it answers - never the reason or the call's input. Every record below
 * is synthetic.
 */
import { describe, expect, it } from 'vitest';
import { extractToolDenials } from '../src/parser/tool-denials';

const UUID = '0d0d0d01-0000-4000-8000-000000000001';
const SESSION = 'e0e0e0e0-1111-4222-8333-444444444444';
const AT = '2026-12-20T10:00:00.000Z';
const CALL = 'toolu_synthetic1';

const result = (id: unknown = CALL) => ({
  type: 'tool_result',
  tool_use_id: id,
  content: 'private reason',
  is_error: true,
});
const denial = (fields: Record<string, unknown> = {}) => ({
  type: 'user',
  uuid: UUID,
  timestamp: AT,
  message: { role: 'user', content: [result()] },
  toolDenialKind: 'permission-rule',
  permissionDecision: { source: 'config', reason: 'private reason' },
  ...fields,
});
const read = (...records: unknown[]) =>
  extractToolDenials([{ owner: SESSION, isMain: true, records }]);
const only = (fields: Record<string, unknown>) => read(denial(fields)).denials[0];

describe('extractToolDenials', () => {
  it('reads the kind, what decided and the call, and nothing else', () => {
    const parsed = read(denial());
    expect(parsed).toEqual({
      denials: [
        {
          uuid: UUID,
          agentId: null,
          deniedAt: AT,
          kind: 'permission-rule',
          decidedBy: 'config',
          toolUseId: CALL,
        },
      ],
      unreadable: 0,
    });
    expect(JSON.stringify(parsed)).not.toContain('private');
  });

  it.each([
    'automode-blocked',
    'automode-unavailable',
    'permission-rule',
    'user-rejected',
    'interrupted',
    'cancelled',
  ])('keeps the kind %s under its own name', (kind) => {
    expect(only({ toolDenialKind: kind })).toMatchObject({ kind });
  });

  it('calls a kind it does not know other, and never drops it', () => {
    expect(only({ toolDenialKind: 'private-new-word' })).toMatchObject({ kind: 'other' });
  });

  it('tells a hook from a rule, and an unknown or missing source from both', () => {
    expect(only({ permissionDecision: { source: 'hook' } })?.decidedBy).toBe('hook');
    expect(only({ permissionDecision: { source: 'private' } })?.decidedBy).toBeNull();
    expect(only({ permissionDecision: undefined })?.decidedBy).toBeNull();
  });

  it.each([
    ['two results', { content: [result(), result('toolu_synthetic2')] }],
    ['no result', { content: [{ type: 'text', text: 'private' }] }],
    ['a text message', { content: 'private' }],
    ['no message', undefined],
    ['an id that is no text', { content: [result(7)] }],
    ['an id with a space', { content: [result('private call')] }],
  ])('names no call for %s', (_what, message) => {
    expect(only({ message })).toMatchObject({ toolUseId: null, kind: 'permission-rule' });
  });

  it('passes over a record that states no refusal', () => {
    expect(
      read(denial({ toolDenialKind: undefined }), denial({ toolDenialKind: 3 }), {
        ...denial(),
        type: 'assistant',
      }),
    ).toEqual({ denials: [], unreadable: 0 });
  });

  it('counts a refusal it cannot place in time', () => {
    expect(read(denial({ timestamp: undefined }))).toEqual({ denials: [], unreadable: 1 });
  });

  it('leaves the copy on a fork to the parent', () => {
    const { denials } = extractToolDenials(
      [
        { owner: 'fork', isMain: false, records: [denial()] },
        { owner: 'b2', isMain: false, records: [denial()] },
      ],
      new Map([['fork', 'b2']]),
    );
    expect(denials.map((row) => row.agentId)).toEqual(['b2']);
  });
});
