/**
 * `GET /api/tools/latency` (LAT-2, 2026-12-30) - how long tool calls took, per
 * tool, and the slowest of them.
 *
 * WHAT THE TIME IS. From the record that made the call to the record that
 * carried its result. It includes the wait for a permission, and a tool sent to
 * the background answers at once, so its time is the launch and not the work.
 *
 * THE PERCENTILE RULE is the nearest rank: the n times of a tool are sorted and
 * the p-th percentile is the one at position `ceil(p * n / 100)`, counted from 1.
 * Every figure is therefore the time of a real call and never an average of two.
 * With fewer than 20 timed calls the 95th percentile is the longest one.
 *
 * WHAT IS NOT TIMED. A call without a result (`withoutResult`) and a call whose
 * result has no usable time (`untimed`) are counted and never timed as zero:
 * `calls = timed + withoutResult + untimed`. A call without a start time belongs
 * to no period; `undated` counts those of the sessions active in this one.
 */
import { Type, type Static } from '@sinclair/typebox';
import { nullable } from './common';
import { CostCoverageSchema } from './cost';

const count = Type.Integer({ minimum: 0 });

const callCounts = {
  calls: count,
  timed: count,
  /** Still running, interrupted, or the session ended first. */
  withoutResult: count,
  /** A result was recorded, but not when, or as earlier than the call. */
  untimed: count,
};

export const ToolLatencyRowSchema = Type.Object(
  {
    /** Null when the call's record held no name that could be stored. */
    toolName: nullable(Type.String()),
    ...callCounts,
    /** The three times are null when no call was timed. */
    p50Ms: nullable(count),
    p95Ms: nullable(count),
    longestMs: nullable(count),
  },
  { additionalProperties: false },
);

export type ToolLatencyRowDto = Static<typeof ToolLatencyRowSchema>;

export const SlowToolCallSchema = Type.Object(
  {
    toolUseId: Type.String(),
    toolName: nullable(Type.String()),
    sessionId: Type.String(),
    /** The session's project; null when the session is not stored. */
    project: nullable(Type.String()),
    /** The session's own id for its main agent. */
    agentId: Type.String(),
    calledAt: Type.String(),
    durationMs: count,
  },
  { additionalProperties: false },
);

export type SlowToolCallDto = Static<typeof SlowToolCallSchema>;

export const ToolLatencySchema = Type.Object(
  {
    /** The project the period was narrowed to; null for every project. */
    project: nullable(Type.String()),
    /** The period the calls were made in, `from` included and `until` not. */
    from: Type.String(),
    until: Type.String(),
    ...callCounts,
    undated: count,
    /** How many tools there are, listed or not. */
    toolCount: count,
    /** Most calls first. */
    tools: Type.Array(ToolLatencyRowSchema),
    /** The longest timed calls of all tools, longest first. */
    slowest: Type.Array(SlowToolCallSchema),
    /** Sessions left out of the figures; absent when the server cannot say. */
    coverage: Type.Optional(CostCoverageSchema),
  },
  { additionalProperties: false },
);

export type ToolLatencyDto = Static<typeof ToolLatencySchema>;
