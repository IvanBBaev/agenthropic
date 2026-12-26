/**
 * Agent-outcome classification: why an errored spawn result failed
 * ({@link classifyAgentOutcomeCause}), and how each run ended
 * ({@link resolveAgentRuns}, whose own header lists the other witnesses).
 *
 * The first half reads the PARENT-side `Agent`/`Workflow` `tool_result`.
 *
 * WHY THIS SHAPE AND NOTHING ELSE
 *
 * Four candidate signals exist in a real corpus; three of them are traps, and
 * they were measured before this module was written (2555 transcripts,
 * 422,461 JSONL records):
 *
 *  - `stop_reason` is NOT a failure oracle. Corpus-wide it is only `tool_use`
 *    (122,679), `end_turn` (3,050), `stop_sequence` (829) and `refusal` (2);
 *    876 of 1252 subagent transcripts simply END on `tool_use`. Reading that
 *    as failure would report ~70% of all agents failed.
 *  - Tool-level `is_error: true` on ANY tool is noise — 862 of 2552 files carry
 *    one. A failed grep and a missing file are not a failed agent. This is the
 *    forbidden heuristic.
 *  - `isApiErrorMessage: true` marks a failed TURN, not a failed AGENT (780
 *    records across 435 files; the sessions continue straight past them).
 *  - What IS left: a `tool_result` with `is_error: true` whose `tool_use_id`
 *    names a MATERIALIZED `Agent`/`Workflow` spawn block. Corpus-wide that is
 *    1421 ok against 33 errors, in five legible causes — small, structural, and
 *    attributable to exactly one child.
 *
 * THE `ok` FIGURE READ `1243` UNTIL 2026-09-02 AND WAS WRONG. It came from a
 * scan that collected `Task`/`Agent` spawns but not `Workflow` ones — and so
 * did the `30` it was originally paired with. When the error count was later
 * corrected to 33 the number beside it was left behind, so the two halves of
 * one ratio were being quoted from two different measurements. Re-measured
 * whole on 2026-09-02 (2693 transcripts, 461,334 records, 0 unparseable):
 * 1454 spawn results, 1421 ok / 33 error, causes 19 / 7 / 3 / 2 / 2.
 *
 * Across three scans of a corpus that kept growing, the `ok` side moved
 * 1243 -> 1369 -> 1421 while the error count and, more importantly, the CAUSE
 * SET did not move at all. That stability — not the absolute figures, which
 * are stale the day after they are taken — is the property this module rests
 * on, and it is why the classifier matches on prefixes and drops anything new
 * into `unclassified` instead of widening a bucket to fit it.
 *
 * Matching is anchored on the message PREFIX (or, for the dispatch case, on a
 * fixed interior phrase), never on `is_error` alone, so a new failure text
 * lands in `unclassified` rather than silently joining an existing bucket.
 */
import type { AgentOutcomeCause } from '@agenthropic/shared';

/**
 * Every cause, as a runtime value, pinned to the shared union by `satisfies`
 * (the {@link LEGACY_EXPLORE_EDGE_SOURCE} idiom): a drift in the shared type
 * fails compilation here, and the migration-17 CHECK lists the same literals.
 */
export const AGENT_OUTCOME_CAUSES = [
  'concurrency_limit',
  'user_interrupt',
  'permission_failed',
  'dispatch_unavailable',
  'terminated_early',
  'unclassified',
] as const satisfies readonly AgentOutcomeCause[];

/**
 * The measured cause patterns, in match order. Each is the literal text a real
 * `tool_result` carried; none of them is a guess.
 */
const CAUSE_PATTERNS: ReadonlyArray<readonly [RegExp, AgentOutcomeCause]> = [
  // 19/33 — the spawn was refused outright; the agent never existed.
  [/^Concurrent subagent limit reached\./, 'concurrency_limit'],
  // 7/33 — a human stopped it. Resolves to a REAL transcript, and is the
  // reason a structural "did a transcript exist?" gate alone is not enough.
  [/^\[Request interrupted by user/, 'user_interrupt'],
  // 3/33 — the permission stream closed before an answer; nothing was started.
  [/^Tool permission request failed:/, 'permission_failed'],
  // 2/33 — dispatch-time model unavailability. Phrased with the model name
  // first ("claude-sonnet-5[1m] is temporarily unavailable (timed out), so auto
  // mode cannot determine ..."), so this one matches an interior phrase.
  [
    / is temporarily unavailable \(timed out\), so auto mode cannot determine/,
    'dispatch_unavailable',
  ],
  // 2/33 — the ONLY unambiguous 'error': the agent ran and was terminated.
  [/^Agent terminated early due to an API error/, 'terminated_early'],
];

/**
 * Classify one error `tool_result`'s text. Total and pure: an unrecognised (or
 * non-string, hence empty) message yields `unclassified`, which is recorded but
 * never promoted to an 'error' status.
 *
 * The caller is responsible for the structural half of the rule — only a
 * `tool_use_id` that names a real `Agent`/`Workflow` spawn block may reach
 * here. That gate is what keeps the forbidden any-tool `is_error` heuristic out.
 */
export function classifyAgentOutcomeCause(message: string): AgentOutcomeCause {
  for (const [pattern, cause] of CAUSE_PATTERNS) {
    if (pattern.test(message)) {
      return cause;
    }
  }
  return 'unclassified';
}

/**
 * HOW A RUN ENDED - the resolver behind `ParsedSession.statusEvidence` (DP-1).
 *
 * The errored spawn result above is one witness of an ending. A corpus read on
 * 2026-12-26 (about 4,770 sidecars) carries five more:
 *
 *  - The parent's `task_status` attachments, `taskType: 'local_agent'`: 7,164
 *    running, 1,419 completed, 39 failed, 1 killed. `taskId` is the child's hex.
 *    `local_bash` rows (1,496) are background commands, not agents.
 *  - The result of a synchronous `Agent` call: about 170 with `toolUseResult`
 *    `{status: 'completed', agentId}`. An async launch answers at once with
 *    `async_launched` (3,353), which says that the run STARTED.
 *  - The notification the parent receives when a background run ends. It has two
 *    shapes with one text. To an idle parent it is a `user` record: for known
 *    agents 2,255 completed, 544 failed, 26 stopped. To a parent in the middle
 *    of a turn it is a `queued_command` attachment: 2,945 completed, 66 failed,
 *    32 killed. The first counts only when `origin.kind` is `task-notification`,
 *    the second only when `commandMode` is, so a prompt that quotes one is not a
 *    witness. (`origin` is absent on 1,340 of the 12,227 queued ones.) Without
 *    them failed runs whose sidecar says `finished` would read completed.
 *  - The answer to the agent's own `SubagentHandback` call: 3,317, every one in
 *    the agent's OWN transcript, so its source is that transcript. A fifth of
 *    the agents add a closing sentence after it; that is the tail of the same
 *    run. A new prompt or another tool call is not.
 *  - The sidecar's `finished: true`: 2,028 sidecars; absent on the others and
 *    never false. It has no timestamp, so it can only speak for the last message
 *    of the transcript, and only when that message is at rest (`end_turn` or
 *    `stop_sequence`). A tool call, a tool result or a prompt after it means that
 *    the agent was resumed and the flag is stale. Of the 2,028, one ends neither
 *    at rest nor in a hand-back.
 *
 * A main agent has no ending of its own. Its last message being an `end_turn`
 * means the turn is over and the next move is the user's.
 *
 * THE RULE. Every witness is placed at its instant. One that is older than the
 * agent's last message is dropped: the agent was resumed after it. Of the rest
 * the latest wins, and at one instant failed beats killed beats completed. With
 * no witness left the agent is `active`. `stop_reason` never means failure here,
 * and `end_turn` in a subagent means nothing: agents that go on are full of them.
 *
 * AN INTERRUPT MARKER IS NOT ACTIVITY. When a subagent is stopped the harness
 * writes `[Request interrupted by user]` into its transcript as a `user` record,
 * after the parent's notice: in seven agents 1 to 293 ms after it. Counted as a
 * message it would read as a resume and drop the notice, so it is skipped.
 *
 * KNOWN LIMITS.
 *  - A resumed agent whose sidecar still says `finished: true` reads completed
 *    between two turns of the new run, when its last message is at rest again.
 *  - A `SubagentStop` hook received after a failure record is later evidence, so
 *    the hook's completed stands over the error (`db/status-evidence.ts`).
 */

/** What the evidence says about a run. Storage maps it to an `AgentStatus`. */
export type AgentRunVerdict = 'active' | 'turn_ended' | 'completed' | 'failed' | 'killed';

/** The file the evidence was read from. */
export type AgentRunSource = 'sidecar' | 'parent_transcript' | 'own_transcript';

/** The resolved evidence about one agent of a session. */
export interface AgentRunEvidence {
  agentId: string;
  verdict: AgentRunVerdict;
  source: AgentRunSource;
  /** The instant the evidence is about, as the record spells it. */
  at: string;
}

/** One transcript to read witnesses from; `owner` is the agent it belongs to. */
export interface OutcomeTranscript {
  owner: string;
  isMain: boolean;
  records: readonly unknown[];
}

/** What the caller already knows about one agent of the session. */
export interface OutcomeSubject {
  agentId: string;
  /** The last record instant of the agent's transcript. */
  endedAt: string;
  /** The sidecar's `finished: true`. */
  finished: boolean;
  /** The errored result that answered this agent's spawn block, if any. */
  spawnError: SpawnError | undefined;
}

/** An errored spawn result: its classified cause and when it was written. */
export interface SpawnError {
  cause: AgentOutcomeCause;
  at: string | undefined;
}

type EndedVerdict = 'completed' | 'killed' | 'failed';

interface Witness {
  verdict: EndedVerdict;
  source: AgentRunSource;
  at: string;
  ms: number;
}

/** An agent's last message: the newest `user` / `assistant` record. */
interface LastMessage {
  at: string;
  ms: number;
  /** `stop_reason` of an assistant message; `undefined` for a user one. */
  stopReason: unknown;
}

const VERDICT_RANK: Readonly<Record<EndedVerdict, number>> = { completed: 0, killed: 1, failed: 2 };

const TASK_STATUS_VERDICTS: ReadonlyMap<unknown, EndedVerdict> = new Map([
  ['completed', 'completed'],
  ['failed', 'failed'],
  ['killed', 'killed'],
]);

/**
 * The one spawn-result cause that states how the RUN ended. An interrupted call
 * says that the caller stopped waiting (when the agent itself was stopped, a
 * `killed` or `stopped` record says so), and the other causes refused the spawn.
 */
const SPAWN_ERROR_VERDICTS: ReadonlyMap<AgentOutcomeCause, EndedVerdict> = new Map([
  ['terminated_early', 'failed'],
]);

const NOTIFICATION_VERDICTS: ReadonlyMap<unknown, EndedVerdict> = new Map([
  ...TASK_STATUS_VERDICTS,
  ['stopped', 'killed'],
]);

const NOTIFICATION_PATTERN =
  /^\s*<task-notification>\s*<task-id>([^<]+)<\/task-id>[\s\S]*?<status>([^<]+)<\/status>/;

const NOTIFICATION_KIND = 'task-notification';

const INTERRUPT_MARKER = /^\[Request interrupted by user/;

const HANDBACK_TOOL = 'SubagentHandback';

type JsonObject = Record<string, unknown>;

function asObject(value: unknown): JsonObject | undefined {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
    ? (value as JsonObject)
    : undefined;
}

/** The record's `message.content` blocks of one type. */
function contentBlocks(record: JsonObject, type: string): JsonObject[] {
  const content = asObject(record['message'])?.['content'];
  return Array.isArray(content)
    ? content.map(asObject).filter((block): block is JsonObject => block?.['type'] === type)
    : [];
}

/** A witness, unless its record carries no readable instant to place it at. */
function witness(verdict: EndedVerdict, source: AgentRunSource, at: unknown): Witness | undefined {
  const ms = typeof at === 'string' ? Date.parse(at) : Number.NaN;
  return Number.isNaN(ms) ? undefined : { verdict, source, at: at as string, ms };
}

/** The text of a notification Claude Code wrote, in either shape; else `undefined`. */
function notificationText(record: JsonObject): unknown {
  const queued = asObject(record['attachment']);
  if (queued !== undefined) {
    return queued['type'] === 'queued_command' && queued['commandMode'] === NOTIFICATION_KIND
      ? queued['prompt']
      : undefined;
  }
  return asObject(record['origin'])?.['kind'] === NOTIFICATION_KIND
    ? asObject(record['message'])?.['content']
    : undefined;
}

/** The agent and the ending that a notification record names, if it is one. */
function notifiedEnding(record: JsonObject): { taskId: string; verdict: EndedVerdict } | undefined {
  const content = notificationText(record);
  const match = typeof content === 'string' ? NOTIFICATION_PATTERN.exec(content) : null;
  const verdict = NOTIFICATION_VERDICTS.get(match?.[2]);
  return match === null || verdict === undefined
    ? undefined
    : { taskId: match[1] as string, verdict };
}

/** The record the harness appends to a transcript when its run is interrupted. */
function isInterruptMarker(record: JsonObject): boolean {
  return (
    record['type'] === 'user' &&
    contentBlocks(record, 'text').some(
      ({ text }) => typeof text === 'string' && INTERRUPT_MARKER.test(text),
    )
  );
}

/** A finished message: nothing is in flight and no answer is due. */
function isAtRest(message: LastMessage): boolean {
  return message.stopReason === 'end_turn' || message.stopReason === 'stop_sequence';
}

/** Pure. One entry per subject, in subject order. */
export function resolveAgentRuns(
  transcripts: readonly OutcomeTranscript[],
  subjects: readonly OutcomeSubject[],
): AgentRunEvidence[] {
  const witnesses = new Map<string, Witness[]>();
  const lastMessages = new Map<string, LastMessage>();
  const mainOwners = new Set<string>();
  const add = (agentId: unknown, found: Witness | undefined): void => {
    if (typeof agentId !== 'string' || found === undefined) return;
    const known = witnesses.get(agentId);
    if (known === undefined) witnesses.set(agentId, [found]);
    else known.push(found);
  };

  for (const { owner, isMain, records } of transcripts) {
    if (isMain) mainOwners.add(owner);
    const handbackIds = new Set<unknown>();
    let handedBack = false;
    for (const rawRecord of records) {
      const record = asObject(rawRecord);
      if (record === undefined) continue;
      const at = record['timestamp'];
      const notified = notifiedEnding(record);
      if (notified !== undefined) {
        add(notified.taskId, witness(notified.verdict, 'parent_transcript', at));
      }
      if (record['type'] === 'attachment') {
        const task = asObject(record['attachment']);
        const verdict = TASK_STATUS_VERDICTS.get(task?.['status']);
        if (
          task?.['type'] === 'task_status' &&
          task['taskType'] === 'local_agent' &&
          verdict !== undefined
        ) {
          add(task['taskId'], witness(verdict, 'parent_transcript', at));
        }
        continue;
      }
      // An inline sidechain record in a main transcript is another agent's, and
      // an interrupt marker is not the agent going on.
      if (
        (record['type'] !== 'user' && record['type'] !== 'assistant') ||
        (isMain ? record['isSidechain'] === true : isInterruptMarker(record))
      ) {
        continue;
      }
      const ms = typeof at === 'string' ? Date.parse(at) : Number.NaN;
      const previous = lastMessages.get(owner);
      if (ms >= (previous?.ms ?? Number.NEGATIVE_INFINITY)) {
        lastMessages.set(owner, {
          at: at as string,
          ms,
          stopReason: asObject(record['message'])?.['stop_reason'],
        });
      }
      if (record['type'] === 'assistant') {
        for (const block of contentBlocks(record, 'tool_use')) {
          handedBack = false;
          if (block['name'] === HANDBACK_TOOL) handbackIds.add(block['id']);
        }
        continue;
      }
      const result = asObject(record['toolUseResult']);
      if (result?.['status'] === 'completed') {
        add(result['agentId'], witness('completed', 'parent_transcript', at));
      }
      handedBack = contentBlocks(record, 'tool_result').some(
        (block) => handbackIds.has(block['tool_use_id']) && block['is_error'] !== true,
      );
    }
    if (handedBack && !isMain) {
      add(owner, witness('completed', 'own_transcript', lastMessages.get(owner)?.at));
    }
  }

  return subjects.map((subject): AgentRunEvidence => {
    const { agentId, spawnError } = subject;
    const last = lastMessages.get(agentId) ?? {
      at: subject.endedAt,
      ms: Date.parse(subject.endedAt),
      stopReason: undefined,
    };
    const errorVerdict =
      spawnError === undefined ? undefined : SPAWN_ERROR_VERDICTS.get(spawnError.cause);
    if (errorVerdict !== undefined) {
      add(agentId, witness(errorVerdict, 'parent_transcript', spawnError?.at));
    }
    const atRest = isAtRest(last);
    if (subject.finished && atRest) {
      add(agentId, witness('completed', 'sidecar', last.at));
    }

    let best: Witness | undefined;
    for (const candidate of witnesses.get(agentId) ?? []) {
      if (candidate.ms < last.ms) continue;
      if (
        best === undefined ||
        candidate.ms > best.ms ||
        (candidate.ms === best.ms && VERDICT_RANK[candidate.verdict] > VERDICT_RANK[best.verdict])
      ) {
        best = candidate;
      }
    }
    if (best !== undefined) {
      return { agentId, verdict: best.verdict, source: best.source, at: best.at };
    }
    if (mainOwners.has(agentId) && last.stopReason === 'end_turn') {
      return { agentId, verdict: 'turn_ended', source: 'own_transcript', at: last.at };
    }
    // While a tool runs or an answer is due, the records written in between are
    // work, so the newest of them is the instant. After a finished message they
    // are bookkeeping (stop-hook output), written after a stop hook has already
    // reported, and must not read as activity later than that stop.
    return {
      agentId,
      verdict: 'active',
      source: 'own_transcript',
      at: atRest ? last.at : subject.endedAt,
    };
  });
}
