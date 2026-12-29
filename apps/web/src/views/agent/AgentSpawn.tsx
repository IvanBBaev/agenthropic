/**
 * How one agent was started, in the detail drawer (DIM-3): what its call asked
 * for and what was recorded of the run, each named as the one or the other.
 * A NULL is said as nothing at all, never as a default.
 */
import type { ReactNode } from 'react';
import type { AgentSpawnDto, SessionTreeAgentDto } from '../../dto';
import { agentModels } from '../../format';
import { hasWorktree } from './spawn-marks';

function backgroundText({ askedBackground, ranBackground }: AgentSpawnDto): string | null {
  const ran = ranBackground === true ? 'background' : 'foreground';
  if (askedBackground === null) return ranBackground === null ? null : `Ran in the ${ran}.`;
  const asked = askedBackground ? 'background' : 'foreground';
  if (ranBackground === null) {
    return `The call asked for the ${asked}. Where it ran is not recorded.`;
  }
  return `The call asked for the ${asked}, ${asked === ran ? 'and' : 'but'} it ran in the ${ran}.`;
}

function AskedModel({
  asked,
  models,
}: {
  readonly asked: string;
  readonly models: readonly string[];
}) {
  const sameModel = models.length === 1 && models[0] === asked;
  return (
    <>
      The call asked for the model <code>{asked}</code>.
      {models.length > 0 && !sameModel && (
        <>
          {' '}
          Its usage names <code>{models.join(', ')}</code>: that is what ran.
        </>
      )}
    </>
  );
}

function Worktree({ spawn }: { readonly spawn: AgentSpawnDto }) {
  return (
    <>
      Worktree
      {spawn.worktreePath === null ? (
        ', its path is not recorded'
      ) : (
        <>
          {' '}
          <code>{spawn.worktreePath}</code>
        </>
      )}
      {spawn.worktreeBranch !== null && (
        <>
          , on branch <code>{spawn.worktreeBranch}</code>
        </>
      )}
      .{spawn.worktreeRemoved && ' It was removed.'}
    </>
  );
}

interface Fact {
  readonly key: string;
  readonly text: ReactNode;
}

function askedFact(key: string, asked: string | null): readonly Fact[] {
  if (asked === null) return [];
  const text = (
    <>
      The call asked for the {key} <code>{asked}</code>.
    </>
  );
  return [{ key, text }];
}

function spawnFacts(spawn: AgentSpawnDto, models: readonly string[]): readonly Fact[] {
  const facts: Fact[] = [];
  if (spawn.isFork) {
    const text = 'A fork: it started from the conversation of the agent that started it.';
    facts.push({ key: 'fork', text });
  }
  const background = backgroundText(spawn);
  if (background !== null) facts.push({ key: 'background', text: background });
  if (spawn.askedModel !== null) {
    facts.push({ key: 'model', text: <AskedModel asked={spawn.askedModel} models={models} /> });
  }
  facts.push(...askedFact('effort', spawn.askedEffort));
  facts.push(...askedFact('isolation', spawn.askedIsolation));
  if (hasWorktree(spawn)) facts.push({ key: 'worktree', text: <Worktree spawn={spawn} /> });
  if (spawn.spawnDepth !== null) {
    const text = `Claude Code recorded spawn depth ${String(spawn.spawnDepth)}. The tree is drawn from the edges, not from this figure.`;
    facts.push({ key: 'depth', text });
  }
  return facts;
}

/** Nothing for a main agent: no call started it. */
export function AgentSpawn({ agent }: { readonly agent: SessionTreeAgentDto }) {
  const { spawn } = agent;
  if (spawn === null && agent.id === agent.sessionId) return null;
  const facts = spawn === null ? [] : spawnFacts(spawn, agentModels(agent.models));
  return (
    <>
      <h3>How it was started</h3>
      {facts.length === 0 ? (
        <p className="muted">Nothing is recorded about how it was started.</p>
      ) : (
        <ul aria-label="how this agent was started">
          {facts.map(({ key, text }) => (
            <li key={key}>{text}</li>
          ))}
        </ul>
      )}
    </>
  );
}
