/**
 * `GET /api/sessions/:id/timeline` - the tool calls of one session on a time
 * axis, one lane per agent, with the moments that explain a gap (SES-5).
 *
 * ONE PAGE OF TIME. A session can hold tens of thousands of calls, so a
 * response is the newest calls that began before `window.before` (all of them
 * when it is null). `window.from` is the instant the page starts at, and the
 * `before` to send for the page that comes before it; null means nothing older
 * is stored. A page never splits an instant, so walking back by `from` reads
 * every dated call exactly once.
 *
 * WHAT A BAR IS. From the instant the call was written to the instant its
 * result was. That includes the time spent waiting for a permission. For work
 * sent to the background the result is the acknowledgement of the launch, not
 * the end of the work.
 *
 * WHAT IS NOT HERE. No input, no output, no question text, no call id.
 */
import { Type, type Static } from '@sinclair/typebox';
import { AgentTypeSchema, nullable } from './common';
import { SessionPartialSchema } from './cost';

/** One tool call. */
export const TimelineCallSchema = Type.Object(
  {
    /** The tool's name as the transcript wrote it; null when it could not be stored. */
    tool: nullable(Type.String()),
    calledAt: Type.String(),
    /** Null when there is no result, or the result carried no readable instant. */
    resultAt: nullable(Type.String()),
    /** Whether a transcript answers the call. False is not a failure. */
    resultRecorded: Type.Boolean(),
    /** The result's `is_error`; null when it carried none, or there is no result. */
    isError: nullable(Type.Boolean()),
  },
  { additionalProperties: false },
);

export type TimelineCallDto = Static<typeof TimelineCallSchema>;

/** One agent with a call or a mark on this page. */
export const TimelineLaneSchema = Type.Object(
  {
    /** The agent's id; the session id for the main agent. */
    agentId: Type.String(),
    /** From the agent's own row; null when not recorded. */
    agentType: nullable(AgentTypeSchema),
    subagentType: nullable(Type.String()),
    agentDescription: nullable(Type.String()),
    /** Oldest first. Empty for an agent that has only a mark here. */
    calls: Type.Array(TimelineCallSchema),
  },
  { additionalProperties: false },
);

export type TimelineLaneDto = Static<typeof TimelineLaneSchema>;

/**
 * One moment on a lane:
 *
 * - `compaction`: the agent's context was compacted;
 * - `limit`: a request of the agent was refused by a usage limit;
 * - `question`: a working agent asked the user something and no answer is stored.
 */
export const TimelineMarkSchema = Type.Object(
  {
    kind: Type.Union([Type.Literal('compaction'), Type.Literal('limit'), Type.Literal('question')]),
    agentId: Type.String(),
    at: Type.String(),
  },
  { additionalProperties: false },
);

export type TimelineMarkDto = Static<typeof TimelineMarkSchema>;

/** `GET /api/sessions/:id/timeline` response. */
export const SessionTimelineResponseSchema = Type.Object(
  {
    sessionId: Type.String(),
    window: Type.Object(
      {
        /** Inclusive start, and the next older page's `before`; null on the oldest page. */
        from: nullable(Type.String()),
        /** Exclusive end; null on the newest page. */
        before: nullable(Type.String()),
      },
      { additionalProperties: false },
    ),
    /** The main agent first, then agents by their first call or mark on this page. */
    lanes: Type.Array(TimelineLaneSchema),
    /** Oldest first; the newest ones when `coverage.marks` is larger than this list. */
    marks: Type.Array(TimelineMarkSchema),
    coverage: Type.Object(
      {
        /** Why the session was read only in part; null when it was read whole. */
        partial: nullable(SessionPartialSchema),
        /** Every stored call of the session, on this page or not. */
        sessionCalls: Type.Integer({ minimum: 0 }),
        /** Calls with no readable instant: on no page. */
        undatedCalls: Type.Integer({ minimum: 0 }),
        /** Calls on this page. */
        calls: Type.Integer({ minimum: 0 }),
        /** Marks inside this page's window, listed or not. */
        marks: Type.Integer({ minimum: 0 }),
        /**
         * Whether ingest's latest read of this session failed, so the page is
         * from an earlier good read. Omitted when the server cannot tell.
         */
        latestIngestFailed: Type.Optional(Type.Boolean()),
      },
      { additionalProperties: false },
    ),
  },
  { additionalProperties: false },
);

export type SessionTimelineDto = Static<typeof SessionTimelineResponseSchema>;
