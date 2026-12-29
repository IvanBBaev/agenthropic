/**
 * `GET /api/sessions/:id/git` - the pull requests linked to one session and the
 * git operations its tool results reported (DIM-2).
 *
 * TWO RECORDS, NEVER ONE TOTAL. `pullRequests` is what Claude Code linked to
 * the session; an operation of kind `pr` is what one tool result reported. Both
 * can name the same pull request, so their counts must not be added.
 *
 * WHAT WAS RECORDED, NOT WHAT RAN. A git command whose result carried no
 * operation is not here, so an empty list is not "no git was used".
 *
 * WHAT IS NOT HERE. No commit id, no commit message, no command and no address:
 * none of them is stored. The host of a pull request is not stored either.
 */
import { Type, type Static } from '@sinclair/typebox';
import { AgentTypeSchema, nullable } from './common';
import { SessionPartialSchema } from './cost';

/** One pull request Claude Code linked to the session. */
export const SessionPullRequestSchema = Type.Object(
  {
    /** `owner/name`. */
    repository: Type.String(),
    number: Type.Integer({ minimum: 1 }),
    /** The first link to the session, not when it was opened; null when not recorded. */
    linkedAt: nullable(Type.String()),
  },
  { additionalProperties: false },
);

export type SessionPullRequestDto = Static<typeof SessionPullRequestSchema>;

/** One git operation a tool result reported. A result can report several. */
export const GitOperationSchema = Type.Object(
  {
    kind: Type.Union([
      Type.Literal('branch'),
      Type.Literal('commit'),
      Type.Literal('push'),
      Type.Literal('pr'),
    ]),
    /** Claude Code's word for it (`amended`, `rebased`, `created`); null when it gave none. */
    action: nullable(Type.String()),
    occurredAt: Type.String(),
    /**
     * The branch committed to or pushed, or for kind `branch` the ref merged or
     * rebased onto. Null when it was not recorded or was not stored.
     */
    branch: nullable(Type.String()),
    /** For kind `pr` only. */
    pullRequest: nullable(
      Type.Object(
        {
          number: Type.Integer({ minimum: 1 }),
          repository: nullable(Type.String()),
        },
        { additionalProperties: false },
      ),
    ),
    /** The agent whose tool ran it; the session id for the main agent. */
    agentId: Type.String(),
    /** From the agent's own row; null when the session has no such agent stored. */
    agentType: nullable(AgentTypeSchema),
    subagentType: nullable(Type.String()),
    agentDescription: nullable(Type.String()),
  },
  { additionalProperties: false },
);

export type GitOperationDto = Static<typeof GitOperationSchema>;

/** `GET /api/sessions/:id/git` response. */
export const SessionGitResponseSchema = Type.Object(
  {
    sessionId: Type.String(),
    /** Last linked first; the first ones when `coverage.pullRequests` is larger. */
    pullRequests: Type.Array(SessionPullRequestSchema),
    /** Newest first; the newest ones when `coverage.operations` adds up to more. */
    operations: Type.Array(GitOperationSchema),
    coverage: Type.Object(
      {
        /** Why the session was read only in part; null when it was read whole. */
        partial: nullable(SessionPartialSchema),
        /** Every linked pull request, listed or not. */
        pullRequests: Type.Integer({ minimum: 0 }),
        /** Every stored operation by kind, listed or not. */
        operations: Type.Object(
          {
            branch: Type.Integer({ minimum: 0 }),
            commit: Type.Integer({ minimum: 0 }),
            push: Type.Integer({ minimum: 0 }),
            pr: Type.Integer({ minimum: 0 }),
          },
          { additionalProperties: false },
        ),
        /**
         * Whether ingest's latest read of this session failed, so the lists are
         * from an earlier good read. Omitted when the server cannot tell.
         */
        latestIngestFailed: Type.Optional(Type.Boolean()),
      },
      { additionalProperties: false },
    ),
  },
  { additionalProperties: false },
);

export type SessionGitDto = Static<typeof SessionGitResponseSchema>;
