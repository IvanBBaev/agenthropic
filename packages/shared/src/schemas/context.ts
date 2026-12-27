/**
 * `GET /api/context` (LIM-2, 2026-12-26) - how much context each request
 * carried, per request and per agent, beside the auto-compact window that
 * applies to its model.
 *
 * WHAT "CONTEXT" IS. The input side of one API message, summed from its stored
 * usage rows: `input + cacheRead + cacheWrite`. Output is not part of it. It is
 * a sum of recorded counts, never an estimate, and it says what a request
 * carried - not what the agent holds now, nor what is left of any limit.
 *
 * WHAT THE WINDOW IS. The token count at which Claude Code compacts, as the
 * user settings file sets it for the request's model, or Claude Code's
 * documented default for that model. It is what the settings said when the
 * server started, not what applied when an older request was made, and Claude
 * Code can be told otherwise in places the server does not read (an environment
 * variable, a flag, project or managed settings). So a context above its window
 * is a fact to show, not an error.
 */
import { Type, type Static } from '@sinclair/typebox';
import { AgentTypeSchema, nullable } from './common';
import { CostCoverageSchema } from './cost';

/** The input side of one request, by what was paid for it. */
export const ContextTokensSchema = Type.Object(
  {
    input: Type.Integer({ minimum: 0 }),
    cacheRead: Type.Integer({ minimum: 0 }),
    /** Both cache-write buckets, 5-minute and 1-hour. */
    cacheWrite: Type.Integer({ minimum: 0 }),
  },
  { additionalProperties: false },
);

export type ContextTokensDto = Static<typeof ContextTokensSchema>;

export const ContextWindowSchema = Type.Object(
  {
    /**
     * Null when there is no number to compare with: auto-compact is switched
     * off (`source: 'settings'`), or no default is documented for the model
     * (`source: 'default'`).
     */
    tokens: nullable(Type.Integer({ minimum: 1 })),
    source: Type.Union([Type.Literal('settings'), Type.Literal('default')]),
  },
  { additionalProperties: false },
);

export type ContextWindowDto = Static<typeof ContextWindowSchema>;

/** One API message that carried at least one input-side token. */
export const ContextRequestSchema = Type.Object(
  {
    sessionId: Type.String(),
    /** Null when the row's agent is unknown or names no agent of the session. */
    agentId: nullable(Type.String()),
    /** Null when the transcript carried no timestamp. */
    at: nullable(Type.String()),
    model: Type.String(),
    tokens: ContextTokensSchema,
    /** `input + cacheRead + cacheWrite`. */
    context: Type.Integer({ minimum: 1 }),
    window: ContextWindowSchema,
  },
  { additionalProperties: false },
);

export type ContextRequestDto = Static<typeof ContextRequestSchema>;

/**
 * One agent of the scope. `agentId: null` is a session's unattributed usage,
 * and then the three label fields are null too.
 */
export const ContextAgentSchema = Type.Object(
  {
    sessionId: Type.String(),
    agentId: nullable(Type.String()),
    type: nullable(AgentTypeSchema),
    subagentType: nullable(Type.String()),
    description: nullable(Type.String()),
    /** Requests of this agent inside the scope. */
    requests: Type.Integer({ minimum: 1 }),
    /** Its most recent request in the scope. */
    latest: ContextRequestSchema,
    /** Its request with the most context; ties go to the most recent one. */
    largest: ContextRequestSchema,
  },
  { additionalProperties: false },
);

export type ContextAgentDto = Static<typeof ContextAgentSchema>;

export const ContextSchema = Type.Object(
  {
    /** Both null: every session, inside `from`..`until`. */
    sessionId: nullable(Type.String()),
    agentId: nullable(Type.String()),
    /** The period (start inclusive, end exclusive); null for one session, which is read whole. */
    from: nullable(Type.String()),
    until: nullable(Type.String()),
    /** All requests and agents of the scope; the two lists may hold fewer. */
    requestCount: Type.Integer({ minimum: 0 }),
    agentCount: Type.Integer({ minimum: 0 }),
    /** The request with the most context in the scope. */
    largest: nullable(ContextRequestSchema),
    /** Most recently active first, at most `limit`. */
    agents: Type.Array(ContextAgentSchema),
    /** Most recent first, at most `limit`. */
    requests: Type.Array(ContextRequestSchema),
    settings: Type.Object(
      {
        /** Whether Claude Code's user settings file was read when the server started. */
        file: Type.Union([
          Type.Literal('read'),
          Type.Literal('missing'),
          Type.Literal('unreadable'),
        ]),
        /** False when that file switches auto-compact off. */
        autoCompact: Type.Boolean(),
      },
      { additionalProperties: false },
    ),
    /** For a period: usage without a timestamp exists and is in no period. */
    untimedUsage: Type.Boolean(),
    /** What ingest could not read; absent when the server has no ingest to ask. */
    coverage: Type.Optional(CostCoverageSchema),
  },
  { additionalProperties: false },
);

export type ContextDto = Static<typeof ContextSchema>;
