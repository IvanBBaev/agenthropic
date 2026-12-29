/** The words of the "Workflow runs" panel (DIM-4): what is stored, and what is not. */
import { describe, expect, it } from 'vitest';
import {
  agentsSpanText,
  labelText,
  phaseText,
  resultText,
  runAgentName,
  runSummaryText,
} from '../src/views/session/workflows-model';
import { workflowAgent, workflowPhase, workflowRun } from './fixtures';

const SESSION = 'aaaaaaaa-1111-2222-3333-444444444444';

describe('the cells', () => {
  it('prints what is stored, and names what is not', () => {
    expect(phaseText('Review')).toBe('Review');
    expect(phaseText(null)).toBe('phase not recorded');
    expect(phaseText(' ')).toContain('blank phase name');
    expect(labelText('review:gadgets')).toBe('review:gadgets');
    expect(labelText(null)).toBe('-');
    expect(labelText(' ')).toContain('blank label');
  });

  it('never words a missing result as a failure', () => {
    expect([true, false, null].map(resultText)).toEqual(['recorded', 'not recorded', 'not known']);
  });

  it('names an agent like the other panels, and says when it is not stored', () => {
    expect(runAgentName(workflowAgent(), SESSION)).toBe('Explore deadbe01');
    const untyped = { agentType: null, subagentType: null };
    expect(runAgentName(workflowAgent({ ...untyped, inTree: false }), SESSION)).toBe(
      'agent not stored deadbe01',
    );
    // In the tree, only its type is unknown: it must not read as absent.
    expect(runAgentName(workflowAgent(untyped), SESSION)).not.toContain('not stored');
  });
});

describe('agentsSpanText', () => {
  it('spans the first to the last activity of all the agents', () => {
    const agents = [
      workflowAgent({ firstSeenAt: '2026-12-26T09:02:00.000Z', lastSeenAt: null }),
      workflowAgent({
        firstSeenAt: '2026-12-26T09:04:00.000Z',
        lastSeenAt: '2026-12-26T09:44:00.000Z',
      }),
    ];
    expect(agentsSpanText(agents)).toBe('42m from first to last agent activity');
  });

  it('is null when no agent has a readable time', () => {
    expect(
      agentsSpanText([workflowAgent({ firstSeenAt: 'yesterday', lastSeenAt: null })]),
    ).toBeNull();
  });
});

describe('runSummaryText', () => {
  it('counts agents and recorded results over all phases', () => {
    const run = workflowRun({
      phases: [
        workflowPhase(),
        workflowPhase({ phase: null, agents: [workflowAgent({ resultRecorded: false })] }),
      ],
    });
    expect(runSummaryText(run)).toBe(
      '2 agents, 5m from first to last agent activity; a result is recorded for 1 of 2.',
    );
  });

  it('says what a run without its journal cannot tell', () => {
    const agents = [workflowAgent({ firstSeenAt: null, lastSeenAt: null, resultRecorded: null })];
    expect(
      runSummaryText(workflowRun({ journalRecorded: false, phases: [workflowPhase({ agents })] })),
    ).toBe(
      "1 agent; the run's journal was not found, so phases, labels and results are not known.",
    );
  });

  it('says so for a run with no agent', () => {
    expect(runSummaryText(workflowRun({ phases: [] }))).toBe('No agent of this run is recorded.');
  });
});
