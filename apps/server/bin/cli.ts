/**
 * The command line entry point: `pnpm run cli <command>` from the repository
 * root. pnpm sets the working directory to `apps/server`, so a relative
 * `DASHBOARD_DB_PATH` means what it means to the server.
 *
 * The commands and their tests live in `src/cli/`; this wrapper only wires the
 * process and the exit code, and is kept small enough to read instead of being
 * tested. An unexpected error is reported without its message, which could
 * quote a value from the environment.
 */
import { homedir } from 'node:os';
import { runCommandLine } from '../src/cli/run';

runCommandLine(process.argv.slice(2), {
  env: process.env,
  homedir,
  cwd: process.cwd(),
  fetchImpl: fetch,
}).then(
  ({ exitCode, lines, failed }) => {
    (failed ? console.error : console.log)(lines.join('\n'));
    process.exitCode = exitCode;
  },
  (error: unknown) => {
    console.error(
      `the command stopped on an unexpected ${error instanceof Error ? error.name : 'error'}`,
    );
    process.exitCode = 1;
  },
);
