/** The waves of the "Parallel agents" panel (LAT-3): grouping, figures, words. */
import { describe, expect, it } from 'vitest';
import type { AgentNodeDto } from '../src/dto';
import {
  WAVE_GAP_MS,
  waveParentText,
  waveRatioText,
  waveSpanText,
  waveStartText,
  wavesOf,
} from '../src/views/session/waves-model';
import { agentNode, sessionTree } from './fixtures';

const T0 = Date.parse('2026-12-26T09:00:00.000Z');
const MIN = 60_000;
const iso = (ms: number): string => new Date(ms).toISOString();

/** A finished child of the main agent, from `from` to `to` milliseconds after T0. */
const child = (
  id: string,
  from: number,
  to: number,
  overrides: Partial<AgentNodeDto> = {},
): AgentNodeDto =>
  agentNode({
    id,
    type: 'subagent',
    status: 'completed',
    parentAgentId: 'agent-main',
    firstSeenAt: iso(T0 + from),
    lastSeenAt: iso(T0 + to),
    ...overrides,
  });

const waves = (...agents: AgentNodeDto[]) =>
  wavesOf(sessionTree({ agents: [agentNode(), ...agents] }));
const ids = (result: ReturnType<typeof waves>) =>
  result.waves.map((wave) => wave.agents.map((agent) => agent.id));

describe('wavesOf', () => {
  it('has no wave for a session with only the main agent', () => {
    expect(waves()).toEqual({ waves: [], unplaced: 0 });
  });

  it('makes one agent a wave of its own, with a ratio of one', () => {
    const [wave] = waves(child('a', 0, 10 * MIN)).waves;
    expect(wave).toMatchObject({ sumMs: 10 * MIN, wallMs: 10 * MIN, ratio: 1, open: false });
  });

  it('sums the durations of a wave over the wall clock from its first to its last activity', () => {
    const result = waves(child('b', 1000, 4 * MIN), child('a', 0, 10 * MIN));
    expect(ids(result)).toEqual([['a', 'b']]);
    const sumMs = 14 * MIN - 1000;
    expect(result.waves[0]).toMatchObject({ sumMs, wallMs: 10 * MIN, ratio: sumMs / (10 * MIN) });
  });

  it('opens a new wave at the gap, measured from the previous start', () => {
    const gap = WAVE_GAP_MS;
    const result = waves(
      child('a', 0, MIN),
      child('b', gap - 1, MIN),
      child('c', 2 * gap - 2, MIN),
      child('d', 3 * gap - 2, MIN),
    );
    expect(ids(result)).toEqual([['a', 'b', 'c'], ['d']]);
  });

  it('keeps waves that overlap in time apart, each with its own figures', () => {
    const result = waves(
      child('a', 0, 10 * MIN),
      child('b', 0, 10 * MIN),
      child('c', 5 * MIN, 15 * MIN),
      child('d', 5 * MIN, 10 * MIN),
    );
    expect(ids(result)).toEqual([
      ['a', 'b'],
      ['c', 'd'],
    ]);
    expect(result.waves.map((wave) => wave.wallMs)).toEqual([10 * MIN, 10 * MIN]);
    expect(result.waves.map((wave) => wave.ratio)).toEqual([2, 1.5]);
  });

  it('never puts children of two parents in one wave, and orders all waves by start', () => {
    const result = waves(
      child('late', 2 * MIN, 3 * MIN),
      child('nested', 100, MIN, { parentAgentId: 'late' }),
      child('early', 0, MIN),
    );
    expect(ids(result)).toEqual([['early'], ['nested'], ['late']]);
  });

  it.each(['working', 'waiting'] as const)('leaves a wave with a %s agent open', (status) => {
    const [wave] = waves(child('a', 0, MIN), child('b', 0, 3 * MIN, { status })).waves;
    expect(wave).toMatchObject({ open: true, sumMs: 4 * MIN, wallMs: 3 * MIN, ratio: null });
  });

  it.each([
    ['missing', null],
    ['unreadable', 'yesterday'],
    ['earlier than the start', iso(T0 - MIN)],
  ])('knows no figure of a wave when one last activity is %s', (_, lastSeenAt) => {
    const [wave] = waves(child('a', 0, MIN), child('b', 0, 0, { lastSeenAt })).waves;
    expect(wave).toMatchObject({ open: false, sumMs: null, wallMs: null, ratio: null });
  });

  it('has no ratio over a wall clock of zero', () => {
    expect(waves(child('a', 0, 0)).waves[0]).toMatchObject({ sumMs: 0, wallMs: 0, ratio: null });
  });

  it('counts the agents it cannot place', () => {
    const result = waves(
      child('a', 0, MIN, { parentAgentId: null }),
      child('b', 0, MIN, { firstSeenAt: null }),
      child('c', 0, MIN, { firstSeenAt: 'yesterday' }),
    );
    expect(result).toEqual({ waves: [], unplaced: 3 });
  });
});

describe('the words', () => {
  const only = (...agents: AgentNodeDto[]) => {
    const [wave] = waves(...agents).waves;
    if (wave === undefined) throw new Error('no wave');
    return wave;
  };

  it('says the day and the local time of the start', () => {
    const start = new Date(2026, 11, 26, 9, 5).getTime();
    const wave = only(child('a', 0, 0, { firstSeenAt: iso(start), lastSeenAt: iso(start) }));
    expect(waveStartText(wave, start + MIN)).toBe('Today 09:05');
  });

  it('names the parent, also one the tree does not have', () => {
    const tree = sessionTree({ agents: [agentNode()] });
    expect(waveParentText(only(child('a', 0, MIN)), tree)).toBe('main agent-main');
    const orphan = only(child('a', 0, MIN, { parentAgentId: 'gone' }));
    expect(waveParentText(orphan, tree)).toBe('gone (agent not stored)');
  });

  it('marks what is still growing and what is not known', () => {
    expect(waveSpanText(5 * MIN, false)).toBe('5m');
    expect(waveSpanText(5 * MIN, true)).toBe('5m so far');
    expect(waveSpanText(null, true)).toBe('not known');
    expect(waveRatioText(only(child('a', 0, MIN, { status: 'working' })))).toBe('still running');
    expect(waveRatioText(only(child('a', 0, 0)))).toBe('not known');
    expect(waveRatioText(only(child('a', 0, 3 * MIN), child('b', 0, 4 * MIN)))).toBe('1.8');
  });
});
