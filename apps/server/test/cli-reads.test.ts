/**
 * The commands that print an API answer: `today`, `sessions` and `top`, against
 * the real server on loopback for the figures and an injected `fetch` for what
 * a real one cannot be made to answer. Nothing here reads the machine's own
 * token or asks an installed service.
 */
import type { FastifyInstance } from 'fastify';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { runCommandLine, type CliContext, type CliResult } from '../src/cli/run';
import { formatCount, jsonLines, plainText, table } from '../src/cli/terminal';
import { buildServer } from '../src/server';
import { TEST_TOKEN, createMigratedTempDb, networkAddress, type TempDb } from './helpers';

const SECRET = 'pasted-secret-value-42';
/** Clears the screen, sets a color, reverses the line. */
const HOSTILE = '\u001b[2J\u009b31m\u202eevil\u2028end';

function context(
  fetchImpl: typeof fetch,
  env: Record<string, string | undefined> = {},
): CliContext {
  return {
    env: { DASHBOARD_TOKEN: TEST_TOKEN, ...env },
    homedir: () => '/nonexistent',
    cwd: '/nonexistent',
    fetchImpl,
  };
}

/** Answers every request with the body of its route, and records the URLs. */
function answering(bodies: Record<string, unknown>): { fetchImpl: typeof fetch; urls: URL[] } {
  const urls: URL[] = [];
  return {
    urls,
    fetchImpl: (input) => {
      const url = new URL(String(input));
      urls.push(url);
      return Promise.resolve(new Response(JSON.stringify(bodies[url.pathname])));
    },
  };
}

const NEVER: typeof fetch = () => {
  throw new Error('no request expected');
};

const NO_USAGE = { tokens: 0, costUsd: 0, unpricedTokens: 0 };
const SCOPE = { from: null, to: null, project: null, undatedExcluded: NO_USAGE };

const EMPTY_SUMMARY = {
  scope: SCOPE,
  totals: NO_USAGE,
  perCredential: { subscriptionLogin: NO_USAGE, apiKey: NO_USAGE, notRecorded: NO_USAGE },
  perModel: [],
  perDay: [],
  perProject: [],
  topSessions: [],
  sessionCount: 0,
  hasMore: false,
  branches: null,
  partialSessions: 0,
  usageRecordsDropped: 0,
  sessionsWithMalformedLines: 0,
  malformedLinesSkipped: 0,
};

const EMPTY_LIST = {
  sessions: [],
  total: 0,
  limit: 50,
  offset: 0,
  openCalls: [],
  promptCaches: [],
};

function session(fields: Record<string, unknown>): Record<string, unknown> {
  return {
    id: 's',
    title: null,
    customTitle: null,
    agentName: null,
    credentialKind: 'not_recorded',
    projectSlug: null,
    status: null,
    statusSource: null,
    statusAt: null,
    startedAt: null,
    lastActivityAt: null,
    agentCount: 1,
    totalTokens: 5,
    totalCostUsd: 0,
    unpricedTokens: 0,
    statusCounts: { working: 0, waiting: 0, completed: 0, error: 0, unknown: 1 },
    outcomeCauseCounts: {
      concurrency_limit: 0,
      user_interrupt: 0,
      permission_failed: 0,
      dispatch_unavailable: 0,
      terminated_early: 0,
      unclassified: 0,
    },
    partial: null,
    usageRecordsDropped: 0,
    ...fields,
  };
}

function text({ lines }: CliResult): string {
  return lines.join('\n');
}

function json(result: CliResult): Record<string, unknown> {
  return JSON.parse(text(result)) as Record<string, unknown>;
}

describe('against the real server', () => {
  let temp: TempDb;
  let app: FastifyInstance;
  let live: CliContext;

  beforeEach(async () => {
    vi.useFakeTimers({ toFake: ['Date'], now: Date.parse('2026-07-11T23:30:00Z') });
    temp = createMigratedTempDb();
    temp.db.exec(`
      INSERT INTO sessions (id, project_slug, title, custom_title, credential_kind, started_at, last_activity_at, status) VALUES
        ('a1', 'proj-a', 'Generated build work', 'Fix the build', 'api_key', '2026-07-10T00:00:00Z', '2026-07-11T02:00:00Z', 'working'),
        ('b1', 'proj-b', NULL, NULL, 'subscription_login', '2026-07-11T00:00:00Z', '2026-07-11T03:00:00Z', 'waiting'),
        ('c1', 'proj-b', 'Old work', NULL, 'not_recorded', '2026-07-09T00:00:00Z', '2026-07-09T03:00:00Z', 'completed');
      INSERT INTO agents (id, session_id, type, subagent_type, description, status) VALUES
        ('a1', 'a1', 'main', NULL, NULL, 'working'),
        ('sub-1', 'a1', 'subagent', 'Explore', 'Find the cause', 'completed'),
        ('b1', 'b1', 'main', NULL, NULL, 'waiting');
      INSERT INTO token_usage (session_id, agent_id, message_id, model, bucket, tokens, is_compaction_baseline, occurred_at) VALUES
        ('a1', 'a1', 'm1', 'claude-fable-5', 'input', 1000000, 0, '2026-07-10T01:00:00Z'),
        ('a1', 'sub-1', 'm2', 'claude-sonnet-5', 'output', 1000000, 0, '2026-07-11T01:00:00Z'),
        ('b1', 'b1', 'm3', 'claude-fable-5', 'output', 200000, 0, '2026-07-11T02:00:00Z'),
        ('b1', 'b1', 'm4', 'unknown-model', 'input', 400, 0, '2026-07-11T03:00:00Z'),
        ('b1', 'b1', 'm5', 'claude-fable-5', 'input', 500, 0, NULL);
    `);
    app = buildServer({ token: TEST_TOKEN, schemaVersion: 1, db: temp.db });
    await app.listen({ host: '127.0.0.1', port: 0 });
    live = context(fetch, { DASHBOARD_PORT: String(networkAddress(app).port) });
  });

  afterEach(async () => {
    vi.useRealTimers();
    await app.close();
    temp.cleanup();
  });

  it('today: prints the usage of the UTC day and the active sessions', async () => {
    const result = await runCommandLine(['today'], live);
    expect(result.lines).toEqual([
      'Today, 2026-07-11 (UTC)',
      '',
      'MODEL               TOKENS      COST  BASIS',
      'claude-fable-5     200,000    $10.00  API-equivalent',
      'claude-sonnet-5  1,000,000    $10.00  API bill',
      'unknown-model          400  no price  API-equivalent',
      'all models       1,200,400  >=$20.00  mixed, not a bill',
      expect.stringContaining('>= the real figure is higher'),
      expect.stringContaining('no price: '),
      'Sessions with usage today: 2.',
      'Not included: 500 tokens with no recorded time, which belong to no day.',
      '',
      'Active now: 1 working, 1 waiting.',
      'SESSION  STATUS   LAST ACTIVITY         AGENTS     TOKENS      COST  BASIS           PROJECT  TITLE',
      'a1       working  2026-07-11T02:00:00Z       2  2,000,000    $20.00  API bill        proj-a   Fix the build',
      'b1       waiting  2026-07-11T03:00:00Z       1    200,900  >=$10.00  API-equivalent  proj-b   -',
      expect.stringContaining('>= the real figure is higher'),
      'Tokens and cost are of the whole session, not of today.',
    ]);
    expect(result.exitCode).toBe(0);
  });

  it('today --json: prints the served parts the text shows', async () => {
    expect(json(await runCommandLine(['today', '--json'], live))).toMatchObject({
      usage: {
        scope: { from: '2026-07-11', to: '2026-07-11' },
        totals: { tokens: 1_200_400, unpricedTokens: 400 },
        perCredential: {
          apiKey: { tokens: 1_000_000 },
          subscriptionLogin: { tokens: 200_400 },
          notRecorded: { tokens: 0 },
        },
        sessionCount: 2,
        partialSessions: 0,
      },
      active: {
        working: { total: 1, sessions: [{ id: 'a1' }] },
        waiting: { total: 1, sessions: [{ id: 'b1' }] },
      },
    });
  });

  it.each([
    [['--status', 'completed'], ['c1']],
    [['--search', 'build'], ['a1']],
    [['--search', 'generated'], ['a1']],
    [
      ['--project', 'proj-b'],
      ['b1', 'c1'],
    ],
    [
      ['--from', '2026-07-10', '--to', '2026-07-11'],
      ['b1', 'a1'],
    ],
    [
      ['--sort', 'tokens'],
      ['a1', 'b1', 'c1'],
    ],
    [['--limit', '1', '--offset', '1'], ['a1']],
  ])('sessions %j: asks the API for exactly that', async (options, ids) => {
    const list = json(await runCommandLine(['sessions', ...options, '--json'], live));
    expect((list['sessions'] as { id: string }[]).map(({ id }) => id)).toEqual(ids);
  });

  it('sessions: says which part of the list is shown', async () => {
    const page = await runCommandLine(['sessions', '--limit', '1', '--offset', '1'], live);
    expect(page.lines.at(-1)).toBe('Sessions 2 to 2 of 3.');
    const past = await runCommandLine(['sessions', '--offset', '9'], live);
    expect(past.lines).toEqual(['No session at this offset; 3 match.']);
    const none = await runCommandLine(['sessions', '--search', 'nothing'], live);
    expect(none.lines).toEqual(['No session matches.']);
  });

  it('top: ranks the agents by tokens inside the scope', async () => {
    const result = await runCommandLine(['top', '--from', '2026-07-11'], live);
    expect(result.lines).toEqual([
      '   TOKENS      COST  BASIS           STATUS     TYPE     AGENT  SESSION  MODELS                        DESCRIPTION',
      '1,000,000    $10.00  API bill        completed  Explore  sub-1  a1       claude-sonnet-5               Find the cause',
      '  200,400  >=$10.00  API-equivalent  waiting    main     b1     b1       claude-fable-5,unknown-model  -',
      expect.stringContaining('>= the real figure is higher'),
      '',
      'Top 2 of 2 agents, most tokens first.',
      'Not included: 500 tokens with no recorded time, which belong to no day.',
    ]);
    const one = json(await runCommandLine(['top', 'agents', '--limit', '1', '--json'], live));
    expect(one).toMatchObject({ rankedCount: 3, entries: [{ totalTokens: 1_000_000 }] });
  });

  it('top sessions: ranks the sessions by cost', async () => {
    const result = await runCommandLine(['top', 'sessions'], live);
    expect(result.lines).toEqual([
      '    COST  BASIS              TOKENS  SESSION  PROJECT  TITLE',
      '  $20.00  API bill        2,000,000  a1       proj-a   Fix the build',
      '>=$10.00  API-equivalent    200,900  b1       proj-b   -',
      expect.stringContaining('>= the real figure is higher'),
      '',
      'Top 2 of 2 sessions, highest cost first.',
    ]);
    const args = ['top', 'sessions', '--project', 'proj-b', '--limit', '1', '--json'];
    expect(json(await runCommandLine(args, live))).toMatchObject({
      scope: { project: 'proj-b' },
      topSessions: [{ sessionId: 'b1' }],
      sessionCount: 1,
      hasMore: false,
    });
  });

  it('is refused with another token, on every command', async () => {
    const other = { ...live, env: { ...live.env, DASHBOARD_TOKEN: `${TEST_TOKEN}-other` } };
    for (const command of ['today', 'sessions', 'top']) {
      const result = await runCommandLine([command, '--json'], other);
      expect(result).toMatchObject({ exitCode: 1, failed: true });
      expect(text(result)).toContain('refused DASHBOARD_TOKEN');
      expect(text(result)).not.toContain(TEST_TOKEN.slice(0, 8));
    }
  });
});

describe('command line', () => {
  it.each(['today', 'sessions', 'top'])(
    '%s --help prints the usage and asks nothing',
    async (name) => {
      for (const flag of ['--help', '-h']) {
        const result = await runCommandLine([name, flag], context(NEVER));
        expect(result.exitCode).toBe(0);
        expect(result.lines[0]).toContain(`usage: pnpm run cli ${name}`);
      }
    },
  );

  it.each([
    [['today', SECRET], 'not understood'],
    [['today', `--${SECRET}`], 'not understood'],
    [['today', `--json=${SECRET}`], 'not understood'],
    [['today', '--help', SECRET], 'not understood'],
    [['top', SECRET], 'not understood'],
    [['top', 'agents', SECRET], 'not understood'],
    [['sessions', '--limit'], 'not understood'],
    [['sessions', '--status', SECRET], '--status takes one of: working,'],
    [['sessions', '--sort', SECRET], '--sort takes one of: recent,'],
    [['sessions', '--limit', SECRET], '--limit takes a whole number from 1 to 200'],
    [['sessions', '--limit', '0'], '--limit takes'],
    [['sessions', '--limit', '201'], '--limit takes'],
    [['sessions', '--offset', '1000001'], '--offset takes'],
    [['sessions', '--search', ''], '--search takes 1 to 256 characters'],
    [['sessions', '--project', SECRET.repeat(20)], '--project takes'],
    [['sessions', '--from', SECRET], '--from takes a UTC day'],
    [['sessions', '--to', '2026-02-30'], '--to takes a UTC day'],
    [['top', '--from', '2026-07-12', '--to', '2026-07-11'], '--from must not be after --to'],
    [['top', '--limit', '101'], 'from 1 to 100'],
    [['top', 'sessions', '--limit', '51'], 'from 1 to 50'],
  ])('refuses %j with exit code 2, without a request and unquoted', async (argv, message) => {
    const result = await runCommandLine(argv, context(NEVER));
    expect(result).toMatchObject({ exitCode: 2, failed: true });
    expect(result.lines[0]).toContain(message);
    expect(text(result)).toContain('usage: pnpm run cli');
    expect(text(result)).not.toContain(SECRET);
  });

  it('sends a filter as one encoded value', async () => {
    const { fetchImpl, urls } = answering({ '/api/sessions': EMPTY_LIST });
    await runCommandLine(['sessions', '--search', 'a&sort=tokens#'], context(fetchImpl));
    expect(Object.fromEntries(urls[0]!.searchParams)).toEqual({
      q: 'a&sort=tokens#',
      limit: '50',
      offset: '0',
    });
  });
});

describe('when there is no answer', () => {
  it.each([
    [{ DASHBOARD_TOKEN: undefined }, 'not asked: the API needs a usable token'],
    [{ NODE_USE_ENV_PROXY: '1' }, 'the token must not leave this machine'],
    [{ DASHBOARD_PORT: SECRET }, 'DASHBOARD_PORT is not a port'],
  ])('sends nothing with %j and exits 1', async (env, message) => {
    const result = await runCommandLine(['today'], context(NEVER, env));
    expect(result).toMatchObject({ exitCode: 1, failed: true });
    expect(result.lines).toEqual([expect.stringContaining(message)]);
    expect(text(result)).not.toContain(SECRET);
  });

  it('reports a slow server by the time it was given', async () => {
    const slow = context(() => Promise.reject(new DOMException(TEST_TOKEN, 'TimeoutError')));
    const result = await runCommandLine(['top'], slow);
    expect(result.lines).toEqual(['the API on 127.0.0.1:7341 did not answer within 30 seconds']);
  });

  it('does not print a payload it does not know', async () => {
    const { fetchImpl } = answering({ '/api/sessions': { ...EMPTY_LIST, sessions: [HOSTILE] } });
    const result = await runCommandLine(['sessions'], context(fetchImpl));
    expect(result.exitCode).toBe(1);
    expect(result.lines).toEqual([expect.stringContaining('another version')]);
  });

  it('leaves an unexpected error to the entry point', async () => {
    const env = {
      DASHBOARD_TOKEN: TEST_TOKEN,
      get NODE_OPTIONS(): string {
        throw new RangeError('unexpected');
      },
    };
    await expect(runCommandLine(['sessions'], { ...context(NEVER), env })).rejects.toThrow(
      RangeError,
    );
  });
});

describe('text', () => {
  it('says when there is nothing to show', async () => {
    const { fetchImpl } = answering({
      '/api/sessions': EMPTY_LIST,
      '/api/cost/summary': EMPTY_SUMMARY,
      '/api/cost/top-agents': { entries: [], rankedCount: 0, zeroUsageCount: 0, scope: SCOPE },
    });
    const today = await runCommandLine(['today'], context(fetchImpl));
    expect(today.lines.slice(2)).toEqual([
      'No usage recorded yet.',
      '',
      'Active now: 0 working, 0 waiting.',
    ]);
    const agents = await runCommandLine(['top'], context(fetchImpl));
    expect(agents.lines).toEqual(['No agent has usage in this scope.']);
    const sessions = await runCommandLine(['top', 'sessions'], context(fetchImpl));
    expect(sessions.lines).toEqual(['No session has usage in this scope.']);
  });

  it('says why the figures can be too low, and that a list is cut', async () => {
    const coverage = { sessionsExcluded: 3, sessionsQuarantined: 0, sessionsStale: 0 };
    const { fetchImpl } = answering({
      '/api/sessions': { ...EMPTY_LIST, sessions: [session({})], total: 1_234 },
      '/api/cost/summary': {
        ...EMPTY_SUMMARY,
        partialSessions: 1,
        usageRecordsDropped: 2,
        coverage,
      },
    });
    const result = await runCommandLine(['today'], context(fetchImpl));
    expect(result.lines).toContain(
      'The figures can be too low. Counted over all days, sessions read in part: 1; ' +
        'usage records without an id: 2; sessions whose last read failed: 3.',
    );
    expect(result.lines).toContain('Active now: 1,234 working, 1,234 waiting.');
    expect(result.lines.at(-1)).toContain('Only the 50 latest of a status are listed');
    expect(json(await runCommandLine(['today', '--json'], context(fetchImpl)))).toMatchObject({
      usage: { coverage },
    });
  });

  it('marks a figure that is a lower bound and a cost with no price', async () => {
    const partial = { reason: 'main-transcript-oversize', skippedBytes: null };
    const { fetchImpl } = answering({
      '/api/sessions': {
        ...EMPTY_LIST,
        total: 4,
        sessions: [
          session({ id: 'p', partial, totalCostUsd: 1234.5 }),
          session({ id: 'd', usageRecordsDropped: 1, totalCostUsd: 0.00001 }),
          session({ id: 'n', unpricedTokens: 5 }),
          session({ id: 'k', totalCostUsd: 0.0043 }),
        ],
      },
    });
    const result = await runCommandLine(['sessions'], context(fetchImpl));
    expect(result.lines.slice(1, 5).map((line) => line.split(/\s+/).slice(4, 6))).toEqual([
      ['>=5', '>=$1,234.50'],
      ['>=5', '>=<$0.0001'],
      ['5', 'no'],
      ['5', '$0.0043'],
    ]);
  });

  it('names an agent of no known kind and model with a dash', async () => {
    const { fetchImpl } = answering({
      '/api/cost/top-agents': {
        entries: [
          {
            id: 'x',
            sessionId: 's',
            credentialKind: 'api_key',
            type: null,
            subagentType: null,
            description: null,
            models: [],
            status: null,
            statusSource: null,
            statusAt: null,
            endedAs: null,
            outcomeCause: null,
            parentAgentId: null,
            firstSeenAt: null,
            lastSeenAt: null,
            totalTokens: 1,
            costUsd: 1,
            unpricedTokens: 0,
          },
        ],
        rankedCount: 1,
        zeroUsageCount: 0,
        scope: SCOPE,
      },
    });
    const result = await runCommandLine(['top'], context(fetchImpl));
    expect(result.lines[1]?.split(/\s+/)).toEqual([
      '',
      '1',
      '$1.00',
      'API',
      'bill',
      '-',
      '-',
      'x',
      's',
      '-',
      '-',
    ]);
  });

  it('marks the top sessions the same way', async () => {
    const row = {
      projectSlug: null,
      tokens: 5,
      costUsd: 1,
      unpricedTokens: 0,
      credentialKind: 'not_recorded',
      partial: null,
    };
    const { fetchImpl } = answering({
      '/api/cost/summary': {
        ...EMPTY_SUMMARY,
        sessionCount: 1,
        topSessions: [
          { ...row, sessionId: 's', title: HOSTILE, customTitle: null, usageRecordsDropped: 1 },
        ],
      },
    });
    const result = await runCommandLine(['top', 'sessions'], context(fetchImpl));
    expect(result.lines[1]).toBe(
      '>=$1.00  payment not recorded     >=5  s        -         [2J 31mevil end',
    );
  });
});

describe('terminal safety', () => {
  it('removes what could move the cursor, recolor or reorder', () => {
    expect(plainText(HOSTILE)).toBe(' [2J 31mevil end');
    expect(table([{ title: 'A' }], [['x\ny\r']])).toEqual(['A', 'x y']);
    expect(formatCount(1_234_567)).toBe('1,234,567');
  });

  it('escapes the same characters in JSON and keeps the data', () => {
    const value = { title: `${HOSTILE}\u{e0041}\u007f` };
    const lines = jsonLines(value);
    expect(lines.join('')).toMatch(/^[\x20-\x7e]+$/);
    expect(JSON.parse(lines.join('\n'))).toEqual(value);
  });
});
