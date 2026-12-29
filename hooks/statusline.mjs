/**
 * One line for a Claude Code status line (CLI-5): the usage of today, the
 * agents working now and the last limit reached, from `GET /api/now`.
 *
 *   today 12.3M tok $4.56 (API-equivalent) | 3 agents working | limit five_hour until 18:00
 *
 * It is a segment to call from a status line script of your own. Nothing
 * installs it: see "Status line segment" in README.md.
 *
 * WHAT IT DOES NOT DO. It never fails the script that calls it: with no answer
 * it prints why, in a few fixed words, and still exits 0. It never prints an
 * error's own message, which may quote the header that holds the token, and it
 * sends the token to 127.0.0.1 only. It reads no stdin, so the caller keeps the
 * JSON that Claude Code pipes to it.
 */
import { realpathSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

export const DEFAULT_PORT = 7341;

/** A status line is redrawn often; a slow answer is worth less than none. */
export const TIMEOUT_MS = 1000;

const MAX_NAME_LENGTH = 24;

/** @param {string} reason */
const noAnswer = (reason) => `agenthropic: ${reason}`;

/** 999, 1.2k, 12.3M, 1.2B; cut, not rounded, so it never says more than was counted. */
export function shortCount(count) {
  for (const [size, unit] of [
    [1e9, 'B'],
    [1e6, 'M'],
    [1e3, 'k'],
  ]) {
    if (count >= size) {
      return `${(Math.floor((count / size) * 10) / 10).toFixed(1)}${unit}`;
    }
  }
  return String(count);
}

/** Text from the answer: printable ASCII only, so it cannot drive the terminal. */
function safeName(name) {
  return name.replace(/[^\x20-\x7e]/g, '?').slice(0, MAX_NAME_LENGTH);
}

/** `HH:MM` on the day of `now`, else `MM-DD HH:MM`; both in local time. */
function localTime(iso, now) {
  const two = (value) => String(value).padStart(2, '0');
  const time = new Date(iso);
  const clock = `${two(time.getHours())}:${two(time.getMinutes())}`;
  return time.toDateString() === new Date(now).toDateString()
    ? clock
    : `${two(time.getMonth() + 1)}-${two(time.getDate())} ${clock}`;
}

function todayText({ today, coverage }) {
  const { tokens, costUsd, unpricedTokens } = today;
  // A session that could not be read may be missing from both figures.
  const unread = (coverage?.sessionsExcluded ?? 0) > 0;
  const count = `today ${unread ? '>=' : ''}${shortCount(tokens)} tok`;
  if (tokens > 0 && unpricedTokens >= tokens) {
    return `${count} (no price)`;
  }
  // What the dollars are, in the server's words: empty with no usage today,
  // absent from a server older than the field.
  const basis = today.costBasis ? ` (${safeName(today.costBasis)})` : '';
  return `${count} ${unread || unpricedTokens > 0 ? '>=' : ''}$${costUsd.toFixed(2)}${basis}`;
}

function limitText({ at, limits: { lastHit, lastWithoutResetAt } }) {
  if (
    lastWithoutResetAt !== null &&
    (lastHit === null || Date.parse(lastWithoutResetAt) > Date.parse(lastHit.lastAt))
  ) {
    return `last limit ${localTime(lastWithoutResetAt, at)}, reset time unknown`;
  }
  if (lastHit === null) {
    return 'no limit reached';
  }
  const name = lastHit.window === null ? '' : `${safeName(lastHit.window)} `;
  // Judged by the server's clock, like everything else in the answer.
  return Date.parse(lastHit.resetsAt) > Date.parse(at)
    ? `limit ${name}until ${localTime(lastHit.resetsAt, at)}`
    : `last limit ${name}${localTime(lastHit.lastAt, at)}`;
}

/** The segment for one `/api/now` body; throws when the body is not one. */
export function segmentOf(now) {
  const { working } = now.agents;
  const { tokens, costUsd, unpricedTokens } = now.today;
  if (![working, tokens, costUsd, unpricedTokens].every(Number.isFinite)) {
    throw new TypeError('not an /api/now answer');
  }
  return [
    todayText(now),
    `${working} ${working === 1 ? 'agent' : 'agents'} working`,
    limitText(now),
  ].join(' | ');
}

function portOf(raw) {
  if (raw === undefined || raw === '') {
    return DEFAULT_PORT;
  }
  const port = /^\d+$/.test(raw) ? Number(raw) : 0;
  return port >= 1 && port <= 65535 ? port : undefined;
}

/** The line to print. Never rejects. */
export async function statusLine(env, fetchImpl = globalThis.fetch, timeoutMs = TIMEOUT_MS) {
  const port = portOf(env.DASHBOARD_PORT);
  if (port === undefined) {
    return noAnswer('DASHBOARD_PORT is not a port');
  }
  const token = env.DASHBOARD_TOKEN;
  if (token === undefined || token === '') {
    return noAnswer('DASHBOARD_TOKEN is not set');
  }
  // Node can be told to send `fetch` through a proxy, and this request carries the token.
  if (env.NODE_USE_ENV_PROXY === '1' || (env.NODE_OPTIONS ?? '').includes('--use-env-proxy')) {
    return noAnswer('not asked, Node is set to use a proxy');
  }
  let body;
  try {
    const response = await fetchImpl(`http://127.0.0.1:${port}/api/now`, {
      headers: { authorization: `Bearer ${token}` },
      redirect: 'error',
      signal: globalThis.AbortSignal.timeout(timeoutMs),
    });
    if (response.status !== 200) {
      return noAnswer(
        response.status === 401 ? 'token refused' : `answered with status ${response.status}`,
      );
    }
    body = await response.json();
  } catch (error) {
    if (error?.name === 'TimeoutError') {
      return noAnswer('no answer in time');
    }
    return noAnswer(error?.cause?.code === 'ECONNREFUSED' ? 'not running' : 'no answer');
  }
  try {
    return segmentOf(body);
  } catch {
    return noAnswer('unexpected answer');
  }
}

/* c8 ignore start - CLI entry, exercised only when run as a script */
// Node resolves symlinks in `import.meta.url` but not in `argv[1]`.
if (process.argv[1] && realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) {
  console.log(await statusLine(process.env));
}
/* c8 ignore stop */
