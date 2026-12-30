/** `isPeerSessions` (LAT-6): every printed figure is a number, and an unknown peer is an explicit null. */
import { describe, expect, it } from 'vitest';
import { isPeerSessions } from '../src/dto-guards';
import { peerSessions } from './fixtures';

type Body = Record<string, unknown>;

/** The fixture with the value at a dotted path replaced; `undefined` removes it. */
function withValue(path: string, value: unknown): Body {
  const body = structuredClone(peerSessions()) as unknown as Body;
  const keys = path.split('.');
  const last = keys.pop() as string;
  const holder = keys.reduce<Body>((node, key) => node[key] as Body, body);
  if (value === undefined) delete holder[last];
  else holder[last] = value;
  return body;
}

describe('isPeerSessions', () => {
  it('accepts pairs, none, an unknown peer, one session, and coverage', () => {
    expect(isPeerSessions(peerSessions() as unknown as Body)).toBe(true);
    expect(isPeerSessions(withValue('pairs', []))).toBe(true);
    expect(isPeerSessions(withValue('pairs.0.peer', null))).toBe(true);
    expect(isPeerSessions(withValue('pairs.0.peerName', 'other'))).toBe(true);
    expect(isPeerSessions(withValue('sessionId', 'session-1'))).toBe(true);
    expect(isPeerSessions(withValue('from', null))).toBe(true);
    const coverage = { sessionsExcluded: 1, sessionsQuarantined: 0, sessionsStale: 1 };
    expect(isPeerSessions(withValue('coverage', coverage))).toBe(true);
  });

  it.each([
    'sessionId',
    'from',
    'until',
    'messages',
    'pairCount',
    'pairs',
    'unplaced',
    'unplaced.sent',
    'unplaced.received',
    'sessionsNotRecorded',
    'pairs.0.session',
    'pairs.0.session.sessionId',
    'pairs.0.session.project',
    'pairs.0.session.title',
    'pairs.0.session.customTitle',
    'pairs.0.peer',
    'pairs.0.peer.sessionId',
    'pairs.0.peerName',
    'pairs.0.sent',
    'pairs.0.received',
    'pairs.0.notDelivered',
    'pairs.0.lastAt',
  ])('refuses a body without %s', (path) => {
    expect(isPeerSessions(withValue(path, undefined))).toBe(false);
  });

  it('refuses a coverage block it cannot read', () => {
    expect(isPeerSessions(withValue('coverage', {}))).toBe(false);
  });
});
