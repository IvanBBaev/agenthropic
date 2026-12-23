/**
 * `GET /api/sessions/:id/throughput` (2026-12-22) - how fast one session
 * consumed tokens over time, per agent, and how many agents were consuming at
 * once. The shape a reader needs to see a session running into rate limits.
 *
 * WHY FOUR TOKEN KINDS AND NOT ONE "TOKENS" FIGURE. The ledger records five
 * buckets per message. Cache reads are routinely ten to a hundred times every
 * other bucket together, so a single tokens-per-minute line is a cache-read
 * line with the rest as rounding - and it is the rest that a provider's
 * per-minute limits are usually about. So every figure here is split:
 *  - `input`      uncached input (`input` bucket);
 *  - `cacheWrite` input written to the prompt cache (`cache_write_5m` plus
 *                 `cache_write_1h`) - processed fresh, like `input`;
 *  - `output`     generated tokens;
 *  - `cacheRead`  input served from the prompt cache.
 * Nothing here says how any provider counts these against its limits; the
 * split is what lets a reader line them up with whatever limits apply.
 *
 * Buckets are UTC-aligned windows of `bucketSeconds`, chosen from the
 * session's timed span so the series stays at most
 * {@link MAX_THROUGHPUT_BUCKETS} long (the rule is in the server read model).
 * The peaks are always per UTC minute, whatever the bucket width.
 *
 * Every token count is ground truth from the usage ledger. Rows with no
 * timestamp cannot be placed on a time axis; they are counted in `untimed`,
 * never dropped and never spread over the chart.
 */
import { Type, type Static } from '@sinclair/typebox';
import { AgentTypeSchema, nullable } from './common';
import { SessionHonestyFields } from './cost';

/** The longest series one read serves; the bucket width grows to stay under it. */
export const MAX_THROUGHPUT_BUCKETS = 360;

/** The four token kinds, kept apart (see the module header for why). */
export const ThroughputTokensSchema = Type.Object(
  {
    input: Type.Integer({ minimum: 0 }),
    cacheWrite: Type.Integer({ minimum: 0 }),
    output: Type.Integer({ minimum: 0 }),
    cacheRead: Type.Integer({ minimum: 0 }),
  },
  { additionalProperties: false },
);

export type ThroughputTokensDto = Static<typeof ThroughputTokensSchema>;

/**
 * One series of the chart. `agentId: null` is the session's UNATTRIBUTED
 * usage - rows whose agent is null or names no agent of this session, the same
 * bucket the session tree reports - and then the three label fields are null
 * too. For an attributed series they are the agent row's own fields, served
 * as stored, so the chart can label an agent the way the tree does.
 */
export const ThroughputAgentSchema = Type.Object(
  {
    agentId: nullable(Type.String()),
    type: nullable(AgentTypeSchema),
    subagentType: nullable(Type.String()),
    description: nullable(Type.String()),
    /** This series' timed tokens over the whole session. */
    tokens: ThroughputTokensSchema,
  },
  { additionalProperties: false },
);

export type ThroughputAgentDto = Static<typeof ThroughputAgentSchema>;

/** One agent's tokens inside one bucket; `agent` indexes `agents`. */
export const ThroughputCellSchema = Type.Composite(
  [Type.Object({ agent: Type.Integer({ minimum: 0 }) }), ThroughputTokensSchema],
  { additionalProperties: false },
);

export type ThroughputCellDto = Static<typeof ThroughputCellSchema>;

export const ThroughputBucketSchema = Type.Object(
  {
    /** The bucket's UTC start instant. */
    at: Type.String(),
    /**
     * Attributed agents with tokens in this bucket. Unattributed usage is not
     * an agent and is not counted. With buckets wider than a minute this is
     * agents active at some point in the bucket, not necessarily together.
     */
    agents: Type.Integer({ minimum: 0 }),
    /** Only the series with tokens in this bucket; an empty bucket has none. */
    cells: Type.Array(ThroughputCellSchema),
  },
  { additionalProperties: false },
);

export type ThroughputBucketDto = Static<typeof ThroughputBucketSchema>;

/** The busiest UTC minute for one measure. */
export const ThroughputPeakSchema = Type.Object(
  {
    at: Type.String(),
    tokens: Type.Integer({ minimum: 0 }),
  },
  { additionalProperties: false },
);

export type ThroughputPeakDto = Static<typeof ThroughputPeakSchema>;

export const SessionThroughputSchema = Type.Object(
  {
    sessionId: Type.String(),
    /** Width of every bucket, a whole number of minutes. */
    bucketSeconds: Type.Integer({ minimum: 60 }),
    /** Dense, oldest first; empty when no usage row carries a timestamp. */
    buckets: Type.Array(ThroughputBucketSchema),
    agents: Type.Array(ThroughputAgentSchema),
    /**
     * Per UTC minute, never per bucket. `freshInput` is `input + cacheWrite`.
     * Null when no timed row has tokens of that kind. Ties go to the earliest
     * minute.
     */
    peakMinute: Type.Object(
      {
        freshInput: nullable(ThroughputPeakSchema),
        output: nullable(ThroughputPeakSchema),
        cacheRead: nullable(ThroughputPeakSchema),
      },
      { additionalProperties: false },
    ),
    /** The UTC minute with the most attributed agents consuming tokens. */
    peakConcurrency: nullable(
      Type.Object(
        { at: Type.String(), agents: Type.Integer({ minimum: 1 }) },
        { additionalProperties: false },
      ),
    ),
    /** All timed tokens, i.e. the sum of every cell. */
    timed: ThroughputTokensSchema,
    /** Usage rows with no timestamp: counted here and on no bucket. */
    untimed: Type.Object(
      {
        rows: Type.Integer({ minimum: 0 }),
        tokens: ThroughputTokensSchema,
      },
      { additionalProperties: false },
    ),
    ...SessionHonestyFields,
  },
  { additionalProperties: false },
);

export type SessionThroughputDto = Static<typeof SessionThroughputSchema>;
