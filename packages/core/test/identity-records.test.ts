/**
 * Identity records of a session (2026-12-26): custom title, agent name, linked
 * pull requests and git operations. Titles verbatim, everything else reduced to
 * enumerated fields; unreadable records counted, never thrown. Every record
 * below is synthetic.
 */
import { describe, expect, it } from 'vitest';
import {
  branchLabel,
  extractIdentityRecords,
  type IdentityTranscript,
} from '../src/parser/identity-records';

const OP_1 = '00000001-0000-4000-8000-000000000000';
const OP_2 = '00000002-0000-4000-8000-000000000000';
const OP_3 = '00000003-0000-4000-8000-000000000000';

const SESSION = 'e0e0e0e0-1111-4222-8333-444444444444';
const AGENT = 'a1a1a1a1';
const FORK = 'b2b2b2b2';
const AT = '2026-12-20T10:00:00.000Z';
const LATER = '2026-12-20T11:00:00.000Z';

const transcript = (owner: string, records: unknown[]): IdentityTranscript => ({
  owner,
  isMain: owner === SESSION,
  records,
});
const main = (...records: unknown[]) => extractIdentityRecords([transcript(SESSION, records)]);

const title = (customTitle: unknown) => ({ type: 'custom-title', sessionId: SESSION, customTitle });
const name = (agentName: unknown) => ({ type: 'agent-name', sessionId: SESSION, agentName });
const link = (over: Record<string, unknown> = {}) => ({
  type: 'pr-link',
  sessionId: SESSION,
  prNumber: 7,
  prRepository: 'example-org/widgets',
  prUrl: 'https://github.com/example-org/widgets/pull/7',
  timestamp: AT,
  ...over,
});
/** A synthetic tool result that performed `gitOperation`. */
const git = (gitOperation: unknown, over: Record<string, unknown> = {}) => ({
  type: 'user',
  uuid: OP_1,
  timestamp: AT,
  toolUseResult: { stdout: 'private output', gitOperation },
  ...over,
});
const only = (gitOperation: unknown) => main(git(gitOperation)).gitOperations[0];

const EMPTY = {
  customTitle: null,
  agentName: null,
  pullRequests: [],
  gitOperations: [],
  unreadableNames: 0,
  unreadableLinks: 0,
  unreadableOperations: 0,
};

describe('extractIdentityRecords: title and name', () => {
  it('reports nothing for a session without such records', () => {
    expect(extractIdentityRecords([])).toEqual(EMPTY);
    expect(
      main(null, 'text', [], { type: 'user' }, { type: 'user', toolUseResult: 'text' }),
    ).toEqual(EMPTY);
  });

  it('keeps the last usable value of each, verbatim', () => {
    const raw = '  Second\ttitle ';
    const result = main(title('First'), name('one'), title(raw), name('two'));
    expect(result).toEqual({ ...EMPTY, customTitle: raw, agentName: 'two' });
  });

  it('counts a value nobody could see and keeps the earlier one', () => {
    const result = main(title('Kept'), title('  '), title(42), name(undefined));
    expect(result).toEqual({ ...EMPTY, customTitle: 'Kept', unreadableNames: 3 });
  });

  it('does not let a value of only invisible characters replace a visible one', () => {
    const invisible = '\u200b\u2060 \u202e\u0007\u2028\u3164\ufe0f';
    const result = main(title('Kept'), name('kept'), title(invisible), name(invisible));
    expect(result).toEqual({
      ...EMPTY,
      customTitle: 'Kept',
      agentName: 'kept',
      unreadableNames: 2,
    });
  });

  it('reads them from the main transcript only', () => {
    const records = [title('Subagent title'), name('subagent'), title('')];
    expect(extractIdentityRecords([transcript(AGENT, records)])).toEqual(EMPTY);
  });
});

describe('extractIdentityRecords: linked pull requests', () => {
  it('keeps one entry per repository and number, with the first instant and no URL', () => {
    const result = main(
      link(),
      link({ timestamp: LATER }),
      link({ prNumber: 8, timestamp: LATER }),
      link({ prRepository: 'example-org/gadgets' }),
    );
    expect(result.pullRequests).toEqual([
      { repository: 'example-org/widgets', number: 7, linkedAt: AT },
      { repository: 'example-org/widgets', number: 8, linkedAt: LATER },
      { repository: 'example-org/gadgets', number: 7, linkedAt: AT },
    ]);
  });

  it('takes the first readable instant, and null when there is none', () => {
    const undated = link({ timestamp: 'yesterday' });
    expect(main(undated).pullRequests[0]?.linkedAt).toBeNull();
    expect(main(undated, link({ timestamp: LATER })).pullRequests).toEqual([
      { repository: 'example-org/widgets', number: 7, linkedAt: LATER },
    ]);
  });

  it.each([
    { prRepository: 'https://user:secret@example.com/org/widgets' },
    { prRepository: 'widgets' },
    { prRepository: null },
    { prNumber: 0 },
    { prNumber: 1.5 },
    { prNumber: '7' },
  ])('counts a link that does not name a pull request: %j', (over) => {
    expect(main(link(over))).toEqual({ ...EMPTY, unreadableLinks: 1 });
  });
});

describe('extractIdentityRecords: git operations', () => {
  const NO_FACTS = {
    uuid: OP_1,
    agentId: null,
    occurredAt: AT,
    action: null,
    branch: null,
    pullRequestNumber: null,
    pullRequestRepository: null,
  };

  it('reads a branch, a commit and a push, without the commit id', () => {
    expect(only({ branch: { action: 'merged', ref: 'origin/main' } })).toEqual({
      ...NO_FACTS,
      kind: 'branch',
      action: 'merged',
      branch: 'origin/main',
    });
    expect(only({ commit: { kind: 'amended', sha: 'abc1234', branch: 'feat/x' } })).toEqual({
      ...NO_FACTS,
      kind: 'commit',
      action: 'amended',
      branch: 'feat/x',
    });
    expect(only({ push: { branch: 'feat/x' } })).toEqual({
      ...NO_FACTS,
      kind: 'push',
      branch: 'feat/x',
    });
  });

  it('reads a pull request as repository and number', () => {
    const url = 'https://user:secret@github.com/example-org/widgets/pull/9?token=secret';
    const result = main(git({ pr: { action: 'created', number: 9, url } }));
    expect(result.gitOperations).toEqual([
      {
        ...NO_FACTS,
        kind: 'pr',
        action: 'created',
        pullRequestNumber: 9,
        pullRequestRepository: 'example-org/widgets',
      },
    ]);
    expect(JSON.stringify(result)).not.toContain('secret');
  });

  it.each([
    undefined,
    'not a url',
    'https://github.com/example-org/widgets/pull/10',
    'https://github.com/example-org/widgets/issues/9',
    'https://github.com/example-org/wid%20gets/pull/9',
  ])('leaves the repository null when the URL is not that pull request: %s', (url) => {
    expect(only({ pr: { action: 'closed', number: 9, url } })).toMatchObject({
      pullRequestNumber: 9,
      pullRequestRepository: null,
    });
  });

  it('never takes text for an action', () => {
    expect(only({ branch: { action: 'merged with a message', ref: 'main' } })?.action).toBeNull();
    expect(only({ commit: { kind: 3 } })).toMatchObject({ action: null, branch: null });
  });

  it('keeps both operations of one record', () => {
    const result = main(git({ commit: { kind: 'committed' }, push: { branch: 'main' } }));
    expect(result.gitOperations.map(({ uuid, kind }) => [uuid, kind])).toEqual([
      [OP_1, 'commit'],
      [OP_1, 'push'],
    ]);
  });

  it('counts operations it cannot read and keeps the rest of the record', () => {
    const result = main(
      git({ push: { branch: 'main' }, tag: { name: 'v1' }, commit: 'text', pr: { number: -1 } }),
      git({ push: {}, commit: {} }, { uuid: ' ' }),
      git({ push: {} }, { uuid: OP_2, timestamp: 'yesterday' }),
      git({ push: {} }, { uuid: OP_3, timestamp: undefined }),
    );
    expect(result.gitOperations).toHaveLength(1);
    expect(result.unreadableOperations).toBe(7);
  });

  it('attributes a subagent operation to its transcript and drops a repeated record', () => {
    const push = git({ push: { branch: 'main' } });
    const own = git({ push: { branch: 'main' } }, { uuid: OP_2 });
    const result = extractIdentityRecords([
      transcript(SESSION, [push, push]),
      transcript(AGENT, [push, own]),
    ]);
    expect(result.gitOperations.map(({ uuid, agentId }) => [uuid, agentId])).toEqual([
      [OP_1, null],
      [OP_2, AGENT],
    ]);
  });

  it('leaves a copied record to the resolved parent of an inline fork', () => {
    const copied = git({ push: { branch: 'main' } });
    const own = git({ push: { branch: 'main' } }, { uuid: OP_2 });
    // The fork is read first, so only the parent rule can settle the owner.
    const transcripts = [transcript(FORK, [copied, own]), transcript(AGENT, [null, copied])];
    const owners = (parents?: ReadonlyMap<string, string>) =>
      extractIdentityRecords(transcripts, parents).gitOperations.map(({ uuid, agentId }) => [
        uuid,
        agentId,
      ]);
    expect(owners(new Map([[FORK, AGENT]]))).toEqual([
      [OP_2, FORK],
      [OP_1, AGENT],
    ]);
    expect(owners(new Map([[FORK, 'missing']]))).toEqual([
      [OP_1, FORK],
      [OP_2, FORK],
    ]);
  });
});

describe('branchLabel', () => {
  it.each(['main', 'feat/x-1', 'origin/release_2.0', 'deps/@types/node', 'fix#12', 'клон'])(
    'keeps a branch name: %s',
    (value) => {
      expect(branchLabel(value)).toBe(value);
    },
  );

  it.each([
    'HEAD',
    'abc1234',
    'main..topic',
    '--no-ff',
    '$(cat branch.txt)',
    'main 2>&1',
    'https://user:secret@example.com/org/widgets.git',
    'git@example.com:org/widgets.git',
    '',
    'x'.repeat(256),
    null,
  ])('refuses what cannot name a branch: %s', (value) => {
    expect(branchLabel(value)).toBeNull();
  });
});
