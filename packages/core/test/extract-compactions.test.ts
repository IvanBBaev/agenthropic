/**
 * The compaction log, read from `compact_boundary` records (2026-12-26): the
 * enumerated fields only, attributed like usage, deduplicated by record `uuid`,
 * never thrown. Every record below is synthetic.
 */
import { describe, expect, it } from 'vitest';
import { extractCompactions, type CompactionTranscript } from '../src/parser/compaction';

const CUT_1 = '0b0b0b03-0000-4000-8000-000000000001';
const CUT_2 = '0b0b0b03-0000-4000-8000-000000000002';
const CUT_3 = '0b0b0b03-0000-4000-8000-000000000003';
const SESSION = 'e0e0e0e0-1111-4222-8333-444444444444';
const AGENT = 'a1a1a1a1';
const FORK = 'f2f2f2f2';
const AT = '2026-12-20T10:00:00.000Z';

const METADATA = {
  trigger: 'auto',
  preTokens: 120000,
  postTokens: 17000,
  durationMs: 62000,
  cumulativeDroppedTokens: 300000,
  preCompactDiscoveredTools: ['private tool'],
};

/** A synthetic boundary record; `record` overrides the envelope. */
function boundary(record: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    type: 'system',
    subtype: 'compact_boundary',
    uuid: CUT_1,
    timestamp: AT,
    content: 'private content',
    compactMetadata: METADATA,
    ...record,
  };
}

const transcript = (owner: string, records: unknown[]): CompactionTranscript => ({
  owner,
  isMain: owner === SESSION,
  records,
});
const only = (compactMetadata: unknown) =>
  extractCompactions([transcript(SESSION, [boundary({ compactMetadata })])]).compactions[0];

describe('extractCompactions', () => {
  it('reads the enumerated fields of a boundary and nothing else', () => {
    const result = extractCompactions([transcript(SESSION, [boundary()])]);
    expect(result).toEqual({
      compactions: [
        {
          uuid: CUT_1,
          agentId: null,
          recordedAt: AT,
          trigger: 'auto',
          tokensBefore: 120000,
          tokensAfter: 17000,
          durationMs: 62000,
        },
      ],
      unreadable: 0,
    });
    expect(JSON.stringify(result)).not.toContain('private');
  });

  it('attributes a boundary to the transcript that holds it, in transcript order', () => {
    const { compactions } = extractCompactions([
      transcript(SESSION, [boundary(), boundary({ uuid: CUT_2 })]),
      transcript(AGENT, [boundary({ uuid: CUT_3, agentId: 'somebody-else' })]),
    ]);
    expect(compactions.map((c) => [c.uuid, c.agentId])).toEqual([
      [CUT_1, null],
      [CUT_2, null],
      [CUT_3, AGENT],
    ]);
  });

  it('ignores every other record', () => {
    const records = [
      null,
      'text',
      [boundary()],
      boundary({ type: 'assistant' }),
      boundary({ subtype: 'other' }),
    ];
    expect(extractCompactions([transcript(SESSION, records)])).toEqual({
      compactions: [],
      unreadable: 0,
    });
  });

  it('canonicalizes the instant', () => {
    const records = [boundary({ timestamp: '2026-12-20T10:00:00Z' })];
    expect(extractCompactions([transcript(SESSION, records)]).compactions[0]?.recordedAt).toBe(AT);
  });

  it('keeps a zero, which is not the same as not recorded', () => {
    expect(only({ preTokens: 0, postTokens: 0, durationMs: 0 })).toMatchObject({
      tokensBefore: 0,
      tokensAfter: 0,
      durationMs: 0,
    });
  });

  it.each([
    ['absent', undefined],
    ['null', null],
    ['a list', [METADATA]],
    ['empty', {}],
    ['of other types', { trigger: 7, preTokens: '1', postTokens: null, durationMs: true }],
    ['out of range', { trigger: '', preTokens: -1, postTokens: 1.5, durationMs: 2 ** 60 }],
  ])('keeps the compaction with null fields when the metadata is %s', (_name, metadata) => {
    expect(only(metadata)).toEqual({
      uuid: CUT_1,
      agentId: null,
      recordedAt: AT,
      trigger: null,
      tokensBefore: null,
      tokensAfter: null,
      durationMs: null,
    });
  });

  it('keeps a trigger only when it is one short word', () => {
    expect(only({ trigger: 'manual' })?.trigger).toBe('manual');
    expect(only({ trigger: 'a'.repeat(32) })?.trigger).toBe('a'.repeat(32));
    expect(only({ trigger: 'a'.repeat(33) })?.trigger).toBeNull();
    expect(only({ trigger: 'free text' })?.trigger).toBeNull();
  });

  it('counts a record it cannot identify or place in time, and never throws', () => {
    const records = [
      boundary({ uuid: undefined }),
      boundary({ uuid: 'free text' }),
      boundary({ uuid: `${CUT_1} and more` }),
      boundary({ timestamp: undefined }),
      boundary({ timestamp: 'yesterday' }),
      boundary({ uuid: CUT_2 }),
    ];
    const result = extractCompactions([transcript(SESSION, records)]);
    expect(result.unreadable).toBe(5);
    expect(result.compactions.map((c) => c.uuid)).toEqual([CUT_2]);
  });

  it('counts a repeated uuid once, for the first transcript read', () => {
    const { compactions } = extractCompactions([
      transcript(SESSION, [boundary(), boundary()]),
      transcript(AGENT, [boundary()]),
    ]);
    expect(compactions.map((c) => c.agentId)).toEqual([null]);
  });

  it("leaves a fork's copy to its parent, also when the fork is read first", () => {
    const { compactions } = extractCompactions(
      [transcript(FORK, [boundary(), boundary({ uuid: CUT_2 })]), transcript(AGENT, [boundary()])],
      new Map([[FORK, AGENT]]),
    );
    expect(compactions.map((c) => [c.uuid, c.agentId])).toEqual([
      [CUT_2, FORK],
      [CUT_1, AGENT],
    ]);
  });

  it('keeps the records of a fork whose parent transcript is missing', () => {
    const { compactions } = extractCompactions(
      [transcript(FORK, [boundary()])],
      new Map([[FORK, AGENT]]),
    );
    expect(compactions.map((c) => c.agentId)).toEqual([FORK]);
  });
});
