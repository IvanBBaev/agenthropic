/**
 * WP-U0 - server configuration.
 *
 * The bind host is intentionally NOT configurable: it is the exported
 * constant {@link HOST}. Adding a host option would reopen the all-interfaces
 * exposure this project exists to close (DESIGN.md section 8).
 *
 * The auth token is mandatory: `loadConfig` throws when `DASHBOARD_TOKEN` is
 * unset, so the server can never start without auth.
 *
 * Retention (WP-D10, signed as D3 on 2026-09-08) is configured here too: the
 * three `DASHBOARD_RETENTION_*` numbers the daily timer runs with. There is
 * deliberately no way to express a `token_usage` window - see
 * {@link loadRetentionValues}.
 */
import { isAbsolute } from 'node:path';
import { fileURLToPath } from 'node:url';
import { requireDashboardToken } from '@agenthropic/shared/node';
import { DEFAULT_MAX_FILE_BYTES } from './corpus/fs-port';
import { MAX_RETENTION_DAYS, type SignedRetentionValues } from './retention/policy';

/** The one and only bind host. Loopback, constant, no configuration path. */
export const HOST = '127.0.0.1';

/**
 * Not 4317: that is the OpenTelemetry OTLP/gRPC port, and Claude Code's own
 * telemetry export (or a local collector) would collide with it.
 * hooks/install.mjs carries the same default and a test keeps them equal.
 */
export const DEFAULT_PORT = 7341;
export const DEFAULT_DB_PATH = 'data/agenthropic.db';
/**
 * Built SPA directory served by the single-port server (`DASHBOARD_WEB_ROOT`).
 *
 * Resolved from `import.meta.url`, NOT from `process.cwd()`. The dashboard is
 * started from wherever the operator happens to stand - a cwd-relative default
 * would serve the UI only when the server was launched from the repository
 * root, and would silently answer "not built" everywhere else. Anchoring on the
 * module's own URL makes the default a property of the installation, not of the
 * shell. This file lives at `apps/server/src/`, so `../../web/dist` is
 * `apps/web/dist`; the server runs straight from TypeScript source under tsx
 * (there is deliberately no JS emit step for `apps/server`), so that relative
 * hop is the same at every start.
 */
export const DEFAULT_WEB_ROOT = fileURLToPath(new URL('../../web/dist', import.meta.url));
/** Tail-follow poll cadence (WP-IN5). PROVISIONAL (LABEL-ME) — not yet ratified. */
export const DEFAULT_POLL_INTERVAL_MS = 3000;

/** Node's timer ceiling: a larger `setInterval` delay is silently clamped to 1 ms. */
const MAX_TIMER_DELAY_MS = 2_147_483_647;
/** Missing-Stop watchdog inactivity window (WP-IN12). PROVISIONAL (LABEL-ME). */
export const DEFAULT_WATCHDOG_MINUTES = 10;
/**
 * Retention (WP-D10, values signed as D3 on 2026-09-08): `events` rows older
 * than 90 days expire, backup files older than 30 days expire behind a floor
 * of the 7 newest, and `token_usage` is never pruned in v1.0. `0` on either
 * window switches that prune off. The daily backup timer runs the policy
 * after each successful backup - see `index.ts`.
 */
export const DEFAULT_RETENTION_EVENTS_DAYS = 90;
export const DEFAULT_RETENTION_BACKUP_DAYS = 30;
export const DEFAULT_RETENTION_BACKUP_KEEP_MIN = 7;

/** Bytes per MiB — `DASHBOARD_MAX_FILE_MIB` is given in whole MiB. */
const MIB = 1024 * 1024;
/**
 * Ceiling for `DASHBOARD_MAX_FILE_MIB`. Not a memory limit (a file over
 * `WHOLE_FILE_MAX_BYTES` is read in chunks and condensed) but a time one: a read
 * is synchronous, and a few GiB already hold the server up for about a minute.
 */
export const MAX_FILE_MIB_CEILING = 4096;

/** Pino levels accepted by `DASHBOARD_LOG_LEVEL`; 'silent' turns logging off. */
export const LOG_LEVELS = ['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent'] as const;
export type LogLevel = (typeof LOG_LEVELS)[number];
/**
 * R11 / OPS-6: 'warn' by default, so a daemon's log carries failures and
 * nothing per request. 'info' adds one line per request (token redacted).
 */
export const DEFAULT_LOG_LEVEL: LogLevel = 'warn';

export interface ServerConfig {
  /** Mandatory dashboard auth token. Never logged, never persisted. */
  readonly token: string;
  readonly port: number;
  readonly dbPath: string;
  /**
   * Corpus ingest master switch (`DASHBOARD_INGEST`). ON by default; tests
   * boot with `DASHBOARD_INGEST=0` so they never touch the real corpus.
   */
  readonly ingestEnabled: boolean;
  /**
   * Corpus root override (`CLAUDE_PROJECTS_DIR`); `null` means the canonical
   * `~/.claude/projects` (resolved later by the corpus adapter).
   */
  readonly corpusRoot: string | null;
  /** Tail-follow poll interval (`DASHBOARD_POLL_INTERVAL_MS`). */
  readonly pollIntervalMs: number;
  /** Watchdog inactivity window in minutes (`DASHBOARD_WATCHDOG_MINUTES`). */
  readonly watchdogMinutes: number;
  /**
   * Directory holding the built SPA (`DASHBOARD_WEB_ROOT`), served from the
   * same loopback origin as /api. Never `null`: a missing directory is a
   * runtime condition the static handler reports as "not built yet", not a
   * reason to have no value here.
   */
  readonly webRoot: string;
  /**
   * Extra browser origins admitted by the /api/stream same-origin check
   * (`DASHBOARD_ALLOWED_ORIGINS`, C-2). Empty by default, which is exactly the
   * loopback-only check. It exists for a tunnel or `tailscale serve` front end
   * whose browser-visible origin differs from the socket's loopback port; it
   * never changes the bind host and never relaxes the token gate.
   */
  readonly allowedOrigins: readonly string[];
  /**
   * The signed retention numbers (`DASHBOARD_RETENTION_EVENTS_DAYS`,
   * `DASHBOARD_RETENTION_BACKUP_DAYS`, `DASHBOARD_RETENTION_BACKUP_KEEP_MIN`).
   * There is no `token_usage` window: v1.0 never prunes cost ground truth.
   */
  readonly retention: SignedRetentionValues;
  /**
   * Alerts config file (`DASHBOARD_ALERTS_CONFIG`, v2.0 AD-1). `null` - the
   * default - means alerting is OFF: no rules engine, no delivery loop, and no
   * outbound request from this process at all. The path must be absolute so
   * the alert surface never depends on the directory the server started in.
   */
  readonly alertsConfigPath: string | null;
  /**
   * Second home for every daily backup (`DASHBOARD_BACKUP_MIRROR_DIR`, OPS-17):
   * a Time Machine volume, a NAS mount, another disk. `null` - the default -
   * means no mirror. The path must be absolute; the directory is never
   * created (see `db/backup-mirror.ts`).
   */
  readonly backupMirrorDir: string | null;
  /** Server log level (`DASHBOARD_LOG_LEVEL`), default {@link DEFAULT_LOG_LEVEL}. */
  readonly logLevel: LogLevel;
  /**
   * Per-file corpus read cap in bytes (`DASHBOARD_MAX_FILE_MIB`, R14), default
   * {@link DEFAULT_MAX_FILE_BYTES}. A larger file is skipped as `oversize`; an
   * oversize MAIN transcript leaves its session ingested and marked `partial`.
   */
  readonly maxFileBytes: number;
}

/**
 * Load configuration from an environment map. Throws when `DASHBOARD_TOKEN`
 * is missing/too short (via `requireDashboardToken`) or when any numeric /
 * boolean variable carries an unparseable value.
 */
export function loadConfig(env: Record<string, string | undefined>): ServerConfig {
  const token = requireDashboardToken(env);
  const port = parsePort(env['DASHBOARD_PORT']);
  const dbPath = parseDbPath(env['DASHBOARD_DB_PATH']);
  const ingestEnabled = parseIngestEnabled(env['DASHBOARD_INGEST']);
  const corpusRoot = parseCorpusRoot(env['CLAUDE_PROJECTS_DIR']);
  const pollIntervalMs = parsePositiveInt(
    'DASHBOARD_POLL_INTERVAL_MS',
    env['DASHBOARD_POLL_INTERVAL_MS'],
    DEFAULT_POLL_INTERVAL_MS,
    MAX_TIMER_DELAY_MS,
  );
  const watchdogMinutes = parsePositiveInt(
    'DASHBOARD_WATCHDOG_MINUTES',
    env['DASHBOARD_WATCHDOG_MINUTES'],
    DEFAULT_WATCHDOG_MINUTES,
  );
  const webRoot = parseWebRoot(env['DASHBOARD_WEB_ROOT']);
  const allowedOrigins = parseAllowedOrigins(env['DASHBOARD_ALLOWED_ORIGINS']);
  const retention = loadRetentionValues(env);
  const alertsConfigPath = parseAlertsConfigPath(env['DASHBOARD_ALERTS_CONFIG']);
  const backupMirrorDir = parseBackupMirrorDir(env['DASHBOARD_BACKUP_MIRROR_DIR']);
  const logLevel = parseLogLevel(env['DASHBOARD_LOG_LEVEL']);
  const maxFileBytes =
    parsePositiveInt(
      'DASHBOARD_MAX_FILE_MIB',
      env['DASHBOARD_MAX_FILE_MIB'],
      DEFAULT_MAX_FILE_BYTES / MIB,
      MAX_FILE_MIB_CEILING,
    ) * MIB;
  return {
    token,
    port,
    dbPath,
    ingestEnabled,
    corpusRoot,
    pollIntervalMs,
    watchdogMinutes,
    webRoot,
    allowedOrigins,
    retention,
    alertsConfigPath,
    backupMirrorDir,
    logLevel,
    maxFileBytes,
  };
}

export function parsePort(raw: string | undefined): number {
  if (raw === undefined || raw === '') {
    return DEFAULT_PORT;
  }
  const port = parseDigits(raw);
  if (!(port <= 65535)) {
    throw new Error(`Invalid DASHBOARD_PORT "${raw}": expected an integer between 0 and 65535.`);
  }
  return port;
}

/** Unset/empty/'1'/'true' → on; '0'/'false' → off; anything else is a config error. */
function parseIngestEnabled(raw: string | undefined): boolean {
  if (raw === undefined || raw === '' || raw === '1' || raw === 'true') {
    return true;
  }
  if (raw === '0' || raw === 'false') {
    return false;
  }
  throw new Error(`Invalid DASHBOARD_INGEST "${raw}": expected 1/true/0/false.`);
}

/**
 * Empty counts as unset. `better-sqlite3` opens `''` as an anonymous temporary
 * database, so an accidental `DASHBOARD_DB_PATH=` would silently discard every
 * row at exit and put the backups under a cwd-relative directory.
 */
function parseDbPath(raw: string | undefined): string {
  return raw === undefined || raw === '' ? DEFAULT_DB_PATH : raw;
}

/** Empty string counts as unset — an accidental `CLAUDE_PROJECTS_DIR=` must not mean cwd. */
function parseCorpusRoot(raw: string | undefined): string | null {
  return raw === undefined || raw === '' ? null : raw;
}

/** Same house rule: empty counts as unset (alerting off); a relative path fails the boot. */
function parseAlertsConfigPath(raw: string | undefined): string | null {
  if (raw === undefined || raw === '') {
    return null;
  }
  if (!isAbsolute(raw)) {
    throw new Error(`Invalid DASHBOARD_ALERTS_CONFIG "${raw}": expected an absolute path.`);
  }
  return raw;
}

/** Same house rule: empty counts as unset (no mirror); a relative path fails the boot. */
function parseBackupMirrorDir(raw: string | undefined): string | null {
  if (raw === undefined || raw === '') {
    return null;
  }
  if (!isAbsolute(raw)) {
    throw new Error(`Invalid DASHBOARD_BACKUP_MIRROR_DIR "${raw}": expected an absolute path.`);
  }
  return raw;
}

/**
 * Same house rule: empty counts as unset. An accidental `DASHBOARD_WEB_ROOT=`
 * must fall back to the built-in default, never to `''` — which `path.resolve`
 * would turn into the current working directory, i.e. serving whatever
 * directory the operator happened to start the process from.
 */
function parseWebRoot(raw: string | undefined): string {
  return raw === undefined || raw === '' ? DEFAULT_WEB_ROOT : raw;
}

/**
 * Comma-separated origins, whitespace around entries trimmed; empty counts as
 * unset (no extra origins). Every entry must already be the exact serialized
 * origin a browser sends - an http: or https: scheme, lower-case host, no default port,
 * no path, no trailing slash, no credentials - because the stream check
 * compares strings verbatim: an entry that is not canonical would never match
 * and fail silently, so it fails the boot instead. `*` and `null` cannot pass.
 */
function parseAllowedOrigins(raw: string | undefined): readonly string[] {
  if (raw === undefined || raw === '') {
    return [];
  }
  return raw.split(',').map((part) => {
    const entry = part.trim();
    if (!isSerializedHttpOrigin(entry)) {
      throw new Error(
        `Invalid DASHBOARD_ALLOWED_ORIGINS entry "${entry}": expected a comma-separated list of ` +
          'exact http(s) origins such as https://host.example (no path, no trailing slash).',
      );
    }
    return entry;
  });
}

function isSerializedHttpOrigin(entry: string): boolean {
  let url: URL;
  try {
    url = new URL(entry);
  } catch {
    return false;
  }
  return (url.protocol === 'http:' || url.protocol === 'https:') && url.origin === entry;
}

/**
 * The three signed retention numbers (D3). The windows are non-negative
 * integers with `0` as the off switch; the floor is a positive integer,
 * because a floor of zero is no floor (and the policy validator refuses it).
 *
 * `DASHBOARD_RETENTION_TOKEN_USAGE_DAYS` is refused outright when set: the
 * server's policy cannot prune `token_usage` in v1.0, and an operator who set
 * the variable expecting it to must hear that at boot, not discover it from a
 * table that never shrinks. The other `DASHBOARD_RETENTION_*` variables belong
 * to the library loader in `retention/policy.ts` and are not read here: the
 * backup directory is derived from `DASHBOARD_DB_PATH`.
 */
function loadRetentionValues(env: Record<string, string | undefined>): SignedRetentionValues {
  const tokenUsageDays = env['DASHBOARD_RETENTION_TOKEN_USAGE_DAYS'];
  if (tokenUsageDays !== undefined && tokenUsageDays !== '') {
    throw new Error(
      'DASHBOARD_RETENTION_TOKEN_USAGE_DAYS is set, but token_usage is never pruned in v1.0 ' +
        '(D3): those rows are the ground truth behind every reported dollar. Unset it.',
    );
  }
  return {
    eventsDays: parseNonNegativeInt(
      'DASHBOARD_RETENTION_EVENTS_DAYS',
      env['DASHBOARD_RETENTION_EVENTS_DAYS'],
      DEFAULT_RETENTION_EVENTS_DAYS,
      MAX_RETENTION_DAYS,
    ),
    backupDays: parseNonNegativeInt(
      'DASHBOARD_RETENTION_BACKUP_DAYS',
      env['DASHBOARD_RETENTION_BACKUP_DAYS'],
      DEFAULT_RETENTION_BACKUP_DAYS,
      MAX_RETENTION_DAYS,
    ),
    backupKeepMinimum: parsePositiveInt(
      'DASHBOARD_RETENTION_BACKUP_KEEP_MIN',
      env['DASHBOARD_RETENTION_BACKUP_KEEP_MIN'],
      DEFAULT_RETENTION_BACKUP_KEEP_MIN,
    ),
  };
}

/**
 * Plain decimal digits only, as a safe integer; `NaN` for anything else.
 * `Number()` alone is far too lenient for config: it reads whitespace as `0`
 * and accepts hex, exponent, sign and decimal-point forms.
 */
function parseDigits(raw: string): number {
  return /^\d+$/.test(raw) && Number.isSafeInteger(Number(raw)) ? Number(raw) : Number.NaN;
}

function parsePositiveInt(
  name: string,
  raw: string | undefined,
  fallback: number,
  max: number = Number.MAX_SAFE_INTEGER,
): number {
  if (raw === undefined || raw === '') {
    return fallback;
  }
  const value = parseDigits(raw);
  if (!(value > 0 && value <= max)) {
    throw new Error(`Invalid ${name} "${raw}": expected a positive integer up to ${max}.`);
  }
  return value;
}

/** Like {@link parsePositiveInt}, but `0` is a legal value - the off switch. */
function parseNonNegativeInt(
  name: string,
  raw: string | undefined,
  fallback: number,
  max: number,
): number {
  if (raw === undefined || raw === '') {
    return fallback;
  }
  const value = parseDigits(raw);
  if (!(value <= max)) {
    throw new Error(
      `Invalid ${name} "${raw}": expected a non-negative integer (0 disables) up to ${String(max)}.`,
    );
  }
  return value;
}

function parseLogLevel(raw: string | undefined): LogLevel {
  if (raw === undefined || raw === '') {
    return DEFAULT_LOG_LEVEL;
  }
  const level = LOG_LEVELS.find((candidate) => candidate === raw);
  if (level === undefined) {
    throw new Error(
      `Invalid DASHBOARD_LOG_LEVEL "${raw}": expected one of ${LOG_LEVELS.join('/')}.`,
    );
  }
  return level;
}
