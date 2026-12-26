/**
 * What the doctor reads from Claude Code's user settings: the configured hook
 * commands, a printable name for each and the program each one starts.
 *
 * Read-only. A hook command line can hold a credential, so it never leaves this
 * module's return values in a printable field: `label` is the base name of the
 * script, and `runtime` is looked up, not shown.
 */
import { accessSync, constants, readFileSync, statSync } from 'node:fs';
import { basename, delimiter, isAbsolute, join } from 'node:path';

export interface ConfiguredHook {
  readonly event: string;
  readonly command: string;
  readonly label: string;
}

export type HookSettings =
  | {
      readonly state: 'read';
      readonly hooks: readonly ConfiguredHook[];
      /** `disableAllHooks`: Claude Code runs none of them. */
      readonly disabled: boolean;
    }
  | { readonly state: 'missing' }
  | { readonly state: 'unreadable'; readonly detail: string };

type JsonRecord = Record<string, unknown>;

function asRecord(value: unknown): JsonRecord {
  return typeof value === 'object' && value !== null ? (value as JsonRecord) : {};
}

function asArray(value: unknown): readonly unknown[] {
  return Array.isArray(value) ? value : [];
}

/** A shell word: quoted runs and plain characters, up to a space or an operator. */
const SHELL_WORD = /(?:"[^"]*"|'[^']*'|[^\s"'\\;&|()<>`])+/g;

/** The same word at one position, only when a space, an operator or the end follows it. */
const NEXT_WORD = /\s*((?:"[^"]*"|'[^']*'|[^\s"'\\;&|()<>`])+)(?=[\s;&|<>]|$)/y;

const ENV_ASSIGNMENT = /^[A-Za-z_]\w*=/;

const SCRIPT_NAME = /^[\w.-]{1,90}\.(?:[cm]?[jt]s|py|sh|bash|zsh|rb|pl|php|lua|ps1|exe)$/i;

const PLAIN_NAME = /^[\w.+-]{1,60}$/;

const EVENT_NAME = /^\w{1,40}$/;

function unquote(word: string): string {
  return word.replace(/["']/g, '');
}

/** The base name of the script a command names, else of the program it starts. */
export function hookScriptName(command: string): string {
  const script = (command.match(SHELL_WORD) ?? [])
    .map(unquote)
    .filter((word) => !word.startsWith('-') && !word.includes('://') && !ENV_ASSIGNMENT.test(word))
    .map((word) => basename(word))
    .find((name) => SCRIPT_NAME.test(name));
  if (script !== undefined) {
    return script;
  }
  const program = basename(hookRuntimeWord(command) ?? '');
  return PLAIN_NAME.test(program) ? program : 'unnamed hook';
}

/** Words that run the program named after them. */
const PREFIX_WORDS: ReadonlySet<string> = new Set(['env', 'exec', 'command']);

/**
 * The word that names the program a command starts, after any environment
 * assignments and `env`, `exec` or `command`. Null when the command does not
 * begin with a plain word (a subshell, an escaped space, an option of `env`):
 * the doctor then says it did not judge the hook instead of guessing.
 */
export function hookRuntimeWord(command: string): string | null {
  NEXT_WORD.lastIndex = 0;
  for (;;) {
    const word = NEXT_WORD.exec(command)?.[1];
    if (word === undefined || word.startsWith('-')) {
      return null;
    }
    if (!ENV_ASSIGNMENT.test(word) && !PREFIX_WORDS.has(basename(unquote(word)))) {
      return unquote(word);
    }
  }
}

/** Read the hook commands in `settingsPath`. Never throws, and never quotes the file. */
export function readHookSettings(settingsPath: string): HookSettings {
  let text: string;
  try {
    text = readFileSync(settingsPath, 'utf8');
  } catch (error) {
    const code = String((error as NodeJS.ErrnoException).code);
    return code === 'ENOENT' ? { state: 'missing' } : { state: 'unreadable', detail: code };
  }
  let settings: JsonRecord;
  try {
    settings = asRecord(JSON.parse(text));
  } catch {
    // The parser's own message quotes the file, which can hold credentials.
    return { state: 'unreadable', detail: 'not valid JSON' };
  }
  const hooks: ConfiguredHook[] = [];
  for (const [event, groups] of Object.entries(asRecord(settings['hooks']))) {
    for (const group of asArray(groups)) {
      for (const hook of asArray(asRecord(group)['hooks'])) {
        const { type, command } = asRecord(hook);
        if (type === 'command' && typeof command === 'string') {
          hooks.push({
            event: EVENT_NAME.test(event) ? event : 'unknown event',
            command,
            label: hookScriptName(command),
          });
        }
      }
    }
  }
  return { state: 'read', hooks, disabled: settings['disableAllHooks'] === true };
}

/** Shell keywords and builtins a hook may start with: there is no file to find. */
const SHELL_BUILTINS: ReadonlySet<string> = new Set(
  '[ [[ { ! : . if for while until case test cd echo printf export source true false set read'.split(
    ' ',
  ),
);

export type RuntimeLookup = 'found' | 'missing' | 'not-judged';

function isExecutableFile(path: string): boolean {
  try {
    accessSync(path, constants.X_OK);
    return statSync(path).isFile();
  } catch {
    return false;
  }
}

/**
 * Whether the program a hook command starts exists: a file lookup, nothing is
 * run. A name is searched in the absolute directories of `pathVariable`; `~`
 * and `$HOME` are expanded. Any other variable, and a relative path (it depends
 * on the session's directory), is not judged.
 */
export function lookUpRuntime(
  command: string,
  pathVariable: string,
  homedir: string,
): RuntimeLookup {
  const raw = hookRuntimeWord(command);
  if (raw === null) {
    return 'not-judged';
  }
  if (SHELL_BUILTINS.has(raw)) {
    return 'found';
  }
  const word = raw.replace(/^(?:~|\$HOME|\$\{HOME\})(?=\/)/, () => homedir);
  if (/[$*?]/.test(word)) {
    return 'not-judged';
  }
  if (isAbsolute(word)) {
    return isExecutableFile(word) ? 'found' : 'missing';
  }
  if (word.includes('/')) {
    return 'not-judged';
  }
  return pathVariable
    .split(delimiter)
    .some((directory) => isAbsolute(directory) && isExecutableFile(join(directory, word)))
    ? 'found'
    : 'missing';
}
