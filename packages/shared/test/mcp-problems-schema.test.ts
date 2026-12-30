/**
 * The MCP server problems DTO (LAT-8). The load-bearing assertions: a server
 * without a name is a row, and an error's text has no place in it.
 */
import { describe, expect, it } from 'vitest';
import { Value } from '@sinclair/typebox/value';
import { type McpProblemsDto, McpProblemsSchema } from '../src/index';

const row = {
  server: 'server-1',
  sessions: 1,
  pendingSessions: 0,
  failedSessions: 1,
  pendingTimes: 0,
  failedTimes: 4,
  lastErrorCode: 'ENOENT',
  lastAt: '2026-12-01T10:05:00.000Z',
  lastSessionId: 's',
};
const problems: McpProblemsDto = {
  from: '2026-12-01T10:00:00.000Z',
  until: '2026-12-01T11:00:00.000Z',
  sessionCount: 1,
  times: 4,
  serverCount: 1,
  servers: [row],
};
const check = (changes: object): boolean =>
  Value.Check(McpProblemsSchema, { ...problems, ...changes });

describe('McpProblemsSchema', () => {
  it('takes rows, none, and an answer with coverage', () => {
    const coverage = { sessionsExcluded: 1, sessionsQuarantined: 1, sessionsStale: 0 };
    for (const changes of [{}, { servers: [] }, { coverage }]) expect(check(changes)).toBe(true);
  });

  it('takes a server without a name or an error code', () => {
    expect(check({ servers: [{ ...row, server: null, lastErrorCode: null }] })).toBe(true);
  });

  it.each([{ sessions: null }, { failedTimes: -1 }, { lastAt: null }, { error: 'text' }])(
    'refuses a server with %j',
    (changes) => {
      expect(check({ servers: [{ ...row, ...changes }] })).toBe(false);
    },
  );
});
