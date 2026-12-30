/**
 * System status (SYS-1): the health guard, the words for each fact, the shell
 * strip and the System view.
 *
 * The rule under test throughout: a field the server left out is `not
 * reported`, never a zero and never green.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, render, screen, within } from '@testing-library/react';
import { Value } from '@sinclair/typebox/value';
import { HealthSchema } from '../../../packages/shared/src/index';
import { fetchHealthReport } from '../src/api';
import type { HealthDto } from '../src/dto';
import { isHealthReport } from '../src/dto-guards';
import { SystemStatusStrip } from '../src/SystemStatusStrip';
import {
  SYSTEM_HEALTH_POLL_MS,
  SystemHealthContext,
  useSystemHealth,
  type SystemHealth,
} from '../src/system-health';
import type { SseClient } from '../src/sse';
import { SystemView } from '../src/views/SystemView';
import {
  countRows,
  countText,
  driftFindings,
  isNotable,
  retentionFact,
  skipReasonText,
  systemFacts,
  type SystemFact,
} from '../src/views/system/system-model';
import { jsonResponse } from './fixtures';

const NOW = Date.parse('2026-12-26T10:00:00.000Z');
const ago = (ms: number): string => new Date(NOW - ms).toISOString();
const HOOKS = { stored: 7, duplicate: 1, unauthorized: 0, rejected: 0, failed: 0 };
const BARE: HealthDto = { status: 'ok', schemaVersion: 40 };

function fullReport(overrides: Partial<HealthDto> = {}): HealthDto {
  return {
    ...BARE,
    ingest: 'idle',
    ingestSkips: { 'non-artifact': 3, oversize: 9, symlink: 0 },
    crossSessionUsageCollisions: 12,
    sessionsExcluded: 2,
    sessionsQuarantined: 1,
    lastTickAt: ago(2_000),
    lastBackupAt: ago(3 * 3_600_000),
    lastBackupAgeSeconds: 3 * 3600,
    hookDeliveries: HOOKS,
    formatDrift: {
      sessionsCensused: 50,
      sessionsWithDrift: 4,
      malformedLinesSkipped: 6,
      claudeCodeVersions: { '2.1.9': 20, '2.1.10': 30 },
      byClaudeCodeVersion: {
        '2.1.9': {
          unknownRecordTypes: {},
          unknownUsageKeys: { 'cache_creation.new_key': 5 },
          zeroUsageRecords: 0,
          unpricedUsage: { 'speed=fast': 2 },
        },
        '2.1.10': {
          unknownRecordTypes: { 'new-type': 8 },
          unknownUsageKeys: {},
          zeroUsageRecords: 3,
          unpricedUsage: {},
        },
      },
    },
    ...overrides,
  };
}

function retention(source: string, days?: number): HealthDto['transcriptRetention'] {
  return {
    source,
    ...(days === undefined ? {} : { days }),
    recommendedMinDays: 365,
  } as HealthDto['transcriptRetention'];
}

const fetchMock = vi.fn();

beforeEach(() => {
  vi.stubGlobal('fetch', fetchMock);
});

afterEach(() => {
  cleanup();
  fetchMock.mockReset();
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe('isHealthReport', () => {
  const accepts = (body: unknown): boolean => isHealthReport(body as Record<string, unknown>);

  it('accepts what the contract accepts, full and bare', () => {
    for (const body of [
      fullReport(),
      BARE,
      { ...BARE, transcriptRetention: retention('settings', 30) },
      { ...BARE, transcriptRetention: retention('default') },
      { ...BARE, transcriptRetention: retention('unreadable') },
    ]) {
      expect(Value.Check(HealthSchema, body)).toBe(true);
      expect(accepts(body)).toBe(true);
    }
  });

  it.each([
    ['no status', { schemaVersion: 1 }],
    ['a count sent as text', { ...BARE, sessionsExcluded: '2' }],
    ['a null backup age', { ...BARE, lastBackupAgeSeconds: null }],
    ['a timestamp that is not text', { ...BARE, lastTickAt: { at: 1 } }],
    ['skips that are a list', { ...BARE, ingestSkips: [] }],
    ['a skip count that is not a number', { ...BARE, ingestSkips: { oversize: null } }],
    ['hook counts that are not an object', { ...BARE, hookDeliveries: 3 }],
    ['a missing hook count', { ...BARE, hookDeliveries: { ...HOOKS, failed: undefined } }],
    ['drift that is not an object', { ...BARE, formatDrift: null }],
    ['drift without its counts', { ...BARE, formatDrift: {} }],
    [
      'drift without versions',
      { ...BARE, formatDrift: { ...fullReport().formatDrift, claudeCodeVersions: 1 } },
    ],
    [
      'drift without findings',
      { ...BARE, formatDrift: { ...fullReport().formatDrift, byClaudeCodeVersion: [] } },
    ],
    [
      'a version entry that is not an object',
      { ...BARE, formatDrift: { ...fullReport().formatDrift, byClaudeCodeVersion: { x: 1 } } },
    ],
    [
      'a version entry with a missing map',
      {
        ...BARE,
        formatDrift: {
          ...fullReport().formatDrift,
          byClaudeCodeVersion: {
            x: { zeroUsageRecords: 0, unknownRecordTypes: {}, unknownUsageKeys: {} },
          },
        },
      },
    ],
    ['a retention that is not an object', { ...BARE, transcriptRetention: 30 }],
    ['a retention without a source', { ...BARE, transcriptRetention: { recommendedMinDays: 365 } }],
    ['a retention without a minimum', { ...BARE, transcriptRetention: { source: 'default' } }],
    ['a read setting without its days', { ...BARE, transcriptRetention: retention('settings') }],
    [
      'days that are not a number',
      { ...BARE, transcriptRetention: { ...retention('default'), days: null } },
    ],
  ])('refuses %s', (_label, body) => {
    expect(accepts(body)).toBe(false);
  });

  it('is what fetchHealthReport answers through', async () => {
    fetchMock.mockResolvedValueOnce(jsonResponse(200, fullReport()));
    expect(await fetchHealthReport('t')).toEqual({ kind: 'ok', data: fullReport() });
    fetchMock.mockResolvedValueOnce(jsonResponse(200, { ...BARE, ingestSkips: 1 }));
    expect((await fetchHealthReport('t')).kind).toBe('error');
  });
});

describe('systemFacts', () => {
  function fact(id: SystemFact['id'], overrides: Partial<HealthDto> = {}): SystemFact {
    const found = systemFacts(fullReport(overrides), NOW).find((entry) => entry.id === id);
    if (found === undefined) throw new Error(`no fact ${id}`);
    return found;
  }

  it('reads a healthy report as four good facts', () => {
    expect(systemFacts(fullReport(), NOW).map(({ value, tone }) => [value, tone])).toEqual([
      ['just now', 'ok'],
      ['no trouble', 'ok'],
      ['3h 00m ago', 'ok'],
      ['8 arrived since start', 'ok'],
    ]);
  });

  it('says `not reported`, never a zero or a green one, for every absent field', () => {
    expect(systemFacts(BARE, NOW).map(({ value, tone }) => [value, tone])).toEqual(
      Array.from({ length: 4 }, () => ['not reported', 'quiet']),
    );
  });

  it.each([
    [{ status: 'replaying' }, 'replaying the corpus', 'quiet'],
    [{ ingest: 'replaying' }, 'replaying the corpus', 'quiet'],
    [{ lastTickAt: ago(5 * 60_000) }, '5m ago', 'ok'],
    [{ lastTickAt: ago(5 * 60_000 + 1) }, '5m ago', 'warn'],
    [{ lastTickAt: 'soon' }, 'timestamp unreadable', 'warn'],
    [{ lastTickAt: ago(-3_600_000) }, 'ahead of this clock', 'warn'],
  ] as const)('ingest %j -> %s', (overrides, value, tone) => {
    expect(fact('ingest', overrides)).toMatchObject({ value, tone });
  });

  it.each([
    ['read-error', 'read error'],
    ['no-corpus-root', 'folder not found'],
    ['db-unavailable', 'database not writable'],
    ['moon-phase', 'unrecognised trouble ("moon-phase")'],
  ])('corpus trouble %s -> %s', (corpusTrouble, value) => {
    const overrides = { corpusTrouble } as Partial<HealthDto>;
    expect(fact('corpus', overrides)).toMatchObject({ value, tone: 'error' });
  });

  it.each([
    [{ lastBackupAgeSeconds: 25 * 3600 }, '1d 1h ago', 'ok'],
    [{ lastBackupAgeSeconds: 25 * 3600 + 1 }, '1d 1h ago', 'warn'],
    [{ lastBackupAgeSeconds: -1 }, 'age unreadable', 'warn'],
    [{ lastBackupError: 'disk full' }, 'failed (last good: 3h 00m ago)', 'error'],
    [{ lastMirrorError: 'not mounted' }, '3h 00m ago, mirror failed', 'warn'],
  ] as const)('backup %j -> %s', (overrides, value, tone) => {
    expect(fact('backup', overrides)).toMatchObject({ value, tone });
  });

  it('names a failed backup that has no earlier good one', () => {
    const [, , backup] = systemFacts({ ...BARE, lastBackupError: 'disk full' }, NOW);
    expect(backup).toMatchObject({ value: 'failed (last good: none reported)', tone: 'error' });
    expect(backup?.detail).toContain('disk full');
  });

  it.each([
    [{ stored: 0, duplicate: 0 }, 'none arrived since start', 'warn'],
    [{ unauthorized: 2, failed: 1 }, '8 arrived since start, 3 not accepted', 'warn'],
    [{ stored: 0, duplicate: 0, unauthorized: 5 }, 'none accepted', 'error'],
    [{ rejected: -1 }, 'counts unreadable', 'warn'],
  ])('hooks %j -> %s', (counts, value, tone) => {
    expect(fact('hooks', { hookDeliveries: { ...HOOKS, ...counts } })).toMatchObject({
      value,
      tone,
    });
  });
});

describe('retentionFact', () => {
  it.each([
    [retention('settings', 364), 'kept only 364 days', 'warn'],
    [retention('settings', 1), 'kept only 1 day', 'warn'],
    [retention('settings', 0), 'kept only 0 days', 'warn'],
    [retention('settings', 365), 'kept 365 days', 'ok'],
    [retention('default'), "not found, Claude Code's default applies", 'quiet'],
    [retention('unreadable'), 'setting unreadable', 'quiet'],
    [retention('moon-phase'), 'unrecognised source ("moon-phase")', 'quiet'],
    [undefined, 'not reported', 'quiet'],
  ] as const)('%j -> %s', (transcriptRetention, value, tone) => {
    const report = transcriptRetention === undefined ? BARE : { ...BARE, transcriptRetention };
    expect(retentionFact(report)).toMatchObject({ id: 'retention', value, tone });
  });

  it('says what is lost and what the reader can do', () => {
    const { detail } = retentionFact({ ...BARE, transcriptRetention: retention('settings', 30) });
    expect(detail).toBe(
      "Claude Code deletes transcripts older than 30 days, and after that this dashboard can no longer rebuild those sessions from them. To keep them longer, raise cleanupPeriodDays in Claude Code's settings to at least 365 days, then restart this server.",
    );
  });
});

describe('the system model lists', () => {
  it('keeps an unreadable count notable and names it', () => {
    expect([0, 3, -1, Number.NaN].map(isNotable)).toEqual([false, true, true, true]);
    expect([countText(3), countText(Number.NaN)]).toEqual(['3', 'unreadable']);
  });

  it('orders counts largest first, then by name', () => {
    expect(countRows({ b: 1, a: 1, c: 4 }).map(([name]) => name)).toEqual(['c', 'a', 'b']);
  });

  it('explains known skip reasons and admits the unknown ones', () => {
    expect(skipReasonText('symlink')).toContain('symbolic link');
    expect(skipReasonText('gremlins')).toBe('a reason this page does not know');
  });

  it('lists drift newest version first and leaves the zeros out', () => {
    const drift = fullReport().formatDrift;
    if (drift === undefined) throw new Error('fixture has no drift');
    expect(driftFindings(drift)).toEqual([
      { version: '2.1.10', kind: 'unknown record type', name: 'new-type', count: 8 },
      { version: '2.1.10', kind: 'record with zero usage', name: null, count: 3 },
      { version: '2.1.9', kind: 'unknown usage key', name: 'cache_creation.new_key', count: 5 },
      { version: '2.1.9', kind: 'usage with no rate', name: 'speed=fast', count: 2 },
    ]);
  });
});

describe('SystemStatusStrip', () => {
  const show = (health: SystemHealth): HTMLElement => {
    vi.spyOn(Date, 'now').mockReturnValue(NOW);
    render(<SystemStatusStrip health={health} />);
    return screen.getByTestId('system-strip');
  };

  it('says it is reading until the first answer', () => {
    expect(show({ report: null, readAtMs: 0, error: null }).textContent).toContain('Reading');
  });

  it('says the status is unreadable when the first read failed', () => {
    const strip = show({ report: null, readAtMs: 0, error: 'HTTP 500' });
    expect(strip.textContent).toContain('system status unreadable');
    expect(strip.textContent).not.toContain('Reading');
  });

  it('shows four facts and a link to the details', () => {
    const strip = show({ report: fullReport(), readAtMs: NOW, error: null });
    expect(strip.querySelectorAll('.chip-ok')).toHaveLength(4);
    expect(within(strip).getByRole('link').getAttribute('href')).toBe('#/system');
    expect(strip.textContent).not.toContain('not refreshed');
  });

  it('adds the transcript retention only when it is a warning', () => {
    show({
      report: fullReport({ transcriptRetention: retention('settings', 30) }),
      readAtMs: NOW,
      error: null,
    });
    expect(screen.getByTestId('system-retention').textContent).toBe(
      'transcripts ! kept only 30 days',
    );
    for (const calm of [
      retention('settings', 365),
      retention('default'),
      retention('unreadable'),
    ]) {
      cleanup();
      show({ report: fullReport({ transcriptRetention: calm }), readAtMs: NOW, error: null });
      expect(screen.queryByTestId('system-retention')).toBeNull();
    }
  });

  it('withdraws the green when the reading could not be repeated', () => {
    const strip = show({
      report: fullReport({ corpusTrouble: 'read-error' }),
      readAtMs: NOW - 600_000,
      error: 'HTTP 500',
    });
    expect(strip.textContent).toContain('not refreshed, as read 10m ago');
    expect(strip.querySelectorAll('.chip-ok')).toHaveLength(0);
    expect(strip.querySelectorAll('.chip-error')).toHaveLength(1);
  });
});

describe('SystemView', () => {
  // The hook panel below the status reads on its own; its tests are in hook-health-panel.test.tsx.
  beforeEach(() => {
    fetchMock.mockReturnValue(new Promise(() => undefined));
  });

  const show = (health: Partial<SystemHealth>): string => {
    vi.spyOn(Date, 'now').mockReturnValue(NOW);
    const value = { report: null, readAtMs: NOW, error: null, ...health };
    const { container } = render(
      <SystemHealthContext.Provider value={value}>
        <SystemView token="t" sse={{} as SseClient} onAuthRejected={vi.fn()} />
      </SystemHealthContext.Provider>,
    );
    return container.textContent ?? '';
  };

  it('tells loading from failing', () => {
    expect(show({})).toContain('Loading the system status');
    cleanup();
    expect(show({ error: 'HTTP 500' })).toContain('Could not load the system status: HTTP 500');
  });

  it('mounts the hook runs, whether or not the status could be read', () => {
    expect(show({ error: 'HTTP 500' })).toContain('Loading hook runs…');
    cleanup();
    expect(show({ report: fullReport() })).toContain('Loading hook runs…');
  });

  it('mounts the delivery check beside them', () => {
    expect(show({ report: fullReport() })).toContain('Loading the delivery check…');
  });

  it('mounts the tool latency after them', () => {
    expect(show({ report: fullReport() })).toContain('Loading tool latency…');
  });

  it('mounts the MCP server problems after it', () => {
    expect(show({ report: fullReport() })).toContain('Loading MCP server problems…');
  });

  it('mounts the refused tool calls after it', () => {
    expect(show({ report: fullReport() })).toContain('Loading refused tool calls…');
  });

  it('mounts the messages between sessions after them', () => {
    expect(show({ report: fullReport() })).toContain('Loading messages between sessions…');
  });

  it('lists coverage, skips and drift', () => {
    const text = show({ report: fullReport() });
    const rows = (name: string): (string | null)[][] =>
      within(screen.getByRole('table', { name }))
        .getAllByRole('row')
        .slice(1)
        .map((row) => [...row.querySelectorAll('td')].map((cell) => cell.textContent));
    expect(rows('session coverage').map((row) => row.slice(0, 2))).toEqual([
      ['Sessions excluded', '2'],
      ['Sessions quarantined', '1'],
      ['Usage collisions', '12'],
    ]);
    // `symlink: 0` was asked and answered zero: nothing to list.
    expect(rows('skipped files by reason').map((row) => row.slice(0, 2))).toEqual([
      ['oversize', '9'],
      ['non-artifact', '3'],
    ]);
    expect(rows('format drift by Claude Code version')).toHaveLength(4);
    expect(rows('sessions by Claude Code version')).toEqual([
      ['2.1.10', '30'],
      ['2.1.9', '20'],
    ]);
    expect(text).toContain('4 of 50 checked sessions');
    expect(text).toContain('totals are a lower bound.');
    expect(text).not.toContain('refresh failed');
  });

  it('always states the transcript retention', () => {
    show({ report: fullReport({ transcriptRetention: retention('settings', 30) }) });
    expect(screen.getByTestId('fact-retention').textContent).toContain('kept only 30 days');
    cleanup();
    show({ report: BARE });
    expect(screen.getByTestId('fact-retention').textContent).toContain('not reported');
  });

  it('tells an absent list from an empty one', () => {
    const absent = show({ report: BARE });
    expect(absent).toContain('Skipped files: not reported.');
    expect(absent).toContain('Format drift: not reported.');
    expect(screen.getAllByRole('table')).toHaveLength(1);
    cleanup();

    const empty = show({
      report: fullReport({
        ingestSkips: {},
        formatDrift: {
          sessionsCensused: 0,
          sessionsWithDrift: 0,
          malformedLinesSkipped: 0,
          claudeCodeVersions: {},
          byClaudeCodeVersion: {},
        },
      }),
    });
    expect(empty).toContain('No file was skipped since the server started.');
    expect(empty).toContain('0 of 0 checked sessions');
    expect(empty).not.toContain('may have carried tokens');
    expect(screen.getAllByRole('table')).toHaveLength(1);
  });

  it('says when what it shows could not be refreshed', () => {
    const text = show({ report: fullReport(), readAtMs: NOW - 600_000, error: 'HTTP 503' });
    expect(text).toContain('Read 10m ago.');
    expect(text).toContain('may be out of date: HTTP 503');
  });
});

describe('useSystemHealth', () => {
  const onAuthRejected = vi.fn();
  let seen: SystemHealth;
  function Probe({ epoch = 0 }: { readonly epoch?: number }) {
    seen = useSystemHealth('secret-token', onAuthRejected, epoch);
    return null;
  }
  const flush = (ms = 0): Promise<void> =>
    act(async () => {
      await vi.advanceTimersByTimeAsync(ms);
    });

  beforeEach(() => {
    onAuthRejected.mockReset();
    vi.useFakeTimers({ now: NOW });
  });

  it('reads on mount and again after each pause, keeping the report a failure follows', async () => {
    fetchMock.mockResolvedValueOnce(jsonResponse(200, BARE));
    render(<Probe />);
    await flush();
    expect(seen).toEqual({ report: BARE, readAtMs: NOW, error: null });

    fetchMock.mockResolvedValueOnce(jsonResponse(500, {}));
    await flush(SYSTEM_HEALTH_POLL_MS);
    expect(seen.report).toEqual(BARE);
    expect(seen.readAtMs).toBe(NOW);
    expect(seen.error).not.toBeNull();

    fetchMock.mockResolvedValueOnce(jsonResponse(200, fullReport()));
    await flush(SYSTEM_HEALTH_POLL_MS);
    expect(seen.report).toEqual(fullReport());
    expect(seen.error).toBeNull();
    expect(fetchMock).toHaveBeenCalledTimes(3);
  });

  it('reports a refused token and stops asking', async () => {
    fetchMock.mockResolvedValue(jsonResponse(401, {}));
    render(<Probe />);
    await flush();
    await flush(SYSTEM_HEALTH_POLL_MS * 2);
    expect(onAuthRejected).toHaveBeenCalledTimes(1);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('reads again on a new epoch and stops on unmount', async () => {
    fetchMock.mockImplementation(() => Promise.resolve(jsonResponse(200, BARE)));
    const { rerender, unmount } = render(<Probe />);
    await flush();
    rerender(<Probe epoch={1} />);
    await flush();
    expect(fetchMock).toHaveBeenCalledTimes(2);
    unmount();
    await flush(SYSTEM_HEALTH_POLL_MS * 2);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('ignores a refusal that lands after unmount', async () => {
    fetchMock.mockResolvedValue(jsonResponse(401, {}));
    const { unmount } = render(<Probe />);
    unmount();
    await flush();
    expect(onAuthRejected).not.toHaveBeenCalled();
  });
});
