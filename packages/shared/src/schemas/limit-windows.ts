/**
 * `GET /api/limits/windows` (LIM-4, 2026-12-29) - the five-hour and the
 * seven-day usage window that is open now, and what this machine used in it.
 *
 * WHAT IS OBSERVED AND WHAT IS NOT. Claude Code records a reset time when a
 * limit refuses a request and when `/usage` is run. While that time is ahead,
 * the window is `observed`. After it, the next windows are worked out from the
 * usage on record, and such a window is `estimated`.
 *
 * WHAT IS NOT HERE. No limit and no remaining share: neither is recorded. The
 * percentages in `snapshot` are the ones `/usage` printed, at the time it
 * printed them; they are never carried forward.
 */
import { Type, type Static } from '@sinclair/typebox';
import { nullable } from './common';
import { CostCoverageSchema } from './cost';
import { ThroughputTokensSchema } from './throughput';

/** The recorded reset time a window is worked out from. */
export const LimitAnchorSchema = Type.Object(
  {
    resetsAt: Type.String(),
    /** When Claude Code recorded it. */
    seenAt: Type.String(),
    source: Type.Union([Type.Literal('refusal'), Type.Literal('usage_command')]),
  },
  { additionalProperties: false },
);

export type LimitAnchorDto = Static<typeof LimitAnchorSchema>;

export const LimitWindowSchema = Type.Object(
  {
    window: Type.Union([Type.Literal('five_hour'), Type.Literal('seven_day')]),
    /**
     * `idle`: nothing was used since the last window ended, so none is open.
     * `unknown`: no reset time is recorded and none can be worked out.
     */
    state: Type.Union([
      Type.Literal('observed'),
      Type.Literal('estimated'),
      Type.Literal('idle'),
      Type.Literal('unknown'),
    ]),
    /** These two and `usage` are null exactly when `state` is `idle` or `unknown`. */
    startsAt: nullable(Type.String()),
    resetsAt: nullable(Type.String()),
    /** Null when no usable reset time is recorded for this window. */
    anchor: nullable(LimitAnchorSchema),
    /** Recorded on this machine from `startsAt` to `at`. */
    usage: nullable(
      Type.Object(
        {
          tokens: ThroughputTokensSchema,
          requests: Type.Integer({ minimum: 0 }),
        },
        { additionalProperties: false },
      ),
    ),
  },
  { additionalProperties: false },
);

export type LimitWindowDto = Static<typeof LimitWindowSchema>;

/** One line of a `/usage` answer. */
export const LimitSnapshotRowSchema = Type.Object(
  {
    kind: Type.String(),
    group: nullable(Type.String()),
    /** The model a limit is scoped to, or null when it is not scoped. */
    scopeModel: nullable(Type.String()),
    percent: Type.Number({ minimum: 0 }),
    resetsAt: nullable(Type.String()),
  },
  { additionalProperties: false },
);

export type LimitSnapshotRowDto = Static<typeof LimitSnapshotRowSchema>;

export const LimitWindowsSchema = Type.Object(
  {
    /** The instant the windows are worked out for. */
    at: Type.String(),
    /** Always both, the five-hour one first. */
    windows: Type.Array(LimitWindowSchema, { minItems: 2, maxItems: 2 }),
    /** The latest `/usage` answer on record at `at`, or null when there is none. */
    snapshot: nullable(
      Type.Object(
        { at: Type.String(), limits: Type.Array(LimitSnapshotRowSchema, { minItems: 1 }) },
        { additionalProperties: false },
      ),
    ),
    /** Some usage is stored without a time, so it is in no window. */
    untimedUsage: Type.Boolean(),
    /** What ingest could not read; absent when the server has no ingest to ask. */
    coverage: Type.Optional(CostCoverageSchema),
  },
  { additionalProperties: false },
);

export type LimitWindowsDto = Static<typeof LimitWindowsSchema>;
