/** The pure half of the two panels on messages between sessions (LAT-6). */
import type { PeerSessionPairDto, PeerSessionsDto } from '../../dto';
import { formatTokens } from '../../format';

/** Pairs asked for. */
export const PEER_ROWS = 50;

const counted = (count: number, one: string): string =>
  `${formatTokens(count)} ${count === 1 ? one : `${one}s`}`;

/** `12 messages between 3 pairs of sessions.` */
export const peersSummary = ({ messages, pairCount }: PeerSessionsDto): string =>
  `${counted(messages, 'message')} between ${formatTokens(pairCount)} ${pairCount === 1 ? 'pair' : 'pairs'} of sessions.`;

/** `12 messages with 3 other sessions.`; an unknown peer can stand for several. */
export const sessionPeersSummary = ({ messages, pairCount }: PeerSessionsDto): string =>
  `${counted(messages, 'message')} with ${counted(pairCount, 'peer')}.`;

/** A peer that is not in the database, with the recorded name, if any. */
export const unknownPeerText = ({ peerName }: Pick<PeerSessionPairDto, 'peerName'>): string =>
  peerName === null ? 'unknown session' : `unknown session, recorded as ${peerName}`;

/** The messages with one stored end, or null when there are none. */
export function unplacedText({ unplaced: { sent, received } }: PeerSessionsDto): string | null {
  const total = sent + received;
  if (total === 0) return null;
  return `${counted(total, 'message')} (${formatTokens(sent)} sent, ${formatTokens(received)} received) ${total === 1 ? 'is' : 'are'} not in these figures: only one end is stored, and the other may be an agent of the same session.`;
}

/** The sessions of a period whose messages were never read, or null when there are none. */
export function notRecordedText({ sessionsNotRecorded: count }: PeerSessionsDto): string | null {
  if (count === 0) return null;
  return `${counted(count, 'session')} active in this period ${count === 1 ? 'was' : 'were'} last read by a version that did not record messages, so ${count === 1 ? 'its' : 'their'} messages are not known.`;
}

/** False for a session that is known to have no message with another one. */
export const hasPeerNews = (read: PeerSessionsDto): boolean =>
  read.sessionsNotRecorded !== 0 || read.pairCount !== 0 || unplacedText(read) !== null;
