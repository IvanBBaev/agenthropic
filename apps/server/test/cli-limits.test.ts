/**
 * `limits` (CLI-4): the figures and the exit code against the real server on
 * loopback, and an injected `fetch` for the answers that are awkward to seed.
 */
import type { FastifyInstance } from 'fastify';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { runCommandLine, type CliContext, type CliResult } from '../src/cli/run';
import { buildServer } from '../src/server';
import { TEST_TOKEN, createMigratedTempDb, networkAddress, type TempDb } from './helpers';

const NOW = '2026-07-11T12:00:00.000Z';
const AHEAD = '2026-07-11T14:00:00.000Z';
const PAST = '2026-07-11T11:00:00.000Z';

function context(fetchImpl: typeof fetch, port = '7341'): CliContext {
  return {
    env: { DASHBOARD_TOKEN: TEST_TOKEN, DASHBOARD_PORT: port },
    homedir: () => '/nonexistent',
    cwd: '/nonexistent',
    fetchImpl,
  };
}

const NEVER: typeof fetch = () => {
  throw new Error('no request expected');
};

function closed(window: string): Record<string, unknown> {
  return { window, state: 'unknown', startsAt: null, resetsAt: null, anchor: null, usage: null };
}

const WINDOWS = {
  at: NOW,
  windows: [closed('five_hour'), closed('seven_day')],
  snapshot: null,
  untimedUsage: false,
};
const HITS = {
  hitCount: 0,
  refusalCount: 0,
  withoutReset: { refusals: 0, lastAt: null },
  hits: [],
};

function hit(window: string | null, resetsAt: string): Record<string, unknown> {
  return {
    window,
    resetsAt,
    firstAt: PAST,
    lastAt: PAST,
    refusals: 1,
    sessions: 1,
    agents: 1,
    first: { sessionId: 's', agentId: 's', type: null, subagentType: null, description: null },
    overage: { status: null, disabledReason: null, using: null },
  };
}

function limitRow(percent: number, resetsAt: string | null): Record<string, unknown> {
  return { kind: 'weekly', group: null, scopeModel: 'Model A', percent, resetsAt };
}

/** Runs `limits` over the two empty answers with the given fields replaced. */
function limits(
  fields: { windows?: Record<string, unknown>; hits?: Record<string, unknown> },
  ...args: string[]
): Promise<CliResult> {
  const bodies: Record<string, unknown> = {
    '/api/limits/windows': { ...WINDOWS, ...fields.windows },
    '/api/limits/hits': { ...HITS, ...fields.hits },
  };
  return runCommandLine(
    ['limits', ...args],
    context((input) =>
      Promise.resolve(new Response(JSON.stringify(bodies[new URL(String(input)).pathname]))),
    ),
  );
}

describe('limits against the real server', () => {
  let temp: TempDb;
  let app: FastifyInstance;
  let live: CliContext;

  beforeEach(async () => {
    vi.useFakeTimers({ toFake: ['Date'], now: Date.parse(NOW) });
    temp = createMigratedTempDb();
    temp.db.exec(`
      INSERT INTO sessions (id) VALUES ('S');
      INSERT INTO agents (id, session_id, type) VALUES ('S', 'S', 'main');
      INSERT INTO token_usage (session_id, agent_id, message_id, model, bucket, tokens, is_compaction_baseline, occurred_at) VALUES
        ('S', 'S', 'm1', 'claude-fable-5', 'input', 1200, 0, '2026-07-11T10:00:00.000Z'),
        ('S', 'S', 'm1', 'claude-fable-5', 'output', 34, 0, '2026-07-11T10:00:00.000Z');
      INSERT INTO limit_refusals (uuid, session_id, agent_id, occurred_at, limit_window, resets_at) VALUES
        ('u1', 'S', 'S', '2026-07-11T11:30:00.000Z', 'five_hour', '${AHEAD}');
    `);
    app = buildServer({ token: TEST_TOKEN, schemaVersion: 1, db: temp.db });
    await app.listen({ host: '127.0.0.1', port: 0 });
    live = context(fetch, String(networkAddress(app).port));
  });

  afterEach(async () => {
    vi.useRealTimers();
    await app.close();
    temp.cleanup();
  });

  it('prints the windows and exits 3 until the reset time', async () => {
    const result = await runCommandLine(['limits'], live);
    expect(result.exitCode).toBe(3);
    expect(result.failed).toBeUndefined();
    expect(result.lines.slice(0, 2)).toEqual([
      `Limits at ${NOW}`,
      `In force: five_hour, until ${AHEAD}; a request was refused.`,
    ]);
    const row = result.lines.find((line) => line.startsWith('five_hour'));
    expect(row?.split(/\s+/)).toEqual([
      'five_hour',
      'observed',
      '2026-07-11T09:00:00.000Z',
      AHEAD,
      '1',
      '1,200',
      '0',
      '34',
      '0',
    ]);
    expect(result.lines).toContain('Limits reached: 1, the latest 1 listed.');

    vi.setSystemTime(Date.parse(AHEAD));
    const later = await runCommandLine(['limits'], live);
    expect(later.exitCode).toBe(0);
    expect(later.lines[1]).toContain('No recorded limit is in force.');
  });

  it('gives --json the same exit code and both payloads', async () => {
    const result = await runCommandLine(['limits', '--json'], live);
    expect(result.exitCode).toBe(3);
    expect(JSON.parse(result.lines.join('\n'))).toMatchObject({
      inForce: [{ source: 'refusal', window: 'five_hour', scopeModel: null, resetsAt: AHEAD }],
      windows: { at: NOW, windows: [{ state: 'observed' }, { window: 'seven_day' }] },
      hits: { hitCount: 1, refusalCount: 1 },
    });
  });
});

describe('limits: the exit code', () => {
  it('finds a limit in force behind the listed hits', async () => {
    const past = Array.from({ length: 6 }, () => hit('five_hour', PAST));
    const result = await limits({ hits: { hitCount: 7, hits: [...past, hit(null, AHEAD)] } });
    expect(result.exitCode).toBe(3);
    expect(result.lines[1]).toBe(
      `In force: unnamed window, until ${AHEAD}; a request was refused.`,
    );
    expect(result.lines).toContain('Limits reached: 7, the latest 5 listed.');
    expect(result.lines.filter((line) => line.startsWith('five_hour  2026'))).toHaveLength(5);
  });

  it.each([
    [100, AHEAD, 3],
    [99.5, AHEAD, 0],
    [100, NOW, 0],
    [100, null, 0],
  ])('/usage at %d%% with reset %s exits %d', async (percent, resetsAt, exitCode) => {
    const snapshot = { at: PAST, limits: [limitRow(percent, resetsAt)] };
    const result = await limits({ windows: { snapshot } });
    expect(result.exitCode).toBe(exitCode);
    expect(result.lines[1]).toBe(
      exitCode === 3
        ? `In force: weekly (Model A), until ${AHEAD}; /usage said 100% or more.`
        : 'No recorded limit is in force. What is left of a limit is not recorded.',
    );
    expect(result.lines).toContain(
      `Last /usage answer, ${PAST}; the percentages are of that time:`,
    );
    expect(result.lines.some((line) => line.includes(`${percent}%`))).toBe(true);
  });

  it('says 1 for no answer and 2 for a wrong command line, never 3', async () => {
    const failed = await runCommandLine(
      ['limits'],
      context(() => Promise.reject(new TypeError('fetch failed'))),
    );
    expect(failed).toMatchObject({ exitCode: 1, failed: true });
    const wrong = await runCommandLine(['limits', 'pasted-secret'], context(NEVER));
    expect(wrong).toMatchObject({ exitCode: 2, failed: true });
    expect(wrong.lines.join('\n')).not.toContain('pasted-secret');
    const help = await runCommandLine(['limits', '--help'], context(NEVER));
    expect(help.exitCode).toBe(0);
    expect(help.lines[0]).toBe('usage: pnpm run cli limits [options]');
  });
});

describe('limits: the text', () => {
  it('says when nothing is recorded', async () => {
    const result = await limits({});
    expect(result.exitCode).toBe(0);
    expect(result.lines).toContain('No /usage answer is recorded.');
    expect(result.lines.at(-1)).toBe('No limit with a reset time was reached.');
    const row = result.lines.find((line) => line.startsWith('seven_day'));
    expect(row?.split(/\s+/)).toEqual(['seven_day', 'unknown', ...Array<string>(7).fill('-')]);
  });

  it.each([PAST, null])('names what it cannot know (last refusal %s)', async (lastAt) => {
    const estimated = {
      window: 'five_hour',
      state: 'estimated',
      startsAt: PAST,
      resetsAt: AHEAD,
      anchor: null,
      usage: { tokens: { input: 1, cacheWrite: 2, output: 3, cacheRead: 4 }, requests: 5 },
    };
    const result = await limits({
      windows: { windows: [estimated, closed('seven_day')], untimedUsage: true },
      hits: {
        refusalCount: 2,
        withoutReset: { refusals: 2, lastAt },
        coverage: { sessionsExcluded: 3, sessionsQuarantined: 0, sessionsStale: 0 },
      },
    });
    expect(result.exitCode).toBe(0);
    expect(result.lines).toContain(
      'estimated: worked out from the last known reset time and the usage since',
    );
    expect(result.lines).toContain('Some usage has no recorded time and is in no window.');
    expect(result.lines.at(-2)).toBe(
      `Refused with no recorded reset time: 2, the last at ${lastAt ?? 'an unknown time'}. ` +
        'Whether such a limit is still in force is not known.',
    );
    expect(result.lines.at(-1)).toBe(
      'Usage and limits can be missing: sessions whose last read failed: 3.',
    );
  });

  it('prints a stored name without its control characters', async () => {
    const result = await limits({ hits: { hitCount: 1, hits: [hit('\u001b[2Jweek', AHEAD)] } });
    expect(result.lines.join('\n')).not.toContain('\u001b');
    expect(result.lines[1]).toContain('[2Jweek');
  });
});
