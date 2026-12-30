/**
 * The waves of the session detail's "Parallel agents" panel (LAT-3), worked out
 * from the session tree: per wave its agents, the sum of their durations, the
 * wall clock and the ratio of the two.
 *
 * A wave is the agents that one parent started within `WAVE_GAP_MS` of each
 * other. This is wider than the 10 ms rule of parser-spec 6.3, which answers
 * another question (whether an order can be claimed at all). Agents launched by
 * one message often start tens or hundreds of milliseconds apart: on a sample of
 * real sessions 10 ms cut about half of those launches in two. Launches by
 * different messages were 10 seconds or more apart, except in three sessions
 * whose agents share one first instant, which no gap can tell apart.
 */
import type { AgentNodeDto, SessionTreeDto } from '../../dto';
import { formatDuration, formatLocalClock, localDayLabel, shortId } from '../../format';
import { agentName } from '../agent/agent-model';

/** A start this long after the previous one, or longer, opens a new wave. */
export const WAVE_GAP_MS = 5000;

export interface Wave {
  readonly parentId: string;
  readonly startMs: number;
  /** In start order. */
  readonly agents: readonly AgentNodeDto[];
  /** An agent of the wave has not finished, so the figures can still grow. */
  readonly open: boolean;
  /** Null when the last activity of an agent is not known. */
  readonly sumMs: number | null;
  readonly wallMs: number | null;
  /** Null for an open wave, an unknown duration, and a wall clock of zero. */
  readonly ratio: number | null;
}

export interface SessionWaves {
  /** In start order. */
  readonly waves: readonly Wave[];
  /** Subagents in no wave: their parent or their first activity is not known. */
  readonly unplaced: number;
}

interface Timed {
  readonly agent: AgentNodeDto;
  readonly startMs: number;
}

function instantMs(value: string | null): number {
  return value === null ? Number.NaN : Date.parse(value);
}

function waveOf(parentId: string, startMs: number, members: readonly Timed[]): Wave {
  const open = members.some(
    ({ agent }) => agent.status === 'working' || agent.status === 'waiting',
  );
  const ends = members.map((member) => ({
    startMs: member.startMs,
    endMs: instantMs(member.agent.lastSeenAt),
  }));
  // One unknown end makes the sum unknown: a sum over the others would read as
  // the whole wave. `>=` is false for NaN too.
  const known = ends.every((member) => member.endMs >= member.startMs);
  const sumMs = known ? ends.reduce((sum, m) => sum + m.endMs - m.startMs, 0) : null;
  const wallMs = known ? Math.max(...ends.map((m) => m.endMs)) - startMs : null;
  return {
    parentId,
    startMs,
    agents: members.map(({ agent }) => agent),
    open,
    sumMs,
    wallMs,
    ratio: open || sumMs === null || wallMs === null || wallMs === 0 ? null : sumMs / wallMs,
  };
}

export function wavesOf(tree: SessionTreeDto): SessionWaves {
  const byParent = new Map<string, Timed[]>();
  let unplaced = 0;
  for (const agent of tree.agents) {
    if (agent.type === 'main') continue;
    const startMs = instantMs(agent.firstSeenAt);
    if (agent.parentAgentId === null || Number.isNaN(startMs)) {
      unplaced += 1;
      continue;
    }
    const siblings = byParent.get(agent.parentAgentId) ?? [];
    byParent.set(agent.parentAgentId, siblings);
    siblings.push({ agent, startMs });
  }
  const waves: Wave[] = [];
  for (const [parentId, siblings] of byParent) {
    siblings.sort((a, b) => a.startMs - b.startMs);
    let members: Timed[] = [];
    let waveStartMs = 0;
    let previousMs = Number.NEGATIVE_INFINITY;
    for (const sibling of siblings) {
      if (sibling.startMs - previousMs >= WAVE_GAP_MS) {
        if (members.length > 0) waves.push(waveOf(parentId, waveStartMs, members));
        members = [];
        waveStartMs = sibling.startMs;
      }
      members.push(sibling);
      previousMs = sibling.startMs;
    }
    waves.push(waveOf(parentId, waveStartMs, members));
  }
  return { waves: waves.sort((a, b) => a.startMs - b.startMs), unplaced };
}

/** `Today 09:05`. */
export function waveStartText(wave: Wave, nowMs: number): string {
  return `${localDayLabel(wave.startMs, nowMs)} ${formatLocalClock(wave.startMs)}`;
}

/** The agent that started the wave. */
export function waveParentText(wave: Wave, tree: SessionTreeDto): string {
  const parent = tree.agents.find((agent) => agent.id === wave.parentId);
  return parent === undefined ? `${shortId(wave.parentId)} (agent not stored)` : agentName(parent);
}

/** A sum or a wall clock as its cell prints it. */
export function waveSpanText(spanMs: number | null, open: boolean): string {
  if (spanMs === null) return 'not known';
  return open ? `${formatDuration(spanMs)} so far` : formatDuration(spanMs);
}

export function waveRatioText(wave: Wave): string {
  if (wave.open) return 'still running';
  return wave.ratio === null ? 'not known' : wave.ratio.toFixed(1);
}
