/**
 * WP-IN6 — the pure Normalizer: parser output in, storage-shaped rows out.
 *
 * This module is DETERMINISTIC AND SIDE-EFFECT FREE by contract. It touches no
 * database, no clock, no filesystem and no environment; the same
 * {@link ParsedSession} and the same {@link NormalizeOptions} always produce the
 * same {@link NormalizedSession}. Everything that makes ingest impure — the
 * transaction, the edge `created_at` stamp — lives in WP-IN7
 * (`project-session.ts`), on the other side of this seam.
 *
 * That split is not tidiness. It is what makes the two hardest properties of
 * this pipeline testable in isolation:
 *
 *  - the ORDERING rule (agents must be inserted parent-first, because
 *    `agents.parent_agent_id` is a self-FK) and the FK-safety rule (a parent
 *    that will not be inserted first is nulled on the agent row while the spawn
 *    relation survives in the FK-free `orchestration_edges`) are decided here,
 *    as a value, and can be asserted without a database;
 *  - the WP-IN10 replay checkpoint can reason about "would this session project
 *    the same rows?" because the answer is a pure function of the substrate.
 *
 * The normalizer takes NO position on liveness beyond {@link LIVENESS_STATUS}
 * (see the note there): reading a transcript proves activity, never
 * termination. The ONE exception is an OBSERVED outcome — a parent-side spawn
 * result that says in words that the agent was terminated (see
 * {@link ERROR_CAUSES}). That is not an inference from silence; it is a
 * statement in the transcript, and it is the only producer the `'error'` status
 * has ever had.
 */
import { canonicalizeTimestamp } from '@agenthropic/core';
import type { ParsedAgent, ParsedSession, DedupedUsage } from '@agenthropic/core';
import type { AgentOutcomeCause, AgentStatus, SessionPartialDto } from '@agenthropic/shared';
import type { AgentUpsert } from '../db/agents';
import type { ApiErrorRow } from '../db/api-errors';
import type { OrchestrationEdgeInsert } from '../db/edges';
import type { SessionUpsert } from '../db/sessions';
import type { ToolCallRow } from '../db/tool-calls';
import { storedLabel } from './label';
import { storedToolName } from './tool-name';

/**
 * The only status ingest asserts from reading alone (an observed ERROR_CAUSES
 * outcome asserts 'error' instead - see {@link statusForOutcome}).
 *
 * READING A TRANSCRIPT PROVES ACTIVITY, NEVER TERMINATION. A JSONL file that
 * has stopped growing is indistinguishable from one whose next line has not
 * been flushed yet, so `endedAt` (which the parser always fills from the LAST
 * record's timestamp) is evidence of the most recent activity — not of an
 * ending. Deriving 'completed' from it was a confident lie: it marked every
 * agent finished the first time its transcript was read, while it was still
 * running.
 *
 * The terminal verdict belongs to whatever OBSERVES the ending:
 *   - `SubagentStop` (hook)  -> 'completed' for that subagent
 *   - `Stop` (hook)          -> 'waiting'   for the main agent (idle, per turn)
 *   - the WP-IN12 watchdog   -> 'unknown'   when activity goes stale
 *
 * Consequence, stated plainly rather than hidden: with NO hooks installed
 * nothing ever reports 'completed'; agents go 'working' -> 'unknown'. That is
 * the honest reading of the evidence available.
 *
 * Note the upserts do not apply this unconditionally — `db/agents.ts` and
 * `db/sessions.ts` keep observed terminals sticky and only revert an inferred
 * state when the JSONL timestamps strictly advance.
 */
export const LIVENESS_STATUS = 'working';

/**
 * The ONE cause that becomes an 'error' status — and the reason the other four
 * do not.
 *
 * `'error'` has been in the `agents.status` CHECK, in the API's status counts
 * and in the UI's bucket since the schema was written, with NO producer
 * anywhere in `src/`. An operator reading zero errors was reading a bucket that
 * was structurally incapable of being non-empty. This set is that bucket's
 * first and only producer, and it is deliberately the narrowest honest one:
 *
 *  - `terminated_early` — "Agent terminated early due to an API error". The
 *    agent RAN and was killed by something outside the session. There is no
 *    reading of that which is not a failure. This is the whole set.
 *  - `user_interrupt` — a human pressed stop. It resolves to a REAL transcript
 *    (7 of the 9 real error results that do), so a structural "did it run?"
 *    test alone would sweep it in. Stopping your own agent is not a failure and
 *    counting it as one would more than quadruple the number.
 *  - `concurrency_limit`, `permission_failed`, `dispatch_unavailable` — the
 *    spawn was refused; no agent existed to fail. The parser emits no outcome
 *    for these on a real corpus (no transcript, no row), and if some future
 *    substrate ever pairs one with a materialized agent, this set still
 *    declines to call it an error rather than guessing.
 *  - `unclassified` — an error result on a real spawn block with unrecognised
 *    text. RECORDED (the cause column keeps it), never promoted. Among the
 *    error results that reach a real agent the benign cause outnumbers the
 *    fatal one 7 to 2, so "unknown text" is far likelier to be benign than
 *    fatal; defaulting it to 'error' would be an inflation, not caution.
 *
 * On the author's own 2555-transcript corpus this yields TWO errored agents.
 * A design that yields thirty has flattened the causes.
 */
const ERROR_CAUSES: ReadonlySet<AgentOutcomeCause> = new Set<AgentOutcomeCause>([
  'terminated_early',
]);

/**
 * The status an observed outcome asserts. Note what this is NOT: it never
 * downgrades to a terminal on the strength of silence, and it never invents
 * 'completed'. Only an outcome the transcript actually recorded moves anything,
 * and only in one direction.
 */
function statusForOutcome(cause: AgentOutcomeCause | null): AgentStatus {
  return cause !== null && ERROR_CAUSES.has(cause) ? 'error' : LIVENESS_STATUS;
}

/**
 * An edge as the normalizer can know it: everything except `created_at`, which
 * is a wall-clock reading and therefore the projection's business.
 */
export type NormalizedEdge = Omit<OrchestrationEdgeInsert, 'createdAt'>;

/** The storage-shaped, insertion-ordered projection of one parsed session. */
export interface NormalizedSession {
  readonly sessionId: string;
  readonly session: SessionUpsert;
  /**
   * Agents in a SAFE INSERTION ORDER: every row's `parentAgentId` either is
   * null or names an agent that appears earlier in this array.
   */
  readonly agents: readonly AgentUpsert[];
  readonly edges: readonly NormalizedEdge[];
  /** Deduped usage, passed through untouched — the fan-out is WP-D8's rule. */
  readonly usage: readonly DedupedUsage[];
  /**
   * The session's failed API attempts (migration 34), attributed and shaped
   * for storage: the main agent resolved to the session id, as the usage
   * writer resolves it, and both words under the label storage rule.
   */
  readonly apiErrors: readonly ApiErrorRow[];
  /**
   * The session's tool calls (migration 35), attributed and shaped for
   * storage: the main agent resolved to the session id, as for usage, and the
   * name under the tool-name storage rule.
   */
  readonly toolCalls: readonly ToolCallRow[];
}

/** The per-ingest facts the normalizer cannot derive from the substrate. */
export interface NormalizeOptions {
  readonly projectSlug: string | null;
  readonly instance: string;
  readonly hostId: string;
  /**
   * Owner decision 1: whether THIS pass read the session whole. The corpus
   * runner sets it when the main transcript was over the read cap and only the
   * subagent transcripts were ingested; absent / null means a whole read.
   */
  readonly partial?: SessionPartialDto | null;
}

/**
 * Order agents parent-first so a child never precedes the agent its
 * self-referential `parent_agent_id` points at. An agent is a root when its
 * parent is null OR is not itself a materialized agent node. Handles depth-N
 * by construction (BFS over the single-parent tree); any residual (a cycle,
 * which a tree cannot produce) is appended in stable input order as a
 * defensive fallback.
 */
function topoOrderAgents(
  agents: readonly ParsedAgent[],
  nodeIds: ReadonlySet<string>,
): ParsedAgent[] {
  const isRoot = (agent: ParsedAgent): boolean =>
    agent.parentAgentId === null || !nodeIds.has(agent.parentAgentId);

  const childrenByParent = new Map<string, ParsedAgent[]>();
  for (const agent of agents) {
    if (isRoot(agent)) {
      continue;
    }
    // Not a root => parentAgentId is a non-null id that is itself a node.
    const parentId = agent.parentAgentId as string;
    const siblings = childrenByParent.get(parentId) ?? [];
    siblings.push(agent);
    childrenByParent.set(parentId, siblings);
  }

  const ordered: ParsedAgent[] = [];
  const emitted = new Set<string>();
  const queue: ParsedAgent[] = agents.filter(isRoot);
  while (queue.length > 0) {
    const node = queue.shift() as ParsedAgent;
    // Dedupe by id. `parseSession` cannot hand us two agents with one id -
    // `collectAgentFiles` throws SubstrateError on a repeated hex - but this
    // function is pure, exported and takes any ParsedSession value, so the
    // guard is live code at ITS contract boundary, not a defensive stub. It is
    // exercised directly; emitting a duplicate would make the agents upsert
    // write the same row twice within one transaction.
    if (emitted.has(node.id)) {
      continue;
    }
    ordered.push(node);
    emitted.add(node.id);
    for (const child of childrenByParent.get(node.id) ?? []) {
      queue.push(child);
    }
  }

  // Residual pass. NOT unreachable: `resolveParent` anchors a child to whoever
  // owns its sidecar's `toolUseId`, and a depth-2 parent block legitimately
  // lives inside a depth-1 agent transcript, so two sidecars naming each
  // other's block yield A -> B -> A from a corpus the parser has no basis to
  // reject. BFS emits neither member (neither is a root), and dropping them
  // would let the agents self-FK roll back the whole session. Appending in raw
  // input order cuts the cycle at exactly one point; the loop below nulls only
  // the parent that is not yet inserted, and the relation survives in
  // `orchestration_edges`, which carries no FK.
  if (ordered.length < agents.length) {
    for (const agent of agents) {
      if (!emitted.has(agent.id)) {
        ordered.push(agent);
        emitted.add(agent.id);
      }
    }
  }
  return ordered;
}

/** Earliest `startedAt` across agents, or null when there are none. */
function minStartedAt(agents: readonly ParsedAgent[]): string | null {
  let earliest: string | null = null;
  for (const agent of agents) {
    if (earliest === null || agent.startedAt < earliest) {
      earliest = agent.startedAt;
    }
  }
  return earliest;
}

/**
 * Latest activity across agents, or null when there are none.
 *
 * `endedAt` is the LAST record timestamp of a transcript, which the parser
 * always fills (a transcript with no timestamped record raises SubstrateError
 * rather than ending open) — so there is no "open agent" arm to fall back to,
 * and none is invented here.
 */
function maxLastActivity(agents: readonly ParsedAgent[]): string | null {
  let latest: string | null = null;
  for (const agent of agents) {
    if (latest === null || agent.endedAt > latest) {
      latest = agent.endedAt;
    }
  }
  return latest;
}

/**
 * The agent with both span instants in canonical `toISOString` form.
 *
 * THE TIMESTAMP BOUNDARY. The parser hands over each transcript's first/last
 * record `timestamp` verbatim (parser-spec: started/ended = first/last record
 * ts), and every column they land in — `agents.first_seen_at`/`last_seen_at`,
 * `sessions.started_at`/`last_activity_at` — is compared as TEXT by the
 * monotonic `MAX()` and the status CASE. Text order is instant order only for
 * one shared spelling, so an offset, a missing fraction or a junk string would
 * store an anchor that misorders, and MAX would keep a wrongly "larger" one
 * forever. The min/max below compare as text too, so they run on the canonical
 * values. Canonical input is returned byte-identical (the P0 double-replay
 * proof depends on it); an unparsable value throws, failing this session's
 * ingest loudly instead of poisoning its anchor.
 */
function withCanonicalSpan(agent: ParsedAgent): ParsedAgent {
  return {
    ...agent,
    startedAt: canonicalizeTimestamp(agent.startedAt, `agent "${agent.id}" startedAt`),
    endedAt: canonicalizeTimestamp(agent.endedAt, `agent "${agent.id}" endedAt`),
  };
}

/**
 * Turn one parsed session into the exact rows the projection will write.
 * Pure — see the module doc.
 */
export function normalizeSession(
  parsed: ParsedSession,
  options: NormalizeOptions,
): NormalizedSession {
  const parsedAgents = parsed.agents.map(withCanonicalSpan);
  const nodeIds = new Set(parsedAgents.map((agent) => agent.id));
  const orderedAgents = topoOrderAgents(parsedAgents, nodeIds);

  const main = parsedAgents.find((agent) => agent.type === 'main');
  const startedAt = main?.startedAt ?? minStartedAt(parsedAgents);

  // FK-safe by construction: a parent is referenced only once it has been
  // emitted earlier in THIS loop. For the normal parent-first forest this is
  // identical to a nodeIds membership test (the parent is always already
  // there); for a residual cycle (which topoOrderAgents appends in raw input
  // order) the not-yet-emitted parent is nulled here instead of violating the
  // agents self-FK and rolling the whole session back. The spawn relation
  // itself is never lost — it is still recorded in orchestration_edges, which
  // carries no FK.
  // Cause per agent, from the parser's structurally-gated outcomes. Empty for
  // almost every session: corpus-wide only 33 of 1276 spawn results errored at
  // all, and only the ones whose agent actually ran reach here.
  const causeByAgent = new Map<string, AgentOutcomeCause>(
    (parsed.outcomes ?? []).map((outcome) => [outcome.agentId, outcome.cause]),
  );

  const emittedAgentIds = new Set<string>();
  const agents: AgentUpsert[] = [];
  for (const agent of orderedAgents) {
    const parentAgentId =
      agent.parentAgentId !== null && emittedAgentIds.has(agent.parentAgentId)
        ? agent.parentAgentId
        : null;
    const outcomeCause = causeByAgent.get(agent.id) ?? null;
    agents.push({
      id: agent.id,
      sessionId: parsed.sessionId,
      type: agent.type,
      subagentType: agent.subagentType,
      status: statusForOutcome(outcomeCause),
      parentAgentId,
      firstSeenAt: agent.startedAt,
      lastSeenAt: agent.endedAt,
      outcomeCause,
      // The label storage rule, as for the session title: the parser hands the
      // sidecar text over verbatim and nothing unshaped reaches the database.
      description: storedLabel(agent.description),
    });
    emittedAgentIds.add(agent.id);
  }

  return {
    sessionId: parsed.sessionId,
    session: {
      id: parsed.sessionId,
      projectSlug: options.projectSlug,
      startedAt,
      lastActivityAt: maxLastActivity(parsedAgents),
      status: LIVENESS_STATUS,
      partialReason: options.partial?.reason ?? null,
      partialSkippedBytes: options.partial?.skippedBytes ?? null,
      usageRecordsDropped: parsed.usageRecordsDropped ?? 0,
      claudeCodeVersions: parsed.claudeCodeVersions ?? null,
      formatCensus: parsed.formatCensus ?? null,
      costState: parsed.costState ?? null,
      title: storedLabel(parsed.title),
    },
    agents,
    edges: parsed.edges.map((edge) => ({
      sessionId: edge.sessionId,
      parentAgentId: edge.parentAgentId,
      childAgentId: edge.childAgentId,
      source: edge.source,
      instance: options.instance,
      hostId: options.hostId,
    })),
    usage: parsed.usage,
    apiErrors: (parsed.apiErrors ?? []).map((error) => ({
      uuid: error.uuid,
      agentId: error.agentId ?? parsed.sessionId,
      occurredAt: error.occurredAt,
      status: error.status,
      // The label storage rule, at the one place these words are shaped: the
      // parser hands them over verbatim, and the columns' CHECKs hold the bound.
      connectionCode: storedLabel(error.connectionCode),
      networkDown: error.networkDown,
      source: storedLabel(error.source),
      retryAttempt: error.retryAttempt,
      maxRetries: error.maxRetries,
      retryInMs: error.retryInMs,
    })),
    toolCalls: (parsed.toolCalls ?? []).map((call) => ({
      toolUseId: call.toolUseId,
      agentId: call.agentId ?? parsed.sessionId,
      // The one place a tool name is shaped: stored as written or not at all.
      toolName: storedToolName(call.name),
      calledAt: call.calledAt,
      resultRecorded: call.resultRecorded,
      isError: call.isError,
      detailRecorded: call.detailRecorded,
      interrupted: call.interrupted,
      timedOutAfterMs: call.timedOutAfterMs,
    })),
  };
}
