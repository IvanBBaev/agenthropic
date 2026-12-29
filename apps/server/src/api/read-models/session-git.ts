/**
 * The pull requests and git operations of one session (DIM-2):
 * `GET /api/sessions/:id/git` over `session_pull_requests` and `git_operations`.
 *
 * The two tables are read and counted apart: a linked pull request and an
 * operation of kind `pr` can be the same pull request, so nothing here joins or
 * adds them. Every value was masked when it was stored.
 *
 * Read-only, uncached: every statement reads one session through an index.
 */
import type { GitOperationDto, SessionGitDto, SessionPullRequestDto } from '@agenthropic/shared';
import type { SqliteDatabase } from '../../db/connection';
import { MAX_SESSION_GIT_OPERATIONS, MAX_SESSION_PULL_REQUESTS } from '../../limits';
import { toHonesty } from './sessions';

type OperationRow = Omit<GitOperationDto, 'pullRequest'> & {
  readonly number: number | null;
  readonly repository: string | null;
};

/**
 * What git left on the session, or undefined when no session row exists (the
 * route turns that into its 404 / 409).
 */
export function getSessionGit(
  db: SqliteDatabase,
  sessionId: string,
  maxOperations: number = MAX_SESSION_GIT_OPERATIONS,
  maxPullRequests: number = MAX_SESSION_PULL_REQUESTS,
):
  | (Omit<SessionGitDto, 'coverage'> & {
      readonly coverage: Omit<SessionGitDto['coverage'], 'latestIngestFailed'>;
    })
  | undefined {
  const session = db
    .prepare('SELECT partial_reason, partial_skipped_bytes FROM sessions WHERE id = ?')
    .get(sessionId) as
    | { readonly partial_reason: string | null; readonly partial_skipped_bytes: number | null }
    | undefined;
  if (session === undefined) return undefined;

  // The total rides on every row; no row means no pull request.
  const linked = db
    .prepare(
      `SELECT repository, number, linked_at AS linkedAt, COUNT(*) OVER () AS total
         FROM session_pull_requests
        WHERE session_id = ?
        ORDER BY linked_at IS NULL, linked_at DESC, repository, number DESC
        LIMIT ?`,
    )
    .all(sessionId, maxPullRequests) as (SessionPullRequestDto & { readonly total: number })[];

  const kinds = db
    .prepare(
      'SELECT kind, COUNT(*) AS count FROM git_operations WHERE session_id = ? GROUP BY kind',
    )
    .all(sessionId) as { readonly kind: GitOperationDto['kind']; readonly count: number }[];

  const operations = db
    .prepare(
      `SELECT g.kind, g.action, g.occurred_at AS occurredAt, g.branch,
              g.pull_request_number AS number, g.pull_request_repository AS repository,
              g.agent_id AS agentId, ag.type AS agentType, ag.subagent_type AS subagentType,
              ag.description AS agentDescription
         FROM git_operations g
         LEFT JOIN agents ag ON ag.id = g.agent_id AND ag.session_id = g.session_id
        WHERE g.session_id = ?
        ORDER BY g.occurred_at DESC, g.uuid, g.kind
        LIMIT ?`,
    )
    .all(sessionId, maxOperations) as OperationRow[];

  return {
    sessionId,
    pullRequests: linked.map(({ repository, number, linkedAt }) => ({
      repository,
      number,
      linkedAt,
    })),
    operations: operations.map(({ number, repository, ...row }) => ({
      ...row,
      pullRequest: number === null ? null : { number, repository },
    })),
    coverage: {
      partial: toHonesty(session.partial_reason, session.partial_skipped_bytes, 0).partial,
      pullRequests: linked[0]?.total ?? 0,
      operations: {
        branch: 0,
        commit: 0,
        push: 0,
        pr: 0,
        ...Object.fromEntries(kinds.map(({ kind, count }) => [kind, count])),
      },
    },
  };
}
