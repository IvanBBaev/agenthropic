/**
 * The marks a session-tree node carries for how its agent was started (DIM-3).
 * Only what changes how the node is read gets one; the drawer has the rest.
 */
import type { AgentSpawnDto } from '../../dto';

export interface SpawnMark {
  /** Drawn beside the node. */
  readonly letter: string;
  /** The same fact in words, for the hover title and the list. */
  readonly words: string;
}

/** The letters, explained once beside the picture that uses them. */
export const SPAWN_MARK_LEGEND = 'F fork · W worktree · B ran in the background';

/** A removed worktree can be stored without its path or its branch. */
export function hasWorktree(spawn: AgentSpawnDto): boolean {
  return spawn.worktreePath !== null || spawn.worktreeBranch !== null || spawn.worktreeRemoved;
}

/**
 * `B` follows how the agent RAN. What the call asked for can differ, and then
 * the drawer says both.
 */
export function spawnMarks(spawn: AgentSpawnDto | null): readonly SpawnMark[] {
  if (spawn === null) return [];
  return [
    ...(spawn.isFork ? [{ letter: 'F', words: 'fork' }] : []),
    ...(hasWorktree(spawn) ? [{ letter: 'W', words: 'worktree' }] : []),
    ...(spawn.ranBackground === true ? [{ letter: 'B', words: 'ran in the background' }] : []),
  ];
}
