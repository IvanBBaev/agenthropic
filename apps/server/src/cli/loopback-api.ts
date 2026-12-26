/**
 * The one HTTP client of the command line: a GET to the API on 127.0.0.1.
 *
 * The token is read from the environment, sent only there and never printed. A
 * failed request is reported by its kind, in fixed words, because an HTTP
 * client may quote a header in the error's own message.
 */
import { requireDashboardToken } from '@agenthropic/shared/node';
import { HOST, parsePort } from '../config';
import type { CliContext } from './run';

export type ApiAnswer =
  | { readonly state: 'answered'; readonly api: string; readonly body: unknown }
  /** Nothing was sent: the token is unusable, or it could leave this machine. */
  | { readonly state: 'not-asked'; readonly reason: string }
  | { readonly state: 'failed'; readonly reason: string };

export function readPort(env: CliContext['env']): number | undefined {
  try {
    return parsePort(env['DASHBOARD_PORT']);
  } catch {
    return undefined;
  }
}

function readToken(env: CliContext['env']): string | undefined {
  try {
    return requireDashboardToken(env);
  } catch {
    return undefined;
  }
}

/** Node sends `fetch` through a proxy when told to, and this request carries the token. */
function usesEnvironmentProxy(env: CliContext['env']): boolean {
  return (
    env['NODE_USE_ENV_PROXY'] === '1' || (env['NODE_OPTIONS'] ?? '').includes('--use-env-proxy')
  );
}

/** Why a request failed, in fixed words: the error's own message may quote a header. */
function requestFailure(error: unknown, timeoutMs: number): string {
  const { name, cause } = error as { name?: unknown; cause?: { code?: unknown } };
  if (name === 'TimeoutError') {
    return `did not answer within ${timeoutMs / 1000} seconds`;
  }
  return cause?.code === 'ECONNREFUSED'
    ? 'refused the connection: the server is not running on that port'
    : 'could not be asked';
}

/** `path` starts with `/api/`; a body that is not JSON is answered as null. */
export async function askApi(
  context: CliContext,
  path: string,
  timeoutMs: number,
): Promise<ApiAnswer> {
  const port = readPort(context.env);
  if (port === undefined || port === 0) {
    return { state: 'failed', reason: 'DASHBOARD_PORT is not a port the API can be asked on' };
  }
  const token = readToken(context.env);
  if (token === undefined) {
    return { state: 'not-asked', reason: 'the API needs a usable token' };
  }
  if (usesEnvironmentProxy(context.env)) {
    return {
      state: 'not-asked',
      reason:
        'Node is set to use a proxy (NODE_USE_ENV_PROXY or --use-env-proxy), ' +
        'and the token must not leave this machine',
    };
  }
  const api = `the API on ${HOST}:${port}`;
  try {
    const response = await context.fetchImpl(`http://${HOST}:${port}${path}`, {
      headers: { authorization: `Bearer ${token}` },
      redirect: 'error',
      signal: AbortSignal.timeout(timeoutMs),
    });
    if (response.status === 401) {
      return {
        state: 'failed',
        reason: `${api} refused DASHBOARD_TOKEN: the server was started with another token`,
      };
    }
    if (response.status !== 200) {
      return { state: 'failed', reason: `${api} answered with status ${response.status}` };
    }
    const body: unknown = await response.json().catch((error: unknown) => {
      if (error instanceof SyntaxError) {
        return null;
      }
      throw error;
    });
    return { state: 'answered', api, body };
  } catch (error) {
    return { state: 'failed', reason: `${api} ${requestFailure(error, timeoutMs)}` };
  }
}
