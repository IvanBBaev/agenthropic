/**
 * The `agenthropic` command line: one entry, one subcommand per file.
 *
 * A subcommand registers here with its name, a summary line and a function from
 * its own arguments to the lines it prints and the exit code. Nothing in this
 * file prints or exits; `bin/cli.ts` does both.
 *
 * Arguments are never quoted back. A token pasted in the wrong place must not
 * reach the terminal log through a usage error.
 */
import { DOCTOR_COMMAND } from './doctor';
import { LIMITS_COMMAND } from './limits';
import { USAGE_EXIT_CODE } from './read-command';
import { SESSIONS_COMMAND } from './sessions';
import { TODAY_COMMAND } from './today';
import { TOP_COMMAND } from './top';

export interface CliContext {
  readonly env: Record<string, string | undefined>;
  readonly homedir: () => string;
  /** The directory `DASHBOARD_DB_PATH` is relative to, as it is for the server. */
  readonly cwd: string;
  readonly fetchImpl: typeof fetch;
}

export interface CliResult {
  readonly exitCode: number;
  readonly lines: readonly string[];
  /** The lines say why there is no answer; they go to stderr, so a script reads only data. */
  readonly failed?: true;
}

export interface CliCommand {
  readonly name: string;
  readonly summary: string;
  readonly run: (args: readonly string[], context: CliContext) => Promise<CliResult>;
}

export const COMMANDS: readonly CliCommand[] = [
  DOCTOR_COMMAND,
  TODAY_COMMAND,
  SESSIONS_COMMAND,
  TOP_COMMAND,
  LIMITS_COMMAND,
];

function usage(): string[] {
  return [
    'usage: pnpm run cli <command>',
    '',
    'commands:',
    ...COMMANDS.map((command) => `  ${command.name.padEnd(10)}${command.summary}`),
  ];
}

export async function runCommandLine(
  argv: readonly string[],
  context: CliContext,
): Promise<CliResult> {
  // `pnpm run cli -- doctor` can hand the separator through.
  const [name, ...args] = argv[0] === '--' ? argv.slice(1) : argv;
  if (name === 'help' || name === '--help' || name === '-h') {
    return { exitCode: 0, lines: usage() };
  }
  const command = COMMANDS.find((candidate) => candidate.name === name);
  if (command === undefined) {
    const problem = name === undefined ? 'no command given' : 'unknown command';
    return { exitCode: USAGE_EXIT_CODE, lines: [problem, '', ...usage()] };
  }
  return command.run(args, context);
}
