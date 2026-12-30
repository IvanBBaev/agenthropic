/** The pure half of the System page's MCP server panel (LAT-8). */
import type { McpProblemsDto, McpServerProblemsDto } from '../../dto';
import { formatTokens } from '../../format';

/** Servers asked for. */
export const MCP_ROWS = 50;

const counted = (count: number, one: string): string =>
  `${formatTokens(count)} ${count === 1 ? one : `${one}s`}`;

/** `2 servers were pending or failed in 3 sessions, recorded 40 times.` */
export const mcpSummary = ({ serverCount, sessionCount, times }: McpProblemsDto): string =>
  `${counted(serverCount, 'server')} ${serverCount === 1 ? 'was' : 'were'} pending or failed in ${counted(sessionCount, 'session')}, recorded ${counted(times, 'time')}.`;

/** The code of the last failure; a missing one is said in words. */
export function errorCodeText({ failedTimes, lastErrorCode }: McpServerProblemsDto): string {
  if (failedTimes === 0) return 'did not fail';
  return lastErrorCode ?? 'not recorded';
}
