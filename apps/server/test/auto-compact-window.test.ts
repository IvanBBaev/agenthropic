/**
 * LIM-2: reading Claude Code's auto-compact window. Every settings file here is
 * a string handed to the reader; the machine's own file is never opened.
 */
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  type AutoCompactSettings,
  autoCompactLine,
  autoCompactWindowFor,
  canonicalModel,
  NO_AUTO_COMPACT_SETTINGS,
  readAutoCompactSettings,
  readAutoCompactSettingsAtBoot,
} from '../src/corpus/auto-compact-window';

const PATH = '/home/u/.claude/settings.json';
const read = (settings: unknown): AutoCompactSettings =>
  readAutoCompactSettings(PATH, () => JSON.stringify(settings));

afterEach(() => {
  vi.restoreAllMocks();
});

describe('canonicalModel', () => {
  it.each([
    ['claude-opus-4-7', 'claude-opus-4-7'],
    ['claude-opus-4-7-20260101', 'claude-opus-4-7'],
    ['claude-opus-4-7[1m]', 'claude-opus-4-7'],
    ['claude-opus-4-7@20260101', 'claude-opus-4-7'],
    ['us.anthropic.claude-opus-4-7-20260101-v1:0', 'claude-opus-4-7'],
    ['<synthetic>', '<synthetic>'],
  ])('%s is %s', (model, expected) => {
    expect(canonicalModel(model)).toBe(expected);
  });
});

describe('autoCompactWindowFor', () => {
  it.each([
    ['claude-fable-5', 400_000],
    ['claude-opus-4-7', 400_000],
    ['claude-opus-5-5-20261001', 400_000],
    ['claude-sonnet-5', 400_000],
    ['claude-haiku-5-5', 400_000],
    ['claude-opus-4-6', null],
    ['claude-opus-4-20250514', null],
    ['claude-opus-3', null],
    ['claude-sonnet-4-6', null],
    ['claude-haiku-4-5', null],
    ['claude-haiku-5', null],
    ['<synthetic>', null],
  ])('the default of %s is %s', (model, tokens) => {
    expect(autoCompactWindowFor(NO_AUTO_COMPACT_SETTINGS, model)).toEqual({
      tokens,
      source: 'default',
    });
  });

  it('takes the model entry first, then the top-level key', () => {
    const settings = read({
      autoCompactWindow: 149_000,
      modelSettings: {
        'claude-opus-5-5': { autoCompactWindow: 'auto' },
        'claude-sonnet-5': { autoCompactWindow: 250_000 },
        'claude-haiku-5-5': { effortLevel: 'high' },
      },
    });
    expect(settings.problems).toEqual([]);
    const windowOf = (model: string) => autoCompactWindowFor(settings, model);
    expect(windowOf('claude-opus-5-5')).toEqual({ tokens: 400_000, source: 'default' });
    expect(windowOf('claude-sonnet-5-20260801')).toEqual({ tokens: 250_000, source: 'settings' });
    expect(windowOf('claude-haiku-5-5')).toEqual({ tokens: 149_000, source: 'settings' });
    expect(windowOf('claude-haiku-4-5')).toEqual({ tokens: 149_000, source: 'settings' });
  });

  it('has no window when auto-compact is switched off', () => {
    const settings = read({ autoCompactEnabled: false, autoCompactWindow: 149_000 });
    expect(autoCompactWindowFor(settings, 'claude-opus-5-5')).toEqual({
      tokens: null,
      source: 'settings',
    });
  });
});

describe('readAutoCompactSettings', () => {
  it('is the default when the file is missing', () => {
    const missing = Object.assign(new Error('gone'), { code: 'ENOENT' });
    expect(
      readAutoCompactSettings(PATH, () => {
        throw missing;
      }),
    ).toBe(NO_AUTO_COMPACT_SETTINGS);
  });

  it.each([
    [Object.assign(new Error('no'), { code: 'EACCES' }), 'EACCES'],
    [new Error('no'), 'unknown error'],
  ])('reports a file it cannot read', (error, detail) => {
    const settings = readAutoCompactSettings(PATH, () => {
      throw error;
    });
    expect(settings).toEqual({
      ...NO_AUTO_COMPACT_SETTINGS,
      file: 'unreadable',
      problems: [`the file could not be read (${detail})`],
    });
  });

  it.each(['{', '[]', 'null', '7'])('reports %s as no settings object', (text) => {
    expect(readAutoCompactSettings(PATH, () => text)).toMatchObject({
      file: 'unreadable',
      problems: ['the file is not a JSON object'],
    });
  });

  it('ignores a value Claude Code would not take, and says so', () => {
    const settings = read({
      autoCompactWindow: 99_999,
      modelSettings: {
        'claude-opus-5-5': { autoCompactWindow: '200000' },
        'claude-sonnet-5': 'fast',
      },
    });
    expect(settings).toMatchObject({ file: 'read', window: null });
    expect(settings.models.size).toBe(0);
    expect(settings.problems).toEqual([
      'modelSettings.claude-opus-5-5.autoCompactWindow is not a usable token count',
      'autoCompactWindow is not a usable token count',
    ]);
  });

  it('reads the file from disk', () => {
    const dir = mkdtempSync(join(tmpdir(), 'agenthropic-auto-compact-'));
    try {
      const path = join(dir, 'settings.json');
      writeFileSync(path, '{"autoCompactWindow":100000}');
      expect(readAutoCompactSettings(path)).toMatchObject({ file: 'read', window: 100_000 });
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

describe('the boot line', () => {
  it('counts the models with a window of their own', () => {
    const settings = read({
      autoCompactWindow: 149_000,
      modelSettings: {
        'claude-opus-5-5': { autoCompactWindow: 'auto' },
        'claude-sonnet-5': { autoCompactWindow: 250_000 },
      },
    });
    expect(autoCompactLine(settings, PATH)).toBe(
      `claude auto-compact: window 149000, 1 model(s) with a window of their own, 1 on the default (${PATH}).`,
    );
    expect(autoCompactLine(NO_AUTO_COMPACT_SETTINGS, PATH)).toContain('window default');
    expect(autoCompactLine(read({ autoCompactEnabled: false }), PATH)).toContain('switched off');
  });

  it('logs a readable file and warns about an unusable one', () => {
    const log = vi.fn();
    const logWarn = vi.fn();
    const boot = (text: string) =>
      readAutoCompactSettingsAtBoot({
        env: {},
        homedir: () => '/home/u',
        readFile: (path) => {
          expect(path).toBe(PATH);
          return text;
        },
        log,
        logWarn,
      });
    expect(boot('{"autoCompactWindow":149000}').window).toBe(149_000);
    expect(log).toHaveBeenCalledOnce();
    expect(logWarn).not.toHaveBeenCalled();
    expect(boot('{').file).toBe('unreadable');
    expect(logWarn).toHaveBeenCalledWith(expect.stringContaining('not a JSON object'));
  });

  it('uses the console and the process environment by default', () => {
    vi.stubEnv('CLAUDE_CONFIG_DIR', '/cfg');
    const log = vi.spyOn(console, 'log').mockImplementation(() => undefined);
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const readFile = vi.fn(() => '{}');
    readAutoCompactSettingsAtBoot({ readFile });
    expect(readFile).toHaveBeenCalledWith('/cfg/settings.json');
    expect(log).toHaveBeenCalledOnce();
    readAutoCompactSettingsAtBoot({ readFile: () => '[]' });
    expect(warn).toHaveBeenCalledOnce();
    vi.unstubAllEnvs();
  });
});
