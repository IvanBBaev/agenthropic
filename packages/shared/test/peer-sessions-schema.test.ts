/**
 * The peer sessions DTO (LAT-6). The load-bearing assertions: an unknown peer is
 * a row, and neither a message's text nor its pairing key has a place in it.
 */
import { describe, expect, it } from 'vitest';
import { Value } from '@sinclair/typebox/value';
import { type PeerSessionsDto, PeerSessionsSchema } from '../src/index';

const ref = { sessionId: 'a', project: 'alpha', title: null, customTitle: 'Named' };
const pair = {
  session: ref,
  peer: { ...ref, sessionId: 'b' },
  peerName: null,
  sent: 2,
  received: 1,
  notDelivered: 0,
  lastAt: '2026-12-01T10:05:00.000Z',
};
const answer: PeerSessionsDto = {
  sessionId: null,
  from: '2026-12-01T10:00:00.000Z',
  until: '2026-12-01T11:00:00.000Z',
  messages: 3,
  pairCount: 1,
  pairs: [pair],
  unplaced: { sent: 0, received: 0 },
  sessionsNotRecorded: 0,
};
const check = (changes: object): boolean =>
  Value.Check(PeerSessionsSchema, { ...answer, ...changes });

describe('PeerSessionsSchema', () => {
  it('takes pairs, none, one session without a period, and an answer with coverage', () => {
    const coverage = { sessionsExcluded: 1, sessionsQuarantined: 1, sessionsStale: 0 };
    for (const changes of [
      {},
      { pairs: [] },
      { sessionId: 'a', from: null, until: null },
      { coverage },
    ]) {
      expect(check(changes)).toBe(true);
    }
  });

  it('takes a peer that is not known, with a recorded name or without', () => {
    expect(check({ pairs: [{ ...pair, peer: null }] })).toBe(true);
    expect(check({ pairs: [{ ...pair, peer: null, peerName: 'other' }] })).toBe(true);
  });

  it.each([
    { session: null },
    { sent: -1 },
    { received: null },
    { lastAt: null },
    { text: 'hello' },
    { matchKey: 'key' },
  ])('refuses a pair with %j', (changes) => {
    expect(check({ pairs: [{ ...pair, ...changes }] })).toBe(false);
  });

  it.each([
    { unplaced: { sent: 1 } },
    { sessionsNotRecorded: undefined },
    { messages: -1 },
    { extra: 1 },
  ])('refuses an answer with %j', (changes) => {
    expect(check(changes)).toBe(false);
  });
});
