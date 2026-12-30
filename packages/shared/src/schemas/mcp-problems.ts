/**
 * `GET /api/mcp/problems` (LAT-8, 2026-12-31) - the MCP servers that Claude Code
 * recorded as pending or failed in one period.
 *
 * WHAT IS COUNTED. A row is an observation: Claude Code names a server that stays
 * down again each time it writes the state of its tools. `sessions` is therefore
 * the main figure. The `...Times` count the namings, never connection attempts.
 *
 * WHAT IT CANNOT SAY. Only trouble is recorded. A server that is not listed has
 * no recorded problem, which is not the same as healthy: it may never have been
 * configured, used or looked at. A server that waits for a login is not a
 * failure and is not here.
 */
import { Type, type Static } from '@sinclair/typebox';
import { nullable } from './common';
import { CostCoverageSchema } from './cost';

const count = Type.Integer({ minimum: 0 });

export const McpServerProblemsSchema = Type.Object(
  {
    /** Null when the record held no name that could be stored; all such are one row. */
    server: nullable(Type.String()),
    /** Sessions it was pending or failed in; one that saw both counts once. */
    sessions: count,
    pendingSessions: count,
    failedSessions: count,
    pendingTimes: count,
    failedTimes: count,
    /** Of the last failure; null when it had no code, or when nothing failed. */
    lastErrorCode: nullable(Type.String()),
    /** The last time it was recorded as pending or failed, and the session. */
    lastAt: Type.String(),
    lastSessionId: Type.String(),
  },
  { additionalProperties: false },
);

export type McpServerProblemsDto = Static<typeof McpServerProblemsSchema>;

export const McpProblemsSchema = Type.Object(
  {
    /** The period, `from` included and `until` not. */
    from: Type.String(),
    until: Type.String(),
    /** Sessions with any problem; one with two servers down counts once. */
    sessionCount: count,
    times: count,
    /** How many servers there are, listed or not. */
    serverCount: count,
    /** Most sessions first. */
    servers: Type.Array(McpServerProblemsSchema),
    /** Sessions left out of the figures; absent when the server cannot say. */
    coverage: Type.Optional(CostCoverageSchema),
  },
  { additionalProperties: false },
);

export type McpProblemsDto = Static<typeof McpProblemsSchema>;
