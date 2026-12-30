/** The sentences of the two panels on messages between sessions (LAT-6). */
import { describe, expect, it } from 'vitest';
import {
  hasPeerNews,
  notRecordedText,
  peersSummary,
  sessionPeersSummary,
  unknownPeerText,
  unplacedText,
} from '../src/views/peers/peers-model';
import { peerSessions } from './fixtures';

const none = { messages: 0, pairCount: 0, pairs: [] };

describe('peers-model', () => {
  it('counts messages and pairs, one and several', () => {
    expect(peersSummary(peerSessions())).toBe('4 messages between 1 pair of sessions.');
    expect(peersSummary(peerSessions({ messages: 1, pairCount: 2 }))).toBe(
      '1 message between 2 pairs of sessions.',
    );
    expect(sessionPeersSummary(peerSessions({ pairCount: 2 }))).toBe('4 messages with 2 peers.');
    expect(sessionPeersSummary(peerSessions({ messages: 1 }))).toBe('1 message with 1 peer.');
  });

  it('calls a peer unknown, with its recorded name if there is one', () => {
    expect(unknownPeerText({ peerName: null })).toBe('unknown session');
    expect(unknownPeerText({ peerName: 'other' })).toBe('unknown session, recorded as other');
  });

  it('says how many messages have one stored end', () => {
    expect(unplacedText(peerSessions())).toBeNull();
    expect(unplacedText(peerSessions({ unplaced: { sent: 1, received: 0 } }))).toContain(
      '1 message (1 sent, 0 received) is not in these figures',
    );
    expect(unplacedText(peerSessions({ unplaced: { sent: 1, received: 2 } }))).toContain(
      '3 messages (1 sent, 2 received) are not in these figures',
    );
  });

  it('says how many sessions have no record, never as zero messages', () => {
    expect(notRecordedText(peerSessions())).toBeNull();
    expect(notRecordedText(peerSessions({ sessionsNotRecorded: 1 }))).toBe(
      '1 session active in this period was last read by a version that did not record messages, so its messages are not known.',
    );
    expect(notRecordedText(peerSessions({ sessionsNotRecorded: 2 }))).toBe(
      '2 sessions active in this period were last read by a version that did not record messages, so their messages are not known.',
    );
  });

  it('has news unless the session is known to have no peer', () => {
    expect(hasPeerNews(peerSessions(none))).toBe(false);
    expect(hasPeerNews(peerSessions())).toBe(true);
    expect(hasPeerNews(peerSessions({ ...none, sessionsNotRecorded: 1 }))).toBe(true);
    expect(hasPeerNews(peerSessions({ ...none, unplaced: { sent: 0, received: 1 } }))).toBe(true);
  });
});
