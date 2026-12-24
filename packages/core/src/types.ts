/**
 * Core domain input/output types for the parser-contract pure functions
 * (parser-spec sections 5-6). Camel-cased in-memory shapes; the snake_case
 * SQLite row contracts live in `@agenthropic/shared`.
 */
import type { TokenBucket } from '@agenthropic/shared';

/** The five priced token buckets of a single `usage` block (parser-spec section 5.4). */
export interface TokenBuckets {
  input: number;
  output: number;
  cacheRead: number;
  cacheWrite5m: number;
  cacheWrite1h: number;
}

/**
 * One raw JSONL `usage` row. Claude Code writes one line per content block, so
 * many rows share a `messageId`; on real data those are streamed partials whose
 * `input`/cache buckets are constant while `output` grows toward the final
 * total. Dedup collapses each `messageId` to its per-bucket maximum
 * (parser-spec section 5.2).
 */
export interface UsageRow {
  messageId: string;
  model: string;
  /** ISO-8601 UTC timestamp of the JSONL line; drives dated-price resolution. */
  timestamp: string;
  usage: TokenBuckets;
  /** Inline hard attribution key; absent/null for the main agent's own turns. */
  agentId?: string | null;
  /**
   * The `gitBranch` Claude Code wrote on this JSONL line, VERBATIM, when the
   * line carried a non-empty one. Omitted otherwise - never null and never
   * the empty string, so "no branch" has exactly one spelling downstream.
   */
  gitBranch?: string;
}

/** One entry per `messageId` after dedup (parser-spec section 5.2, gate N3). */
export interface DedupedUsage {
  messageId: string;
  model: string;
  /** Timestamp of the first row seen for this message. */
  timestamp: string;
  usage: TokenBuckets;
  agentId: string | null;
  /**
   * The git branch this message was written on: the `gitBranch` of the first
   * row of the message that carried one, VERBATIM - never trimmed, capped or
   * masked here; shaping it for storage is the writer's job, exactly as for
   * `ParsedSession.title`. A fact read off the line, per message, so a session
   * that changed branch reports each message under the branch it ran on.
   *
   * OMITTED, never null, when no row of the message carried one. Optional so
   * the field stayed additive: a usage-shaped value built by a caller that
   * never reads branches keeps compiling unchanged.
   */
  gitBranch?: string;
}

/**
 * One dated per-model per-bucket price point. Resolution picks the row with
 * the latest `effectiveFrom` <= the usage timestamp (WP-C2 semantics).
 */
export interface PricingEntry {
  model: string;
  bucket: TokenBucket;
  usdPerMtok: number;
  /**
   * The rate of a long-prompt request, for a model whose published price is
   * tiered by prompt length (see `isLongPrompt`). Null or omitted when the row
   * records none; a long-prompt request is then unpriced, never charged at
   * `usdPerMtok`.
   */
  usdPerMtokLong?: number | null;
  effectiveFrom: string;
}

/**
 * A group of siblings whose start deltas fall below the concurrency
 * threshold. `startedTogether: true` marks the wave as explicitly UNORDERED:
 * the substrate carries no total order inside it (parser-spec section 6.3).
 */
export interface SiblingWave<T> {
  startedTogether: boolean;
  agents: T[];
}
