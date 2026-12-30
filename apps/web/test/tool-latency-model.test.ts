/** The words of the System page's tool latency panel (LAT-2). */
import { describe, expect, it } from 'vitest';
import {
  latencyProjects,
  latencySummary,
  latencyTime,
  undatedText,
} from '../src/views/system/tool-latency-model';
import { slowToolCall, toolLatency } from './fixtures';

describe('tool-latency-model', () => {
  it('never prints a missing time as zero', () => {
    expect([null, 0, 41, 65_000].map(latencyTime)).toEqual(['not timed', '0ms', '41ms', '1m 05s']);
  });

  it('counts what was timed and what was not', () => {
    expect(latencySummary(toolLatency({ toolCount: 2 }))).toBe(
      '5 calls of 2 tools: 3 timed, 1 without a result, 1 with no usable result time.',
    );
    expect(latencySummary(toolLatency({ calls: 1, timed: 1, withoutResult: 0, untimed: 0 }))).toBe(
      '1 call of 1 tool: 1 timed, 0 without a result.',
    );
  });

  it('names the calls without a start time, and nothing when there are none', () => {
    expect(undatedText(toolLatency())).toBeNull();
    expect(undatedText(toolLatency({ undated: 1 }))).toContain('1 call without');
    expect(undatedText(toolLatency({ undated: 2 }))).toContain('2 calls without');
  });

  it('suggests each project once, with the one being read', () => {
    const slowest = ['b', 'a', null, 'b'].map((project) => slowToolCall({ project }));
    expect(latencyProjects(toolLatency({ slowest }))).toEqual(['a', 'b']);
    expect(latencyProjects(toolLatency({ project: 'c', slowest: [] }))).toEqual(['c']);
  });
});
