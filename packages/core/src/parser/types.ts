/**
 * Parser output types — the in-memory reconstruction the pure parser returns
 * (parser-spec sections 4-6). These are the read-side domain shapes; the
 * snake_case SQLite row contracts live in `@agenthropic/shared`.
 */
import type { AgentOutcomeCause, OrchestrationEdgeSource } from '@agenthropic/shared';
import type { DedupedUsage } from '../types';
import type { AgentRunEvidence } from './agent-outcome';
import type { ParsedAgentMessage } from './agent-messages';
import type { ParsedApiError } from './api-errors';
import type { ParsedCostState } from './cost-state';
import type { FormatCensus } from './format-census';
import type { ParsedCompaction } from './compaction';
import type { CredentialKind } from './credential-kind';
import type { ParsedHookRun } from './hook-runs';
import type { ParsedGitOperation, ParsedPullRequest } from './identity-records';
import type { ParsedMcpProblem } from './mcp-problems';
import type { ParsedMessageFacts, ParsedPrompt } from './message-facts';
import type { ParsedSessionDurations } from './session-durations';
import type { ParsedSessionSource } from './session-lineage';
import type { ParsedToolCall } from './tool-calls';
import type { ParsedToolDenial } from './tool-denials';
import type { ParsedUsageAttribution } from './usage-attribution';
import type { ParsedLimitRefusal, ParsedUsageSnapshot } from './usage-limits';

export type ParsedAgentType = 'main' | 'subagent';

/**
 * One reconstructed agent node. Deliberately carries NO `status`: status is
 * the WP-IN12 missing-`Stop` watchdog's territory, not the parser's. The
 * subagent tree is a data fact via the self-referential `parentAgentId`.
 */
export interface ParsedAgent {
  /** `sessionId` for the main agent; the `agent-<hex>` filename hex for a subagent. */
  id: string;
  type: ParsedAgentType;
  /**
   * The resolving `tool_use` block's `input.subagent_type` when present, otherwise the sidecar's
   * `agentType` (`Explore` on the legacy_explore path); null when neither exists.
   */
  subagentType: string | null;
  /** Resolved spawn parent, or `null` for the main agent and for orphan subagents (no join path). */
  parentAgentId: string | null;
  /** First record timestamp of this agent's transcript. */
  startedAt: string;
  /**
   * Last record timestamp of this agent's transcript — ALWAYS present.
   *
   * Not nullable, and deliberately so: a transcript with no timestamped record
   * raises `SubstrateError` in `transcriptTimespan` rather than yielding an
   * agent with an open end, so the parser has no path that produces null here.
   * Declaring it `string | null` invented a state the parser cannot reach and
   * pushed a dead `?? startedAt` fallback onto every consumer.
   *
   * NOTE THIS IS NOT AN ENDING. It is the most recent activity observed in the
   * transcript; a file that stopped growing is indistinguishable from one whose
   * next line has not been flushed. Terminal status comes from hooks or the
   * watchdog — see `LIVENESS_STATUS` in the server's normalizer.
   */
  endedAt: string;
  /**
   * The short label the spawner gave this subagent (`Agent` tool `description`),
   * read VERBATIM from the `agent-<hex>.meta.json` sidecar - never trimmed,
   * capped or masked here; shaping it for storage is the normalizer's job
   * (apps/server `ingest/label.ts`), exactly as for `ParsedSession.title`.
   *
   * OMITTED, never null, when there is nothing to report: the main agent has no
   * sidecar, older CLI versions wrote none, and a blank value names nothing.
   * Optional so the field stayed additive - an agent-shaped value built by a
   * caller that never reads labels keeps compiling unchanged.
   *
   * NOT the model. The sidecar's `model` key is the alias the spawner REQUESTED
   * (`opus`, `inherit`, ...), which is not what ran; the model that ran is read
   * from the usage rows (`DedupedUsage.model`), the only ground truth for it.
   */
  description?: string;
}

/**
 * The DISTINCT provenance of a parser-spec gate-#7 legacy join: a pre-2.1.71
 * bare-`Explore` child anchored via a raw `agentId` on a parent progress line.
 * Deliberately NOT one of the four modern structural literals — collapsing it
 * into `tool_use` (or any modern value) would let a weak legacy inference
 * masquerade downstream as a strong observed anchor, breaking the
 * observed-vs-inferred honesty rule. The literal is a full member of the
 * shared `OrchestrationEdgeSourceSchema` union and the server persists it
 * verbatim (the migration-13 CHECK on `orchestration_edges.source` admits it),
 * so the provenance survives every hop to the UI. This constant is the named
 * handle core emits it under, where the edge is born; `satisfies` pins it to
 * the shared union so a drift there fails compilation here.
 */
export const LEGACY_EXPLORE_EDGE_SOURCE = 'legacy_explore' satisfies OrchestrationEdgeSource;

/**
 * The edge source for a child joined through the user turn its first record
 * names (`promptId`) - the last resort for a forked skill that left no spawn
 * anchor at all (parser-spec section 4.1). An inference, so it is never filed
 * as `tool_use`; `satisfies` pins it to the shared union like the constant
 * above.
 */
export const PROMPT_ID_EDGE_SOURCE = 'prompt_id' satisfies OrchestrationEdgeSource;

/**
 * Everything a parsed edge's `source` can be. A direct alias of the shared
 * union (which carries the four modern structural literals AND
 * `legacy_explore`), kept as the parser-side name so read-side code does not
 * couple to the wire-schema module for a domain concept of its own.
 */
export type ParsedEdgeSource = OrchestrationEdgeSource;

/**
 * One reconstructed spawn edge. Emitted only for a subagent whose parent
 * resolved via one of the four structural join paths (parser-spec section 4)
 * or the gate-#7 legacy fallback; orphans emit no edge. Every `source` value —
 * `legacy_explore` included — is single-sourced from `@agenthropic/shared` and
 * flows through to persistence verbatim (see {@link LEGACY_EXPLORE_EDGE_SOURCE}).
 */
export interface ParsedEdge {
  sessionId: string;
  parentAgentId: string;
  childAgentId: string;
  source: ParsedEdgeSource;
  /**
   * The structural anchor id when the resolving path carried one; `null` for
   * directory joins, for `legacy_explore` joins (whose join key is the raw
   * child hex, not a tool-use id) and for `prompt_id` joins (whose join key is
   * a user-turn id).
   */
  toolUseId: string | null;
}

/**
 * One agent's observed run outcome, read from the PARENT-side `Agent`/
 * `Workflow` `tool_result` that answered its spawn block (see
 * `classifyAgentOutcomeCause`).
 *
 * Emitted ONLY for a subagent that actually materialized a transcript AND whose
 * resolved structural anchor is the errored spawn block. A refused spawn
 * therefore produces nothing at all: there is no agent to describe, and
 * inventing a failed row for an agent that never existed would be worse than
 * the silence it replaces.
 *
 * Carries the CAUSE, not a boolean. The mapping from cause to a persisted
 * `status` deliberately lives on the server side (the normalizer), because
 * {@link ParsedAgent} takes no position on status at all.
 */
export interface ParsedAgentOutcome {
  /** The `agent-<hex>` id whose run this describes. */
  agentId: string;
  cause: AgentOutcomeCause;
  /** The parent-side `Agent`/`Workflow` `tool_use.id` the error result answered. */
  toolUseId: string;
}

/** The full read-side reconstruction of one session. */
export interface ParsedSession {
  sessionId: string;
  agents: ParsedAgent[];
  edges: ParsedEdge[];
  /** Usage deduped by `message.id` (parser-spec section 5.2); `agentId === null` is ROOT/main usage. */
  usage: DedupedUsage[];
  /**
   * The labels of each {@link usage} entry - skill, MCP server and tool, agent
   * type, request source, effort - one to one, by `messageId`. Optional on the
   * type, always present on `parseSession`'s output, for the same additive
   * reason as `outcomes`.
   */
  usageAttribution?: ParsedUsageAttribution[];
  /**
   * The prompt and the thinking time of each {@link usage} entry, by
   * `messageId` (see `message-facts.ts`). Optional on the type, always present
   * on `parseSession`'s output, for the same additive reason as `outcomes`.
   */
  messageFacts?: readonly ParsedMessageFacts[];
  /** The prompts submitted to the session: id, instant and origin, never text. Optional alike. */
  prompts?: readonly ParsedPrompt[];
  /**
   * Observed run outcomes, one per agent that has one. Almost always EMPTY —
   * corpus-wide only 33 spawn results out of 1276 carried an error at all, and
   * only a fraction of those belong to an agent that ran.
   *
   * OPTIONAL on the type, ALWAYS PRESENT on `parseSession`'s output. The field
   * is optional so that adding it stayed additive: a caller that synthesizes a
   * session-shaped value for a reader which never looks at outcomes (the cost
   * estimator does exactly this) keeps compiling unchanged. Read it as
   * `outcomes ?? []`; absent means "not produced by the parser", never "the
   * parser found none".
   */
  outcomes?: ParsedAgentOutcome[];
  /**
   * What the files say about how each agent's run stands: one resolved entry per
   * agent, with the file it was read from and the instant it is about (see
   * `resolveAgentRuns`). A verdict, not a stored status - the mapping is the
   * normalizer's, as for {@link outcomes}. Optional on the type, always present
   * on `parseSession`'s output, for the same additive reason as `outcomes`.
   */
  statusEvidence?: AgentRunEvidence[];
  /**
   * Every distinct Claude Code `version` string seen on any record of the
   * session (main transcript, subagent transcripts and sidecars), sorted.
   * Parser-gate item #10 (phase0-probe.md): version is detected for
   * PROVENANCE only - parsing branches on directory shape, never on this list,
   * because both layouts coexist within the same versions. Several entries mean
   * the session spans a Claude Code upgrade, which is ordinary.
   *
   * Optional on the type, always present on `parseSession`'s output, for the
   * same additive reason as `outcomes`; empty means no record carried a string
   * `version`, not "unknown version".
   */
  claudeCodeVersions?: string[];
  /**
   * NN1: how many assistant records carried a `usage` block but no string
   * `message.id`. Such a record cannot be deduplicated, so it is EXCLUDED from
   * {@link usage} — the session's token and dollar totals are a lower bound by
   * exactly these records. Counted per RECORD, not per message: two streamed
   * partials of one id-less message count twice, because without an id there
   * is no way to tell them from two messages.
   *
   * Optional on the type, always present on `parseSession`'s output, for the
   * same additive reason as `outcomes`; `0` means nothing was dropped.
   */
  usageRecordsDropped?: number;
  /**
   * Format-drift census of this parse (R13): skipped non-JSON lines, unknown
   * record types, unknown usage keys and all-zero usage blocks, by Claude
   * Code version. Optional on the type, always present on `parseSession`'s
   * output, for the same additive reason as `outcomes`.
   */
  formatCensus?: FormatCensus;
  /**
   * DAT-10: Claude Code's own cost ledger from the main transcript's
   * `cost-state` records - ADVISORY evidence for the pricing drift check,
   * never a source of tokens or dollars. Null when the main transcript has no
   * such record (or was not read). Optional on the type, always present on
   * `parseSession`'s output, for the same additive reason as `outcomes`.
   */
  costState?: ParsedCostState | null;
  /**
   * The session title Claude Code generated, from the main transcript's
   * `ai-title` records - the last usable one, VERBATIM (see `session-title.ts`).
   * Unbounded and unmasked here on purpose: bounding and masking are storage
   * rules, applied by whoever persists it. Null when the main transcript has
   * no such record (or was not read). Optional on the type, always present on
   * `parseSession`'s output, for the same additive reason as `outcomes`.
   */
  title?: string | null;
  /**
   * The session's failed API attempts, from the `type: 'system'`,
   * `subtype: 'api_error'` records of every transcript (see `api-errors.ts`):
   * attributed like usage, deduplicated by record `uuid`, enumerated fields
   * only - no message text. Optional on the type, always present on
   * `parseSession`'s output, for the same additive reason as `outcomes`.
   */
  apiErrors?: ParsedApiError[];
  /**
   * `api_error` records left out of {@link apiErrors} because they carried no
   * usable `uuid` or no readable `timestamp`. Optional on the type, always
   * present on `parseSession`'s output; `0` means nothing was left out.
   */
  apiErrorRecordsUnreadable?: number;
  /**
   * The session's tool calls, from the `tool_use` blocks of every transcript
   * and the `tool_result` blocks that answer them (see `tool-calls.ts`):
   * attributed like usage, deduplicated by `tool_use` id, names and outcome
   * flags only - no input, no output. Optional on the type, always present on
   * `parseSession`'s output, for the same additive reason as `outcomes`.
   */
  toolCalls?: ParsedToolCall[];
  /**
   * `tool_use` blocks left out of {@link toolCalls} because they carried no
   * usable `id`. Optional on the type, always present on `parseSession`'s
   * output; `0` means nothing was left out.
   */
  toolUseBlocksUnreadable?: number;
  /**
   * The kind of credential the session's requests used, from the main
   * transcript's `api-request-route` records (see `credential-kind.ts`). One of
   * a closed set, never the recorded word. Null when the main transcript names
   * no kind (or was not read). Optional on the type, always present on
   * `parseSession`'s output, for the same additive reason as `outcomes`.
   */
  credentialKind?: CredentialKind | null;
  /**
   * The session's hook runs, from the hook `attachment` records of every
   * transcript (see `hook-runs.ts`): attributed like usage, deduplicated by
   * record `uuid`, the hook as the base name of its script - no command line,
   * output or message. Optional on the type, always present on `parseSession`'s
   * output, for the same additive reason as `outcomes`.
   */
  hookRuns?: ParsedHookRun[];
  /**
   * Hook records left out of {@link hookRuns} because they carried no usable
   * `uuid` or no readable `timestamp`. Optional on the type, always present on
   * `parseSession`'s output; `0` means nothing was left out.
   */
  hookRunRecordsUnreadable?: number;
  /**
   * How long the session ran and waited, from its last readable `cost-state`
   * record (see `session-durations.ts`); null when it recorded none. Optional
   * on the type, always present on `parseSession`'s output, like the fields
   * below.
   */
  durations?: ParsedSessionDurations | null;
  /** Messages the session's agents sent and received (see `agent-messages.ts`). */
  agentMessages?: readonly ParsedAgentMessage[];
  /** The sessions it says it derives from, itself included (see `session-lineage.ts`). */
  lineage?: readonly ParsedSessionSource[];
  /** MCP servers it was waiting for or could not reach (see `mcp-problems.ts`). */
  mcpProblems?: readonly ParsedMcpProblem[];
  /** Tool calls that were refused (see `tool-denials.ts`). */
  toolDenials?: readonly ParsedToolDenial[];
  /**
   * Messages, lineage entries, MCP states and denials left out because they
   * carried no usable identity or no readable instant; `0` means none was.
   */
  sideRecordsUnreadable?: number;
  /**
   * The requests the API refused because a usage limit was reached, one entry
   * per refused request (see `usage-limits.ts`). Optional on the type, always
   * present on `parseSession`'s output, for the same additive reason as
   * `outcomes`.
   */
  limitRefusals?: ParsedLimitRefusal[];
  /**
   * The percentages each `/usage` in the session read, with the instant it read
   * them (see `usage-limits.ts`). Optional on the type, always present on
   * `parseSession`'s output, for the same additive reason as `outcomes`.
   */
  usageSnapshots?: ParsedUsageSnapshot[];
  /**
   * Records left out of {@link limitRefusals} and {@link usageSnapshots}
   * because they carried no usable `uuid` or no readable `timestamp`. Optional
   * on the type, always present on `parseSession`'s output; `0` means nothing
   * was left out.
   */
  usageLimitRecordsUnreadable?: number;
  /**
   * The session's context compactions with their token counts (see
   * `compaction.ts`): attributed like usage, deduplicated by record `uuid`.
   * Optional on the type, always present on `parseSession`'s output, for the
   * same additive reason as `outcomes`.
   */
  compactions?: ParsedCompaction[];
  /**
   * Compaction boundaries left out of {@link compactions} because they carried
   * no usable `uuid` or no readable `timestamp`. Optional on the type, always
   * present on `parseSession`'s output; `0` means nothing was left out.
   */
  compactionRecordsUnreadable?: number;
  /**
   * The last title a person gave the session (`custom-title`), verbatim, or
   * `null`. Distinct from {@link title}, which Claude Code generates. Optional
   * on the type, always present on `parseSession`'s output, for the same
   * additive reason as `outcomes`.
   */
  customTitle?: string | null;
  /** The last `agent-name` of the session, or `null`; same additive rule. */
  agentName?: string | null;
  /** The pull requests Claude Code linked to the session (see `identity-records.ts`). */
  pullRequests?: ParsedPullRequest[];
  /**
   * The session's git operations: kind, instant, branch and pull request
   * number, never a commit message or a command. Attributed like usage,
   * deduplicated by record `uuid` and kind.
   */
  gitOperations?: ParsedGitOperation[];
  /**
   * Names, links and operations left out of the four fields above because a
   * part they need could not be read. `0` means nothing was left out.
   */
  identityRecordsUnreadable?: number;
  /** How each subagent was spawned; agents without any evidence are absent. */
  agentSpawns?: ParsedAgentSpawn[];
  /** Spawn calls left out because they had no usable id; `0` means none. */
  spawnCallsUnreadable?: number;
  /** The session's workflow runs and the agents of each. */
  workflowRuns?: ParsedSessionWorkflowRun[];
  /** Workflow journal records that could not be read; `0` means none. */
  workflowRecordsUnreadable?: number;
}

/**
 * The spawn parameters of one subagent. `asked*` is what the spawner's call
 * named; `null` means the call named nothing or was not read. The rest comes
 * from the agent's sidecar, except {@link isFork}, which either can say.
 */
export interface ParsedAgentSpawn {
  agentId: string;
  askedBackground: boolean | null;
  /** How the sidecar says it ran; can differ from {@link askedBackground}. */
  ranBackground: boolean | null;
  askedModel: string | null;
  askedEffort: string | null;
  askedIsolation: string | null;
  isFork: boolean;
  /** The CLI's own depth figure. The tree is built from parents, never from this. */
  spawnDepth: number | null;
  worktreePath: string | null;
  worktreeBranch: string | null;
  worktreeRemoved: boolean;
}

/** One agent of a workflow run. */
export interface ParsedSessionWorkflowAgent {
  agentId: string;
  /** Its place in the journal, from 0; `null` when only its transcript was found. */
  position: number | null;
  phase: string | null;
  label: string | null;
  /** Whether the journal recorded a result; `null` when it does not name the agent. */
  resultRecorded: boolean | null;
}

/** One workflow run: its `wf_*` id and its agents, in journal order first. */
export interface ParsedSessionWorkflowRun {
  runId: string;
  /** False when only agent transcripts were found, no journal. */
  journalRead: boolean;
  agents: ParsedSessionWorkflowAgent[];
}
