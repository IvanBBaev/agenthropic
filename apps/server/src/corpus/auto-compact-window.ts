/**
 * LIM-2 - Claude Code's auto-compact window, as its user settings set it.
 *
 * The keys (code.claude.com/docs/en/model-config and /settings-reference, read
 * 2026-12-26 against Claude Code 2.1.355):
 *  - `modelSettings.<model>.autoCompactWindow`: a token count of at least
 *    100,000, or `"auto"`. It wins over the top-level key for that model, and
 *    the canonical model name also covers its dated, `[1m]` and cloud-provider
 *    spellings.
 *  - `autoCompactWindow`: the same count for every other model.
 *  - `autoCompactEnabled: false`: no auto-compact at all.
 * So the window is a fact about a MODEL, and one number for the whole ledger
 * would be wrong as soon as one model has its own entry.
 *
 * The default (`"auto"`, or no key) is documented as 400,000 tokens for the
 * models listed in {@link defaultWindow}. For other models it follows the
 * model's own context limit, which the ledger does not record, so there it is
 * null rather than a guess.
 *
 * NOT SEEN FROM HERE: the CLAUDE_CODE_AUTO_COMPACT_WINDOW variable and the
 * --autocompact flag of a session, project, local and managed settings, and a
 * subagent's own setting. The docs say so.
 *
 * Read once at boot, like `transcript-retention`, never written, never thrown
 * over: an unreadable file is reported and the defaults apply.
 */
import { readFileSync } from 'node:fs';
import type { ContextDto, ContextWindowDto } from '@agenthropic/shared';
import { claudeSettingsPath } from './transcript-retention';

/** The smallest window Claude Code accepts. */
export const MIN_AUTO_COMPACT_WINDOW = 100_000;

/** The documented default for the models of {@link defaultWindow}. */
export const DEFAULT_AUTO_COMPACT_WINDOW = 400_000;

export interface AutoCompactSettings {
  readonly file: ContextDto['settings']['file'];
  /** False when the file switches auto-compact off. */
  readonly enabled: boolean;
  /** The top-level window; null when it is not set. */
  readonly window: number | null;
  /** Per canonical model name; `'auto'` is that model's default. */
  readonly models: ReadonlyMap<string, number | 'auto'>;
  /** What could not be used, for the boot line. */
  readonly problems: readonly string[];
}

/** What applies when no settings were read. */
export const NO_AUTO_COMPACT_SETTINGS: AutoCompactSettings = {
  file: 'missing',
  enabled: true,
  window: null,
  models: new Map(),
  problems: [],
};

/**
 * `us.anthropic.claude-opus-4-7-20260101-v1:0`, `claude-opus-4-7@20260101` and
 * `claude-opus-4-7[1m]` are all `claude-opus-4-7`.
 */
export function canonicalModel(model: string): string {
  const name = /claude-[a-z0-9-]+/.exec(model.toLowerCase())?.[0] ?? model;
  return name.replace(/-v\d+$/, '').replace(/-\d{8}$/, '');
}

/**
 * The documented 400,000 covers Fable, Sonnet 5 and later, Haiku 5.5, and Opus
 * 4.7 and later. Opus 4.6 and Sonnet 4.6 have two context sizes the ledger does
 * not tell apart, so they get no default here.
 */
function defaultWindow(model: string): number | null {
  const match = /^claude-(fable|opus|sonnet|haiku)-(\d+)(?:-(\d+))?$/.exec(model);
  if (match === null) {
    return null;
  }
  const major = Number(match[2]);
  const minor = Number(match[3] ?? 0);
  const documented = {
    fable: true,
    opus: major > 4 || (major === 4 && minor >= 7),
    sonnet: major >= 5,
    haiku: major === 5 && minor === 5,
  }[match[1] as 'fable' | 'opus' | 'sonnet' | 'haiku'];
  return documented ? DEFAULT_AUTO_COMPACT_WINDOW : null;
}

/** The window for one model as the ledger spells it. */
export function autoCompactWindowFor(
  settings: AutoCompactSettings,
  model: string,
): ContextWindowDto {
  if (!settings.enabled) {
    return { tokens: null, source: 'settings' };
  }
  const name = canonicalModel(model);
  const own = settings.models.get(name) ?? settings.window ?? 'auto';
  return own === 'auto'
    ? { tokens: defaultWindow(name), source: 'default' }
    : { tokens: own, source: 'settings' };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isWindow(value: unknown): value is number {
  return Number.isSafeInteger(value) && (value as number) >= MIN_AUTO_COMPACT_WINDOW;
}

/** Read the auto-compact keys from `settingsPath`. Never throws. */
export function readAutoCompactSettings(
  settingsPath: string,
  readFile: (path: string) => string = (path) => readFileSync(path, 'utf8'),
): AutoCompactSettings {
  const unreadable = (detail: string): AutoCompactSettings => ({
    ...NO_AUTO_COMPACT_SETTINGS,
    file: 'unreadable',
    problems: [detail],
  });
  let text: string;
  try {
    text = readFile(settingsPath);
  } catch (error) {
    const code = (error as NodeJS.ErrnoException).code;
    return code === 'ENOENT'
      ? NO_AUTO_COMPACT_SETTINGS
      : unreadable(`the file could not be read (${code ?? 'unknown error'})`);
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    parsed = undefined;
  }
  if (!isRecord(parsed)) {
    return unreadable('the file is not a JSON object');
  }

  const problems: string[] = [];
  const models = new Map<string, number | 'auto'>();
  const perModel = isRecord(parsed['modelSettings']) ? parsed['modelSettings'] : {};
  for (const [model, entry] of Object.entries(perModel)) {
    const value = isRecord(entry) ? entry['autoCompactWindow'] : undefined;
    if (value === 'auto' || isWindow(value)) {
      models.set(canonicalModel(model), value);
    } else if (value !== undefined) {
      problems.push(`modelSettings.${model}.autoCompactWindow is not a usable token count`);
    }
  }
  const window = parsed['autoCompactWindow'];
  if (window !== undefined && !isWindow(window)) {
    problems.push('autoCompactWindow is not a usable token count');
  }
  return {
    file: 'read',
    enabled: parsed['autoCompactEnabled'] !== false,
    window: isWindow(window) ? window : null,
    models,
    problems,
  };
}

/** The boot line: which settings the context figures are compared with. */
export function autoCompactLine(settings: AutoCompactSettings, settingsPath: string): string {
  if (settings.problems.length > 0) {
    return `claude auto-compact: ${settings.problems.join('; ')} (${settingsPath}); Claude Code's default window is assumed there.`;
  }
  if (!settings.enabled) {
    return `claude auto-compact: switched off in ${settingsPath}; context sizes are served without a window.`;
  }
  const own = [...settings.models.values()].filter((value) => value !== 'auto').length;
  return `claude auto-compact: window ${settings.window ?? 'default'}, ${own} model(s) with a window of their own, ${settings.models.size - own} on the default (${settingsPath}).`;
}

/** Read the settings at boot and log one line. Never throws. */
export function readAutoCompactSettingsAtBoot(
  options: {
    readonly env?: Record<string, string | undefined>;
    readonly homedir?: () => string;
    readonly readFile?: (path: string) => string;
    readonly log?: (line: string) => void;
    readonly logWarn?: (line: string) => void;
  } = {},
): AutoCompactSettings {
  const settingsPath = claudeSettingsPath(options.env ?? process.env, options.homedir);
  const settings = readAutoCompactSettings(settingsPath, options.readFile);
  const log =
    settings.problems.length > 0 ? (options.logWarn ?? console.warn) : (options.log ?? console.log);
  log(autoCompactLine(settings, settingsPath));
  return settings;
}
