/**
 * LAT-10 - when the prompt cache of a live session runs out. Served beside the
 * session list it describes, so the status it depends on is from the same read.
 */
import { Type, type Static } from '@sinclair/typebox';

/** The two lifetimes the ledger records a cache write under, in seconds. */
export const PromptCacheLifetimeSchema = Type.Union([Type.Literal(300), Type.Literal(3600)]);

export type PromptCacheLifetime = Static<typeof PromptCacheLifetimeSchema>;

/**
 * One row per live session (`working` or `waiting`) whose main conversation's
 * last request used the cache under a recorded lifetime. A session without a
 * row is one nothing can be said about, never one whose cache has expired.
 */
export const PromptCacheSchema = Type.Object(
  {
    sessionId: Type.String(),
    /** The last request of the main conversation; every lifetime counts from it. */
    lastRequestAt: Type.String(),
    /** One entry per lifetime in use, the shortest first. */
    parts: Type.Array(
      Type.Object(
        { lifetimeSeconds: PromptCacheLifetimeSchema, expiresAt: Type.String() },
        { additionalProperties: false },
      ),
      { minItems: 1, maxItems: 2 },
    ),
    /**
     * `request`: the last request wrote the cache itself. `earlier-write`: it
     * only read it, so the lifetime is the one of the latest write before it.
     */
    lifetimeFrom: Type.Union([Type.Literal('request'), Type.Literal('earlier-write')]),
  },
  { additionalProperties: false },
);

export type PromptCacheDto = Static<typeof PromptCacheSchema>;
