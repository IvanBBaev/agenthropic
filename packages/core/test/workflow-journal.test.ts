/**
 * Workflow journals (2026-12-26): which agents a run started, under which phase
 * and label, and which returned a result - never what the result says. Every
 * record below is synthetic.
 */
import { describe, expect, it } from 'vitest';
import { extractWorkflowRuns } from '../src/parser/workflow-journal';

const RUN = 'wf_0000aaaa-111';
const started = (agentId: unknown, more: Record<string, unknown> = {}) => ({
  type: 'started',
  key: 'v2:synthetic',
  agentId,
  ...more,
});
const result = (agentId: unknown, value: unknown = 'private result') => ({
  type: 'result',
  key: 'v2:synthetic',
  agentId,
  result: value,
});
const read = (...records: unknown[]) => extractWorkflowRuns([{ runId: RUN, records }]);

describe('extractWorkflowRuns', () => {
  it('reads the agents of a run with their phase, label and whether they returned', () => {
    expect(
      read(
        { type: 'launched' },
        started('a1', { phase: 'Find', label: 'find:one' }),
        started('a2', { phase: 'Find', label: 'find:two' }),
        result('a1', { secret: 'private result' }),
        started('a3', { phase: 'Check', label: 'check' }),
      ),
    ).toEqual({
      runs: [
        {
          runId: RUN,
          phases: ['Find', 'Check'],
          agents: [
            { agentId: 'a1', phase: 'Find', label: 'find:one', resultRecorded: true },
            { agentId: 'a2', phase: 'Find', label: 'find:two', resultRecorded: false },
            { agentId: 'a3', phase: 'Check', label: 'check', resultRecorded: false },
          ],
        },
      ],
      unreadable: 0,
    });
  });

  it('keeps runs apart, and keeps a run that started no agent', () => {
    const { runs } = extractWorkflowRuns([
      { runId: RUN, records: [started('a1')] },
      { runId: 'wf_other', records: [{ type: 'launched' }] },
    ]);
    expect(runs).toEqual([
      {
        runId: RUN,
        phases: [],
        agents: [{ agentId: 'a1', phase: null, label: null, resultRecorded: false }],
      },
      { runId: 'wf_other', phases: [], agents: [] },
    ]);
    expect(extractWorkflowRuns([])).toEqual({ runs: [], unreadable: 0 });
  });

  it('keeps the first line of an agent started twice', () => {
    const { runs } = read(
      started('a1', { phase: 'Find', label: 'first' }),
      started('a1', { phase: 'Check', label: 'second' }),
    );
    expect(runs[0]?.phases).toEqual(['Find']);
    expect(runs[0]?.agents).toEqual([
      { agentId: 'a1', phase: 'Find', label: 'first', resultRecorded: false },
    ]);
  });

  it('places an agent whose start line is missing', () => {
    expect(read(result('a1')).runs[0]?.agents).toEqual([
      { agentId: 'a1', phase: null, label: null, resultRecorded: true },
    ]);
  });

  it('counts a record that names no agent', () => {
    const { runs, unreadable } = read(
      started(undefined),
      started(7),
      started('not a hex'),
      result('a'.repeat(65)),
      result(''),
    );
    expect(runs[0]?.agents).toEqual([]);
    expect(unreadable).toBe(5);
  });

  it('ignores malformed records and types it does not know', () => {
    expect(read(null, 'text', [], {}, { type: 'paused', agentId: 'a1' })).toEqual({
      runs: [{ runId: RUN, phases: [], agents: [] }],
      unreadable: 0,
    });
  });

  it.each([[7], ['  '], ['two\nlines'], ['x'.repeat(201)]])(
    'drops a label or phase that is not one bounded line (case %#)',
    (value) => {
      const { runs } = read(started('a1', { phase: value, label: value }));
      expect(runs[0]).toEqual({
        runId: RUN,
        phases: [],
        agents: [{ agentId: 'a1', phase: null, label: null, resultRecorded: false }],
      });
    },
  );
});
