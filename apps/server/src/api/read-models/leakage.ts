/**
 * CST-5: subagent usage that ran on the same model as the subagent's parent.
 *
 * Tokens, models and prices are the stored ones. The one inferred input is the
 * parent's model, and its rule is not written here: it is the one of the
 * delegation savings, asked of `computeDelegationSavings` itself. No figure
 * says what any usage would have cost on another model.
 */
import { MAX_LEAKAGE_AGENT_TYPES, type DelegationLeakageDto } from '@agenthropic/shared';
import { computeDelegationSavings, priceUsage } from '@agenthropic/core';
import type { DedupedUsage, ParsedAgent, PricingEntry } from '@agenthropic/core';
import type { SqliteDatabase } from '../../db/connection';
import { ledgerDeletes } from '../../db/ledger-deletes';
import { byBinary, type CostSummaryFilter } from './cost';
import {
  createDelegatingSessionCache,
  dayInWindow,
  readDelegatingSession,
  type DelegatingMessage,
} from './delegating-sessions';
import type { DayWindow } from './shared';

/** One subagent's usage on its parent's model; none of it means no entry. */
interface SameModelAgent {
  readonly model: string;
  readonly agentType: string | null;
  readonly tokens: number;
  readonly costUsd: number;
  readonly unpricedTokens: number;
}

/** What one delegating session contributes, valid for one window. */
interface SessionLeakage {
  readonly sameModel: readonly SameModelAgent[];
  readonly subagentTokens: number;
  readonly unresolvedTokens: number;
  readonly unresolvedAgents: number;
  /** Subagent tokens with no timestamp that a window left out. */
  readonly undatedTokens: number;
}

/** The estimator with every usage row refused: only its parent-model rule runs. */
const NOTHING_PRICED = { pricedUsage: () => false } as const;

/** Each subagent's parent model; a subagent without one is absent. */
function parentModels(
  sessionId: string,
  agents: readonly ParsedAgent[],
  messages: readonly DelegatingMessage[],
): ReadonlyMap<string, string> {
  const { perAgent } = computeDelegationSavings(
    { sessionId, agents: [...agents], edges: [], usage: messages.map((message) => message.usage) },
    [],
    NOTHING_PRICED,
  );
  return new Map(perAgent.map((agent) => [agent.agentId, agent.hypotheticalModel]));
}

function readSessionLeakage(
  db: SqliteDatabase,
  sessionId: string,
  pricing: readonly PricingEntry[],
  window: DayWindow | null,
): SessionLeakage {
  const { agents, subagentIds, messages } = readDelegatingSession(db, sessionId);
  let undatedTokens = 0;
  // The subagents' own messages in the scope, tokenless ones left out. An
  // undated message belongs to no day: a window leaves it out and reports it.
  const inScope = new Map<string | null, DelegatingMessage[]>();
  for (const message of messages) {
    const { agentId, timestamp } = message.usage;
    if (!subagentIds.has(agentId) || message.tokens === 0) continue;
    if (window !== null) {
      if (message.undatedRows > 0) {
        undatedTokens += message.tokens;
        continue;
      }
      if (!dayInWindow(timestamp.slice(0, 10), window)) continue;
    }
    const own = inScope.get(agentId);
    if (own === undefined) inScope.set(agentId, [message]);
    else own.push(message);
  }

  const models = parentModels(sessionId, agents, messages);
  const sameModel: SameModelAgent[] = [];
  let subagentTokens = 0;
  let unresolvedTokens = 0;
  let unresolvedAgents = 0;
  for (const agent of agents) {
    const own = inScope.get(agent.id);
    if (own === undefined) continue;
    const ownTokens = own.reduce((sum, message) => sum + message.tokens, 0);
    subagentTokens += ownTokens;
    const model = models.get(agent.id);
    if (model === undefined) {
      unresolvedTokens += ownTokens;
      unresolvedAgents += 1;
      continue;
    }
    let tokens = 0;
    let undated = 0;
    const dated: DedupedUsage[] = [];
    for (const message of own) {
      if (message.usage.model !== model) continue;
      tokens += message.tokens;
      // No dated price applies to a message without a date.
      if (message.undatedRows > 0) undated += message.tokens;
      else dated.push(message.usage);
    }
    if (tokens === 0) continue;
    const priced = priceUsage(dated, pricing);
    sameModel.push({
      model,
      agentType: agent.subagentType,
      tokens,
      costUsd: priced.costUsd,
      unpricedTokens: priced.unpricedTokens + undated,
    });
  }
  return { sameModel, subagentTokens, unresolvedTokens, unresolvedAgents, undatedTokens };
}

interface Figures {
  agents: number;
  tokens: number;
  costUsd: number;
  unpricedTokens: number;
}

const noFigures = (): Figures => ({ agents: 0, tokens: 0, costUsd: 0, unpricedTokens: 0 });

function addAgent(to: Figures, agent: SameModelAgent): void {
  to.agents += 1;
  to.tokens += agent.tokens;
  to.costUsd += agent.costUsd;
  to.unpricedTokens += agent.unpricedTokens;
}

function figuresAt<Key>(map: Map<Key, Figures>, key: Key): Figures {
  const found = map.get(key) ?? noFigures();
  map.set(key, found);
  return found;
}

/** Most tokens first; equal ones by name, a missing name first. */
function ranked<Key extends string | null>(map: ReadonlyMap<Key, Figures>): [Key, Figures][] {
  const nameOf = (key: Key): string => key ?? '';
  return [...map].sort(
    ([aKey, a], [bKey, b]) => b.tokens - a.tokens || byBinary(nameOf(aKey), nameOf(bKey)),
  );
}

/**
 * One outcome per delegating session, under the rules of the savings' cache
 * (see `delegationSavingsCache`): a request recomputes only the sessions whose
 * `ingest_seq` moved, so it never walks the whole ledger on a warm server.
 */
const leakageCache = createDelegatingSessionCache<SessionLeakage>();

/** Test seam: fires once per session read from the ledger, never on a cache hit. */
export interface DelegationLeakageProbe {
  onSessionRead(sessionId: string): void;
}

export function getDelegationLeakage(
  db: SqliteDatabase,
  pricing: readonly PricingEntry[],
  scope: CostSummaryFilter = {},
  probe?: DelegationLeakageProbe,
): DelegationLeakageDto {
  const { from, to, project } = scope;
  const window: DayWindow | null =
    from === undefined && to === undefined
      ? null
      : { ...(from === undefined ? {} : { from }), ...(to === undefined ? {} : { to }) };
  const sessions = leakageCache(db, {
    globalKey: JSON.stringify([ledgerDeletes(db), pricing]),
    project,
    window,
    compute: (sessionId) => {
      probe?.onSessionRead(sessionId);
      return readSessionLeakage(db, sessionId, pricing, window);
    },
  });

  const total = noFigures();
  const byModel = new Map<string, Figures>();
  const byAgentType = new Map<string | null, Figures>();
  let subagentTokens = 0;
  let unresolvedTokens = 0;
  let unresolvedAgents = 0;
  let undatedTokens = 0;
  for (const session of sessions) {
    subagentTokens += session.subagentTokens;
    unresolvedTokens += session.unresolvedTokens;
    unresolvedAgents += session.unresolvedAgents;
    undatedTokens += session.undatedTokens;
    for (const agent of session.sameModel) {
      addAgent(total, agent);
      addAgent(figuresAt(byModel, agent.model), agent);
      addAgent(figuresAt(byAgentType, agent.agentType), agent);
    }
  }

  return {
    ...total,
    subagentTokens,
    unresolvedTokens,
    unresolvedAgents,
    isEstimate: true,
    basis: 'stored-usage-rows',
    byModel: ranked(byModel).map(([model, figures]) => ({ model, ...figures })),
    byAgentType: ranked(byAgentType)
      .slice(0, MAX_LEAKAGE_AGENT_TYPES)
      .map(([agentType, figures]) => ({ agentType, ...figures })),
    agentTypeCount: byAgentType.size,
    scope: {
      from: from ?? null,
      to: to ?? null,
      project: project ?? null,
      undatedExcluded: { tokens: undatedTokens, costUsd: 0, unpricedTokens: undatedTokens },
    },
  };
}
