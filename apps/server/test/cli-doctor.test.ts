/**
 * The `doctor` command, on temporary directories, an injected home and either
 * the real server on loopback or an injected `fetch`. Nothing here reads the
 * machine's own `~/.claude`, token or database.
 */
import { chmodSync, mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { FastifyInstance } from 'fastify';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { HOOK_EVENTS, buildHookCommand, buildHooksConfig } from '../../../hooks/install.mjs';
import { runChecks, type Check } from '../src/cli/doctor';
import { hookRuntimeWord, hookScriptName, lookUpRuntime } from '../src/cli/hook-settings';
import { runCommandLine, type CliContext } from '../src/cli/run';
import { SqliteEventStore } from '../src/db/event-store';
import { registerHookRoutes } from '../src/hooks/routes';
import { buildServer } from '../src/server';
import { TEST_TOKEN, createMigratedTempDb, networkAddress, type TempDb } from './helpers';

const SECRET = 'hook-secret-value-42';

/** What the first installer generation wrote. */
const LEGACY_COMMAND =
  `curl --silent --fail --max-time 3 --output /dev/null ` +
  `--request POST --header 'Content-Type: application/json' ` +
  `--header "Authorization: Bearer \${DASHBOARD_TOKEN}" --data-binary @- ` +
  `'http://127.0.0.1:7341/api/hooks/event' || true`;

let root: string;
let settingsPath: string;
let dbPath: string;
let binDir: string;

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'agenthropic-doctor-'));
  mkdirSync(join(root, '.claude'));
  settingsPath = join(root, '.claude', 'settings.json');
  binDir = join(root, 'bin');
  mkdirSync(binDir);
  for (const program of ['curl', 'node']) {
    writeFileSync(join(binDir, program), '', { mode: 0o755 });
  }
  writeFileSync(join(binDir, 'not-executable'), '', { mode: 0o644 });
  const data = join(root, 'data');
  mkdirSync(join(data, 'backups'), { recursive: true });
  chmodSync(data, 0o700);
  chmodSync(join(data, 'backups'), 0o700);
  dbPath = join(data, 'agenthropic.db');
  writeFileSync(dbPath, '', { mode: 0o600 });
});

afterEach(() => {
  rmSync(root, { recursive: true, force: true });
});

const COUNTS = { stored: 3, duplicate: 1, unauthorized: 0, rejected: 0, failed: 0 };

function answering(body: unknown, status = 200): typeof fetch {
  return () => Promise.resolve(new Response(JSON.stringify(body), { status }));
}

function failing(error: unknown): typeof fetch {
  return () => Promise.reject(error as Error);
}

function context(
  env: Record<string, string | undefined> = {},
  fetchImpl: typeof fetch = answering({ hookDeliveries: COUNTS }),
): CliContext {
  return {
    env: { DASHBOARD_TOKEN: TEST_TOKEN, DASHBOARD_DB_PATH: dbPath, PATH: binDir, ...env },
    homedir: () => root,
    cwd: root,
    fetchImpl,
  };
}

function writeSettings(settings: unknown): void {
  writeFileSync(settingsPath, JSON.stringify(settings));
}

function hookGroups(command: string): unknown[] {
  return [{ hooks: [{ type: 'command', command }] }];
}

function installed(port = 7341, tokenEnv = 'DASHBOARD_TOKEN'): Record<string, unknown> {
  return { ...buildHooksConfig({ port, tokenEnv }) };
}

async function checkNamed(name: string, given: CliContext): Promise<Check> {
  const found = (await runChecks(given)).find((candidate) => candidate.name === name);
  if (found === undefined) {
    throw new Error(`no check named ${name}`);
  }
  return found;
}

describe('command line', () => {
  it('passes with exit code 0 when everything is in place', async () => {
    writeSettings({ cleanupPeriodDays: 99999, hooks: installed() });
    const { exitCode, lines } = await runCommandLine(['doctor'], context());
    expect(lines.at(-1)).toBe('6 ok, 0 with a warning, 0 failed. Nothing was changed.');
    expect(exitCode).toBe(0);
  });

  it('exits 0 on warnings and 1 on a failed check', async () => {
    writeSettings({ hooks: installed() });
    expect((await runCommandLine(['--', 'doctor'], context())).exitCode).toBe(0);
    writeSettings({});
    const failed = await runCommandLine(['doctor'], context());
    expect(failed.exitCode).toBe(1);
    expect(failed.lines).toContain('[FAIL] hooks installed');
  });

  it.each([
    [['help'], 0],
    [['--help'], 0],
    [['-h'], 0],
    [['doctor', '--help'], 0],
    [['doctor', '-h'], 0],
    [[], 2],
    [[SECRET], 2],
    [['doctor', SECRET], 2],
    [['doctor', '--help', SECRET], 2],
  ])(
    'answers %j with a usage text and exit code %i, not quoting the argument',
    async (argv, code) => {
      const { exitCode, lines } = await runCommandLine(argv, context());
      expect(exitCode).toBe(code);
      expect(lines.join('\n')).toContain('usage: pnpm run cli');
      expect(lines.join('\n')).not.toContain(SECRET);
    },
  );
});

describe('secrets', () => {
  it('prints neither the token nor any part of a hook command line', async () => {
    writeSettings({
      hooks: {
        ...installed(),
        [`Odd ${SECRET}`]: hookGroups(
          `KEY=${SECRET} missing-program --key ${SECRET} /opt/x/notify.py`,
        ),
        Notification: hookGroups(`"${SECRET} $(x)" --token=${SECRET}`),
      },
    });
    const quoting = new TypeError(`invalid header Bearer ${TEST_TOKEN}`);
    for (const fetchImpl of [failing(quoting), answering({ note: TEST_TOKEN }, 401)]) {
      const { lines } = await runCommandLine(['doctor'], context({}, fetchImpl));
      const text = lines.join('\n');
      expect(text).toContain('notify.py (unknown event): the program it starts was not found');
      expect(text).toContain('unnamed hook (Notification)');
      expect(text).not.toContain(SECRET);
      expect(text).not.toContain(TEST_TOKEN.slice(0, 8));
    }
  });

  it('does not quote an unusable token', async () => {
    const found = await checkNamed('token', context({ DASHBOARD_TOKEN: 'short-pw' }));
    expect(found.status).toBe('fail');
    expect(found.details.join()).not.toContain('short-pw');
  });
});

describe('hooks installed', () => {
  const name = 'hooks installed';

  it('fails without a settings file, and says why an unreadable one was not read', async () => {
    expect(await checkNamed(name, context())).toMatchObject({
      status: 'fail',
      details: [expect.stringContaining('does not exist')],
    });
    expect((await checkNamed('hook runtimes', context())).status).toBe('warn');
    writeFileSync(settingsPath, `{ ${SECRET}`);
    expect((await checkNamed(name, context())).details).toEqual([
      `could not read ${settingsPath} (not valid JSON)`,
    ]);
    rmSync(settingsPath);
    mkdirSync(settingsPath);
    expect((await checkNamed(name, context())).details).toEqual([
      `could not read ${settingsPath} (EISDIR)`,
    ]);
  });

  it('fails when hooks are disabled, missing for an event, or post to another port', async () => {
    writeSettings({ disableAllHooks: true, hooks: installed() });
    expect((await checkNamed(name, context())).details).toEqual([
      expect.stringContaining('"disableAllHooks" is true'),
    ]);
    writeSettings({ hooks: { ...installed(), Stop: [] } });
    expect((await checkNamed(name, context())).details).toEqual([
      expect.stringContaining('Stop: no agenthropic hook'),
    ]);
    writeSettings({ hooks: installed(7400) });
    const otherPort = await checkNamed(name, context());
    expect(otherPort.status).toBe('fail');
    expect(otherPort.details).toHaveLength(HOOK_EVENTS.length);
    expect(otherPort.details[0]).toContain('posts to port 7400, but this check uses port 7341');
  });

  it('warns about an old, a foreign and a differently wired ingest hook', async () => {
    const current = buildHookCommand({ port: 7341 });
    writeSettings({
      hooks: {
        ...installed(),
        Stop: hookGroups(`${current} # edited`),
        PreCompact: hookGroups(buildHookCommand({ port: 7341, tokenEnv: 'OTHER_TOKEN' })),
        SubagentStop: hookGroups(LEGACY_COMMAND),
      },
    });
    const found = await checkNamed(name, context());
    expect(found.status).toBe('warn');
    expect(found.details).toEqual([
      expect.stringContaining('Stop: a hook posts to the ingest endpoint'),
      expect.stringContaining('SubagentStop: written by an older installer'),
      expect.stringContaining('PreCompact: reads the token from OTHER_TOKEN'),
    ]);
  });

  it('ignores settings of an unexpected shape', async () => {
    writeSettings({
      hooks: {
        Stop: 'x',
        PreCompact: [null, { hooks: [{ type: 'prompt' }, { type: 'command' }] }],
      },
    });
    expect((await checkNamed(name, context())).status).toBe('fail');
    expect((await checkNamed('hook runtimes', context())).details).toEqual([
      'no command hook is configured',
    ]);
  });
});

describe('hooks delivered', () => {
  const name = 'hooks delivered';

  describe('against the real server', () => {
    let temp: TempDb;
    let app: FastifyInstance;

    beforeEach(async () => {
      temp = createMigratedTempDb();
      app = buildServer({ token: TEST_TOKEN, schemaVersion: 1 });
      await registerHookRoutes(app, { eventStore: new SqliteEventStore(temp.db) });
      await app.listen({ host: '127.0.0.1', port: 0 });
    });

    afterEach(async () => {
      await app.close();
      temp.cleanup();
    });

    it('is refused with another token and understood with the right one', async () => {
      const port = String(networkAddress(app).port);
      const other = { DASHBOARD_PORT: port, DASHBOARD_TOKEN: `${TEST_TOKEN}-other` };
      expect((await checkNamed(name, context(other, fetch))).details).toEqual([
        expect.stringContaining('refused DASHBOARD_TOKEN'),
      ]);
      const right = await checkNamed(name, context({ DASHBOARD_PORT: port }, fetch));
      expect(right.details.join()).not.toContain('refused');
    });

    it('reports a stopped server', async () => {
      const port = String(networkAddress(app).port);
      await app.close();
      expect(await checkNamed(name, context({ DASHBOARD_PORT: port }, fetch))).toMatchObject({
        status: 'fail',
        details: [expect.stringContaining('refused the connection')],
      });
    });
  });

  it('sends the token to the loopback API only, and follows no redirect', async () => {
    const calls: [unknown, RequestInit | undefined][] = [];
    const recording: typeof fetch = (input, init) => {
      calls.push([input, init]);
      return answering({ hookDeliveries: COUNTS })(input, init);
    };
    await runChecks(context({ DASHBOARD_PORT: '7999' }, recording));
    expect(calls).toHaveLength(1);
    expect(calls[0]?.[0]).toBe('http://127.0.0.1:7999/api/health');
    expect(calls[0]?.[1]).toMatchObject({
      redirect: 'error',
      headers: { authorization: `Bearer ${TEST_TOKEN}` },
    });
  });

  it.each([
    [{ DASHBOARD_TOKEN: undefined }, 'warn', 'needs a usable token'],
    [{ NODE_USE_ENV_PROXY: '1' }, 'warn', 'use a proxy'],
    [{ NODE_OPTIONS: '--use-env-proxy' }, 'warn', 'use a proxy'],
    [{ DASHBOARD_PORT: '0' }, 'fail', 'DASHBOARD_PORT'],
    [{ DASHBOARD_PORT: 'x' }, 'fail', 'DASHBOARD_PORT'],
  ])('sends nothing with %j', async (env, status, detail) => {
    const unexpected = failing(new Error('must not be called'));
    expect(await checkNamed(name, context(env, unexpected))).toEqual({
      name,
      status,
      details: [expect.stringContaining(detail)],
    });
  });

  it.each([
    ['ok', { ...COUNTS }],
    ['warn', { ...COUNTS, failed: 1 }],
    ['fail', { ...COUNTS, stored: 0, duplicate: 0, unauthorized: 2 }],
    ['warn', { ...COUNTS, stored: 0, duplicate: 0 }],
  ])('judges %s from the counts %j', async (status, hookDeliveries) => {
    const found = await checkNamed(name, context({}, answering({ hookDeliveries })));
    expect(found.status).toBe(status);
    expect(found.details[0]).toContain(`${hookDeliveries.stored} stored`);
  });

  it.each([
    [answering({}, 503), 'answered with status 503'],
    [answering({ status: 'ok' }), 'without hook delivery counts'],
    [answering(null), 'without hook delivery counts'],
    [() => Promise.resolve(new Response('<html>')), 'without hook delivery counts'],
    [failing(new DOMException('slow', 'TimeoutError')), 'did not answer within 5 seconds'],
    [failing(new Error('odd')), 'could not be asked'],
    [
      () =>
        Promise.resolve({
          status: 200,
          json: () => Promise.reject(new DOMException('slow', 'TimeoutError')),
        } as Response),
      'did not answer within 5 seconds',
    ],
  ] satisfies [typeof fetch, string][])(
    'fails on an unusable answer (%#)',
    async (impl, detail) => {
      expect(await checkNamed(name, context({}, impl))).toMatchObject({
        status: 'fail',
        details: [expect.stringContaining(detail)],
      });
    },
  );
});

describe('hook runtimes', () => {
  it('fails on a missing program, warns on one it cannot judge', async () => {
    writeSettings({ hooks: { Stop: hookGroups('$(pick) a.sh') } });
    expect(await checkNamed('hook runtimes', context())).toMatchObject({
      status: 'warn',
      details: [expect.stringContaining('a.sh (Stop): not judged')],
    });
    writeSettings({ hooks: { Stop: hookGroups('python9 /x/log.py') } });
    expect(await checkNamed('hook runtimes', context())).toMatchObject({ status: 'fail' });
    expect((await checkNamed('hook runtimes', context({ PATH: undefined }))).status).toBe('fail');
  });

  it.each([
    ['node /x/a.js', 'found'],
    ['A=1 env B="2 3" node a.js', 'found'],
    ['exec "node" a.js', 'found'],
    ['cd /x && ./a.sh', 'found'],
    ['~/bin/node a.js', 'found'],
    ['"$HOME/bin/node" a.js', 'found'],
    ['${HOME}/bin/node a.js', 'found'],
    ['~/bin/none', 'missing'],
    ['~/bin', 'missing'],
    ['not-executable', 'missing'],
    ['/usr/bin/env none', 'missing'],
    ['./a.sh', 'not-judged'],
    ['$CLAUDE_PROJECT_DIR/a.sh', 'not-judged'],
    ['env -i node', 'not-judged'],
    ['my\\ program', 'not-judged'],
    ['A=1', 'not-judged'],
    ['', 'not-judged'],
  ])('looks up %j: %s', (command, expected) => {
    expect(lookUpRuntime(command, `:relative:${binDir}`, root)).toBe(expected);
  });

  it('names a hook by its script, else by its program', () => {
    expect(hookScriptName('node --require=/x/pre.js "/a b/run.mjs" x')).toBe('run.mjs');
    expect(hookScriptName('/usr/local/bin/notify https://example.test/a.js')).toBe('notify');
    expect(hookScriptName('$(x)')).toBe('unnamed hook');
    expect(hookScriptName('')).toBe('unnamed hook');
    expect(hookRuntimeWord(buildHookCommand({ port: 7341 }))).toBe('curl');
  });
});

describe('file modes', () => {
  const name = 'file modes';

  it('has nothing to check in memory or where there is no database', async () => {
    expect((await checkNamed(name, context({ DASHBOARD_DB_PATH: ':memory:' }))).status).toBe('ok');
    // Unset or empty: the server's default path, under the working directory.
    const byDefault = context({ DASHBOARD_DB_PATH: '' });
    expect((await checkNamed(name, byDefault)).status).toBe('ok');
    rmSync(dbPath);
    expect(await checkNamed(name, byDefault)).toMatchObject({
      status: 'warn',
      details: [expect.stringContaining(`there is no database at ${dbPath}`)],
    });
  });

  it('lists exposed files and does not change them', async () => {
    const backups = join(root, 'data', 'backups');
    writeFileSync(`${dbPath}-wal`, '');
    chmodSync(`${dbPath}-wal`, 0o644);
    symlinkSync('/nowhere', join(backups, 'link'));
    for (let index = 0; index < 5; index += 1) {
      writeFileSync(join(backups, `${index}.db`), '');
      chmodSync(join(backups, `${index}.db`), 0o640);
    }
    const first = await checkNamed(name, context());
    expect(first.status).toBe('fail');
    expect(first.details[0]).toBe(`${dbPath}-wal has mode 644: other accounts have access`);
    expect(first.details).toContain('and 1 more');
    expect(await checkNamed(name, context())).toEqual(first);
    rmSync(join(backups, '0.db'));
    expect((await checkNamed(name, context())).details.join()).not.toContain(' more');
  });

  it('works without a backups directory and warns about an open data directory', async () => {
    rmSync(join(root, 'data', 'backups'), { recursive: true });
    expect((await checkNamed(name, context())).status).toBe('ok');
    chmodSync(join(root, 'data'), 0o755);
    expect((await checkNamed(name, context())).status).toBe('warn');
  });

  it('fails when the backups cannot be listed', async () => {
    const backups = join(root, 'data', 'backups');
    rmSync(backups, { recursive: true });
    writeFileSync(backups, '', { mode: 0o600 });
    expect((await checkNamed(name, context())).details).toEqual([
      expect.stringContaining('(ENOTDIR)'),
    ]);
  });
});
