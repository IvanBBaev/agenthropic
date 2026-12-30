/**
 * `GET /api/tools/denials` (LAT-9, 2026-12-31) - the tool calls that were refused
 * in one period, by who refused them and by tool, and the latest of them.
 *
 * REFUSED IS NOT "DID NOT RUN". Claude Code also records a call that was
 * interrupted or cancelled. Nobody refused those, so they are counted apart
 * (`interrupted`, `cancelled`), are never part of `refused` and are not listed.
 *
 * WHO REFUSED. A hook's refusal is recorded as a permission rule decided by a
 * hook; it is counted under `hook` and not under `rule`. A kind of refusal that
 * this version does not know is stored, counted and served as `other`.
 *
 * WHAT IS NOT KNOWN. The reason for a refusal is not stored. A refusal whose call
 * is not stored has no tool name and is still counted. A session that was not read
 * since refusals are stored has none here, which is not zero: `sessionsNotRecorded`.
 */
import { Type, type Static } from '@sinclair/typebox';
import { nullable } from './common';
import { CostCoverageSchema } from './cost';

const count = Type.Integer({ minimum: 0 });

/** `refused = rule + hook + user + autoMode + autoModeUnavailable + other`. */
const denialCounts = {
  refused: count,
  /** A permission rule, when the record does not name a hook. */
  rule: count,
  hook: count,
  user: count,
  autoMode: count,
  /** Auto mode could not check the call, so it did not run. */
  autoModeUnavailable: count,
  other: count,
  interrupted: count,
  cancelled: count,
};

export const ToolDenialRowSchema = Type.Object(
  {
    /** Null when the call is not stored, or its record held no usable name. */
    toolName: nullable(Type.String()),
    ...denialCounts,
  },
  { additionalProperties: false },
);

export type ToolDenialRowDto = Static<typeof ToolDenialRowSchema>;

export const ToolRefusalSchema = Type.Object(
  {
    /** The id of the record that says so. */
    uuid: Type.String(),
    refusedAt: Type.String(),
    by: Type.Union([
      Type.Literal('rule'),
      Type.Literal('hook'),
      Type.Literal('user'),
      Type.Literal('autoMode'),
      Type.Literal('autoModeUnavailable'),
      Type.Literal('other'),
    ]),
    toolName: nullable(Type.String()),
    sessionId: Type.String(),
    /** The session's own id for its main agent. */
    agentId: Type.String(),
  },
  { additionalProperties: false },
);

export type ToolRefusalDto = Static<typeof ToolRefusalSchema>;

export const ToolDenialsSchema = Type.Object(
  {
    /** The period of the refusals, `from` included and `until` not. */
    from: Type.String(),
    until: Type.String(),
    ...denialCounts,
    /** Sessions with at least one refused call. */
    sessionCount: count,
    /** Sessions active in the period whose refusals were never read. */
    sessionsNotRecorded: count,
    /** How many tools there are, listed or not. */
    toolCount: count,
    /** Most refused calls first. */
    tools: Type.Array(ToolDenialRowSchema),
    /** The refused calls, latest first. */
    latest: Type.Array(ToolRefusalSchema),
    /** Sessions left out of the figures; absent when the server cannot say. */
    coverage: Type.Optional(CostCoverageSchema),
  },
  { additionalProperties: false },
);

export type ToolDenialsDto = Static<typeof ToolDenialsSchema>;
