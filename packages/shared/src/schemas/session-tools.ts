/**
 * `GET /api/sessions/:id/tools` - which tools each agent of one session
 * called, and how the calls ended (2026-12-23). Counters only.
 *
 * WHAT A CALL IS. One `tool_use` block in an agent's transcript, counted once
 * however often the transcript repeats it, under the agent whose transcript
 * holds it. Its outcome is the `tool_result` block that answers it, when one
 * was written.
 *
 * A MISSING FLAG IS NOT FALSE. Claude Code does not write every outcome fact
 * for every call, so each counter that depends on one comes with the count of
 * calls that recorded it:
 *
 * - `errors` counts results flagged `is_error: true`; `errorFlagMissing`
 *   counts results that carried no `is_error` at all - neither an error nor a
 *   success on the record.
 * - `interrupted` counts results whose detail said `interrupted: true`;
 *   `interruptFlagRecorded` counts the results whose detail carried the flag
 *   either way. Most tools never write it, so `interrupted: 0` alone says
 *   nothing; `0` of `interruptFlagRecorded` does.
 * - `timedOut` counts results whose detail recorded a timeout
 *   (`timedOutAfterMs`); `detailMissing` counts results that carried no detail
 *   this call could be sure was its own, so whether they timed out (or were
 *   interrupted) is not on the record.
 * - `noResult` counts calls no transcript answers: still running, or the
 *   session ended mid-call. That is "no result recorded", never a failure.
 *
 * WHAT IS NOT HERE. No input, no output, no error text, no file path, no
 * command, no call id: the table behind this route stores the tool's name, the
 * call's instant and the outcome flags, and nothing else.
 */
import { Type, type Static } from '@sinclair/typebox';
import { AgentTypeSchema, nullable } from './common';
import { SessionPartialSchema } from './cost';

/** The counters of one tool, one agent or the whole session. */
export const ToolCallCountsSchema = Type.Object(
  {
    /** Distinct calls. */
    calls: Type.Integer({ minimum: 0 }),
    /** Calls no transcript of the session answers. Not failures. */
    noResult: Type.Integer({ minimum: 0 }),
    /** Answered calls whose result said `is_error: true`. */
    errors: Type.Integer({ minimum: 0 }),
    /** Answered calls whose result carried no `is_error` flag. */
    errorFlagMissing: Type.Integer({ minimum: 0 }),
    /** Answered calls whose result detail said `interrupted: true`. */
    interrupted: Type.Integer({ minimum: 0 }),
    /** Answered calls whose result detail carried an `interrupted` flag, true or false. */
    interruptFlagRecorded: Type.Integer({ minimum: 0 }),
    /** Answered calls whose result detail recorded a timeout. */
    timedOut: Type.Integer({ minimum: 0 }),
    /** Answered calls with no result detail of their own on the record. */
    detailMissing: Type.Integer({ minimum: 0 }),
  },
  { additionalProperties: false },
);

export type ToolCallCountsDto = Static<typeof ToolCallCountsSchema>;

/** One tool of one agent. */
export const AgentToolSchema = Type.Object(
  {
    /**
     * The tool's name as the transcript wrote it (MCP tools read
     * `mcp__<server>__<tool>`). Null groups the calls whose name could not be
     * stored: not a string, blank, too long, outside the name alphabet, or
     * shaped like a credential. It is never a guess at what the tool was.
     */
    tool: nullable(Type.String()),
    ...ToolCallCountsSchema.properties,
  },
  { additionalProperties: false },
);

export type AgentToolDto = Static<typeof AgentToolSchema>;

/** One agent with at least one recorded call. */
export const AgentToolsSchema = Type.Object(
  {
    /** The agent's id; the session id for the main agent. */
    agentId: Type.String(),
    /** The agent row's `type` / `subagent_type` / description; null when not recorded. */
    agentType: nullable(AgentTypeSchema),
    subagentType: nullable(Type.String()),
    agentDescription: nullable(Type.String()),
    /** The agent's own calls, summed over `tools`. */
    totals: ToolCallCountsSchema,
    /** Most calls first, then by name; the unnamed group last. */
    tools: Type.Array(AgentToolSchema),
  },
  { additionalProperties: false },
);

export type AgentToolsDto = Static<typeof AgentToolsSchema>;

/** `GET /api/sessions/:id/tools` response. */
export const SessionToolsResponseSchema = Type.Object(
  {
    sessionId: Type.String(),
    /** Every call of the session, summed over `agents`. */
    totals: ToolCallCountsSchema,
    /** Distinct tool names over the whole session; the unnamed group is not one. */
    toolCount: Type.Integer({ minimum: 0 }),
    /** The main agent first, then subagents by first call; an agent with no call is not listed. */
    agents: Type.Array(AgentToolsSchema),
    coverage: Type.Object(
      {
        /**
         * Why the session was read only in part (see `SessionPartialSchema`):
         * a skipped main transcript took its calls with it. Null when the
         * whole session was read.
         */
        partial: nullable(SessionPartialSchema),
        /** Calls in the unnamed group, over the whole session. */
        unnamedCalls: Type.Integer({ minimum: 0 }),
        /**
         * Whether ingest's LATEST read of this session failed, so these counts
         * are from an earlier good read and may be behind the transcript.
         * Omitted when the server has no ingest seam to ask.
         */
        latestIngestFailed: Type.Optional(Type.Boolean()),
      },
      { additionalProperties: false },
    ),
  },
  { additionalProperties: false },
);

export type SessionToolsDto = Static<typeof SessionToolsResponseSchema>;
