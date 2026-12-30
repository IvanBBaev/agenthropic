/**
 * Pure read-side reconstruction parser (WP-IN8 core) — parser-spec sections
 * 3-6. Data-in / data-out: it receives already-read file contents
 * ({@link SessionSubstrate}) and returns an in-memory {@link ParsedSession} of
 * agents, spawn edges, message-deduped usage and agent outcomes. It performs
 * NO filesystem or
 * network I/O (reading `~/.claude/projects` is the WP-IN5 adapter's job) and
 * imports only the standard library and `@agenthropic/shared` — the moat IP.
 *
 * Resolution branches on layout (gate #2): a `workflows/wf_<id>/` file is joined
 * by directory; a flat `subagents/agent-<hex>` file is joined by anchoring its
 * hex to a parent spawn-block id — from the `agent-<hex>.meta.json` sidecar
 * (primary), a parent-side async `toolUseResult`, or a queue-operation
 * `<task-id>` — then classified tool_use -> queue_operation -> task_notification
 * -> legacy_explore (gate #7, pre-2.1.71 bare-`Explore` sidecars joined via a
 * progress-line `agentId`) -> prompt_id (an anchorless forked skill joined to
 * the one transcript carrying its first record's user turn) -> orphan. Ids are matched by structural POSITION,
 * never substring (gate #5): a `tool_use.id` mentioned in prose text must
 * never forge an edge.
 *
 * Loud vs tolerant (a MUST distinction):
 * - THROW {@link SubstrateError} on structurally malformed / contradictory
 *   substrate: an `agent-<hex>.jsonl` whose inline `agentId`
 *   disagrees with the filename hex, two agent files sharing a hex, a
 *   `sessionId` contradiction across records, or a transcript with no
 *   timestamped record.
 * - Let {@link dedupeUsageByMessageId} throw `UsageConflictError` when rows
 *   sharing a `message.id` disagree on `agentId`, when two distinct models tie
 *   at the max output, or when a bucket is not a non-negative integer (never
 *   caught here). Otherwise streamed partials collapse to the per-bucket max
 *   and the model settles to the greatest-output row.
 * - TOLERATE records of an unknown/unrecognized `type` (stored, not crashed):
 *   the parser simply ignores record types it has no rule for.
 * - SKIP AND COUNT a non-JSON line (DAT-7, R13): the rest of the file still
 *   parses. Skips, unknown record types, unknown usage keys and all-zero usage
 *   blocks are counted on `formatCensus`, so tolerance is never silent.
 */
import type { DedupedUsage, TokenBuckets, UsageRow } from '../types';
import { parseTimestampMs } from '../time';
import { dedupeUsageByMessageId } from '../usage/dedupe';
import {
  classifyAgentOutcomeCause,
  resolveAgentRuns,
  type OutcomeSubject,
  type SpawnError,
} from './agent-outcome';
import { extractAgentMessages } from './agent-messages';
import { extractApiErrors } from './api-errors';
import { extractCostState } from './cost-state';
import { extractSessionTitle } from './session-title';
import { extractToolCalls } from './tool-calls';
import { extractCompactions } from './compaction';
import { extractCredentialKind } from './credential-kind';
import { extractHookRuns } from './hook-runs';
import { extractIdentityRecords } from './identity-records';
import { extractMcpProblems } from './mcp-problems';
import { extractPromptFacts } from './message-facts';
import { extractSessionDurations } from './session-durations';
import { extractSessionLineage } from './session-lineage';
import { extractToolDenials } from './tool-denials';
import {
  extractSpawnCalls,
  readSpawnSidecar,
  type ParsedSpawnCall,
  type ParsedSpawnSidecar,
} from './spawn-facts';
import { extractWorkflowRuns, type WorkflowJournal } from './workflow-journal';
import { extractUsageAttribution } from './usage-attribution';
import { extractUsageLimits } from './usage-limits';
import { modelCallsAsAssistantRecords } from './model-calls';
import { censusFormat } from './format-census';
import { LEGACY_EXPLORE_EDGE_SOURCE, PROMPT_ID_EDGE_SOURCE } from './types';
import type {
  ParsedAgent,
  ParsedAgentOutcome,
  ParsedAgentSpawn,
  ParsedEdge,
  ParsedEdgeSource,
  ParsedSession,
  ParsedSessionWorkflowRun,
} from './types';
import type { SessionSubstrate } from './substrate';

/** Structurally malformed or self-contradictory substrate — a loud failure. */
export class SubstrateError extends Error {
  override readonly name = 'SubstrateError';
}

// --- Narrowing helpers over schemaless JSONL records -----------------------

type JsonRecord = Record<string, unknown>;

function asRecord(value: unknown): JsonRecord | undefined {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
    ? (value as JsonRecord)
    : undefined;
}

function asArray(value: unknown): unknown[] | undefined {
  return Array.isArray(value) ? value : undefined;
}

function asString(value: unknown): string | undefined {
  return typeof value === 'string' ? value : undefined;
}

/** A string with at least one non-whitespace character, else `undefined`. */
function asVisibleString(value: unknown): string | undefined {
  return typeof value === 'string' && value.trim() !== '' ? value : undefined;
}

function asNumber(value: unknown): number | undefined {
  return typeof value === 'number' ? value : undefined;
}

const TOOL_USE_ID_RE = /<tool-use-id>([\s\S]*?)<\/tool-use-id>/;
const TASK_ID_RE = /<task-id>([\s\S]*?)<\/task-id>/;
const AGENT_FILE_RE = /^agent-[0-9a-f]+\.jsonl$/;
const AGENT_META_RE = /^agent-([0-9a-f]+)\.meta\.json$/;
const AGENT_FILE_PREFIX = 'agent-';
const JSONL_SUFFIX = '.jsonl';
const WORKFLOW_DIR_RE = /^wf_/;
const MODEL_CALLS_RE = /(?:^|\/)model-calls\/calls\.jsonl\.record$/;

// --- File classification ----------------------------------------------------

type FileClassification =
  | { kind: 'main' | 'model-calls' | 'other' }
  | { kind: 'journal'; workflowId: string | undefined }
  | { kind: 'meta'; hex: string }
  | { kind: 'agent'; hex: string; workflowId: string | undefined };

/** The `wf_*` directory a file lies under, the run id of a workflow; `undefined` outside one. */
function workflowIdOf(relativePath: string): string | undefined {
  return relativePath.split('/').find((segment) => WORKFLOW_DIR_RE.test(segment));
}

function classifyFile(relativePath: string): FileClassification {
  const basename = relativePath.slice(relativePath.lastIndexOf('/') + 1);

  // A sidecar is `agent-<hex>.meta.json` and NOTHING else. Matching the bare
  // `.meta.json` suffix instead would classify a stray `notes.meta.json` as a
  // hexless sidecar, which the disk adapter then admits as an artifact and
  // feeds to the JSONL line parser — one hand-written note file would throw a
  // SubstrateError and take its whole session's ingest down with it. Anchoring
  // on the full pattern keeps the hex a guaranteed `string` (review L-5).
  const metaHex = AGENT_META_RE.exec(basename)?.[1];
  if (metaHex !== undefined) {
    // Carry the hex of an `agent-<hex>.meta.json` sidecar so its parent anchor
    // (`toolUseId`) can be joined to the child transcript by hex.
    return { kind: 'meta', hex: metaHex };
  }

  if (AGENT_FILE_RE.test(basename)) {
    const hex = basename.slice(AGENT_FILE_PREFIX.length, -JSONL_SUFFIX.length);
    return { kind: 'agent', hex, workflowId: workflowIdOf(relativePath) };
  }

  if (basename === 'journal.jsonl') {
    return { kind: 'journal', workflowId: workflowIdOf(relativePath) };
  }

  if (MODEL_CALLS_RE.test(relativePath)) {
    return { kind: 'model-calls' };
  }

  if (!relativePath.includes('/') && basename.endsWith(JSONL_SUFFIX)) {
    return { kind: 'main' };
  }

  return { kind: 'other' };
}

/**
 * Kind-only view of {@link classifyFile} — the ONE classifier the WP-IN5 disk
 * adapter reuses to decide whether an on-disk file is one of the five
 * parser-spec section-2 artifact types. Exposing this (rather than letting the
 * adapter re-implement the allowlist) is the anti-drift linchpin: "artifact"
 * means byte-for-byte what {@link parseSession} means, so the reader and the
 * parser can never disagree about what counts. Returns only the discriminant,
 * never the internal hex / workflowId. Total (never throws); case-sensitive;
 * keyed on the basename, plus the no-slash test that distinguishes a
 * project-root `<uuid>.jsonl` main from a nested subagent artifact and the
 * `model-calls/` directory a call record must sit in.
 */
export function classifyRelativePath(
  relativePath: string,
): 'main' | 'agent' | 'meta' | 'journal' | 'model-calls' | 'other' {
  return classifyFile(relativePath).kind;
}

// --- Line parsing -----------------------------------------------------------

/**
 * One decoded JSONL record together with the 1-based line it came from in the
 * ORIGINAL file. The line travels with the record because blank lines are
 * dropped during parsing: the record's position in the array is NOT its
 * position in the file, so every downstream `file:line` diagnostic would drift
 * by the number of preceding blank lines if it reported an array index
 * (review L-6). A parser error is read by a human opening that exact file at
 * that exact line, so the number has to be the file's, not the array's.
 */
interface ParsedRecord {
  readonly value: unknown;
  readonly line: number;
}

interface ParsedFile {
  relativePath: string;
  classification: FileClassification;
  records: ParsedRecord[];
}

/** Drops the line provenance for the consumers that only reason about values. */
function recordValues(records: readonly ParsedRecord[]): unknown[] {
  return records.map((record) => record.value);
}

/**
 * Parses one file's lines to JSON. A non-JSON line (a torn write, a
 * half-flushed tail, a byte-level corruption) is skipped and counted, never
 * thrown (DAT-7, R13): one bad line used to discard the whole session, which
 * is a worse ground-truth loss than the line itself. The count surfaces on the
 * session's format census, so the skip is never silent.
 */
function parseFile(
  relativePath: string,
  lines: readonly string[],
): { records: ParsedRecord[]; malformedLines: number } {
  const records: ParsedRecord[] = [];
  let malformedLines = 0;
  lines.forEach((line, index) => {
    if (line.trim() === '') {
      return; // Tolerate blank lines (e.g. a trailing newline from the disk adapter).
    }
    try {
      records.push({ value: JSON.parse(line), line: index + 1 });
    } catch {
      malformedLines += 1;
    }
  });
  return { records, malformedLines };
}

// --- Transcript model -------------------------------------------------------

interface Transcript {
  /** Owner agent id: `sessionId` for the main transcript, the hex for an agent transcript. */
  owner: string;
  isMain: boolean;
  records: unknown[];
}

interface AgentFile {
  hex: string;
  /** The enclosing `wf_*` directory segment when the file is under a `workflows/wf_*` tree, else undefined. */
  workflowId: string | undefined;
  records: unknown[];
  firstRecord: JsonRecord | undefined;
}

/**
 * The single-record `agent-<hex>.meta.json` sidecar the CLI writes beside each
 * subagent transcript. Its `toolUseId` is the primary child->parent anchor on
 * real data (workflow subagents omit it and are joined by directory instead).
 */
interface AgentSidecar {
  toolUseId: string | undefined;
  /** Dispatched subagent type (`general-purpose`, `Explore`, `Plan`, …). */
  agentType: string | undefined;
  spawnDepth: number | undefined;
  /**
   * True only for the pre-2.1.71 bare sidecar shape (gate #7): exactly
   * `agentType: 'Explore'` with the `toolUseId` and `spawnDepth` KEYS absent.
   * Key-PRESENCE, not value checks, on purpose: a sidecar carrying a malformed
   * `toolUseId: 123` is a broken MODERN sidecar and must stay on the orphan
   * path — treating it as legacy would fabricate a parent from bad data.
   */
  isLegacyBareExplore: boolean;
  /**
   * The sidecar's `isFork: true` flag (Claude Code 2.1.319+). A fork transcript
   * may open with a verbatim copy of its parent's records - including the
   * parent's usage rows and spawn blocks - so both the usage ledger and the
   * spawn-owner index must tell a fork's copies from the originals.
   */
  isFork: boolean;
  /** The sidecar's `finished: true`, written when the run ends; it has no timestamp. */
  finished: boolean;
  /**
   * The spawn's own `description` (the short label the spawner gave the
   * `Agent` call), verbatim; `undefined` when the key is absent, not a string,
   * or holds nothing a reader could see. Present on roughly three sidecars in
   * four on the author's corpus - older CLI versions did not write it.
   */
  description: string | undefined;
  /** Background flag and worktree, read by `spawn-facts.ts`. */
  spawn: ParsedSpawnSidecar;
}

/**
 * The only sidecar `agentType` the pre-2.1.71 legacy shape was ever observed
 * with (phase0-probe: bare `{agentType: 'Explore'}` metas, 2 files). The
 * fallback deliberately does NOT widen to other agent types: that would be
 * inference beyond the evidence. PROVISIONAL until a real pre-2.1.71
 * transcript ratifies the shape.
 */
const LEGACY_EXPLORE_AGENT_TYPE = 'Explore';

// --- sessionId derivation ---------------------------------------------------

/** Derives the one session id, requiring every record's `sessionId` to agree (parser-spec: key on session-uuid). */
function deriveSessionId(files: readonly ParsedFile[]): string {
  let sessionId: string | undefined;
  for (const file of files) {
    for (const parsed of file.records) {
      const record = asRecord(parsed.value);
      const value = asString(record?.['sessionId']);
      if (value === undefined) {
        continue;
      }
      if (sessionId === undefined) {
        sessionId = value;
      } else if (sessionId !== value) {
        throw new SubstrateError(
          `${file.relativePath}:${parsed.line}: sessionId contradiction ("${sessionId}" vs "${value}") — a session must key on one session-uuid`,
        );
      }
    }
  }
  if (sessionId === undefined) {
    throw new SubstrateError('substrate carries no sessionId on any record');
  }
  return sessionId;
}

/**
 * The session id a substrate DECLARES, read without parsing the whole thing and
 * without ever throwing — the same "first `sessionId` found, in substrate file
 * order" rule {@link deriveSessionId} settles on, which is why it lives beside
 * it: two places deciding "which session is this?" must not be able to drift.
 *
 * It exists for one caller (review L-4): the corpus runner needs to compare the
 * id a file's RECORDS claim against the session uuid its FILENAME claims BEFORE
 * handing the substrate to the writer, because after the write the rows have
 * already fused onto the wrong session.
 *
 * Deliberately total: a non-JSON line, a non-object record and a record with no
 * `sessionId` are all skipped rather than raised. Every one of those is a real
 * condition {@link parseSession} decides on (loudly, for the first), and a
 * pre-flight check that threw would turn its caller's cross-check into a second
 * place that can fail a session. `null` means "this substrate declares no
 * session id" — an abstention, never an assertion of disagreement.
 */
export function peekSubstrateSessionId(substrate: SessionSubstrate): string | null {
  for (const file of substrate.files) {
    for (const line of file.lines) {
      let value: unknown;
      try {
        value = JSON.parse(line);
      } catch {
        continue; // blank or non-JSON line: parseSession is the one that judges it
      }
      const sessionId = asString(asRecord(value)?.['sessionId']);
      if (sessionId !== undefined) {
        return sessionId;
      }
    }
  }
  return null;
}

// --- Agent-file collection (hex uniqueness + inline agentId agreement) -------

function firstObjectRecord(records: readonly ParsedRecord[]): JsonRecord | undefined {
  for (const parsed of records) {
    const record = asRecord(parsed.value);
    if (record !== undefined) {
      return record;
    }
  }
  return undefined;
}

function collectAgentFiles(files: readonly ParsedFile[]): AgentFile[] {
  const pathByHex = new Map<string, string>();
  const agentFiles: AgentFile[] = [];

  for (const file of files) {
    if (file.classification.kind !== 'agent') {
      continue;
    }
    const { hex, workflowId } = file.classification;

    const previousPath = pathByHex.get(hex);
    if (previousPath !== undefined) {
      throw new SubstrateError(
        `two agent files share hex "${hex}" ("${previousPath}" and "${file.relativePath}")`,
      );
    }
    pathByHex.set(hex, file.relativePath);

    // Every inline agentId must agree with the filename hex (parser-spec 5.1:
    // attribution is a hard field-read, not a heuristic).
    for (const parsed of file.records) {
      const inline = asString(asRecord(parsed.value)?.['agentId']);
      if (inline !== undefined && inline !== hex) {
        throw new SubstrateError(
          `${file.relativePath}:${parsed.line}: inline agentId "${inline}" does not equal filename hex "${hex}"`,
        );
      }
    }

    agentFiles.push({
      hex,
      workflowId,
      records: recordValues(file.records),
      firstRecord: firstObjectRecord(file.records),
    });
  }

  return agentFiles;
}

/**
 * Reads every `agent-<hex>.meta.json` sidecar into a by-hex map. The sidecar's
 * `toolUseId` is the parser's primary parent anchor (parser-spec 4, path 1);
 * `agentType` recovers the subagent type when the parent block is gone.
 */
function collectSidecars(files: readonly ParsedFile[]): Map<string, AgentSidecar> {
  const sidecars = new Map<string, AgentSidecar>();
  for (const file of files) {
    if (file.classification.kind !== 'meta') {
      continue;
    }
    const record = firstObjectRecord(file.records);
    if (record === undefined) {
      continue;
    }
    sidecars.set(file.classification.hex, {
      toolUseId: asString(record['toolUseId']),
      agentType: asString(record['agentType']),
      spawnDepth: asNumber(record['spawnDepth']),
      isLegacyBareExplore:
        record['agentType'] === LEGACY_EXPLORE_AGENT_TYPE &&
        !('toolUseId' in record) &&
        !('spawnDepth' in record),
      isFork: record['isFork'] === true,
      finished: record['finished'] === true,
      description: asVisibleString(record['description']),
      spawn: readSpawnSidecar(record),
    });
  }
  return sidecars;
}

// --- Structural indices (scanned across EVERY transcript) -------------------

interface ToolUseOwner {
  owner: string;
  subagentType: string | null;
}

interface SpawnIndices {
  /**
   * `tool_use.id` -> every agent whose transcript carries that `Agent`/`Workflow`
   * block (main = sessionId), in scan order. Usually exactly one; an inline fork
   * (2.1.319+) copies its parent's records verbatim, spawn blocks included, so
   * the same id can sit on the parent AND on each fork - see {@link pickToolUseOwner}.
   */
  toolUseOwner: Map<string, ToolUseOwner[]>;
  /** `workflow_id` -> owning agent, from `Workflow` blocks (nested-directory fallback source). */
  workflowDispatcher: Map<string, string>;
  /** `tool-use-id` (from a `queue-operation` record) -> owning agent. */
  queueOps: Map<string, string>;
  /** child hex -> parent block id, from a parent-side `type:'user'` `toolUseResult.agentId` (async spawns). */
  toolUseResultByChildHex: Map<string, string>;
  /** child hex (a `queue-operation` `<task-id>`) -> that record's `<tool-use-id>`. */
  queueChildToToolUse: Map<string, string>;
  /**
   * child hex -> owning agent, from a FOREIGN top-level `agentId` on a
   * `type: 'progress'` record (gate #7 legacy join key; see the fallback in
   * {@link resolveParent} for the scope rationale). "Foreign" is structural:
   * `collectAgentFiles` throws on an agent file whose inline `agentId`
   * disagrees with its filename hex, so on any substrate that survives it, a
   * foreign progress `agentId` can only live in the main transcript.
   */
  legacyProgressOwner: Map<string, string>;
  /**
   * `tool_use.id` of a MATERIALIZED `Agent`/`Workflow` spawn block -> the cause
   * classified from the errored `tool_result` that answered it, and its instant.
   *
   * The `toolUseOwner` membership test that populates this map is the whole
   * safety story: an `is_error` result on any OTHER tool (a failed grep, a
   * missing file - 862 of 2552 real files carry one) can never enter, because
   * its `tool_use_id` names no spawn block. Keyed by structural id, matched by
   * map lookup, never by substring (gate #5).
   */
  failedSpawns: Map<string, SpawnError>;
  /**
   * `promptId` -> every agent whose transcript carries that id on a
   * `type: 'user'` record, in first-seen order. A `promptId` names the USER
   * TURN, not a spawner: every subagent spawned during a turn carries it too,
   * so this is only ever read through {@link pickPromptCarrier}, which joins
   * on a single unambiguous carrier and otherwise refuses.
   */
  promptCarriers: Map<string, Set<string>>;
}

interface ErrorResult {
  message: string;
  at: string | undefined;
}

/**
 * Collects every ERRORED `tool_result` on a `type: 'user'` record, keyed by the
 * `tool_use_id` it answers. Deliberately UNFILTERED here: which of these ids is
 * a real spawn block is only knowable once the whole substrate has been walked
 * (a depth-2 parent block lives in a depth-1 transcript — gate #4), so the
 * filtering happens after the scan, against `toolUseOwner`.
 *
 * `content` is read as a plain string — that is what all 33 real error results
 * carried. Any other shape stores `''`, which classifies as `unclassified`:
 * the evidence is recorded, and it still never becomes an 'error'.
 */
function collectErrorResults(
  record: JsonRecord | undefined,
  pending: Map<string, ErrorResult>,
): void {
  const blocks = asArray(asRecord(record?.['message'])?.['content']);
  if (blocks === undefined) {
    return;
  }
  for (const rawBlock of blocks) {
    const block = asRecord(rawBlock);
    if (block === undefined || asString(block['type']) !== 'tool_result') {
      continue;
    }
    if (block['is_error'] !== true) {
      continue;
    }
    const toolUseId = asString(block['tool_use_id']);
    if (toolUseId !== undefined) {
      pending.set(toolUseId, {
        message: asString(block['content']) ?? '',
        at: asString(record?.['timestamp']),
      });
    }
  }
}

/**
 * Scans main AND agent transcripts (a depth-2 parent's `tool_use` block lives
 * inside a depth-1 agent transcript — gate #4), attributing every spawn anchor
 * to the agent id of the transcript that CONTAINS it.
 */
function buildIndices(transcripts: readonly Transcript[]): SpawnIndices {
  const toolUseOwner = new Map<string, ToolUseOwner[]>();
  const workflowDispatcher = new Map<string, string>();
  const queueOps = new Map<string, string>();
  const toolUseResultByChildHex = new Map<string, string>();
  const queueChildToToolUse = new Map<string, string>();
  const legacyProgressOwner = new Map<string, string>();
  const pendingErrorResults = new Map<string, ErrorResult>();
  const promptCarriers = new Map<string, Set<string>>();

  for (const transcript of transcripts) {
    for (const rawRecord of transcript.records) {
      const record = asRecord(rawRecord);
      const type = asString(record?.['type']);

      if (type === 'assistant') {
        const content = asArray(asRecord(record?.['message'])?.['content']);
        if (content === undefined) {
          continue;
        }
        for (const rawBlock of content) {
          const block = asRecord(rawBlock);
          if (block === undefined || asString(block['type']) !== 'tool_use') {
            continue;
          }
          const name = asString(block['name']);
          if (name !== 'Agent' && name !== 'Workflow') {
            continue;
          }
          const id = asString(block['id']);
          if (id === undefined) {
            continue;
          }
          const input = asRecord(block['input']);
          const blockOwners = toolUseOwner.get(id) ?? [];
          blockOwners.push({
            owner: transcript.owner,
            subagentType: asString(input?.['subagent_type']) ?? null,
          });
          toolUseOwner.set(id, blockOwners);
          if (name === 'Workflow') {
            const workflowId = asString(input?.['workflow_id']);
            if (workflowId !== undefined) {
              workflowDispatcher.set(workflowId, transcript.owner);
            }
          }
        }
      } else if (type === 'queue-operation') {
        // Guard the string content ONCE so both tag scans below read a narrowed
        // `content` — a re-check per scan would be an unreachable dead branch.
        const content = asString(record?.['content']);
        if (content !== undefined) {
          const toolUseId = TOOL_USE_ID_RE.exec(content)?.[1];
          if (toolUseId !== undefined) {
            queueOps.set(toolUseId, transcript.owner);
            // The record's `<task-id>` is the queued child's hex — the join key a
            // run_in_background child needs to reach this parent tool-use-id.
            const childHex = TASK_ID_RE.exec(content)?.[1];
            if (childHex !== undefined) {
              queueChildToToolUse.set(childHex, toolUseId);
            }
          }
        }
      } else if (type === 'user') {
        // ADDITIVE second read of the same records: an errored `tool_result` is
        // the parent-side outcome of a spawn. Runs unconditionally because an
        // error result need not carry a `toolUseResult.agentId` (a refused
        // spawn has no child to name), so it cannot live under the guard below.
        collectErrorResults(record, pendingErrorResults);

        const promptId = asString(record?.['promptId']);
        if (promptId !== undefined) {
          const carriers = promptCarriers.get(promptId) ?? new Set<string>();
          carriers.add(transcript.owner);
          promptCarriers.set(promptId, carriers);
        }

        // Parent-side async spawn record: `toolUseResult.agentId` names the child
        // hex and the sibling `tool_result` block's `tool_use_id` is the parent
        // spawn block (the join for a child whose sidecar carries no toolUseId).
        const childHex = asString(asRecord(record?.['toolUseResult'])?.['agentId']);
        if (childHex !== undefined) {
          const blocks = asArray(asRecord(record?.['message'])?.['content']);
          if (blocks !== undefined) {
            for (const rawBlock of blocks) {
              const block = asRecord(rawBlock);
              if (block === undefined || asString(block['type']) !== 'tool_result') {
                continue;
              }
              const parentBlockId = asString(block['tool_use_id']);
              if (parentBlockId !== undefined) {
                toolUseResultByChildHex.set(childHex, parentBlockId);
                break;
              }
            }
          }
        }
      } else if (type === 'progress') {
        // Gate #7 legacy join key: a pre-2.1.71 parent transcript names its
        // spawned child by RAW top-level `agentId` on a progress record. Only
        // the STRUCTURAL top-level field is read — never a nested
        // `data.agentId` or a prose mention (gate #5: position, not
        // substring). A transcript's own progress lines legitimately carry
        // its OWN agentId; skipping them keeps an agent from registering as
        // its own spawner.
        const childHex = asString(record?.['agentId']);
        if (childHex !== undefined && childHex !== transcript.owner) {
          legacyProgressOwner.set(childHex, transcript.owner);
        }
      }
    }
  }

  // Order-independent by construction: the filter runs only after EVERY
  // transcript has been walked, so an error result that appears before the
  // spawn block it answers (or in a different file from it) is still matched.
  const failedSpawns = new Map<string, SpawnError>();
  for (const [toolUseId, { message, at }] of pendingErrorResults) {
    if (toolUseOwner.has(toolUseId)) {
      failedSpawns.set(toolUseId, { cause: classifyAgentOutcomeCause(message), at });
    }
  }

  return {
    toolUseOwner,
    workflowDispatcher,
    queueOps,
    toolUseResultByChildHex,
    queueChildToToolUse,
    legacyProgressOwner,
    failedSpawns,
    promptCarriers,
  };
}

// --- Parent resolution (six edge sources + orphan, in resolveParent order) ---
// Numbering below is this function's own check order; parser-spec §4.1 names
// the same paths but does not number them.

interface Resolution {
  parentAgentId: string | null;
  subagentType: string | null;
  edge: ParsedEdge | undefined;
  /**
   * The structural spawn-block id this child resolved THROUGH, or `null` when
   * the join path carried none (directory, `legacy_explore`, `prompt_id`,
   * orphan).
   *
   * Additive: nothing about resolution changes, the anchor the branches already
   * computed is simply no longer discarded. It is the join key an observed
   * outcome needs — the same id the edge records — so an outcome can only ever
   * be attributed to the child the parser already attributed to that block.
   */
  anchor: string | null;
}

function makeEdge(
  sessionId: string,
  parentAgentId: string,
  childAgentId: string,
  source: ParsedEdgeSource,
  toolUseId: string | null,
): ParsedEdge {
  return { sessionId, parentAgentId, childAgentId, source, toolUseId };
}

const TASK_NOTIFICATION_OPEN = '<task-notification>';
const TASK_NOTIFICATION_CLOSE = '</task-notification>';

/**
 * Legacy child-side fallback: extracts a `<task-notification>`'s `<tool-use-id>`
 * from a child's first-record message content. On current CLI layouts the
 * task-notification is parent-side; this covers older transcripts only.
 *
 * Structural, never substring (parser-spec gate #5): the trimmed content must
 * OPEN with a `<task-notification>` element that is explicitly closed, and the
 * `<tool-use-id>` is read only from inside that element. Prose that merely
 * mentions the tags yields nothing, so no parent is ever fabricated.
 */
function extractTaskNotificationToolUseId(firstRecord: JsonRecord | undefined): string | undefined {
  const content = asString(asRecord(firstRecord?.['message'])?.['content'])?.trimStart();
  if (content === undefined || !content.startsWith(TASK_NOTIFICATION_OPEN)) {
    return undefined;
  }
  const closeAt = content.indexOf(TASK_NOTIFICATION_CLOSE, TASK_NOTIFICATION_OPEN.length);
  if (closeAt === -1) {
    return undefined;
  }
  return TOOL_USE_ID_RE.exec(content.slice(TASK_NOTIFICATION_OPEN.length, closeAt))?.[1];
}

/**
 * A parent candidate only if it is FOREIGN to the child. Every candidate is the
 * agent id of the transcript that contains a spawn anchor; when that transcript
 * is the child's own, the "parent" is the child itself — a self-edge
 * (`ab -> ab`) the subagent tree cannot hold. Mirrors the gate-#7 index-time
 * rule that a transcript's own `progress` lines never register it as its own
 * spawner: a self-owned candidate counts as no owner at all, so resolution
 * falls through to the next path exactly as if it had never been indexed.
 */
function foreignOwner(owner: string | undefined, childHex: string): string | undefined {
  return owner === childHex ? undefined : owner;
}

/**
 * The owner of a spawn block that the child resolves to, among every transcript
 * carrying it. Self-owners are discarded ({@link foreignOwner}); of the rest, an
 * owner that is NOT a fork wins over a fork, because an inline fork's copy of a
 * spawn block is a duplicate of its parent's original, never a second spawn.
 * A fork still owns the blocks only it carries (its own spawns). Among equals
 * the LAST in scan order wins - the pre-multi-owner last-writer-wins rule, kept
 * for any duplicate that is not a fork copy.
 */
function pickToolUseOwner(
  owners: readonly ToolUseOwner[] | undefined,
  childHex: string,
  forkHexes: ReadonlySet<string>,
): ToolUseOwner | undefined {
  const foreign = (owners ?? []).filter(
    (candidate) => foreignOwner(candidate.owner, childHex) !== undefined,
  );
  const original = foreign.filter((candidate) => !forkHexes.has(candidate.owner));
  return (original.length > 0 ? original : foreign).at(-1);
}

/**
 * The parent of an anchorless child, read from the user turn its first record
 * names: the ONE foreign transcript that carries that `promptId`, or nothing.
 *
 * A turn id is shared by every agent that ran during the turn, so ambiguity is
 * the normal case and the answer to it is to refuse, never to guess. Two facts
 * narrow the field before the count is taken:
 * - the sidecar's `spawnDepth` is the CLI's own statement of where the spawner
 *   sits: depth 1 admits only the main transcript, a deeper value admits only
 *   subagent transcripts, an absent one admits both;
 * - an inline fork's copy of its parent's records carries the parent's turn
 *   ids too, so a fork carrier counts only when no original one is left (the
 *   {@link pickToolUseOwner} rule).
 */
function pickPromptCarrier(
  carriers: ReadonlySet<string> | undefined,
  childHex: string,
  sessionId: string,
  spawnDepth: number | undefined,
  forkHexes: ReadonlySet<string>,
): string | undefined {
  const foreign = [...(carriers ?? [])].filter((owner) => {
    if (owner === childHex) {
      return false;
    }
    if (spawnDepth === undefined) {
      return true;
    }
    return spawnDepth === 1 ? owner === sessionId : owner !== sessionId;
  });
  const original = foreign.filter((owner) => !forkHexes.has(owner));
  const pool = original.length > 0 ? original : foreign;
  return pool.length === 1 ? pool[0] : undefined;
}

function resolveParent(
  agentFile: AgentFile,
  sessionId: string,
  indices: SpawnIndices,
  sidecar: AgentSidecar | undefined,
  forkHexes: ReadonlySet<string>,
): Resolution {
  // 1. directory - nested layout (gate #2): a `workflows/wf_<id>/` file is
  //    anchored by directory alone — workflow subagents carry no parent block
  //    id, so no tool_use anchor exists. Parent is the dispatcher when known,
  //    else the main agent.
  if (agentFile.workflowId !== undefined) {
    const parent =
      foreignOwner(indices.workflowDispatcher.get(agentFile.workflowId), agentFile.hex) ??
      sessionId;
    return {
      parentAgentId: parent,
      subagentType: sidecar?.agentType ?? null,
      edge: makeEdge(sessionId, parent, agentFile.hex, 'directory', null),
      anchor: null,
    };
  }

  // Flat layout: anchor the child hex to a parent spawn-block id from the
  // strongest available source — the `.meta.json` sidecar (universal on real
  // data), else a parent-side async `toolUseResult`, else a queue `<task-id>`.
  const anchor =
    sidecar?.toolUseId ??
    indices.toolUseResultByChildHex.get(agentFile.hex) ??
    indices.queueChildToToolUse.get(agentFile.hex);

  if (anchor !== undefined) {
    // 2. tool_use: the anchor names a materialized `Agent`/`Workflow` block; its
    //    owning transcript is the parent (a depth-2 parent block lives inside a
    //    depth-1 agent transcript — gate #4).
    const owner = pickToolUseOwner(indices.toolUseOwner.get(anchor), agentFile.hex, forkHexes);
    if (owner !== undefined) {
      return {
        parentAgentId: owner.owner,
        subagentType: owner.subagentType ?? sidecar?.agentType ?? null,
        edge: makeEdge(sessionId, owner.owner, agentFile.hex, 'tool_use', anchor),
        anchor,
      };
    }

    // 3. queue_operation: a run_in_background spawn whose parent block was never
    //    materialized as a tool_use; joined via the queue-operation record.
    const queueOwner = foreignOwner(indices.queueOps.get(anchor), agentFile.hex);
    if (queueOwner !== undefined) {
      return {
        parentAgentId: queueOwner,
        subagentType: sidecar?.agentType ?? null,
        edge: makeEdge(sessionId, queueOwner, agentFile.hex, 'queue_operation', anchor),
        anchor,
      };
    }

    // 4a. task_notification: the anchor is known but its parent block is gone
    //    (compaction evicted it) — re-anchor the edge to the main agent.
    return {
      parentAgentId: sessionId,
      subagentType: sidecar?.agentType ?? null,
      edge: makeEdge(sessionId, sessionId, agentFile.hex, 'task_notification', anchor),
      anchor,
    };
  }

  // 4b (legacy): no sidecar/parent-side anchor, but the child's first record
  //    carries a `<task-notification>` tool-use-id — recover the edge to main.
  const recoveredToolUseId = extractTaskNotificationToolUseId(agentFile.firstRecord);
  if (recoveredToolUseId !== undefined) {
    return {
      parentAgentId: sessionId,
      subagentType: sidecar?.agentType ?? null,
      edge: makeEdge(sessionId, sessionId, agentFile.hex, 'task_notification', recoveredToolUseId),
      anchor: recoveredToolUseId,
    };
  }

  // 5 (legacy, gate #7): DEFENSIVE fallback for the pre-2.1.71 shape — a bare
  //    `{agentType: 'Explore'}` sidecar (no `toolUseId`, no `spawnDepth`)
  //    joined "via raw agentId in parent progress lines" (phase0-probe). The
  //    shape is absent from the current corpus, so this is the NARROWEST
  //    honest reading of that one-line description: it activates only when
  //    (a) every modern anchor above missed, (b) the sidecar matches the bare
  //    legacy shape by key-PRESENCE, and (c) a foreign progress record names
  //    the child hex as its structural top-level `agentId`. Nested
  //    `data.agentId` fields are deliberately NOT scanned — reaching into
  //    payloads would drift toward the substring joins gate #5 forbids. The
  //    edge carries the DISTINCT `legacy_explore` provenance (never a modern
  //    literal) so downstream can always tell a legacy inference from an
  //    observed anchor. Scope is PROVISIONAL until a real pre-2.1.71
  //    transcript ratifies it.
  if (sidecar?.isLegacyBareExplore === true) {
    const progressOwner = indices.legacyProgressOwner.get(agentFile.hex);
    if (progressOwner !== undefined) {
      return {
        parentAgentId: progressOwner,
        // `isLegacyBareExplore` implies `agentType === 'Explore'`, so the
        // constant is the sidecar value, not an invention.
        subagentType: LEGACY_EXPLORE_AGENT_TYPE,
        edge: makeEdge(sessionId, progressOwner, agentFile.hex, LEGACY_EXPLORE_EDGE_SOURCE, null),
        anchor: null,
      };
    }
  }

  // 6. prompt_id: a forked skill run without an `Agent` block (a slash
  //    command, or a fork the user interrupted) leaves no spawn anchor at all.
  //    Its first record still names the user turn it ran in; when exactly one
  //    foreign transcript carries that turn, that transcript is the parent.
  //    Ambiguity stays an orphan (see pickPromptCarrier). The edge carries
  //    the DISTINCT `prompt_id` provenance and no tool-use id.
  const promptId = asString(agentFile.firstRecord?.['promptId']);
  if (promptId !== undefined) {
    const carrier = pickPromptCarrier(
      indices.promptCarriers.get(promptId),
      agentFile.hex,
      sessionId,
      sidecar?.spawnDepth,
      forkHexes,
    );
    if (carrier !== undefined) {
      return {
        parentAgentId: carrier,
        subagentType: sidecar?.agentType ?? null,
        edge: makeEdge(sessionId, carrier, agentFile.hex, PROMPT_ID_EDGE_SOURCE, null),
        anchor: null,
      };
    }
  }

  // 7. orphan: no join path — never fabricate a parent, emit no edge.
  //    The subagent type is still recoverable from the sidecar when present.
  return {
    parentAgentId: null,
    subagentType: sidecar?.agentType ?? null,
    edge: undefined,
    anchor: null,
  };
}

// --- Timespans --------------------------------------------------------------

interface Timespan {
  startedAt: string;
  endedAt: string;
}

/**
 * Earliest/latest timestamped record of a transcript, compared as instants
 * (C-3). File order is not instant order — a resumed or compacted transcript
 * can append records stamped before earlier lines — so first/last-in-file
 * could shrink or invert the span. Each winning value is returned verbatim
 * (canonicalized downstream); an instant tie keeps the first spelling. Every
 * timestamp is a candidate boundary, so an unparsable one anywhere is a
 * {@link SubstrateError}: skipping it could silently narrow the span.
 *
 * One exception on the END side: a {@link isAfterStopRecord} record is not
 * agent activity. Claude Code writes it after the `Stop` hooks finish, so it
 * is stamped after the turn ended; counting it would advance `last_seen_at`
 * past the hook's 'waiting' and the status rule would read it as new work.
 * Its timestamp is still validated, and it still ends the span when the
 * transcript has nothing else.
 */
function transcriptTimespan(records: readonly unknown[], context: string): Timespan {
  let earliest: { value: string; ms: number } | undefined;
  let latest: { value: string; ms: number } | undefined;
  let latestAfterStop: { value: string; ms: number } | undefined;
  for (const rawRecord of records) {
    const record = asRecord(rawRecord);
    const value = asString(record?.['timestamp']);
    if (value === undefined) {
      continue;
    }
    let ms: number;
    try {
      ms = parseTimestampMs(value, context);
    } catch (error) {
      throw new SubstrateError((error as Error).message);
    }
    if (earliest === undefined || ms < earliest.ms) {
      earliest = { value, ms };
    }
    if (isAfterStopRecord(record)) {
      if (latestAfterStop === undefined || ms > latestAfterStop.ms) {
        latestAfterStop = { value, ms };
      }
    } else if (latest === undefined || ms > latest.ms) {
      latest = { value, ms };
    }
  }
  const end = latest ?? latestAfterStop;
  if (earliest === undefined || end === undefined) {
    throw new SubstrateError(`${context}: transcript has no timestamped record`);
  }
  return { startedAt: earliest.value, endedAt: end.value };
}

/**
 * The `system` record Claude Code appends once the `Stop` hooks have run
 * (`subtype: "stop_hook_summary"`, carrying hook counts and errors). It is
 * bookkeeping about the hooks, written after the turn ended, never activity.
 */
function isAfterStopRecord(record: JsonRecord | undefined): boolean {
  return record?.['type'] === 'system' && record['subtype'] === 'stop_hook_summary';
}

// --- Usage extraction -------------------------------------------------------

/**
 * A token bucket as the API wrote it. Absent and `null` mean zero (the API
 * omits or nulls cache buckets it did not use); any other non-number becomes
 * `NaN`, so the dedupe validator fails loudly instead of the bucket silently
 * counting as zero tokens and $0.
 */
function tokenCount(value: unknown): number {
  if (value === undefined || value === null) {
    return 0;
  }
  return typeof value === 'number' ? value : Number.NaN;
}

/**
 * Maps one API `usage` block onto the five buckets.
 *
 * Cache WRITES arrive two ways: the flat `cache_creation_input_tokens` total,
 * and (on newer records) a `cache_creation` object splitting it by TTL. A
 * flat-only record has always been attributed to `cacheWrite5m` — the API's
 * default TTL, and the unsplit bucket of the cost model.
 *
 * NN2: when the breakdown is present but EMPTY or covers only part of the flat
 * total, the breakdown alone would lose the uncovered tokens. So the known
 * split is kept exactly as written and only the REMAINDER
 * (flat - 5m - 1h) is added to the unsplit bucket. No split is ever invented,
 * and nothing is ever subtracted: a breakdown that exceeds the flat total is
 * kept verbatim, a non-numeric flat total is not trusted over the breakdown,
 * and a non-numeric breakdown value still becomes `NaN` and fails loudly.
 */
function mapUsageBuckets(usage: JsonRecord): TokenBuckets {
  const cacheCreation = asRecord(usage['cache_creation']);
  const flatCacheWrite = tokenCount(usage['cache_creation_input_tokens']);
  let cacheWrite5m = flatCacheWrite;
  let cacheWrite1h = 0;
  if (cacheCreation !== undefined) {
    cacheWrite5m = tokenCount(cacheCreation['ephemeral_5m_input_tokens']);
    cacheWrite1h = tokenCount(cacheCreation['ephemeral_1h_input_tokens']);
    const unsplit = flatCacheWrite - cacheWrite5m - cacheWrite1h;
    if (unsplit > 0) {
      cacheWrite5m += unsplit;
    }
  }
  return {
    input: tokenCount(usage['input_tokens']),
    output: tokenCount(usage['output_tokens']),
    cacheRead: tokenCount(usage['cache_read_input_tokens']),
    cacheWrite5m,
    cacheWrite1h,
  };
}

/** The usage rows the ledger can take, plus the count of records it could not. */
interface ExtractedUsage {
  readonly rows: UsageRow[];
  /**
   * NN1: assistant records carrying a `usage` block but no string `message.id`.
   * They cannot be deduplicated (streamed partials of one message share the
   * id and would otherwise be summed several times), so they stay out of the
   * ledger — but they are counted here instead of vanishing.
   */
  readonly dropped: number;
}

/**
 * A forked subagent's transcript opens with a `fork-context-ref` record that
 * points at the parent's context instead of copying it.
 */
function isForkTranscript(transcript: Transcript): boolean {
  const first = asRecord(transcript.records.find((record) => asRecord(record) !== undefined));
  return asString(first?.['type']) === 'fork-context-ref';
}

/** The owners of every transcript carrying a usage record with each `message.id`. */
function usageOwnersByMessageId(transcripts: readonly Transcript[]): Map<string, Set<string>> {
  const owners = new Map<string, Set<string>>();
  for (const transcript of transcripts) {
    for (const rawRecord of transcript.records) {
      const record = asRecord(rawRecord);
      if (asString(record?.['type']) !== 'assistant') {
        continue;
      }
      const message = asRecord(record?.['message']);
      const messageId = asString(message?.['id']);
      if (messageId === undefined || asRecord(message?.['usage']) === undefined) {
        continue;
      }
      const set = owners.get(messageId) ?? new Set<string>();
      set.add(transcript.owner);
      owners.set(messageId, set);
    }
  }
  return owners;
}

/**
 * One UsageRow per assistant message carrying a `usage` block, across every transcript.
 *
 * Fork inheritance (parser-spec 5.3, amended 2026-10-31): right after its
 * `fork-context-ref` record a fork transcript repeats the parent's assistant
 * message that spawned it — same `message.id`, `parentUuid: null`, the fork's
 * own `agentId`. Those tokens were spent by the parent and are already on the
 * parent's transcript, so the fork's copy is not a usage row. Only that exact
 * shape is skipped; any other `message.id` shared across agents still reaches
 * the dedupe as a loud attribution conflict.
 *
 * Inline forks (parser-spec 5.3, amended 2026-11-14): a 2.1.319+ fork whose
 * sidecar says `isFork: true` has no `fork-context-ref`; it opens with a
 * verbatim copy of its parent's records (usage rows included) and a re-uuid'd
 * copy of the spawning message. A row on such a fork is skipped when its
 * `message.id` also carries usage on the fork's RESOLVED parent transcript
 * (`forkParents`): those tokens were spent by the parent. The fork's own
 * messages exist nowhere else and stay; a shared id on any non-parent
 * transcript still reaches the dedupe as a loud conflict.
 */
function extractUsageRows(
  transcripts: readonly Transcript[],
  forkParents: ReadonlyMap<string, string>,
): ExtractedUsage {
  const rows: UsageRow[] = [];
  let dropped = 0;
  const owners = usageOwnersByMessageId(transcripts);
  for (const transcript of transcripts) {
    const agentId = transcript.isMain ? null : transcript.owner;
    const isFork = isForkTranscript(transcript);
    const forkParent = forkParents.get(transcript.owner);
    for (const rawRecord of transcript.records) {
      const record = asRecord(rawRecord);
      if (asString(record?.['type']) !== 'assistant') {
        continue;
      }
      const message = asRecord(record?.['message']);
      const usage = asRecord(message?.['usage']);
      const messageId = asString(message?.['id']);
      if (usage === undefined) {
        continue;
      }
      if (messageId === undefined) {
        dropped += 1;
        continue;
      }
      // This transcript is always among the owners, so a second one means the
      // message also lives on another agent's transcript.
      if (isFork && record?.['parentUuid'] === null && owners.get(messageId)!.size > 1) {
        continue;
      }
      if (forkParent !== undefined && owners.get(messageId)!.has(forkParent)) {
        continue;
      }
      // The branch of THIS line, so a session that changed branch (or a
      // subagent in another worktree) reports each message where it ran. An
      // empty string names no branch, so it is treated as an absent field.
      const gitBranch = asString(record?.['gitBranch']);
      rows.push({
        messageId,
        model: asString(message?.['model']) ?? '',
        timestamp: asString(record?.['timestamp']) ?? '',
        usage: mapUsageBuckets(usage),
        agentId,
        ...(gitBranch === undefined || gitBranch === '' ? {} : { gitBranch }),
      });
    }
  }
  return { rows, dropped };
}

// --- Public entry point -----------------------------------------------------

/**
 * Reconstructs one session's agents, spawn edges, message-deduped usage and
 * outcomes from already-read file contents. Pure: no I/O, no mutation of the input.
 *
 * @throws {SubstrateError} on an inline-agentId / filename-hex
 *   disagreement, a duplicated agent hex, a `sessionId` contradiction, or a
 *   transcript with no timestamped record.
 * @throws {UsageConflictError} (from {@link dedupeUsageByMessageId}) when rows
 *   sharing a `message.id` disagree on `agentId`, tie two models at max output,
 *   or carry an invalid bucket — never swallowed. Streamed usage partials
 *   collapse to the per-bucket maximum.
 */
export function parseSession(substrate: SessionSubstrate): ParsedSession {
  let malformedLines = 0;
  const files: ParsedFile[] = substrate.files.map((file) => {
    const parsed = parseFile(file.relativePath, file.lines);
    malformedLines += parsed.malformedLines;
    return {
      relativePath: file.relativePath,
      classification: classifyFile(file.relativePath),
      records: parsed.records,
    };
  });

  const sessionId = deriveSessionId(files);
  const agentFiles = collectAgentFiles(files);
  const sidecars = collectSidecars(files);

  const mainRecords = files
    .filter((file) => file.classification.kind === 'main')
    .flatMap((file) => recordValues(file.records));
  const hasMain = mainRecords.length > 0;

  const transcripts: Transcript[] = [];
  if (hasMain) {
    transcripts.push({ owner: sessionId, isMain: true, records: mainRecords });
  }
  for (const agentFile of agentFiles) {
    transcripts.push({ owner: agentFile.hex, isMain: false, records: agentFile.records });
  }

  const indices = buildIndices(transcripts);
  const forkHexes = new Set(
    [...sidecars].filter(([, sidecar]) => sidecar.isFork).map(([hex]) => hex),
  );
  const forkParents = new Map<string, string>();

  const agents: ParsedAgent[] = [];
  const edges: ParsedEdge[] = [];
  const outcomes: ParsedAgentOutcome[] = [];
  const subjects: OutcomeSubject[] = [];
  const anchors = new Map<string, string>();

  if (hasMain) {
    const span = transcriptTimespan(mainRecords, `main transcript (session "${sessionId}")`);
    agents.push({
      id: sessionId,
      type: 'main',
      subagentType: null,
      parentAgentId: null,
      startedAt: span.startedAt,
      endedAt: span.endedAt,
    });
    subjects.push({
      agentId: sessionId,
      endedAt: span.endedAt,
      finished: false,
      spawnError: undefined,
    });
  }

  for (const agentFile of agentFiles) {
    const resolution = resolveParent(
      agentFile,
      sessionId,
      indices,
      sidecars.get(agentFile.hex),
      forkHexes,
    );
    if (forkHexes.has(agentFile.hex) && resolution.parentAgentId !== null) {
      forkParents.set(agentFile.hex, resolution.parentAgentId);
    }
    const span = transcriptTimespan(agentFile.records, `agent "${agentFile.hex}"`);
    const description = sidecars.get(agentFile.hex)?.description;
    agents.push({
      id: agentFile.hex,
      type: 'subagent',
      subagentType: resolution.subagentType,
      parentAgentId: resolution.parentAgentId,
      startedAt: span.startedAt,
      endedAt: span.endedAt,
      // Omitted, not null, when the sidecar carries none - see `ParsedAgent`.
      ...(description === undefined ? {} : { description }),
    });
    if (resolution.edge !== undefined) {
      edges.push(resolution.edge);
    }
    // The STRUCTURAL half of the outcome rule: only an agent that actually
    // materialized a transcript can be reached here, so a refused spawn
    // (`concurrency_limit`, 19 of the 33 real error results) yields no row and
    // no outcome — nothing is invented for an agent that never existed. The
    // CAUSE half is the normalizer's: `user_interrupt` DOES resolve to a real
    // transcript and must not be read as a failure.
    let spawnError: SpawnError | undefined;
    if (resolution.anchor !== null) {
      anchors.set(agentFile.hex, resolution.anchor);
      spawnError = indices.failedSpawns.get(resolution.anchor);
      if (spawnError !== undefined) {
        outcomes.push({
          agentId: agentFile.hex,
          cause: spawnError.cause,
          toolUseId: resolution.anchor,
        });
      }
    }
    subjects.push({
      agentId: agentFile.hex,
      endedAt: span.endedAt,
      finished: sidecars.get(agentFile.hex)?.finished === true,
      spawnError,
    });
  }

  // Only the ledger and the census read these: they are calls, not turns, so
  // they must not move an agent's timespan, spawns, errors or tool calls.
  const modelCalls = files
    .filter((file) => file.classification.kind === 'model-calls')
    .flatMap((file) => modelCallsAsAssistantRecords(recordValues(file.records)));

  // One list for both readers: the labels join the ledger row for row only when
  // they are read from the same records under the same fork map.
  const billed = [...transcripts, { owner: sessionId, isMain: true, records: modelCalls }];
  const extracted = extractUsageRows(billed, forkParents);
  const usage: DedupedUsage[] = dedupeUsageByMessageId(extracted.rows);
  const apiErrors = extractApiErrors(transcripts, forkParents);
  const toolCalls = extractToolCalls(transcripts, forkParents);
  const promptFacts = extractPromptFacts(billed, forkParents);
  const agentMessages = extractAgentMessages(transcripts, toolCalls.calls, forkParents);
  const lineage = extractSessionLineage(mainRecords);
  const mcpProblems = extractMcpProblems(transcripts, forkParents);
  const toolDenials = extractToolDenials(transcripts, forkParents);
  const hookRuns = extractHookRuns(transcripts, forkParents);
  const usageLimits = extractUsageLimits(transcripts, forkParents);
  const compactions = extractCompactions(transcripts, forkParents);
  const identity = extractIdentityRecords(transcripts, forkParents);
  const spawnCalls = extractSpawnCalls(transcripts, forkParents);
  const workflows = collectWorkflowRuns(files, agentFiles);

  return {
    sessionId,
    agents,
    edges,
    usage,
    usageAttribution: extractUsageAttribution(billed, forkParents),
    messageFacts: promptFacts.messages,
    prompts: promptFacts.prompts,
    outcomes,
    statusEvidence: resolveAgentRuns(transcripts, subjects),
    claudeCodeVersions: collectClaudeCodeVersions(files),
    usageRecordsDropped: extracted.dropped,
    formatCensus: censusFormat(
      [
        ...files.map((file) => ({
          isTranscript: file.classification.kind === 'main' || file.classification.kind === 'agent',
          records: recordValues(file.records),
        })),
        { isTranscript: true, records: modelCalls },
      ],
      malformedLines,
    ),
    costState: extractCostState(mainRecords),
    title: extractSessionTitle(mainRecords),
    credentialKind: extractCredentialKind(mainRecords),
    apiErrors: apiErrors.errors,
    apiErrorRecordsUnreadable: apiErrors.unreadable,
    toolCalls: toolCalls.calls,
    toolUseBlocksUnreadable: toolCalls.unreadable,
    hookRuns: hookRuns.runs,
    hookRunRecordsUnreadable: hookRuns.unreadable,
    durations: extractSessionDurations(mainRecords),
    agentMessages: agentMessages.messages,
    lineage: lineage.sources,
    mcpProblems: mcpProblems.problems,
    toolDenials: toolDenials.denials,
    sideRecordsUnreadable:
      agentMessages.unreadable +
      lineage.unreadable +
      mcpProblems.unreadable +
      toolDenials.unreadable,
    limitRefusals: usageLimits.refusals,
    usageSnapshots: usageLimits.snapshots,
    usageLimitRecordsUnreadable: usageLimits.unreadable,
    compactions: compactions.compactions,
    compactionRecordsUnreadable: compactions.unreadable,
    customTitle: identity.customTitle,
    agentName: identity.agentName,
    pullRequests: identity.pullRequests,
    gitOperations: identity.gitOperations,
    identityRecordsUnreadable:
      identity.unreadableNames + identity.unreadableLinks + identity.unreadableOperations,
    agentSpawns: collectAgentSpawns(agentFiles, sidecars, anchors, spawnCalls.calls),
    spawnCallsUnreadable: spawnCalls.unreadable,
    workflowRuns: workflows.runs,
    workflowRecordsUnreadable: workflows.unreadable,
  };
}

/**
 * One row per subagent that left evidence of how it was spawned: the call its
 * parent anchor resolved to, its sidecar, or both. The two background flags
 * stay apart, because a call that asked for the background can still have run
 * in the foreground. An agent with neither is left out, not given empty facts.
 */
function collectAgentSpawns(
  agentFiles: readonly AgentFile[],
  sidecars: ReadonlyMap<string, AgentSidecar>,
  anchors: ReadonlyMap<string, string>,
  calls: readonly ParsedSpawnCall[],
): ParsedAgentSpawn[] {
  const callById = new Map(calls.map((call) => [call.toolUseId, call]));
  const spawns: ParsedAgentSpawn[] = [];
  for (const { hex } of agentFiles) {
    const sidecar = sidecars.get(hex);
    const call = callById.get(anchors.get(hex) ?? '');
    if (sidecar === undefined && call === undefined) {
      continue;
    }
    spawns.push({
      agentId: hex,
      askedBackground: call?.background ?? null,
      ranBackground: sidecar?.spawn.background ?? null,
      askedModel: call?.model ?? null,
      askedEffort: call?.effort ?? null,
      askedIsolation: call?.isolation ?? null,
      isFork: sidecar?.isFork === true || call?.fork === true,
      spawnDepth: sidecar?.spawnDepth ?? null,
      worktreePath: sidecar?.spawn.worktreePath ?? null,
      worktreeBranch: sidecar?.spawn.worktreeBranch ?? null,
      worktreeRemoved: sidecar?.spawn.worktreeRemoved === true,
    });
  }
  return spawns;
}

/**
 * The workflow runs of the session: what each journal says, plus the agents
 * whose transcripts lie in the run's directory although no journal names them.
 * Membership is the directory, a fact of the disk; phase, label and result are
 * the journal's and stay `null` without it.
 */
function collectWorkflowRuns(
  files: readonly ParsedFile[],
  agentFiles: readonly AgentFile[],
): { runs: ParsedSessionWorkflowRun[]; unreadable: number } {
  const journals: WorkflowJournal[] = [];
  for (const { classification, records } of files) {
    if (classification.kind === 'journal' && classification.workflowId !== undefined) {
      journals.push({ runId: classification.workflowId, records: recordValues(records) });
    }
  }
  const extracted = extractWorkflowRuns(journals);
  const runs = new Map<string, ParsedSessionWorkflowRun>();
  for (const { runId, agents } of extracted.runs) {
    runs.set(runId, {
      runId,
      journalRead: true,
      agents: agents.map((agent, position) => ({ ...agent, position })),
    });
  }
  for (const { hex, workflowId } of agentFiles) {
    if (workflowId === undefined) {
      continue;
    }
    const run = runs.get(workflowId) ?? { runId: workflowId, journalRead: false, agents: [] };
    runs.set(workflowId, run);
    if (!run.agents.some((agent) => agent.agentId === hex)) {
      run.agents.push({
        agentId: hex,
        position: null,
        phase: null,
        label: null,
        resultRecorded: null,
      });
    }
  }
  return { runs: [...runs.values()], unreadable: extracted.unreadable };
}

/**
 * Parser-gate #10 (added 2026-09-26; the gate had counted it green on the
 * branch-on-shape half alone). Reads the per-record `version` field for
 * provenance and nothing else - see `ParsedSession.claudeCodeVersions`.
 */
function collectClaudeCodeVersions(files: readonly ParsedFile[]): string[] {
  const versions = new Set<string>();
  for (const file of files) {
    for (const value of recordValues(file.records)) {
      if (typeof value !== 'object' || value === null) continue;
      const version = (value as { version?: unknown }).version;
      if (typeof version === 'string' && version !== '') versions.add(version);
    }
  }
  return [...versions].sort();
}
