/**
 * `GET /api/hooks/delivery` (HK-2, 2026-12-29) - do this dashboard's own hooks
 * reach the dashboard? Runs recorded in transcripts beside events received.
 *
 * `received` IS EXACT: the receiver's log, which nothing deletes. It is not the
 * `events` table, whose old rows expire.
 *
 * `runs` IS AN UPPER BOUND. A transcript does not say whose hook ran. Counted is
 * every run that can be one of ours: on an event our hooks subscribe to, and
 * asynchronous (no script is recorded), named `curl` (our command's program), or
 * without a name. Hooks of other tools can be among them.
 *
 * `gap` IS WHAT FOLLOWS FROM THE TWO: `runs` less `received`, never below zero,
 * for one session and one event. So many of the counted runs left no event; that
 * they were ours is not known. A gap of zero does not prove that every event
 * arrived: a run can be missing from the transcript.
 */
import { Type, type Static } from '@sinclair/typebox';
import { nullable } from './common';
import { CostCoverageSchema } from './cost';

/** One event of one session, with a counted run or a received event. */
export const HookDeliveryRowSchema = Type.Object(
  {
    sessionId: Type.String(),
    /** The session's project; null when the session is not stored. */
    project: nullable(Type.String()),
    event: Type.String(),
    /** At most this many runs of our own hook. */
    runs: Type.Integer({ minimum: 0 }),
    received: Type.Integer({ minimum: 0 }),
    gap: Type.Integer({ minimum: 0 }),
    /** The later of the last counted run and the last received event. */
    lastAt: Type.String(),
  },
  { additionalProperties: false },
);

export type HookDeliveryRowDto = Static<typeof HookDeliveryRowSchema>;

export const HookDeliverySchema = Type.Object(
  {
    /** The one session read whole; null when a period was read. */
    sessionId: nullable(Type.String()),
    /** The project the period was narrowed to; null for every project. */
    project: nullable(Type.String()),
    /** The period of both sides, `from` included and `until` not; null for one session. */
    from: nullable(Type.String()),
    until: nullable(Type.String()),
    /** At most this many runs of our own hooks: the sum of the next three. */
    runs: Type.Integer({ minimum: 0 }),
    asyncRuns: Type.Integer({ minimum: 0 }),
    curlRuns: Type.Integer({ minimum: 0 }),
    /** Synchronous runs whose record named no script. */
    unnamedRuns: Type.Integer({ minimum: 0 }),
    received: Type.Integer({ minimum: 0 }),
    /**
     * The part of `received` that named no session and is in no row. Null for one
     * session or project: such an event cannot be placed in it.
     */
    receivedWithoutSession: nullable(Type.Integer({ minimum: 0 })),
    /** The sum of the gaps of all rows, listed or not. */
    gap: Type.Integer({ minimum: 0 }),
    /** The first and last event of our hooks in the whole log, whatever the scope. */
    firstReceivedAt: nullable(Type.String()),
    lastReceivedAt: nullable(Type.String()),
    /** How many rows there are, listed or not. */
    rowCount: Type.Integer({ minimum: 0 }),
    /** Largest gap first, then the latest. */
    rows: Type.Array(HookDeliveryRowSchema),
    /** Sessions left out of the runs; absent when the server cannot say. */
    coverage: Type.Optional(CostCoverageSchema),
  },
  { additionalProperties: false },
);

export type HookDeliveryDto = Static<typeof HookDeliverySchema>;
