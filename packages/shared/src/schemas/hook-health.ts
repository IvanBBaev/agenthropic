/**
 * `GET /api/hooks/health` (HK-1, 2026-12-29) - how the hooks of Claude Code
 * ran: how many, how they ended and how long they took.
 *
 * WHAT IS COUNTED. Each hook run Claude Code recorded in a transcript. A hook is
 * known by the base name of its script and nothing else: no command line, no
 * output and no message is stored or served.
 *
 * WHAT IS MISSING. An asynchronous run records neither its script nor its
 * duration, so it is a group of its own and never a run of zero milliseconds. A
 * synchronous run without a label is one whose record named no script. `time`
 * sums only the runs that recorded a duration; `time.runs` says how many did.
 *
 * WHAT THE TIME IS. A sum over runs. Hooks of one event, and agents beside one
 * another, run at the same time, so it can be more than the time anybody waited.
 */
import { Type, type Static } from '@sinclair/typebox';
import { nullable } from './common';
import { CostCoverageSchema } from './cost';

/** Time spent by the `runs` that recorded a duration. */
export const HookTimeSchema = Type.Object(
  {
    ms: Type.Integer({ minimum: 0 }),
    runs: Type.Integer({ minimum: 0 }),
  },
  { additionalProperties: false },
);

export type HookTimeDto = Static<typeof HookTimeSchema>;

/**
 * How a set of runs ended. The three outcomes add up to less than `runs` when an
 * asynchronous run recorded no exit code. `timedOut` runs are among the
 * `cancelled` ones.
 */
const outcomeCounts = {
  runs: Type.Integer({ minimum: 0 }),
  succeeded: Type.Integer({ minimum: 0 }),
  errors: Type.Integer({ minimum: 0 }),
  cancelled: Type.Integer({ minimum: 0 }),
  timedOut: Type.Integer({ minimum: 0 }),
  time: HookTimeSchema,
};

/** The runs of one hook on one event that ended with one exit code. */
export const HookGroupSchema = Type.Object(
  {
    /** The script's base name; null when the record named none, as on every async run. */
    label: nullable(Type.String()),
    event: nullable(Type.String()),
    isAsync: Type.Boolean(),
    /** Null when the runs recorded none, as every cancelled run. */
    exitCode: nullable(Type.Integer()),
    ...outcomeCounts,
    sessions: Type.Integer({ minimum: 1 }),
    lastAt: Type.String(),
  },
  { additionalProperties: false },
);

export type HookGroupDto = Static<typeof HookGroupSchema>;

export const HookSessionSchema = Type.Object(
  {
    sessionId: Type.String(),
    /** The session's project; null when the session is not stored. */
    project: nullable(Type.String()),
    ...outcomeCounts,
    lastAt: Type.String(),
  },
  { additionalProperties: false },
);

export type HookSessionDto = Static<typeof HookSessionSchema>;

/** One tool call and the hooks that ran before and after it. */
export const HookToolCallSchema = Type.Object(
  {
    toolUseId: Type.String(),
    sessionId: Type.String(),
    agentId: Type.String(),
    /** Null when the call itself is not stored, or was stored without a name. */
    toolName: nullable(Type.String()),
    runs: Type.Integer({ minimum: 0 }),
    errors: Type.Integer({ minimum: 0 }),
    time: HookTimeSchema,
    lastAt: Type.String(),
  },
  { additionalProperties: false },
);

export type HookToolCallDto = Static<typeof HookToolCallSchema>;

export const HookHealthSchema = Type.Object(
  {
    /** The one session read whole; null when a period was read. */
    sessionId: nullable(Type.String()),
    /** The project the period was narrowed to; null for every project. */
    project: nullable(Type.String()),
    /** The period, `from` included and `until` not; null for one session. */
    from: nullable(Type.String()),
    until: nullable(Type.String()),
    ...outcomeCounts,
    asyncRuns: Type.Integer({ minimum: 0 }),
    /** Synchronous runs whose record named no script. */
    unnamedRuns: Type.Integer({ minimum: 0 }),
    /** How many groups there are, listed or not. */
    groupCount: Type.Integer({ minimum: 0 }),
    sessionCount: Type.Integer({ minimum: 0 }),
    /** Tool calls that a hook with a recorded duration ran for, and that time. */
    toolCallCount: Type.Integer({ minimum: 0 }),
    toolCallTime: HookTimeSchema,
    /** Most errors first, then most runs. */
    groups: Type.Array(HookGroupSchema),
    /** Most hook time first. */
    sessions: Type.Array(HookSessionSchema),
    /** Most hook time first; only calls with a recorded duration. */
    toolCalls: Type.Array(HookToolCallSchema),
    /** Sessions left out of the figures; absent when the server cannot say. */
    coverage: Type.Optional(CostCoverageSchema),
  },
  { additionalProperties: false },
);

export type HookHealthDto = Static<typeof HookHealthSchema>;
