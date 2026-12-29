/**
 * What the "Git and pull requests" panel says (DIM-2), as pure functions over
 * the `GET /api/sessions/:id/git` answer.
 */
import type { GitOperationDto, SessionGitDto } from '../../dto';
import { nameOrBlank } from '../../format';
import { countText, plural } from './tools-model';

/** `owner/name`, as GitHub writes it; a segment of dots alone would leave the path. */
const REPOSITORY = /^(?!\.+\/)[\w.-]+\/(?!\.+$)[\w.-]+$/;

/** `owner/name#7`, or `#7` when the repository was not recorded. */
export function pullRequestLabel(repository: string | null, number: number): string {
  const id = `#${countText(number)}`;
  return repository === null ? id : `${nameOrBlank(repository, 'repository')}${id}`;
}

/**
 * The address of a pull request, or null when none can be built. No address is
 * stored and neither is the host, so this is github.com's form for the
 * repository and number - checked here, because the result becomes a link.
 */
export function pullRequestHref(repository: string | null, number: number): string | null {
  if (repository === null || !REPOSITORY.test(repository)) return null;
  if (!Number.isSafeInteger(number) || number < 1) return null;
  return `https://github.com/${repository}/pull/${String(number)}`;
}

const NOUNS: Readonly<Record<GitOperationDto['kind'], string>> = {
  branch: 'branch',
  commit: 'commit',
  push: 'push',
  pr: 'pull request',
};

/** `branch merged`, `pull request created`; a plain commit is just `commit`. */
export function operationText({ kind, action }: Pick<GitOperationDto, 'kind' | 'action'>): string {
  const noun = NOUNS[kind];
  return action === null || action === 'committed'
    ? noun
    : `${noun} ${nameOrBlank(action, 'action')}`;
}

/** The branch of an operation that is not on a pull request. */
export function branchText(branch: string | null): string {
  return branch === null ? 'not recorded' : nameOrBlank(branch, 'branch name');
}

/** How many operations are stored for the session, listed or not. */
export function operationTotal({ operations }: SessionGitDto['coverage']): number {
  return operations.branch + operations.commit + operations.push + operations.pr;
}

/** Whether the session has anything for the panel to show. */
export function hasGitRecords(git: SessionGitDto): boolean {
  return git.coverage.pullRequests > 0 || operationTotal(git.coverage) > 0;
}

/**
 * The line under the heading: the linked pull requests and the operations as
 * two statements, never as one number - both can name the same pull request.
 */
export function gitSummaryText({ coverage }: SessionGitDto): string {
  const { branch, commit, push, pr } = coverage.operations;
  const linked =
    coverage.pullRequests === 0
      ? 'No pull request is linked to this session.'
      : `${plural(coverage.pullRequests, 'pull request', 'pull requests')} linked to this session.`;
  const kinds = [
    [commit, 'commit', 'commits'],
    [push, 'push', 'pushes'],
    [branch, 'merge or rebase', 'merges or rebases'],
    [pr, 'pull request action', 'pull request actions'],
  ] as const;
  const total = operationTotal(coverage);
  const operations =
    total === 0
      ? 'No git operation is recorded, which does not mean that none ran.'
      : `${plural(total, 'git operation', 'git operations')} recorded: ${kinds
          .filter(([count]) => count > 0)
          .map(([count, one, many]) => plural(count, one, many))
          .join(', ')}.`;
  return `${linked} ${operations}`;
}

/** Said over a list the server cut, or null when it is whole. */
export function cutText(listed: number, total: number, order: string): string | null {
  return listed < total
    ? `Only the ${order} ${countText(listed)} of ${countText(total)} are listed.`
    : null;
}
