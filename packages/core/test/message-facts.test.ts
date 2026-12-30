/**
 * The prompts of a session and what each billed message says beside its tokens
 * (2026-12-30): the prompt reached by walking up, and the thinking time. Every
 * record below is synthetic.
 */
import { describe, expect, it } from 'vitest';
import { extractPromptFacts } from '../src/parser/message-facts';
import type { UsageAttributionTranscript } from '../src/parser/usage-attribution';

const id = (n: number): string => `0f0f0f01-0000-4000-8000-${String(n).padStart(12, '0')}`;
const P1 = '0a0a0a01-0000-4000-8000-000000000001';
const P2 = '0a0a0a01-0000-4000-8000-000000000002';
const SESSION = 'e0e0e0e0-1111-4222-8333-444444444444';
const at = (n: number): string => `2026-12-20T10:00:${String(n).padStart(2, '0')}.000Z`;

type Fields = Record<string, unknown>;
const user = (n: number, parent: unknown, fields: Fields = {}): Fields => ({
  type: 'user',
  uuid: id(n),
  parentUuid: parent,
  timestamp: at(n),
  message: { role: 'user', content: 'private prompt' },
  ...fields,
});
const answer = (n: number, parent: unknown, messageId: string, fields: Fields = {}): Fields => ({
  type: 'assistant',
  uuid: id(n),
  parentUuid: parent,
  timestamp: at(n),
  message: {
    id: messageId,
    role: 'assistant',
    model: 'synthetic-model-a',
    content: [{ type: 'thinking', thinking: 'private thought' }],
    usage: { input_tokens: 1, output_tokens: 1 },
  },
  ...fields,
});
const transcript = (owner: string, records: unknown[]): UsageAttributionTranscript => ({
  owner,
  isMain: owner === SESSION,
  records,
});
const read = (...records: unknown[]) => extractPromptFacts([transcript(SESSION, records)]);
const facts = (...records: unknown[]) =>
  read(...records).messages.map((m) => [m.messageId, m.promptId, m.thinkingMs]);

describe('extractPromptFacts - the prompt of a message', () => {
  it('walks up to the nearest user record that names one', () => {
    const parsed = read(
      user(1, null, { promptId: P1, origin: { kind: 'human' } }),
      answer(2, id(1), 'm1'),
      { type: 'system', uuid: id(3), parentUuid: id(2) },
      answer(4, id(3), 'm2'),
      user(5, id(4), { promptId: P2 }),
      answer(6, id(5), 'm3'),
    );
    expect(parsed).toEqual({
      prompts: [
        { promptId: P1, submittedAt: at(1), origin: 'human' },
        { promptId: P2, submittedAt: at(5), origin: null },
      ],
      messages: [
        { messageId: 'm1', promptId: P1, thinkingMs: null },
        { messageId: 'm2', promptId: P1, thinkingMs: null },
        { messageId: 'm3', promptId: P2, thinkingMs: null },
      ],
    });
    expect(JSON.stringify(parsed)).not.toContain('private');
  });

  it('crosses a compaction by its logical parent', () => {
    expect(
      facts(
        user(1, null, { promptId: P1 }),
        { type: 'system', uuid: id(2), parentUuid: null, logicalParentUuid: id(1) },
        answer(3, id(2), 'm1'),
        answer(4, null, 'm2', { logicalParentUuid: id(2) }),
      ),
    ).toEqual([
      ['m1', P1, null],
      ['m2', P1, null],
    ]);
  });

  it('reaches none past a missing parent, and ends in a cycle', () => {
    expect(
      facts(
        answer(1, id(99), 'm1'),
        user(2, id(3)),
        user(3, id(2)),
        answer(4, id(3), 'm2'),
        answer(5, undefined, 'm3'),
      ),
    ).toEqual([
      ['m1', null, null],
      ['m2', null, null],
      ['m3', null, null],
    ]);
  });

  it('ignores an id that is not uuid-shaped or not on a user record', () => {
    expect(
      facts(
        user(1, null, { promptId: P1 }),
        user(2, id(1), { promptId: 'private' }),
        { type: 'system', uuid: id(3), parentUuid: id(2), promptId: P2 },
        answer(4, id(3), 'm1'),
      ),
    ).toEqual([['m1', P1, null]]);
  });

  it('takes the first prompt that any record of the message reaches', () => {
    expect(
      facts(user(1, null, { promptId: P1 }), answer(2, id(99), 'm1'), answer(3, id(1), 'm1')),
    ).toEqual([['m1', P1, null]]);
  });

  it('walks an agent transcript up to the prompt its records carry', () => {
    const { messages, prompts } = extractPromptFacts([
      transcript(SESSION, [user(1, null, { promptId: P1, origin: { kind: 'human' } })]),
      transcript('b2', [user(2, null, { promptId: P1 }), answer(3, id(2), 'm1')]),
    ]);
    expect(messages).toEqual([{ messageId: 'm1', promptId: P1, thinkingMs: null }]);
    expect(prompts).toEqual([{ promptId: P1, submittedAt: at(1), origin: 'human' }]);
  });
});

describe('extractPromptFacts - prompts', () => {
  it.each([
    ['human', 'human'],
    ['peer', 'peer'],
    ['task-notification', 'task-notification'],
    ['coordinator', 'coordinator'],
    ['auto-continuation', 'auto-continuation'],
    ['unclassified', 'unclassified'],
    ['private-new-word', 'other'],
    [7, null],
  ])('reads the origin %s as %s', (kind, origin) => {
    expect(read(user(1, null, { promptId: P1, origin: { kind } })).prompts[0]?.origin).toBe(origin);
  });

  it('dates a prompt by its first readable record', () => {
    const { prompts } = read(
      null,
      user(1, null, { promptId: P1, timestamp: 'soon' }),
      user(2, null, { promptId: P1, uuid: undefined }),
      user(3, id(1), { promptId: P1 }),
    );
    expect(prompts).toEqual([{ promptId: P1, submittedAt: at(2), origin: null }]);
  });
});

describe('extractPromptFacts - thinking', () => {
  it('adds up the records of a message and counts a repeated one once', () => {
    const first = answer(2, id(1), 'm1', { thinkingDurationMs: 1_200 });
    expect(
      facts(
        user(1, null, { promptId: P1 }),
        first,
        first,
        answer(3, id(2), 'm1', { thinkingDurationMs: 300 }),
        answer(4, id(3), 'm1'),
        answer(5, id(4), 'm2', { thinkingDurationMs: -5 }),
        answer(6, id(5), 'm3', { thinkingDurationMs: 0 }),
      ),
    ).toEqual([
      ['m1', P1, 1_500],
      ['m2', P1, null],
      ['m3', P1, 0],
    ]);
  });

  it('counts a record without an id each time', () => {
    const bare = answer(2, null, 'm1', { uuid: undefined, thinkingDurationMs: 100 });
    expect(facts(bare, bare)).toEqual([['m1', null, 200]]);
  });
});

describe('extractPromptFacts - several transcripts', () => {
  it('takes the prompt from the original when the copy of a fork, read first, lacks it', () => {
    const { messages } = extractPromptFacts(
      [
        transcript('fork', [user(1, null), answer(2, id(1), 'm1')]),
        transcript('b2', [user(1, null, { promptId: P1 }), answer(3, id(1), 'm2')]),
      ],
      new Map([['fork', 'b2']]),
    );
    expect(messages.map((m) => [m.messageId, m.promptId])).toEqual([
      ['m1', P1],
      ['m2', P1],
    ]);
  });

  it('takes the first instant of a prompt and the first origin named, in any order', () => {
    const late = user(5, null, { promptId: P1, origin: { kind: 'peer' } });
    const early = user(1, null, { promptId: P1, origin: { kind: 'human' } });
    const silent = { ...early, uuid: id(9), origin: undefined };
    const prompt = (...records: unknown[]) =>
      extractPromptFacts(records.map((record, n) => transcript(`b${n}`, [record]))).prompts;
    const expected = [{ promptId: P1, submittedAt: at(1), origin: 'human' }];
    expect(prompt(late, early)).toEqual(expected);
    expect(prompt(early, late)).toEqual(expected);
    expect(prompt(silent, early)).toEqual(expected);
    expect(prompt(early, silent)).toEqual(expected);
    const unnamed = [{ promptId: P1, submittedAt: at(1), origin: 'peer' }];
    expect(prompt(silent, late)).toEqual(unnamed);
    expect(prompt(late, silent)).toEqual(unnamed);
  });
});
