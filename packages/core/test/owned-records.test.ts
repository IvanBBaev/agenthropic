/**
 * The records a session owns, for the readers that store one row per record
 * (2026-12-30): attributed by transcript, a fork's copies left to the parent, a
 * repeated `uuid` kept once, what cannot be keyed or dated counted. Every record
 * below is synthetic.
 */
import { describe, expect, it } from 'vitest';
import { instantOf, ownedRecords, type OwnedTranscript } from '../src/parser/owned-records';

const id = (n: number): string => `0c0c0c01-0000-4000-8000-${String(n).padStart(12, '0')}`;
const SESSION = 'e0e0e0e0-1111-4222-8333-444444444444';
const AT = '2026-12-20T10:00:00.000Z';

const record = (n: number, fields: Record<string, unknown> = {}) => ({
  uuid: id(n),
  timestamp: AT,
  word: `word-${n}`,
  ...fields,
});
const transcript = (owner: string, records: unknown[]): OwnedTranscript => ({
  owner,
  isMain: owner === SESSION,
  records,
});
const read = (transcripts: OwnedTranscript[], forks: [string, string][] = []) =>
  ownedRecords(transcripts, new Map(forks), (r) => r['word']);

describe('ownedRecords', () => {
  it('attributes a record to the transcript that holds it', () => {
    const { owned, unreadable } = read([
      transcript(SESSION, [record(1, { agentId: 'b2' })]),
      transcript('b2', [record(2)]),
    ]);
    expect(owned).toEqual([
      { uuid: id(1), agentId: null, recordedAt: AT, picked: 'word-1' },
      { uuid: id(2), agentId: 'b2', recordedAt: AT, picked: 'word-2' },
    ]);
    expect(unreadable).toBe(0);
  });

  it('passes over what is no record and what the reader does not pick', () => {
    expect(read([transcript(SESSION, [null, 'text', [record(1)], { uuid: id(2) }])])).toEqual({
      owned: [],
      unreadable: 0,
    });
  });

  it('counts a picked record it cannot key or place in time', () => {
    const torn = [
      record(1, { uuid: undefined }),
      record(2, { uuid: 'not-a-uuid' }),
      record(3, { timestamp: undefined }),
      record(4, { timestamp: 'yesterday' }),
    ];
    expect(read([transcript(SESSION, torn)])).toEqual({ owned: [], unreadable: 4 });
  });

  it('keeps a repeated record once, for the first transcript read', () => {
    const { owned } = read([
      transcript(SESSION, [record(1), record(1)]),
      transcript('b2', [record(1)]),
    ]);
    expect(owned.map((row) => row.agentId)).toEqual([null]);
  });

  it('leaves the copies on a fork to its parent, whichever is read first', () => {
    const { owned } = read(
      [transcript('fork', [record(1), record(2)]), transcript('b2', [null, record(1)])],
      [['fork', 'b2']],
    );
    expect(owned.map((row) => [row.uuid, row.agentId])).toEqual([
      [id(2), 'fork'],
      [id(1), 'b2'],
    ]);
  });
});

describe('instantOf', () => {
  it('reads an instant in canonical form and nothing else', () => {
    expect(instantOf('2026-12-20T12:00:00+02:00')).toBe(AT);
    expect(instantOf('soon')).toBeNull();
    expect(instantOf(1_766_224_800_000)).toBeNull();
  });
});
