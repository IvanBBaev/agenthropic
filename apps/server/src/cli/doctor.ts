/**
 * `doctor`: is this installation wired up? It reads and reports; it changes,
 * starts and repairs nothing.
 *
 * Three rules shape the code:
 *
 *   - The token is read from the environment, sent only to the loopback API and
 *     never printed (`loopback-api.ts`).
 *   - A hook is named by the base name of its script, never by its command.
 *   - What cannot be judged is a warning that says so, not a pass. Only a
 *     failed check changes the exit code.
 */
import { readdirSync, statSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { Value } from '@sinclair/typebox/value';
import { HealthSchema, type HealthDto } from '@agenthropic/shared';
import { requireDashboardToken } from '@agenthropic/shared/node';
import {
  DEFAULT_TOKEN_ENV,
  HOOK_EVENTS,
  buildHookCommand,
  classifyHookCommand,
} from '../../../../hooks/install.mjs';
import { DEFAULT_DB_PATH } from '../config';
import {
  claudeSettingsPath,
  readTranscriptRetention,
  transcriptRetentionLine,
} from '../corpus/transcript-retention';
import { defaultJournalPath } from '../retention/journal';
import { lookUpRuntime, readHookSettings, type HookSettings } from './hook-settings';
import { askApi, readPort } from './loopback-api';
import type { CliCommand, CliContext } from './run';

export type CheckStatus = 'ok' | 'warn' | 'fail';

export interface Check {
  readonly name: string;
  readonly status: CheckStatus;
  readonly details: readonly string[];
}

const HEALTH_TIMEOUT_MS = 5000;
const INSTALL_HINT =
  'install it with "node hooks/install.mjs --out <settings.json>" ' +
  '(docs/site/usage/hooks-installer.md)';

function check(name: string, status: CheckStatus, ...details: string[]): Check {
  return { name, status, details };
}

// --- token -------------------------------------------------------------------

function checkToken(env: CliContext['env']): Check {
  try {
    requireDashboardToken(env);
    return check('token', 'ok', 'DASHBOARD_TOKEN is set and has a usable shape');
  } catch (error) {
    // The server's own boot message; it states lengths, never the value.
    return check('token', 'fail', (error as Error).message);
  }
}

// --- hooks installed ---------------------------------------------------------

/** Port and token variable of a command {@link classifyHookCommand} called ours. */
function hookTarget(command: string): { port: number; tokenEnv: string | undefined } {
  return {
    port: Number(/:(\d+)\/api\/hooks\/event/.exec(command)?.[1]),
    tokenEnv: /--variable '%(\w+)'/.exec(command)?.[1],
  };
}

function checkHooksInstalled(
  settings: HookSettings,
  settingsPath: string,
  port: number | undefined,
): Check {
  const name = 'hooks installed';
  if (settings.state === 'missing') {
    return check(name, 'fail', `${settingsPath} does not exist; ${INSTALL_HINT}`);
  }
  if (settings.state === 'unreadable') {
    return check(name, 'fail', `could not read ${settingsPath} (${settings.detail})`);
  }
  const failures: string[] = [];
  const warnings: string[] = [];
  if (settings.disabled) {
    failures.push(`"disableAllHooks" is true in ${settingsPath}: Claude Code runs no hook`);
  }
  for (const event of HOOK_EVENTS) {
    const kinds = settings.hooks
      .filter((hook) => hook.event === event)
      .map(({ command }) => ({ command, kind: classifyHookCommand(command) }));
    const ours = kinds.filter(({ kind }) => kind === 'ours');
    if (kinds.some(({ kind }) => kind === 'ambiguous')) {
      warnings.push(
        `${event}: a hook posts to the ingest endpoint but was not written by this installer; not judged`,
      );
    } else if (ours.length === 0) {
      failures.push(`${event}: no agenthropic hook in the user settings; ${INSTALL_HINT}`);
    }
    for (const { command } of ours) {
      const target = hookTarget(command);
      if (port !== undefined && target.port !== port) {
        failures.push(
          `${event}: the hook posts to port ${target.port}, but this check uses port ${port}; ` +
            'set DASHBOARD_PORT to the port the server uses, or install the hooks again with --port',
        );
      }
      if (buildHookCommand({ port: target.port, tokenEnv: target.tokenEnv }) !== command) {
        warnings.push(`${event}: written by an older installer; run it again to update the hook`);
      } else if (target.tokenEnv !== DEFAULT_TOKEN_ENV) {
        warnings.push(
          `${event}: reads the token from ${target.tokenEnv}, not ${DEFAULT_TOKEN_ENV}; that variable is not checked`,
        );
      }
    }
  }
  if (failures.length > 0) {
    return check(name, 'fail', ...failures, ...warnings);
  }
  if (warnings.length > 0) {
    return check(name, 'warn', ...warnings);
  }
  return check(name, 'ok', `${HOOK_EVENTS.join(', ')} in ${settingsPath}`);
}

// --- hooks delivered ---------------------------------------------------------

function judgeDeliveries(counts: NonNullable<HealthDto['hookDeliveries']>): Check {
  const name = 'hooks delivered';
  const { stored, duplicate, unauthorized, rejected, failed } = counts;
  const summary =
    `since the server started: ${stored} stored, ${duplicate} duplicate, ` +
    `${unauthorized} unauthorized, ${rejected} rejected, ${failed} failed`;
  const refused = unauthorized + rejected + failed;
  if (stored + duplicate === 0) {
    return refused > 0
      ? check(name, 'fail', summary, 'every delivery was refused')
      : check(
          name,
          'warn',
          summary,
          'no hook has arrived yet, which is normal right after a server start; ' +
            'send a prompt in Claude Code and run this again',
        );
  }
  return refused > 0
    ? check(name, 'warn', summary, 'some deliveries were refused')
    : check(name, 'ok', summary);
}

async function checkHooksDelivered(context: CliContext): Promise<Check> {
  const name = 'hooks delivered';
  const answer = await askApi(context, '/api/health', HEALTH_TIMEOUT_MS);
  if (answer.state === 'not-asked') {
    return check(name, 'warn', `not checked: ${answer.reason}`);
  }
  if (answer.state === 'failed') {
    return check(name, 'fail', answer.reason);
  }
  const counts = (answer.body as { hookDeliveries?: unknown } | null)?.hookDeliveries;
  if (!Value.Check(HealthSchema.properties.hookDeliveries, counts)) {
    return check(name, 'fail', `${answer.api} answered without hook delivery counts`);
  }
  return judgeDeliveries(counts);
}

// --- hook runtimes -----------------------------------------------------------

function checkHookRuntimes(settings: HookSettings, context: CliContext): Check {
  const name = 'hook runtimes';
  if (settings.state !== 'read') {
    return check(name, 'warn', 'not checked: the settings file could not be read');
  }
  if (settings.hooks.length === 0) {
    return check(name, 'ok', 'no command hook is configured');
  }
  const pathVariable = context.env['PATH'] ?? '';
  const missing = new Set<string>();
  const notJudged = new Set<string>();
  for (const { event, command, label } of settings.hooks) {
    const lookup = lookUpRuntime(command, pathVariable, context.homedir());
    if (lookup === 'missing') {
      missing.add(`${label} (${event}): the program it starts was not found`);
    } else if (lookup === 'not-judged') {
      notJudged.add(
        `${label} (${event}): not judged, its command does not start with a plain name`,
      );
    }
  }
  if (missing.size > 0) {
    return check(name, 'fail', ...missing, ...notJudged);
  }
  if (notJudged.size > 0) {
    return check(name, 'warn', ...notJudged);
  }
  return check(name, 'ok', `found for all ${settings.hooks.length} configured hook commands`);
}

// --- file modes --------------------------------------------------------------

const GROUP_OTHER_BITS = 0o077;
const MAX_LISTED_PATHS = 5;

/** The permission bits of `path`; undefined when nothing is there. */
function modeOf(path: string): number | undefined {
  const stats = statSync(path, { throwIfNoEntry: false });
  return stats === undefined ? undefined : stats.mode & 0o777;
}

function exposure(path: string): string | undefined {
  const mode = modeOf(path);
  return mode === undefined || (mode & GROUP_OTHER_BITS) === 0
    ? undefined
    : `${path} has mode ${mode.toString(8).padStart(3, '0')}: other accounts have access`;
}

function backupFiles(backupsDir: string): string[] {
  return modeOf(backupsDir) === undefined
    ? []
    : readdirSync(backupsDir, { withFileTypes: true })
        .filter((entry) => entry.isFile())
        .map((entry) => join(backupsDir, entry.name));
}

function checkFileModes(context: CliContext): Check {
  const name = 'file modes';
  const configured = context.env['DASHBOARD_DB_PATH'];
  if (configured === ':memory:') {
    return check(name, 'ok', 'the database is in memory; there is no file to check');
  }
  const dbPath = resolve(context.cwd, configured || DEFAULT_DB_PATH);
  try {
    if (modeOf(dbPath) === undefined) {
      return check(
        name,
        'warn',
        `not checked: there is no database at ${dbPath}; ` +
          'set DASHBOARD_DB_PATH to the value the server runs with',
      );
    }
    const backupsDir = join(dirname(dbPath), 'backups');
    const exposed = [
      dbPath,
      `${dbPath}-wal`,
      `${dbPath}-shm`,
      defaultJournalPath(dbPath),
      backupsDir,
      ...backupFiles(backupsDir),
    ].flatMap((path) => exposure(path) ?? []);
    if (exposed.length > 0) {
      const rest = exposed.length - MAX_LISTED_PATHS;
      return check(
        name,
        'fail',
        ...exposed.slice(0, MAX_LISTED_PATHS),
        ...(rest > 0 ? [`and ${rest} more`] : []),
        'the server makes its files private when it starts',
      );
    }
    const directory = exposure(dirname(dbPath));
    return directory === undefined
      ? check(name, 'ok', `${dbPath}, its journal and its backups are private to their owner`)
      : check(name, 'warn', `${directory}; the files in it are private`);
  } catch (error) {
    const code = String((error as NodeJS.ErrnoException).code);
    return check(name, 'fail', `could not read the modes beside ${dbPath} (${code})`);
  }
}

// --- transcript retention ----------------------------------------------------

function checkTranscriptRetention(settingsPath: string): Check {
  const { warn, line } = transcriptRetentionLine(readTranscriptRetention(settingsPath));
  return check('transcript retention', warn ? 'warn' : 'ok', line);
}

// --- the command -------------------------------------------------------------

export async function runChecks(context: CliContext): Promise<readonly Check[]> {
  const settingsPath = claudeSettingsPath(context.env, context.homedir);
  const settings = readHookSettings(settingsPath);
  return [
    checkToken(context.env),
    checkHooksInstalled(settings, settingsPath, readPort(context.env)),
    await checkHooksDelivered(context),
    checkHookRuntimes(settings, context),
    checkFileModes(context),
    checkTranscriptRetention(settingsPath),
  ];
}

const STATUS_TAGS: Record<CheckStatus, string> = { ok: '[ok]  ', warn: '[warn]', fail: '[FAIL]' };

export function formatChecks(checks: readonly Check[]): string[] {
  const count = (status: CheckStatus): number =>
    checks.filter((candidate) => candidate.status === status).length;
  return [
    ...checks.flatMap(({ name, status, details }) => [
      `${STATUS_TAGS[status]} ${name}`,
      ...details.map((detail) => `         ${detail}`),
    ]),
    '',
    `${count('ok')} ok, ${count('warn')} with a warning, ${count('fail')} failed. Nothing was changed.`,
  ];
}

export const DOCTOR_COMMAND: CliCommand = {
  name: 'doctor',
  summary: 'check the token, the hooks, the file modes and the transcript retention',
  async run(args, context) {
    if (args.length > 0) {
      const help = args.length === 1 && (args[0] === '--help' || args[0] === '-h');
      return {
        exitCode: help ? 0 : 2,
        lines: [
          'usage: pnpm run cli doctor',
          'It takes no arguments, changes nothing, and exits 1 when a check fails.',
        ],
      };
    }
    const checks = await runChecks(context);
    return {
      exitCode: checks.some(({ status }) => status === 'fail') ? 1 : 0,
      lines: formatChecks(checks),
    };
  },
};
