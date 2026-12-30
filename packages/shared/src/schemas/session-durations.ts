/**
 * `GET /api/sessions/:id/durations` - where the time of one session went
 * (LAT-1): its wall clock, and the parts of its work that carry a recorded
 * duration.
 *
 * NOT A BREAKDOWN. Every part is summed over agents that can run side by side,
 * and some parts lie inside others (retries and thinking are model time), so
 * the parts can exceed the wall clock and must not be added. For the same
 * reason there is no "rest": what is left of the wall clock is not recorded.
 *
 * NULL IS "NOT RECORDED", NEVER 0. A recorded 0 is served as 0.
 *
 * TWO SCOPES. The wall clock, model, retry and tool times are the totals of the
 * last cost record in the main transcript and end there. Thinking, hooks and
 * compactions are summed from every transcript that was read.
 */
import { Type, type Static } from '@sinclair/typebox';
import { nullable } from './common';
import { SessionPartialSchema } from './cost';

const Milliseconds = nullable(Type.Integer({ minimum: 0 }));

/** A sum over records of which only some carry a duration. */
const TimedSumSchema = Type.Object(
  {
    /** Null when no record carries a duration. */
    ms: Milliseconds,
    /** The records that carry one. */
    timed: Type.Integer({ minimum: 0 }),
    /** Every record, timed or not. */
    recorded: Type.Integer({ minimum: 0 }),
  },
  { additionalProperties: false },
);

/** `GET /api/sessions/:id/durations` response. */
export const SessionDurationsResponseSchema = Type.Object(
  {
    sessionId: Type.String(),
    /** Start to the last cost record, waiting for the user included. */
    wallMs: Milliseconds,
    /** Waiting for the model, failed attempts and the pauses before retries included. */
    modelMs: Milliseconds,
    /** The part of `modelMs` spent on failed attempts and the pauses after them. */
    retriesMs: Milliseconds,
    /** Running tools. */
    toolsMs: Milliseconds,
    /** Part of the model time, counted once per answer of the model. */
    thinking: TimedSumSchema,
    /** Hook runs; one that ran in the background records no duration. */
    hooks: TimedSumSchema,
    compactions: TimedSumSchema,
    coverage: Type.Object(
      {
        /**
         * Whether the session was read since these durations are stored. False
         * means that a null here can still be in the transcript.
         */
        readForDurations: Type.Boolean(),
        /** Why the session was read only in part; null when it was read whole. */
        partial: nullable(SessionPartialSchema),
        /**
         * Whether ingest's latest read of this session failed, so the figures are
         * from an earlier good read. Omitted when the server cannot tell.
         */
        latestIngestFailed: Type.Optional(Type.Boolean()),
      },
      { additionalProperties: false },
    ),
  },
  { additionalProperties: false },
);

export type SessionDurationsDto = Static<typeof SessionDurationsResponseSchema>;
