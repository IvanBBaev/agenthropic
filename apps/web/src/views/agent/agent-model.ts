/** What the agent drawer (SES-4) says about an agent's place in its session. */
import type { AgentNodeDto, OrchestrationEdgeDto, SessionTreeDto } from '../../dto';
import { agentDescriptionTitlePart, agentTypeLabel, shortId } from '../../format';
import { edgeProvenance } from '../provenance';

/** `Explore a1b2c3d4… - map the repo`. */
export function agentName(agent: AgentNodeDto): string {
  return `${agentTypeLabel(agent.subagentType, agent.type)} ${shortId(agent.id)}${agentDescriptionTitlePart(agent.description)}`;
}

/** A parent or a child of the agent, as the store holds the relation. */
export interface Relative {
  readonly id: string;
  /** Null when the session's tree has no row for the id. */
  readonly agent: AgentNodeDto | null;
  /**
   * The provenance of each stored edge between the two, without repeats. Empty
   * when only the child's own parent field names the relation: no edge is stored
   * then, and none may be implied.
   */
  readonly edges: readonly string[];
}

function relatives(
  tree: SessionTreeDto,
  ends: readonly { readonly id: string; readonly edge: OrchestrationEdgeDto }[],
  fromField: readonly string[],
): readonly Relative[] {
  const edgesOf = new Map<string, Set<string>>();
  for (const { id, edge } of ends) {
    const titles = edgesOf.get(id) ?? new Set<string>();
    edgesOf.set(id, titles.add(edgeProvenance(edge.source).title));
  }
  for (const id of fromField) if (!edgesOf.has(id)) edgesOf.set(id, new Set());
  return [...edgesOf].map(([id, titles]) => ({
    id,
    agent: tree.agents.find((agent) => agent.id === id) ?? null,
    edges: [...titles],
  }));
}

export function parentsOf(tree: SessionTreeDto, agent: AgentNodeDto): readonly Relative[] {
  return relatives(
    tree,
    tree.edges
      .filter((edge) => edge.childAgentId === agent.id)
      .map((edge) => ({ id: edge.parentAgentId, edge })),
    agent.parentAgentId === null ? [] : [agent.parentAgentId],
  );
}

export function childrenOf(tree: SessionTreeDto, agent: AgentNodeDto): readonly Relative[] {
  return relatives(
    tree,
    tree.edges
      .filter((edge) => edge.parentAgentId === agent.id)
      .map((edge) => ({ id: edge.childAgentId, edge })),
    tree.agents.filter((other) => other.parentAgentId === agent.id).map((other) => other.id),
  );
}
