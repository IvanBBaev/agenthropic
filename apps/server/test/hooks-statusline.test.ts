/**
 * CLI-5: the status line segment (hooks/statusline.mjs). The text is checked
 * against hand-made answers, and once against the real server, so a changed
 * `/api/now` cannot leave the script behind.
 */
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { LimitHitDto, NowDto } from '@agenthropic/shared';
import { DEFAULT_PORT, segmentOf, shortCount, statusLine } from '../../../hooks/statusline.mjs';
import { DEFAULT_PORT as SERVER_PORT } from '../src/config';
import { buildServer } from '../src/server';
import { createMigratedTempDb, TEST_TOKEN } from './helpers';

/** Local times, so the expected clock does not depend on the machine's zone. */
const local = (day: number, hour: number, minute = 0): string =>
  new Date(2026, 11, day, hour, minute).toISOString();

const hit = (over: Partial<LimitHitDto> = {}): LimitHitDto => ({
  window: 'five_hour',
  resetsAt: local(2, 18),
  firstAt: local(2, 14),
  lastAt: local(2, 14, 5),
  refusals: 1,
  sessions: 1,
  agents: 1,
  first: {
    sessionId: 's1',
    agentId: 's1',
    type: 'main',
    subagentType: null,
    description: null,
  },
  overage: { status: null, disabledReason: null, using: null },
  ...over,
});

const answer = (over: Partial<NowDto> = {}): NowDto => ({
  at: local(2, 15),
  sessions: { working: 1, waiting: 0 },
  agents: { working: 3, waiting: 1 },
  subagents: { working: 2, waiting: 0 },
  today: {
    day: '2026-12-02',
    tokens: 12_345_678,
    costUsd: 4.561,
    costBasis: 'API-equivalent',
    unpricedTokens: 0,
    sessions: 2,
  },
  limits: { lastHit: null, lastWithoutResetAt: null },
  session: null,
  ...over,
});

const env = { DASHBOARD_TOKEN: TEST_TOKEN };
const replies = (status: number, body: string): typeof fetch =>
  vi.fn(() => Promise.resolve(new Response(body, { status })));
const fails = (error: unknown): typeof fetch => vi.fn(() => Promise.reject(error as Error));

const cleanups: (() => unknown)[] = [];
afterEach(async () => {
  for (const cleanup of cleanups.splice(0).reverse()) {
    await cleanup();
  }
});

describe('shortCount', () => {
  it.each([
    [0, '0'],
    [999, '999'],
    [1000, '1.0k'],
    [999_999, '999.9k'],
    [12_345_678, '12.3M'],
    [2_000_000_000, '2.0B'],
  ])('%d is %s', (count, text) => {
    expect(shortCount(count)).toBe(text);
  });
});

describe('segmentOf', () => {
  it('says the usage of today, the agents working and that no limit was reached', () => {
    expect(segmentOf(answer())).toBe(
      'today 12.3M tok $4.56 (API-equivalent) | 3 agents working | no limit reached',
    );
    expect(segmentOf(answer({ agents: { working: 1, waiting: 0 } }))).toContain(
      '| 1 agent working |',
    );
  });

  it('marks a cost that lacks a price as a lower bound, and never prices at $0', () => {
    const today = answer().today;
    expect(segmentOf(answer({ today: { ...today, unpricedTokens: 5 } }))).toContain(
      'today 12.3M tok >=$4.56 (API-equivalent) |',
    );
    const unpriced = { ...today, costUsd: 0, unpricedTokens: today.tokens };
    expect(segmentOf(answer({ today: unpriced }))).toContain('today 12.3M tok (no price) |');
    expect(
      segmentOf(answer({ today: { ...today, tokens: 0, costUsd: 0, costBasis: '' } })),
    ).toContain('today 0 tok $0.00 |');
  });

  it('says what the dollars are only when the server does', () => {
    const older = Object.fromEntries(
      Object.entries(answer().today).filter(([field]) => field !== 'costBasis'),
    );
    expect(segmentOf(answer({ today: older as NowDto['today'] }))).toContain(
      'today 12.3M tok $4.56 |',
    );
    const hostile = { ...answer().today, costBasis: 'bill\u001b[2J' };
    expect(segmentOf(answer({ today: hostile }))).toContain('$4.56 (bill?[2J) |');
  });

  it('marks both figures as lower bounds while a session cannot be read', () => {
    const coverage = { sessionsExcluded: 1 } as NonNullable<NowDto['coverage']>;
    expect(segmentOf(answer({ coverage }))).toContain(
      'today >=12.3M tok >=$4.56 (API-equivalent) |',
    );
  });

  it.each([
    ['in force', hit(), null, 'limit five_hour until 18:00'],
    [
      'in force until another day',
      hit({ resetsAt: local(5, 9) }),
      null,
      'limit five_hour until 12-05 09:00',
    ],
    ['of no named window', hit({ window: null }), null, 'limit until 18:00'],
    ['over', hit({ resetsAt: local(2, 14, 30) }), null, 'last limit five_hour 14:05'],
    [
      'over at this very moment',
      hit({ resetsAt: local(2, 15) }),
      null,
      'last limit five_hour 14:05',
    ],
    ['without a reset time', null, local(1, 9, 5), 'last limit 12-01 09:05, reset time unknown'],
    [
      'followed by one without a reset time',
      hit(),
      local(2, 14, 50),
      'last limit 14:50, reset time unknown',
    ],
    ['after one without a reset time', hit(), local(2, 13), 'limit five_hour until 18:00'],
  ])('a limit %s', (_name, lastHit, lastWithoutResetAt, text) => {
    const line = segmentOf(answer({ limits: { lastHit, lastWithoutResetAt } }));
    expect(line.split(' | ')[2]).toBe(text);
  });

  it('lets no recorded name drive the terminal or fill the line', () => {
    const window = `\u001b[2J\n${'x'.repeat(100)}`;
    const line = segmentOf(
      answer({ limits: { lastHit: hit({ window }), lastWithoutResetAt: null } }),
    );
    expect(line).toContain(`limit ?[2J?${'x'.repeat(19)} until`);
  });
});

describe('statusLine', () => {
  it('asks the API on loopback with the token', async () => {
    const fetchImpl = replies(200, JSON.stringify(answer()));
    expect(await statusLine({ ...env, DASHBOARD_PORT: '5000' }, fetchImpl)).toMatch(/^today /);
    expect(fetchImpl).toHaveBeenCalledWith(
      'http://127.0.0.1:5000/api/now',
      expect.objectContaining({
        headers: { authorization: `Bearer ${TEST_TOKEN}` },
        redirect: 'error',
      }),
    );
  });

  it("uses the server's default port", () => {
    expect(DEFAULT_PORT).toBe(SERVER_PORT);
  });

  it.each([
    ['DASHBOARD_PORT is not a port', { ...env, DASHBOARD_PORT: '0x10' }],
    ['DASHBOARD_PORT is not a port', { ...env, DASHBOARD_PORT: '0' }],
    ['DASHBOARD_PORT is not a port', { ...env, DASHBOARD_PORT: '70000' }],
    ['DASHBOARD_TOKEN is not set', {}],
    ['DASHBOARD_TOKEN is not set', { DASHBOARD_TOKEN: '' }],
    ['not asked, Node is set to use a proxy', { ...env, NODE_USE_ENV_PROXY: '1' }],
    ['not asked, Node is set to use a proxy', { ...env, NODE_OPTIONS: '--use-env-proxy' }],
  ])('sends nothing: %s', async (reason, badEnv) => {
    const fetchImpl = replies(200, '{}');
    expect(await statusLine(badEnv, fetchImpl)).toBe(`agenthropic: ${reason}`);
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it.each([
    ['token refused', replies(401, '{}')],
    ['answered with status 404', replies(404, '{}')],
    ['no answer', replies(200, 'not json')],
    ['unexpected answer', replies(200, 'null')],
    ['unexpected answer', replies(200, '{"agents":{},"today":{}}')],
    ['not running', fails(new TypeError('x', { cause: { code: 'ECONNREFUSED' } }))],
    ['no answer', fails(new TypeError(`Bearer ${TEST_TOKEN}`))],
    ['no answer', fails(undefined)],
  ])('says "%s" and nothing of the error itself', async (reason, fetchImpl) => {
    expect(await statusLine(env, fetchImpl)).toBe(`agenthropic: ${reason}`);
  });

  it('gives up on a server that does not answer', async () => {
    const silent = createServer(() => undefined);
    await new Promise<void>((resolve) => silent.listen(0, '127.0.0.1', resolve));
    cleanups.push(() => {
      silent.closeAllConnections();
      silent.close();
    });
    const port = String((silent.address() as AddressInfo).port);
    expect(await statusLine({ ...env, DASHBOARD_PORT: port }, undefined, 50)).toBe(
      'agenthropic: no answer in time',
    );
  });

  it('reads the answer of the real server', async () => {
    const temp = createMigratedTempDb();
    cleanups.push(() => temp.cleanup());
    const app = buildServer({ token: TEST_TOKEN, schemaVersion: 7, db: temp.db });
    cleanups.push(() => app.close());
    await app.listen({ host: '127.0.0.1', port: 0 });
    const port = String((app.server.address() as AddressInfo).port);
    expect(await statusLine({ ...env, DASHBOARD_PORT: port })).toBe(
      'today 0 tok $0.00 | 0 agents working | no limit reached',
    );
  });
});
