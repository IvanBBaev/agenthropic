/**
 * Which session a session came from (2026-12-30), as its `derived-from` records
 * say. Every record below is synthetic.
 */
import { describe, expect, it } from 'vitest';
import { extractSessionLineage } from '../src/parser/session-lineage';

const SELF = 'e0e0e0e0-1111-4222-8333-444444444444';
const OTHER = 'f0f0f0f0-1111-4222-8333-444444444444';
const AT = '2026-12-20T10:00:00.000Z';
const derived = (sessions: unknown) => ({ type: 'derived-from', sessions });

describe('extractSessionLineage', () => {
  it('keeps a source once per relation, the session itself included', () => {
    expect(
      extractSessionLineage([
        derived([{ id: SELF, via: 'resume' }]),
        derived([
          { id: SELF, via: 'resume' },
          { id: SELF, via: 'compact' },
          { id: OTHER, via: 'subprocess', started: AT },
        ]),
      ]),
    ).toEqual({
      sources: [
        { sourceSessionId: SELF, relation: 'resume', sourceStartedAt: null },
        { sourceSessionId: SELF, relation: 'compact', sourceStartedAt: null },
        { sourceSessionId: OTHER, relation: 'subprocess', sourceStartedAt: AT },
      ],
      unreadable: 0,
    });
  });

  it('does not lose the start when a later entry leaves it out', () => {
    const { sources } = extractSessionLineage([
      derived([{ id: OTHER, via: 'subprocess', started: AT }]),
      derived([{ id: OTHER, via: 'subprocess' }]),
    ]);
    expect(sources).toEqual([
      { sourceSessionId: OTHER, relation: 'subprocess', sourceStartedAt: AT },
    ]);
  });

  it('calls a relation it does not know other', () => {
    const { sources } = extractSessionLineage([
      derived([{ id: OTHER, via: 'private' }, { id: SELF }]),
    ]);
    expect(sources.map((source) => source.relation)).toEqual(['other', 'other']);
  });

  it('counts a list or an id it cannot read', () => {
    expect(
      extractSessionLineage([
        derived('private'),
        derived([null, { id: 'private', via: 'resume' }]),
      ]),
    ).toEqual({ sources: [], unreadable: 3 });
  });

  it('reads no other record', () => {
    expect(extractSessionLineage([null, { type: 'user', sessions: [{ id: SELF }] }])).toEqual({
      sources: [],
      unreadable: 0,
    });
  });
});
