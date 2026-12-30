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
 * The normalizer never reads an ending out of silence (see
 * {@link LIVENESS_STATUS}). It stores the endings the files STATE: the parser
 * resolves them per agent (`ParsedSession.statusEvidence`) and
 * {@link VERDICT_STATUS} maps each onto a stored status.
 */
import { canonicalizeTimestamp } from '@agenthropic/core';
import type { AgentRunVerdict, DedupedUsage, ParsedAgent, ParsedSession } from '@agenthropic/core';
import type { AgentOutcomeCause, AgentStatus, SessionPartialDto } from '@agenthropic/shared';
import type {
  AgentMessageRow,
  McpServerProblemRow,
  PromptRow,
  SessionDurationsRow,
  SessionLineageRow,
  ToolDenialRow,
  UsageMessageFactsRow,
} from '../db/activity-records';
import type { AgentUpsert } from '../db/agents';
import type { ApiErrorRow } from '../db/api-errors';
import type { OrchestrationEdgeInsert } from '../db/edges';
import type {
  AgentSpawnRow,
  GitOperationRow,
  PullRequestRow,
  WorkflowRunAgentRow,
  WorkflowRunRow,
} from '../db/identity-records';
import type {
  CompactionRow,
  HookRunRow,
  LimitRefusalRow,
  UsageLimitSnapshotRow,
} from '../db/session-records';
import type { SessionUpsert } from '../db/sessions';
import type { StatusEvidence } from '../db/status-evidence';
import type { ToolCallRow } from '../db/tool-calls';
import type { UsageAttributionRow } from '../db/usage-attribution';
import { storedLabel } from './label';
import { storedToolName } from './tool-name';

/**
 * The status of an agent whose files state nothing about an ending.
 *
 * A TRANSCRIPT THAT STOPPED GROWING PROVES ACTIVITY, NEVER TERMINATION. A JSONL
 * file that has stopped growing is indistinguishable from one whose next line has not
 * been flushed yet, so `endedAt` (which the parser always fills from the LAST
 * record's timestamp) is evidence of the most recent activity — not of an
 * ending. Deriving 'completed' from it was a confident lie: it marked every
 * agent finished the first time its transcript was read, while it was still
 * running.
 *
 * An ending belongs to whatever OBSERVES it: a hook, or a record written when the
 * run ended (see {@link VERDICT_STATUS}). An agent with neither goes 'working' ->
 * 'unknown' once the watchdog finds its activity stale.
 *
 * The upserts do not apply any of this unconditionally: `db/status-evidence.ts`
 * holds the rule that decides between the stored status and the incoming one.
 */
export const LIVENESS_STATUS = 'working';

/**
 * What each verdict of the parser is stored as. No status value is new.
 *
 *  - `failed` is the only producer of 'error'. The parser reaches it from a
 *    record that says the run failed, never from a `stop_reason` and never from
 *    a refused spawn (no agent ran, so none failed).
 *  - `killed` is 'completed': the run is over because somebody stopped it, which
 *    is not a failure. `agents.ended_as` keeps the difference.
 *  - `turn_ended` is what a `Stop` hook gives a main agent: 'waiting'.
 */
const VERDICT_STATUS: Readonly<Record<AgentRunVerdict, AgentStatus>> = {
  active: LIVENESS_STATUS,
  turn_ended: 'waiting',
  completed: 'completed',
  killed: 'completed',
  failed: 'error',
};

/** A status together with the evidence it rests on. */
interface EvidencedStatus {
  readonly status: AgentStatus;
  readonly statusEvidence: StatusEvidence;
}

/** Without a parser verdict the transcript's last instant is all there is. */
function activityUntil(at: string | null): EvidencedStatus {
  return { status: LIVENESS_STATUS, statusEvidence: { source: 'own_transcript', at } };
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
  /** The labels of those messages (migration 43), by message id; names exact or null. */
  readonly usageAttribution: readonly UsageAttributionRow[];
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
  /**
   * The per-record tables of migration 41, attributed the same way and with
   * every word under the label storage rule. A snapshot is one row per limit.
   */
  readonly hookRuns: readonly HookRunRow[];
  readonly limitRefusals: readonly LimitRefusalRow[];
  readonly usageLimitSnapshots: readonly UsageLimitSnapshotRow[];
  readonly compactions: readonly CompactionRow[];
  /**
   * The tables of migration 42. A name that is only of use when exact - a
   * repository, a branch, a path, a model - is stored as
   * recorded or not at all.
   */
  readonly pullRequests: readonly PullRequestRow[];
  readonly gitOperations: readonly GitOperationRow[];
  readonly agentSpawns: readonly AgentSpawnRow[];
  readonly workflowRuns: readonly WorkflowRunRow[];
  readonly workflowRunAgents: readonly WorkflowRunAgentRow[];
  /**
   * The tables of migration 44. `durations` is there for EVERY session, with
   * nulls when it recorded none: its row also marks the session as read since
   * that migration.
   */
  readonly messageFacts: readonly UsageMessageFactsRow[];
  readonly prompts: readonly PromptRow[];
  readonly durations: SessionDurationsRow;
  readonly agentMessages: readonly AgentMessageRow[];
  readonly lineage: readonly SessionLineageRow[];
  readonly mcpProblems: readonly McpServerProblemRow[];
  readonly toolDenials: readonly ToolDenialRow[];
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
 * monotonic `MAX()` and the status rule. Text order is instant order only for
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

  const statusByAgent = new Map<string, EvidencedStatus>(
    (parsed.statusEvidence ?? []).map((run) => [
      run.agentId,
      {
        status: VERDICT_STATUS[run.verdict],
        statusEvidence: {
          source: run.source,
          at: canonicalizeTimestamp(run.at, `agent "${run.agentId}" status evidence`),
          ...(run.verdict === 'killed' ? { killed: true } : {}),
        },
      },
    ]),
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
      ...(statusByAgent.get(agent.id) ?? activityUntil(agent.endedAt)),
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

  const lastActivityAt = maxLastActivity(parsedAgents);
  const workflowRuns = (parsed.workflowRuns ?? []).filter((run) => WORKFLOW_RUN_ID.test(run.runId));
  return {
    sessionId: parsed.sessionId,
    session: {
      id: parsed.sessionId,
      projectSlug: options.projectSlug,
      startedAt,
      lastActivityAt,
      // A session stands where its main agent stands. A pass without the main
      // transcript knows only that something was active.
      ...((main && statusByAgent.get(main.id)) ?? activityUntil(lastActivityAt)),
      partialReason: options.partial?.reason ?? null,
      partialSkippedBytes: options.partial?.skippedBytes ?? null,
      usageRecordsDropped: parsed.usageRecordsDropped ?? 0,
      claudeCodeVersions: parsed.claudeCodeVersions ?? null,
      formatCensus: parsed.formatCensus ?? null,
      costState: parsed.costState ?? null,
      title: storedLabel(parsed.title),
      customTitle: storedLabel(parsed.customTitle),
      agentName: storedLabel(parsed.agentName),
      credentialKind: parsed.credentialKind ?? null,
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
    // Names somebody chose, each used to group spend: a masked or cut one would
    // group under a name that does not exist. Source and effort are closed sets,
    // held by the parser and by the columns' CHECKs.
    usageAttribution: (parsed.usageAttribution ?? []).map((entry) => ({
      messageId: entry.messageId,
      skill: storedName(entry.skill),
      plugin: storedName(entry.plugin),
      mcpServer: storedName(entry.mcpServer),
      mcpTool: storedName(entry.mcpTool),
      agentType: storedName(entry.agentType),
      requestSource: entry.requestSource,
      effort: entry.effort,
    })),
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
      resultAt: call.resultAt,
    })),
    hookRuns: (parsed.hookRuns ?? []).map((run) => ({
      ...run,
      agentId: run.agentId ?? parsed.sessionId,
      event: storedLabel(run.event),
      label: storedLabel(run.label),
    })),
    limitRefusals: (parsed.limitRefusals ?? []).map((refusal) => ({
      ...refusal,
      agentId: refusal.agentId ?? parsed.sessionId,
      window: storedLabel(refusal.window),
      overageStatus: storedLabel(refusal.overageStatus),
      overageDisabledReason: storedLabel(refusal.overageDisabledReason),
    })),
    usageLimitSnapshots: (parsed.usageSnapshots ?? []).flatMap((snapshot) =>
      snapshot.limits.flatMap((limit, ordinal) => {
        const kind = storedLabel(limit.kind);
        // A limit whose kind has nothing visible in it cannot be told apart.
        return kind === null
          ? []
          : [
              {
                uuid: snapshot.uuid,
                ordinal,
                agentId: snapshot.agentId ?? parsed.sessionId,
                recordedAt: snapshot.recordedAt,
                group: storedLabel(limit.group),
                kind,
                percent: limit.percent,
                resetsAt: limit.resetsAt,
                scopeModel: storedLabel(limit.scopeModel),
              },
            ];
      }),
    ),
    compactions: (parsed.compactions ?? []).map((compaction) => ({
      ...compaction,
      agentId: compaction.agentId ?? parsed.sessionId,
      trigger: storedLabel(compaction.trigger),
    })),
    pullRequests: (parsed.pullRequests ?? []).flatMap((link) => {
      const repository = storedName(link.repository);
      return repository === null ? [] : [{ ...link, repository }];
    }),
    gitOperations: (parsed.gitOperations ?? []).map((operation) => ({
      ...operation,
      agentId: operation.agentId ?? parsed.sessionId,
      action: storedLabel(operation.action),
      branch: storedName(operation.branch),
      pullRequestRepository: storedName(operation.pullRequestRepository),
    })),
    agentSpawns: (parsed.agentSpawns ?? []).map((spawn) => ({
      ...spawn,
      askedModel: storedName(spawn.askedModel),
      askedEffort: storedName(spawn.askedEffort),
      askedIsolation: storedName(spawn.askedIsolation),
      spawnDepth: storedCount(spawn.spawnDepth),
      worktreePath: storedName(spawn.worktreePath),
      worktreeBranch: storedName(spawn.worktreeBranch),
    })),
    workflowRuns: workflowRuns.map(({ runId, journalRead }) => ({ runId, journalRead })),
    workflowRunAgents: workflowRuns.flatMap(({ runId, agents: members }) =>
      members.map((member) => ({
        ...member,
        runId,
        phase: storedLabel(member.phase),
        label: storedLabel(member.label),
      })),
    ),
    messageFacts: parsed.messageFacts ?? [],
    prompts: parsed.prompts ?? [],
    durations: parsed.durations ?? NO_DURATIONS,
    agentMessages: (parsed.agentMessages ?? []).map((message) => ({
      ...message,
      agentId: message.agentId ?? parsed.sessionId,
      peerName: storedLabel(message.peerName),
    })),
    lineage: parsed.lineage ?? [],
    mcpProblems: (parsed.mcpProblems ?? []).map((problem) => ({
      ...problem,
      agentId: problem.agentId ?? parsed.sessionId,
      server: storedName(problem.server),
      errorCode: storedName(problem.errorCode),
    })),
    toolDenials: (parsed.toolDenials ?? []).map((denial) => ({
      ...denial,
      agentId: denial.agentId ?? parsed.sessionId,
    })),
  };
}

const NO_DURATIONS: SessionDurationsRow = {
  wallMs: null,
  apiMs: null,
  apiWithoutRetriesMs: null,
  toolMs: null,
};

/** The directory name of a workflow run. Anything else is not one, and is not stored. */
const WORKFLOW_RUN_ID = /^wf_[\w-]{1,64}$/;

/**
 * A name that must be exact to be of use, or null when the label storage rule
 * would change it in any way: a cut branch or path, or a masked repository,
 * names something else that may well exist.
 */
function storedName(raw: string | null): string | null {
  return storedLabel(raw) === raw ? raw : null;
}

/** A count the column's CHECK accepts, or null: a malformed one must not fail the session. */
function storedCount(value: number | null): number | null {
  return value !== null && Number.isSafeInteger(value) && value >= 0 ? value : null;
}
