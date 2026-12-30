/**
 * The words of the "Messages between agents" panel (LAT-4): "not recorded" is
 * not "none", "not said" is not "failed", and a sum over agents says it is one.
 */
import { describe, expect, it } from 'vitest';
import {
  arrivalsText,
  deliveryText,
  hasMessageNews,
  isNotRecorded,
  messageCountText,
  messagesSummaryText,
  recipientText,
} from '../src/views/session/messages-model';
import type { MessageRecipientDto, SessionMessagesDto } from '../src/dto';
import { messagePair, sessionMessages } from './fixtures';

const SESSION = 'sess-1111-2222-3333-444444444444';

const arrived = (matched: number, unmatched: number, unkeyed: number): SessionMessagesDto => {
  const whole = sessionMessages();
  return { ...whole, coverage: { ...whole.coverage, arrivals: { matched, unmatched, unkeyed } } };
};

describe('whether there is something to say', () => {
  it('knows none, some, only arrivals and not recorded', () => {
    expect(hasMessageNews(sessionMessages())).toBe(false);
    expect(hasMessageNews(sessionMessages({ pairs: [messagePair()] }))).toBe(true);
    expect(hasMessageNews(arrived(0, 1, 0))).toBe(true);
    expect(hasMessageNews(sessionMessages({ recorded: false }))).toBe(true);
  });

  it('is not recorded only when nothing is stored either', () => {
    expect(isNotRecorded(sessionMessages())).toBe(false);
    expect(isNotRecorded(sessionMessages({ recorded: false }))).toBe(true);
    expect(isNotRecorded(sessionMessages({ recorded: false, pairs: [messagePair()] }))).toBe(false);
  });
});

describe('the recipient', () => {
  const recipient = (
    kind: MessageRecipientDto['kind'],
    names: string[] = [],
  ): MessageRecipientDto => ({
    kind,
    agentId: null,
    agentType: null,
    subagentType: null,
    agentDescription: null,
    names,
  });

  it('is the stored agent, with the names it was sent to', () => {
    const stored = { ...messagePair().recipient, names: ['mapper', 'scout'] };
    expect(recipientText(stored, SESSION)).toBe(
      'Explore "Map the code" abcdef01…, sent to as "mapper", "scout"',
    );
  });

  it.each([
    ['session', [], 'another session'],
    ['parent', [], 'its parent, not stored'],
    ['name', ['gadget-buyer'], 'agent not identified, sent to as "gadget-buyer"'],
    [null, [], 'recipient not recorded'],
  ] as const)('of kind %s with names %j is "%s"', (kind, names, expected) => {
    expect(recipientText(recipient(kind, [...names]), SESSION)).toBe(expected);
  });
});

describe('the counts', () => {
  it('names the hand-backs among the messages', () => {
    expect(messageCountText(messagePair({ messages: 5 }))).toBe('5');
    expect(messageCountText(messagePair({ messages: 5, handbacks: 1 }))).toBe('5 (1 hand-back)');
  });

  it('keeps a delivery that nobody stated apart from a failed one', () => {
    expect(deliveryText(messagePair({ messages: 2, delivered: 2 }))).toBe('2 delivered');
    expect(deliveryText(messagePair({ messages: 4, delivered: 0, notDelivered: 1 }))).toBe(
      '1 not delivered, 3 not said',
    );
  });

  it('says that the total is over all agents together', () => {
    expect(messagesSummaryText(sessionMessages({ pairs: [messagePair({ messages: 1 })] }))).toBe(
      '1 message sent by all agents of this session together, ' +
        'between 1 pair of sender and recipient.',
    );
    expect(messagesSummaryText(arrived(0, 1, 0))).toContain('No message sent by an agent');
  });

  it('says what an arrival without a send means, and that it is not added', () => {
    expect(arrivalsText(arrived(3, 0, 0))).toBeNull();
    expect(arrivalsText(arrived(0, 1, 0))).toMatch(/^1 message arrived here with no matching send/);
    const both = arrivalsText(arrived(0, 2, 3));
    expect(both).toContain('2 messages arrived here');
    expect(both).toContain('3 arrivals cannot be matched');
    expect(both).toMatch(/None of these is added to the numbers here\.$/);
  });
});
