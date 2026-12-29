/**
 * What the commands that print an API answer share: the options, the checks on
 * their values, the request and the exit codes.
 *
 * An option's value is never quoted back. A token pasted in the wrong place
 * must not reach the terminal log through a usage error, so a message names
 * the option and what it accepts.
 */
import { parseArgs, type ParseArgsConfig } from 'node:util';
import type { Static, TSchema } from '@sinclair/typebox';
import { Value } from '@sinclair/typebox/value';
import { isUtcDay } from '../api/read-models/cost';
import { MAX_ID_LENGTH } from '../limits';
import { askApi } from './loopback-api';
import type { CliCommand, CliContext } from './run';
import { jsonLines } from './terminal';

/** A command line that could not be understood; a failure is 1. */
export const USAGE_EXIT_CODE = 2;

/** Longer than the health check: a cost read over a large corpus is not instant. */
const READ_TIMEOUT_MS = 30_000;

class CommandFailure extends Error {
  constructor(
    readonly exitCode: number,
    message: string,
  ) {
    super(message);
  }
}

function usageError(message: string): CommandFailure {
  return new CommandFailure(USAGE_EXIT_CODE, message);
}

/** The options of one command line, every one a string option of the command. */
export type OptionValues = Readonly<Record<string, string | undefined>>;

export interface ReadAnswer {
  /** What `--json` prints: the served payload, or the parts of it the text shows. */
  readonly json: unknown;
  readonly text: readonly string[];
  /** For a command whose exit code is part of its answer; not 1 or 2, which mean no answer. */
  readonly exitCode?: number;
}

export interface ReadCommandSpec {
  readonly name: string;
  readonly summary: string;
  /** The options that take a value; `--json` and `--help` are added to them. */
  readonly options: readonly string[];
  /** The words accepted before the options; the first is the default. */
  readonly views?: readonly string[];
  readonly usage: readonly string[];
  readonly read: (
    values: OptionValues,
    context: CliContext,
    view: string | undefined,
  ) => Promise<ReadAnswer>;
}

function parse(
  spec: ReadCommandSpec,
  args: readonly string[],
): { values: Record<string, unknown>; view: string | undefined } {
  const options: NonNullable<ParseArgsConfig['options']> = {
    json: { type: 'boolean' },
    help: { type: 'boolean', short: 'h' },
  };
  for (const name of spec.options) {
    options[name] = { type: 'string' };
  }
  const views = spec.views ?? [];
  let parsed;
  try {
    parsed = parseArgs({ args: [...args], options, allowPositionals: views.length > 0 });
  } catch {
    // The parser's own message quotes the argument.
    throw usageError('an argument was not understood');
  }
  const [view = views[0], ...rest] = parsed.positionals;
  if (rest.length > 0 || (view !== undefined && !views.includes(view))) {
    throw usageError('an argument was not understood');
  }
  return { values: parsed.values, view };
}

export function readCommand(spec: ReadCommandSpec): CliCommand {
  return {
    name: spec.name,
    summary: spec.summary,
    async run(args, context) {
      try {
        const { values, view } = parse(spec, args);
        if (values['help'] === true) {
          return { exitCode: 0, lines: spec.usage };
        }
        const { json, text, exitCode = 0 } = await spec.read(values as OptionValues, context, view);
        return { exitCode, lines: values['json'] === true ? jsonLines(json) : text };
      } catch (error) {
        if (!(error instanceof CommandFailure)) {
          throw error;
        }
        const usage = error.exitCode === USAGE_EXIT_CODE ? ['', ...spec.usage] : [];
        return { exitCode: error.exitCode, lines: [error.message, ...usage], failed: true };
      }
    },
  };
}

/** The served payload of `path`, or the failure that ends the command with 1. */
export async function readApi<Schema extends TSchema>(
  context: CliContext,
  path: string,
  query: URLSearchParams,
  schema: Schema,
): Promise<Static<Schema>> {
  const answer = await askApi(context, `${path}?${query.toString()}`, READ_TIMEOUT_MS);
  if (answer.state === 'not-asked') {
    throw new CommandFailure(
      1,
      `not asked: ${answer.reason}; "pnpm run cli doctor" checks the token`,
    );
  }
  if (answer.state === 'failed') {
    throw new CommandFailure(1, answer.reason);
  }
  if (!Value.Check(schema, answer.body)) {
    throw new CommandFailure(
      1,
      `${answer.api} answered in a form this command does not know; ` +
        'the server may be running another version',
    );
  }
  return answer.body;
}

// --- option values -----------------------------------------------------------

export function wholeNumber(
  values: OptionValues,
  name: string,
  { min, max, fallback }: { min: number; max: number; fallback: number },
): string {
  const value = values[name];
  if (value === undefined) {
    return String(fallback);
  }
  if (!/^\d{1,9}$/.test(value) || Number(value) < min || Number(value) > max) {
    throw usageError(`--${name} takes a whole number from ${min} to ${max}`);
  }
  return String(Number(value));
}

export function oneOf(
  values: OptionValues,
  name: string,
  accepted: readonly string[],
): string | undefined {
  const value = values[name];
  if (value !== undefined && !accepted.includes(value)) {
    throw usageError(`--${name} takes one of: ${accepted.join(', ')}`);
  }
  return value;
}

export function shortText(values: OptionValues, name: string): string | undefined {
  const value = values[name];
  if (value !== undefined && (value === '' || value.length > MAX_ID_LENGTH)) {
    throw usageError(`--${name} takes 1 to ${MAX_ID_LENGTH} characters`);
  }
  return value;
}

/** The scope every list and cost route takes: `from`, `to` and `project`. */
export function scopeOf(values: OptionValues): Record<string, string | undefined> {
  for (const name of ['from', 'to']) {
    const day = values[name];
    if (day !== undefined && !isUtcDay(day)) {
      throw usageError(`--${name} takes a UTC day, as YYYY-MM-DD`);
    }
  }
  const { from, to } = values;
  if (from !== undefined && to !== undefined && from > to) {
    throw usageError('--from must not be after --to');
  }
  return { from, to, project: shortText(values, 'project') };
}

export function queryOf(parameters: Record<string, string | undefined>): URLSearchParams {
  const query = new URLSearchParams();
  for (const [name, value] of Object.entries(parameters)) {
    if (value !== undefined) {
      query.set(name, value);
    }
  }
  return query;
}
