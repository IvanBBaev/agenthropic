/**
 * What the health report says, in words (SYS-1). Pure: a report and the moment
 * it was read go in, facts come out.
 *
 * The contract makes an absent field an answer of its own - the server did not
 * ask - so no function here turns absence into a zero or into "fine". It reads
 * `not reported`, in the quiet tone, and never in the green one.
 */
import type { FormatDriftDto, HealthDto } from '../../dto';
import {
  AHEAD_OF_CLOCK,
  formatDuration,
  formatRelativeTime,
  impossibleCountText,
  isImpossibleCount,
  quoteRawValue,
  UNREADABLE_TIMESTAMP,
} from '../../format';

export type FactTone = 'ok' | 'quiet' | 'warn' | 'error';

export interface SystemFact {
  readonly id: 'ingest' | 'corpus' | 'backup' | 'hooks' | 'retention';
  readonly label: string;
  readonly value: string;
  readonly tone: FactTone;
  /** The explanation the System view prints beside the value. */
  readonly detail: string;
}

export const NOT_REPORTED = 'not reported';

/**
 * A finished pass older than this is called late. The poll interval is a server
 * setting the report does not carry (3 s by default, stretched up to tenfold by
 * the back-off), so the line sits well past any ordinary gap.
 */
export const TICK_LATE_MS = 5 * 60_000;

/** The backup is daily; an hour of grace keeps the due one from raising a warning. */
export const BACKUP_LATE_SECONDS = 25 * 60 * 60;

/** A count as printed: the figure, or why it cannot be one. */
export function countText(count: number): string {
  return isImpossibleCount(count) ? impossibleCountText(count) : String(count);
}

/** True unless the count is a plain zero - an unreadable count is not "nothing". */
export function isNotable(count: number): boolean {
  return count > 0 || isImpossibleCount(count);
}

function ingestFact(report: HealthDto, readAtMs: number): SystemFact {
  const base = { id: 'ingest', label: 'last ingest pass' } as const;
  if (report.status === 'replaying' || report.ingest === 'replaying') {
    return {
      ...base,
      value: 'replaying the corpus',
      tone: 'quiet',
      detail: 'The server is still reading the transcripts in; figures are incomplete until then.',
    };
  }
  if (report.lastTickAt === undefined) {
    return {
      ...base,
      value: NOT_REPORTED,
      tone: 'quiet',
      detail: 'No pass has finished yet, or this server runs with ingest off.',
    };
  }
  const value = String(formatRelativeTime(report.lastTickAt, readAtMs));
  if (value === UNREADABLE_TIMESTAMP || value === AHEAD_OF_CLOCK) {
    return {
      ...base,
      value,
      tone: 'warn',
      detail: `The server sent ${quoteRawValue(report.lastTickAt)}, so its age cannot be told.`,
    };
  }
  const late = readAtMs - Date.parse(report.lastTickAt) > TICK_LATE_MS;
  return {
    ...base,
    value,
    tone: late ? 'warn' : 'ok',
    detail: late
      ? 'No pass has finished for over five minutes: the watcher may have stopped, and new activity may be missing.'
      : 'The watcher is reading the transcripts.',
  };
}

const CORPUS_TROUBLES: ReadonlyMap<string, readonly [value: string, detail: string]> = new Map([
  ['read-error', ['read error', 'The transcript folder or a file in it could not be read.']],
  ['no-corpus-root', ['folder not found', 'The transcript folder does not exist.']],
  [
    'db-unavailable',
    [
      'database not writable',
      'The database could not be written - a full disk, an I/O error, or a busy or read-only file. Ingest is paused.',
    ],
  ],
]);

function corpusFact(report: HealthDto): SystemFact {
  const base = { id: 'corpus', label: 'corpus' } as const;
  if (report.corpusTrouble !== undefined) {
    const [value, detail] = CORPUS_TROUBLES.get(report.corpusTrouble) ?? [
      `unrecognised trouble (${quoteRawValue(report.corpusTrouble)})`,
      'The server names a trouble this page does not know.',
    ];
    return { ...base, value, tone: 'error', detail };
  }
  // The server omits the field both when the last pass was clean and when
  // there was no pass; only a finished pass makes the omission good news.
  return report.lastTickAt === undefined
    ? { ...base, value: NOT_REPORTED, tone: 'quiet', detail: 'No finished pass to judge by.' }
    : { ...base, value: 'no trouble', tone: 'ok', detail: 'The last pass read it cleanly.' };
}

function backupFact(report: HealthDto): SystemFact {
  const base = { id: 'backup', label: 'last backup' } as const;
  const age = report.lastBackupAgeSeconds;
  const value =
    age === undefined
      ? NOT_REPORTED
      : isImpossibleCount(age)
        ? 'age unreadable'
        : `${formatDuration(age * 1000)} ago`;
  if (report.lastBackupError !== undefined) {
    return {
      ...base,
      value: `failed (last good: ${age === undefined ? 'none reported' : value})`,
      tone: 'error',
      detail: `The latest attempt failed: ${report.lastBackupError}`,
    };
  }
  if (age === undefined) {
    return {
      ...base,
      value,
      tone: 'quiet',
      detail: 'The server knows of no backup, or takes none.',
    };
  }
  if (report.lastMirrorError !== undefined) {
    return {
      ...base,
      value: `${value}, mirror failed`,
      tone: 'warn',
      detail: `The copy to the mirror folder failed: ${report.lastMirrorError}`,
    };
  }
  if (age <= BACKUP_LATE_SECONDS && !isImpossibleCount(age)) {
    return { ...base, value, tone: 'ok', detail: 'The daily backup is landing.' };
  }
  return {
    ...base,
    value,
    tone: 'warn',
    detail: 'A backup is due every day, and there is no sign that the latest one landed.',
  };
}

function hooksFact(report: HealthDto): SystemFact {
  const base = { id: 'hooks', label: 'hooks' } as const;
  const hooks = report.hookDeliveries;
  if (hooks === undefined) {
    return {
      ...base,
      value: NOT_REPORTED,
      tone: 'quiet',
      detail: 'This server does not count hook deliveries.',
    };
  }
  if (Object.values(hooks).some(isImpossibleCount)) {
    return {
      ...base,
      value: 'counts unreadable',
      tone: 'warn',
      detail: 'The server sent a delivery count that cannot be right.',
    };
  }
  // Counts since boot, so the words say `since start`: hooks that worked this
  // morning and stopped an hour ago look the same here, and `arriving` would
  // claim more than the server knows.
  const arrived = hooks.stored + hooks.duplicate;
  const turnedAway = hooks.unauthorized + hooks.rejected + hooks.failed;
  const detail = `Since the server started: ${String(hooks.stored)} stored, ${String(hooks.duplicate)} repeated, ${String(hooks.unauthorized)} refused for a missing or stale token, ${String(hooks.rejected)} refused as invalid, ${String(hooks.failed)} failed in the server.`;
  if (turnedAway > 0) {
    return arrived > 0
      ? {
          ...base,
          value: `${String(arrived)} arrived since start, ${String(turnedAway)} not accepted`,
          tone: 'warn',
          detail,
        }
      : { ...base, value: 'none accepted', tone: 'error', detail };
  }
  return arrived > 0
    ? { ...base, value: `${String(arrived)} arrived since start`, tone: 'ok', detail }
    : {
        ...base,
        value: 'none arrived since start',
        tone: 'warn',
        detail:
          'No hook has called since the server started. That is normal only while no Claude Code session has run; otherwise the hooks are not installed or cannot reach this server.',
      };
}

/** The four facts of the shell strip, in reading order. */
export function systemFacts(report: HealthDto, readAtMs: number): readonly SystemFact[] {
  return [ingestFact(report, readAtMs), corpusFact(report), backupFact(report), hooksFact(report)];
}

function daysText(days: number): string {
  return `${String(days)} ${days === 1 ? 'day' : 'days'}`;
}

/**
 * How long Claude Code keeps the transcripts (SYS-2). Not one of the four strip
 * facts: it is a setting, not a sign of life, so the strip shows it only as a
 * warning. Only a number that was read is compared with the minimum.
 */
export function retentionFact(report: HealthDto): SystemFact {
  const base = { id: 'retention', label: 'transcripts' } as const;
  const retention = report.transcriptRetention;
  if (retention === undefined) {
    return {
      ...base,
      value: NOT_REPORTED,
      tone: 'quiet',
      detail: 'This server does not say how long Claude Code keeps its transcripts.',
    };
  }
  const { source, days } = retention;
  const minimum = daysText(retention.recommendedMinDays);
  if (days !== undefined) {
    return days < retention.recommendedMinDays
      ? {
          ...base,
          value: `kept only ${daysText(days)}`,
          tone: 'warn',
          detail: `Claude Code deletes transcripts older than ${daysText(days)}, and after that this dashboard can no longer rebuild those sessions from them. To keep them longer, raise cleanupPeriodDays in Claude Code's settings to at least ${minimum}, then restart this server.`,
        }
      : {
          ...base,
          value: `kept ${daysText(days)}`,
          tone: 'ok',
          detail: `Claude Code keeps transcripts for at least the recommended ${minimum}.`,
        };
  }
  if (source === 'default') {
    return {
      ...base,
      value: "not found, Claude Code's default applies",
      tone: 'quiet',
      detail: `cleanupPeriodDays is not set in Claude Code's settings, so Claude Code deletes old transcripts after its own default period. The recommended minimum is ${minimum}.`,
    };
  }
  if (source === 'unreadable') {
    return {
      ...base,
      value: 'setting unreadable',
      tone: 'quiet',
      detail:
        "The server could not read cleanupPeriodDays from Claude Code's settings when it started. Its log says why.",
    };
  }
  return {
    ...base,
    value: `unrecognised source (${quoteRawValue(source)})`,
    tone: 'quiet',
    detail: 'The server names a source this page does not know.',
  };
}

const SKIP_REASONS: ReadonlyMap<string, string> = new Map([
  ['oversize', 'larger than the size limit; its usage is not counted'],
  ['symlink', 'a symbolic link, which is never followed'],
  ['not-regular-file', 'not an ordinary file'],
  ['unreadable', 'could not be read; its usage is not counted'],
  ['empty-agent', 'an agent file with nothing in it yet'],
  ['empty-main', 'a session file with nothing in it yet'],
  ['non-artifact', 'not a transcript'],
  ['duplicate-session', 'a second file for a session already read'],
  ['too-deep', 'a folder nested deeper than the reader goes; nothing in it was read'],
]);

export function skipReasonText(reason: string): string {
  return SKIP_REASONS.get(reason) ?? 'a reason this page does not know';
}

/** A `<name> -> count` map as rows, largest count first, then by name. */
export function countRows(counts: Readonly<Record<string, number>>): readonly [string, number][] {
  return Object.entries(counts).sort(([a, x], [b, y]) => y - x || a.localeCompare(b));
}

export interface DriftFinding {
  readonly version: string;
  readonly kind: string;
  /** The type, key or dimension; `null` for a finding that has no name. */
  readonly name: string | null;
  readonly count: number;
}

/** Every drift count of the census as one flat list, version by version. */
export function driftFindings(drift: FormatDriftDto): readonly DriftFinding[] {
  return Object.entries(drift.byClaudeCodeVersion)
    .sort(([a], [b]) => b.localeCompare(a, 'en', { numeric: true }))
    .flatMap(([version, found]) => {
      const named = (kind: string, counts: Readonly<Record<string, number>>): DriftFinding[] =>
        countRows(counts).map(([name, count]) => ({ version, kind, name, count }));
      return [
        ...named('unknown record type', found.unknownRecordTypes),
        ...named('unknown usage key', found.unknownUsageKeys),
        ...named('usage with no rate', found.unpricedUsage),
        { version, kind: 'record with zero usage', name: null, count: found.zeroUsageRecords },
      ].filter((finding) => isNotable(finding.count));
    });
}
