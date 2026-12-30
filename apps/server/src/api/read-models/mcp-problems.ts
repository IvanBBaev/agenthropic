/**
 * The MCP servers that were pending or failed in one period (LAT-8, 2026-12-31):
 * in how many sessions, how often it was recorded, and when last. What a row can
 * and cannot say is written down in the shared schema, `mcp-problems.ts`.
 *
 * COST. One pass over the period through the index on `recorded_at`: rows outside
 * the period are never read.
 */
import type { McpProblemsDto, McpServerProblemsDto } from '@agenthropic/shared';
import type { SqliteDatabase } from '../../db/connection';
import { MINUTE_MS } from './throughput';

const HOUR_MS = 60 * MINUTE_MS;

export interface McpProblemsScope {
  readonly untilMs: number;
  readonly hours: number;
}

/** One observation, in the column order of {@link PROBLEMS_SQL}. */
type ProblemRow = readonly [
  server: string | null,
  state: 'pending' | 'failed',
  sessionId: string,
  recordedAt: string,
  errorCode: string | null,
];

/** Oldest first; the key after the instant makes "last" the same on every replay. */
export const PROBLEMS_SQL = `SELECT server, state, session_id, recorded_at, error_code
  FROM mcp_server_problems
  WHERE recorded_at >= ? AND recorded_at < ?
  ORDER BY recorded_at, uuid, state, ordinal`;

const compare = (a: string, b: string): number => (a === b ? 0 : a < b ? -1 : 1);

const newState = () => ({ times: 0, sessions: new Set<string>() });

interface Server {
  readonly sessions: Set<string>;
  readonly pending: ReturnType<typeof newState>;
  readonly failed: ReturnType<typeof newState>;
  lastErrorCode: string | null;
  lastAt: string;
  lastSessionId: string;
}

/** The period's problems per server, with at most `limit` servers listed. */
export function getMcpProblems(
  db: SqliteDatabase,
  scope: McpProblemsScope,
  limit: number,
): Omit<McpProblemsDto, 'coverage'> {
  // The window of `all-throughput`: it ends with the whole minute of `untilMs`.
  const endMs = (Math.floor(scope.untilMs / MINUTE_MS) + 1) * MINUTE_MS;
  const from = new Date(endMs - scope.hours * HOUR_MS).toISOString();
  const until = new Date(endMs).toISOString();

  let times = 0;
  const sessions = new Set<string>();
  const servers = new Map<string | null, Server>();
  const rows = db.prepare(PROBLEMS_SQL).raw().iterate(from, until);
  for (const row of rows as IterableIterator<ProblemRow>) {
    const [name, state, sessionId, recordedAt, errorCode] = row;
    let server = servers.get(name);
    if (server === undefined) {
      server = {
        sessions: new Set(),
        pending: newState(),
        failed: newState(),
        lastErrorCode: null,
        lastAt: recordedAt,
        lastSessionId: sessionId,
      };
      servers.set(name, server);
    }
    times += 1;
    sessions.add(sessionId);
    server.sessions.add(sessionId);
    server[state].times += 1;
    server[state].sessions.add(sessionId);
    if (state === 'failed') server.lastErrorCode = errorCode;
    server.lastAt = recordedAt;
    server.lastSessionId = sessionId;
  }

  return {
    from,
    until,
    sessionCount: sessions.size,
    times,
    serverCount: servers.size,
    servers: [...servers]
      .map(([server, { sessions: seenIn, pending, failed, ...last }]): McpServerProblemsDto => ({
        server,
        sessions: seenIn.size,
        pendingSessions: pending.sessions.size,
        failedSessions: failed.sessions.size,
        pendingTimes: pending.times,
        failedTimes: failed.times,
        ...last,
      }))
      .sort(
        (a, b) =>
          b.sessions - a.sessions ||
          compare(b.lastAt, a.lastAt) ||
          compare(a.server ?? '', b.server ?? ''),
      )
      .slice(0, limit),
  };
}
