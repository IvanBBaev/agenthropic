/**
 * The words and the link of the "Git and pull requests" panel (DIM-2). The link
 * is the part that must not be loose: only a repository and a number that can
 * be nothing else become an address.
 */
import { describe, expect, it } from 'vitest';
import {
  branchText,
  cutText,
  gitSummaryText,
  hasGitRecords,
  operationText,
  pullRequestHref,
  pullRequestLabel,
} from '../src/views/session/git-model';
import { gitOperation, sessionGit } from './fixtures';

const pull = { repository: 'example-org/gadgets', number: 7, linkedAt: null };

describe('pullRequestHref', () => {
  it('builds the github.com address from repository and number', () => {
    expect(pullRequestHref('example-org/gadgets.js', 7)).toBe(
      'https://github.com/example-org/gadgets.js/pull/7',
    );
  });

  it.each([
    null,
    '',
    'gadgets',
    '../gadgets',
    'example-org/..',
    'a/b/c',
    'example-org/gadgets?x=1',
    'example-org/gadgets#x',
    'evil.example/x@y',
    'javascript:alert(1)/x',
    'example-org/gadgets\n',
  ])('builds none from the repository %j', (repository) => {
    expect(pullRequestHref(repository, 7)).toBeNull();
  });

  it.each([0, -1, 1.5, NaN, Infinity, 2 ** 53])('builds none from the number %s', (number) => {
    expect(pullRequestHref('example-org/gadgets', number)).toBeNull();
  });
});

describe('the words', () => {
  it('names a pull request with its repository, or by number alone', () => {
    expect(pullRequestLabel('example-org/gadgets', 7)).toBe('example-org/gadgets#7');
    expect(pullRequestLabel(null, 7)).toBe('#7');
  });

  it.each([
    ['commit', 'committed', 'commit'],
    ['commit', 'cherry-picked', 'commit cherry-picked'],
    ['push', null, 'push'],
    ['branch', 'rebased', 'branch rebased'],
    ['pr', 'created', 'pull request created'],
    ['pr', 'something-new', 'pull request something-new'],
  ] as const)('says %s / %s as "%s"', (kind, action, expected) => {
    expect(operationText({ kind, action })).toBe(expected);
  });

  it('says that a branch was not recorded', () => {
    expect(branchText('origin/main')).toBe('origin/main');
    expect(branchText(null)).toBe('not recorded');
  });

  it('says that a list was cut, and nothing over a whole one', () => {
    expect(cutText(500, 612, 'newest')).toBe('Only the newest 500 of 612 are listed.');
    expect(cutText(3, 3, 'newest')).toBeNull();
  });
});

describe('the summary', () => {
  it('states the two counts apart, and only the kinds that occurred', () => {
    const operations = [
      gitOperation(),
      gitOperation(),
      gitOperation({ kind: 'push', action: null }),
      gitOperation({ kind: 'pr', action: 'created' }),
    ];
    expect(gitSummaryText(sessionGit({ pullRequests: [pull], operations }))).toBe(
      '1 pull request linked to this session. ' +
        '4 git operations recorded: 2 commits, 1 push, 1 pull request action.',
    );
    expect(gitSummaryText(sessionGit({ operations: [gitOperation({ kind: 'branch' })] }))).toBe(
      'No pull request is linked to this session. 1 git operation recorded: 1 merge or rebase.',
    );
  });

  it('does not take "none recorded" for "none ran"', () => {
    expect(gitSummaryText(sessionGit({ pullRequests: [pull] }))).toBe(
      '1 pull request linked to this session. ' +
        'No git operation is recorded, which does not mean that none ran.',
    );
  });

  it('knows a session with neither', () => {
    expect(hasGitRecords(sessionGit())).toBe(false);
    expect(hasGitRecords(sessionGit({ pullRequests: [pull] }))).toBe(true);
    expect(hasGitRecords(sessionGit({ operations: [gitOperation()] }))).toBe(true);
  });
});
