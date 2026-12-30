/**
 * Messages between agents and between sessions (2026-12-30): who, to whom and
 * when, never what was said. Every record below is synthetic.
 */
import { describe, expect, it } from 'vitest';
import { extractAgentMessages } from '../src/parser/agent-messages';
import type { OwnedTranscript } from '../src/parser/owned-records';
import { extractToolCalls } from '../src/parser/tool-calls';

const SESSION = 'e0e0e0e0-1111-4222-8333-444444444444';
const AGENT = 'a0123456789abcdef';
const OTHER = 'afedcba9876543210';
const KEY = '0b0b0b0b-0000-4000-8000-000000000001';
const AT = '2026-12-20T10:00:00.000Z';
const LATER = '2026-12-20T10:00:05.000Z';
const id = (n: number): string => `0a0a0a0a-0000-4000-8000-${String(n).padStart(12, '0')}`;

type Fields = Record<string, unknown>;
const call = (name: string, input: unknown, fields: Fields = {}, callId = 'toolu_1'): Fields => ({
  type: 'assistant',
  uuid: id(1),
  timestamp: AT,
  message: { id: 'm1', content: [{ type: 'tool_use', id: callId, name, input }] },
  ...fields,
});
const reply = (detail: unknown, callIds: string[] = ['toolu_1']): Fields => ({
  type: 'user',
  uuid: id(2),
  timestamp: LATER,
  message: {
    content: callIds.map((callId) => ({ type: 'tool_result', tool_use_id: callId, content: '' })),
  },
  toolUseResult: detail,
});
const arrival = (origin: unknown, fields: Fields = {}): Fields => ({
  type: 'user',
  uuid: id(3),
  timestamp: AT,
  origin,
  message: { role: 'user', content: 'private text' },
  ...fields,
});
const transcript = (owner: string, records: unknown[]): OwnedTranscript => ({
  owner,
  isMain: owner === SESSION,
  records,
});
const extract = (transcripts: OwnedTranscript[], forks: ReadonlyMap<string, string> = new Map()) =>
  extractAgentMessages(transcripts, extractToolCalls(transcripts, forks).calls, forks);
const read = (...records: unknown[]) => extract([transcript(SESSION, records)]);
const sent = (input: unknown, detail?: unknown) =>
  read(call('SendMessage', input), ...(detail === undefined ? [] : [reply(detail)])).messages[0];
const received = (origin: Fields) => read(arrival({ kind: 'peer', ...origin })).messages[0];

describe('extractAgentMessages - sent', () => {
  it('reads the recipient, the instant and the answer, and nothing else', () => {
    const parsed = read(
      call('SendMessage', {
        to: 'gadget-buyer',
        recipient_kind: 'name',
        message: 'private text',
        summary: 'private summary',
      }),
      reply({ success: true, msg_id: KEY, message: 'private text' }),
    );
    expect(parsed).toEqual({
      messages: [
        {
          id: 'toolu_1',
          direction: 'sent',
          kind: 'message',
          agentId: null,
          occurredAt: AT,
          peerKind: 'name',
          peerAgentId: null,
          peerName: 'gadget-buyer',
          matchKey: KEY,
          delivered: true,
        },
      ],
      unreadable: 0,
    });
    expect(JSON.stringify(parsed)).not.toContain('private');
  });

  it.each([
    ['main', 'main', null, null],
    [AGENT, 'agent', AGENT, null],
    ['uds:/private/a.sock', 'session', null, null],
    ['bridge:private', 'session', null, null],
    ['/private/a.sock', 'session', null, null],
    ['gadget-buyer', 'name', null, 'gadget-buyer'],
    ['  ', null, null, null],
    [7, null, null, null],
  ])('tells what %s is by its shape', (to, peerKind, peerAgentId, peerName) => {
    expect(sent({ to })).toMatchObject({ peerKind, peerAgentId, peerName });
  });

  it('trusts the recorded kind before the shape, and takes no name from a session', () => {
    expect(sent({ to: 'gadget-buyer', recipient_kind: 'session' })).toMatchObject({
      peerKind: 'session',
      peerName: null,
    });
    expect(sent({ to: 'gadget-buyer', recipient_kind: 'private' })).toMatchObject({
      peerKind: 'name',
    });
  });

  const ADDRESSES = [
    './run/private.sock',
    '../private',
    '..',
    '~/private',
    'private/run/a.sock',
    'C:\\private\\a',
    'C:/private/a',
    'c:private',
    '\\\\private\\pipe',
    'private\\a',
    'unix:/tmp/private',
    ' uds:/private/a.sock',
    '\u200buds:/private/a.sock',
    'u\u200bds:/private/a.sock',
    '\u0000/private/a',
    'file:///private/a',
    'FILE:///private/a',
    'tcp:private:99',
    'tcp:private',
    'localhost:private',
    '127.0.0.1:99',
    '[::1]:99',
    'custom+x:/private',
  ];

  it.each(ADDRESSES)('stores no name for the address %j, whatever the kind says', (address) => {
    for (const kind of ['session', 'name', 'agent', undefined]) {
      expect(sent({ to: address, recipient_kind: kind })?.peerName).toBeNull();
    }
    expect(sent({ to: address })?.peerKind).toBe('session');
    expect(received({ from: 'bridge:private', name: address })?.peerName).toBeNull();
  });

  it.each(['Fix: the a/b view', 'Преглед: нов', 'review a/b', 'v1.2', 'gadget buyer'])(
    'keeps the ordinary name %j on both ends',
    (name) => {
      expect(sent({ to: name })).toMatchObject({ peerKind: 'name', peerName: name });
      expect(received({ name })?.peerName).toBe(name);
    },
  );

  it('keeps the agent type a sender goes by, and refuses its shape in a recipient', () => {
    expect(received({ from: OTHER, name: 'gadget-kit:sorter' })?.peerName).toBe(
      'gadget-kit:sorter',
    );
    expect(sent({ to: 'gadget-kit:sorter', recipient_kind: 'name' })?.peerName).toBeNull();
  });

  it.each(['resumedAgentId', 'revivedAgentId'])('keeps the agent that %s says was woken', (key) => {
    expect(sent({ to: 'gadget-buyer' }, { success: true, [key]: OTHER })).toMatchObject({
      peerAgentId: OTHER,
      peerName: 'gadget-buyer',
    });
  });

  it('says a send failed, and does not guess when the answer is silent', () => {
    expect(sent({ to: AGENT }, { success: false })?.delivered).toBe(false);
    expect(sent({ to: AGENT }, { success: 'yes', msg_id: 'private' })).toMatchObject({
      delivered: null,
      matchKey: null,
    });
    expect(sent({ to: AGENT }, 'private')?.delivered).toBeNull();
    expect(sent({ to: AGENT })?.delivered).toBeNull();
  });

  it('gives one detail beside several results to none of them', () => {
    const { messages } = read(
      call('SendMessage', { to: AGENT }),
      reply({ success: true, msg_id: KEY }, ['toolu_1', 'toolu_2']),
    );
    expect(messages[0]).toMatchObject({ delivered: null, matchKey: null });
  });

  it('keeps a send whose input it cannot read, with an unknown recipient', () => {
    expect(sent('private')).toMatchObject({ peerKind: null, peerAgentId: null, peerName: null });
  });

  it('reads a handback as sent to the parent, known by its call', () => {
    const { messages } = extract([
      transcript(SESSION, []),
      transcript(AGENT, [call('SubagentHandback', { message: 'private report' })]),
    ]);
    expect(messages).toEqual([
      {
        id: 'toolu_1',
        direction: 'sent',
        kind: 'handback',
        agentId: AGENT,
        occurredAt: AT,
        peerKind: 'parent',
        peerAgentId: null,
        peerName: null,
        matchKey: 'toolu_1',
        delivered: null,
      },
    ]);
  });

  it('counts a send with no readable instant and passes over other calls', () => {
    expect(
      read(
        call('SendMessage', { to: AGENT }, { timestamp: 'soon' }),
        call('Bash', { command: 'private' }, { uuid: id(9) }, 'toolu_2'),
      ),
    ).toEqual({ messages: [], unreadable: 1 });
  });
});

describe('extractAgentMessages - received', () => {
  it('reads a message from another session by its shared id, without the address', () => {
    const parsed = read(
      arrival({ kind: 'peer', from: 'uds:/private/a.sock', name: 'gadget-buyer', msg_id: KEY }),
    );
    expect(parsed.messages).toEqual([
      {
        id: id(3),
        direction: 'received',
        kind: 'message',
        agentId: null,
        occurredAt: AT,
        peerKind: 'session',
        peerAgentId: null,
        peerName: 'gadget-buyer',
        matchKey: KEY,
        delivered: null,
      },
    ]);
    expect(JSON.stringify(parsed)).not.toContain('private');
  });

  it('reads one that waited in the queue', () => {
    const { messages } = read(
      arrival(undefined, {
        type: 'attachment',
        attachment: {
          type: 'queued_command',
          prompt: 'private text',
          origin: { kind: 'peer', from: 'bridge:private' },
        },
      }),
    );
    expect(messages[0]).toMatchObject({ peerKind: 'session', peerName: null, matchKey: null });
  });

  it('knows the sending agent by its task id or its address', () => {
    expect(received({ senderTaskId: AGENT, from: 'gadget-sorter' })).toMatchObject({
      peerKind: 'agent',
      peerAgentId: AGENT,
    });
    expect(received({ from: OTHER })).toMatchObject({ peerKind: 'agent', peerAgentId: OTHER });
    expect(received({})).toMatchObject({ peerKind: null, peerAgentId: null });
  });

  it('knows a handback by its call', () => {
    expect(received({ from: AGENT, handback: true, handbackToolUseId: 'toolu_9' })).toMatchObject({
      kind: 'handback',
      matchKey: 'toolu_9',
    });
    expect(received({ handback: true, handbackToolUseId: 'private call' })?.matchKey).toBeNull();
  });

  it('passes over what another origin or record type says', () => {
    expect(
      read(
        arrival({ kind: 'human' }),
        arrival(undefined),
        arrival({ kind: 'peer' }, { type: 'assistant', message: 'private' }),
        arrival({ kind: 'peer' }, { type: 'attachment', attachment: { type: 'hook_success' } }),
      ),
    ).toEqual({ messages: [], unreadable: 0 });
  });

  it('counts an arrival it cannot key, and leaves the copy on a fork to the parent', () => {
    expect(read(arrival({ kind: 'peer' }, { uuid: 'private' }))).toEqual({
      messages: [],
      unreadable: 1,
    });
    const { messages } = extract(
      [
        transcript('fork', [arrival({ kind: 'peer' })]),
        transcript('b2', [arrival({ kind: 'peer' })]),
      ],
      new Map([['fork', 'b2']]),
    );
    expect(messages.map((message) => message.agentId)).toEqual(['b2']);
  });
});
