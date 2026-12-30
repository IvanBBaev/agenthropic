/**
 * `GET /api/sessions/:id/lineage` - where one session came from (LAT-5), as
 * its own transcript records it.
 *
 * TWO KINDS OF FACT. `resumed` and `compacted` are about the session itself: a
 * resumed or compacted session keeps its id, and its record says neither when
 * nor how often. Only the other relations name another session, and those are
 * the links.
 *
 * NOT RECORDED IS NOT "NO". Many compactions leave no such record, and no
 * record names the session that another one was forked from.
 *
 * ONE STEP. `sources` and `derived` are the direct links only, so two sessions
 * that name each other are one link in each list.
 */
import { Type, type Static } from '@sinclair/typebox';
import { nullable } from './common';
import { SessionPartialSchema } from './cost';

export const LineageLinkSchema = Type.Object(
  {
    /** The other session, never the one that was asked for. */
    sessionId: Type.String(),
    /** `other` is a word this version does not know. */
    relation: Type.Union([Type.Literal('subprocess'), Type.Literal('other')]),
    /**
     * When the other session started. In `sources` it is what the record says,
     * in `derived` the start of the stored session. Null when not recorded.
     */
    startedAt: nullable(Type.String()),
    /** Whether the other session is in the database, so that it can be opened. */
    known: Type.Boolean(),
  },
  { additionalProperties: false },
);

export type LineageLinkDto = Static<typeof LineageLinkSchema>;

/** `GET /api/sessions/:id/lineage` response. */
export const SessionLineageResponseSchema = Type.Object(
  {
    sessionId: Type.String(),
    /** Whether a resume of this session is recorded. */
    resumed: Type.Boolean(),
    /** Whether a compaction is recorded among its sources; false is not "never". */
    compacted: Type.Boolean(),
    /** The sessions this one says it derives from, newest first. */
    sources: Type.Array(LineageLinkSchema),
    /** The sessions that say they derive from this one, newest first. */
    derived: Type.Array(LineageLinkSchema),
    coverage: Type.Object(
      {
        /** Why the session was read only in part; null when it was read whole. */
        partial: nullable(SessionPartialSchema),
        /**
         * Whether the session was read by a version that records its sources.
         * When false, none here means that none was looked for.
         */
        recorded: Type.Boolean(),
        /** Every stored link of each list, listed or not. */
        sources: Type.Integer({ minimum: 0 }),
        derived: Type.Integer({ minimum: 0 }),
        /**
         * Whether ingest's latest read of this session failed, so the facts are
         * from an earlier good read. Omitted when the server cannot tell.
         */
        latestIngestFailed: Type.Optional(Type.Boolean()),
      },
      { additionalProperties: false },
    ),
  },
  { additionalProperties: false },
);

export type SessionLineageDto = Static<typeof SessionLineageResponseSchema>;
