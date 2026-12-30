/**
 * The session detail's "Parallel agents" panel (LAT-3): absent without
 * subagents, waves of several agents in the open table, single ones folded, and
 * the page says that durations include waiting and that sums are over parallel
 * agents.
 */
import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import type { AgentNodeDto } from '../src/dto';
import { agentHash } from '../src/router';
import { SessionWavesPanel } from '../src/views/session/SessionWavesPanel';
import { agentNode, sessionTree } from './fixtures';

const at = (hour: number, minute: number): string =>
  new Date(2026, 11, 26, hour, minute).toISOString();
const NOW = new Date(2026, 11, 26, 12, 0).getTime();

afterEach(() => {
  cleanup();
  window.location.hash = '';
});

const child = (id: string, overrides: Partial<AgentNodeDto> = {}): AgentNodeDto =>
  agentNode({
    id,
    type: 'subagent',
    subagentType: 'Explore',
    status: 'completed',
    parentAgentId: 'agent-main',
    firstSeenAt: at(9, 0),
    lastSeenAt: at(9, 10),
    ...overrides,
  });

const show = (...agents: AgentNodeDto[]) =>
  render(
    <SessionWavesPanel tree={sessionTree({ agents: [agentNode(), ...agents] })} nowMs={NOW} />,
  );

/** The cells of a table's rows, without the last column (the agent buttons). */
const rowsOf = (name: string) =>
  within(screen.getByRole('table', { name, hidden: true }))
    .getAllByRole('row', { hidden: true })
    .slice(1)
    .map((row) => [...row.children].slice(0, -1).map((cell) => cell.textContent));

describe('SessionWavesPanel', () => {
  it('is absent for a session without subagents', () => {
    expect(show().container.innerHTML).toBe('');
  });

  it('shows each wave with its figures, and the single agents folded', () => {
    show(
      child('a'),
      child('b', { lastSeenAt: at(9, 5) }),
      child('c', { firstSeenAt: at(9, 6), status: 'working' }),
      child('d', { firstSeenAt: at(9, 6) }),
      child('e', { firstSeenAt: at(9, 30), lastSeenAt: at(9, 40) }),
    );
    expect(rowsOf('waves of parallel agents')).toEqual([
      ['Today 09:00', 'main agent-main', '2', '15m', '10m', '1.5'],
      ['Today 09:06', 'main agent-main', '2', '8m so far', '4m so far', 'still running'],
    ]);
    expect(screen.getByText('Started alone (1 agent)')).toBeDefined();
    expect(rowsOf('agents started alone')).toEqual([
      ['Today 09:30', 'main agent-main', '1', '10m', '10m', '1.0'],
    ]);
    const summary = screen.getByTestId('session-waves-summary').textContent;
    expect(summary).toContain('they include waiting');
    expect(summary).toContain('A sum counts parallel agents side by side');
    expect(screen.queryByTestId('session-waves-unplaced')).toBeNull();
  });

  it('opens an agent of a wave', () => {
    show(child('a'), child('b'));
    expect(screen.queryByTestId('session-waves-alone')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Explore b', hidden: true }));
    expect(window.location.hash).toBe(
      agentHash('sessions', { sessionId: agentNode().sessionId, agentId: 'b' }),
    );
  });

  it('says when nothing started together, and how many agents have no wave', () => {
    show(child('a', { parentAgentId: null }));
    expect(screen.getByTestId('session-waves-none').textContent).toBe(
      'No two agents are recorded as started together.',
    );
    expect(screen.getByTestId('session-waves-unplaced').textContent).toBe(
      '1 agent is in no wave, because the parent or the first activity is not recorded.',
    );
  });
});
