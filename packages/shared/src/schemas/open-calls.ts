/**
 * ST-2 - the tool call a working agent is inside: a recorded call with no
 * recorded answer. Served beside the rows it describes (the session list and
 * the session tree), so the status it depends on is from the same read.
 */
import { Type, type Static } from '@sinclair/typebox';
import { AgentTypeSchema, nullable } from './common';

/**
 * One row per agent whose stored status is `working` and that has at least one
 * unanswered call. An agent in any other status has no row: its call will not
 * be answered, or nobody observed that it was, and neither is "inside a tool".
 */
export const OpenToolCallSchema = Type.Object(
  {
    sessionId: Type.String(),
    agentId: Type.String(),
    agentType: nullable(AgentTypeSchema),
    subagentType: nullable(Type.String()),
    /** The spawner's short label for the agent, as on the agent node. */
    agentDescription: nullable(Type.String()),
    /** The tool of the most recently made unanswered call; NULL when unnamed. */
    tool: nullable(Type.String()),
    /** When that call was made; NULL when its record carries no readable time. */
    calledAt: nullable(Type.String()),
    /** Every unanswered call of this agent, the one above included. */
    openCount: Type.Integer({ minimum: 1 }),
    /**
     * ST-3: one of the unanswered calls asks the user a question, whichever
     * call is described above. The question itself is never stored or served.
     */
    waitingOnUser: Type.Boolean(),
    /** When the earliest open question was asked; NULL without a question or a readable time. */
    waitingSince: nullable(Type.String()),
  },
  { additionalProperties: false },
);

export type OpenToolCallDto = Static<typeof OpenToolCallSchema>;
