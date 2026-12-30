/**
 * What the "Messages between agents" panel says (LAT-4), as pure functions over
 * the `GET /api/sessions/:id/messages` answer.
 */
import type { MessagePairDto, MessageRecipientDto, SessionMessagesDto } from '../../dto';
import { nameOrBlank } from '../../format';
import { agentHeading, countText, plural } from './tools-model';

/**
 * Whether the panel has something to say: a message, or that messages were not
 * recorded. A session known to have none has no panel.
 */
export function hasMessageNews({ recorded, coverage }: SessionMessagesDto): boolean {
  const { matched, unmatched, unkeyed } = coverage.arrivals;
  return !recorded || coverage.messages > 0 || matched + unmatched + unkeyed > 0;
}

/** Whether nothing is stored because the session was not read since messages are. */
export function isNotRecorded({ recorded, coverage }: SessionMessagesDto): boolean {
  return !recorded && coverage.messages === 0;
}

function recipientBase(recipient: MessageRecipientDto, sessionId: string): string {
  const { kind, agentId } = recipient;
  if (agentId !== null) return agentHeading({ ...recipient, agentId }, sessionId);
  switch (kind) {
    case 'session':
      return 'another session';
    case 'parent':
      return 'its parent, not stored';
    case 'name':
      return 'agent not identified';
    default:
      return 'recipient not recorded';
  }
}

/** The recipient, and in every case the names the sender used for it. */
export function recipientText(recipient: MessageRecipientDto, sessionId: string): string {
  const base = recipientBase(recipient, sessionId);
  if (recipient.names.length === 0) return base;
  const names = recipient.names.map((name) => `"${nameOrBlank(name, 'name')}"`).join(', ');
  return `${base}, sent to as ${names}`;
}

/** `5`, or `5 (2 hand-backs)`. */
export function messageCountText({ messages, handbacks }: MessagePairDto): string {
  const base = countText(messages);
  return handbacks > 0 ? `${base} (${plural(handbacks, 'hand-back', 'hand-backs')})` : base;
}

/** What the tool results said of the delivery. No statement is not a failure. */
export function deliveryText({ messages, delivered, notDelivered }: MessagePairDto): string {
  const unsaid = messages - delivered - notDelivered;
  const parts: readonly (readonly [number, string])[] = [
    [delivered, 'delivered'],
    [notDelivered, 'not delivered'],
    [unsaid, 'not said'],
  ];
  return parts
    .filter(([count]) => count !== 0)
    .map(([count, word]) => `${countText(count)} ${word}`)
    .join(', ');
}

/** The line under the heading. The count is a sum over agents, and it says so. */
export function messagesSummaryText({ coverage }: SessionMessagesDto): string {
  if (coverage.messages === 0) return 'No message sent by an agent of this session is recorded.';
  return (
    `${plural(coverage.messages, 'message', 'messages')} sent by all agents of this session ` +
    `together, between ${plural(coverage.pairs, 'pair', 'pairs')} of sender and recipient.`
  );
}

/** The arrivals that no listed send accounts for, or null when there is none. */
export function arrivalsText({ coverage }: SessionMessagesDto): string | null {
  const { unmatched, unkeyed } = coverage.arrivals;
  const parts: string[] = [];
  if (unmatched > 0) {
    parts.push(
      `${plural(unmatched, 'message', 'messages')} arrived here with no matching send in this ` +
        'session: the sender is in another session, or its transcript was not read.',
    );
  }
  if (unkeyed > 0) {
    parts.push(
      `${plural(unkeyed, 'arrival', 'arrivals')} cannot be matched to a send. Each may be ` +
        'the other end of a message listed here, or come from another session.',
    );
  }
  return parts.length === 0
    ? null
    : `${parts.join(' ')} None of these is added to the numbers here.`;
}
