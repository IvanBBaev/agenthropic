/** The words of the System page's MCP server panel (LAT-8). */
import { describe, expect, it } from 'vitest';
import { errorCodeText, mcpSummary } from '../src/views/system/mcp-problems-model';
import { mcpProblems, mcpServerProblems } from './fixtures';

describe('mcp-problems-model', () => {
  it('counts servers, sessions and times', () => {
    expect(mcpSummary(mcpProblems())).toBe(
      '1 server was pending or failed in 2 sessions, recorded 43 times.',
    );
    expect(mcpSummary(mcpProblems({ serverCount: 2, sessionCount: 1, times: 1 }))).toBe(
      '2 servers were pending or failed in 1 session, recorded 1 time.',
    );
  });

  it('tells a failure without a code from no failure', () => {
    expect(errorCodeText(mcpServerProblems())).toBe('ECONNREFUSED');
    expect(errorCodeText(mcpServerProblems({ lastErrorCode: null }))).toBe('not recorded');
    expect(errorCodeText(mcpServerProblems({ lastErrorCode: null, failedTimes: 0 }))).toBe(
      'did not fail',
    );
  });
});
