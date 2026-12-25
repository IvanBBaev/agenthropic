/**
 * Where the corpus ingest runs, behind one interface.
 *
 * Reading, parsing and projecting a changed session is synchronous work: a
 * large transcript takes seconds, and on the server's own thread every request
 * waits for it. The running server therefore hosts the watcher in a worker
 * thread (`ingest-worker-host.ts`). `start()` called as a library hosts it in
 * the calling thread, over the caller's own connection.
 *
 * Both hosts build the watcher with {@link createIngestWatcher}, so they cannot
 * differ in what is ingested - only in which thread does it.
 */
import type { CorpusFs, SkippedFile } from '../corpus/fs-port';
import type { SqliteDatabase } from '../db/connection';
import { createIngestFailureStore } from '../db/ingest-failures';
import { loadPricing } from '../db/pricing';
import { createReplayCheckpointStore } from '../db/replay-checkpoints';
import { runStartupReplay } from '../ops/startup-replay';
import {
  createCorpusWatcher,
  REPLAY_MAX_BYTES_PER_PASS,
  REPLAY_MAX_SESSIONS_PER_PASS,
  type CorpusWatcher,
  type IngestExclusions,
  type IngestFailureReport,
  type IngestRejection,
  type TickOutcome,
} from './corpus-watcher';
import type { IngestEvent } from './ingest-events';

/**
 * Everything the ingest loop is configured with. Plain data, because it crosses
 * a thread boundary; it carries no secret - the ingest loop needs none.
 */
export interface IngestSettings {
  readonly dbPath: string;
  /** Configured corpus root, or null for the default under the home directory. */
  readonly corpusRoot: string | null;
  /** `DASHBOARD_INSTANCE`, as set. */
  readonly instance: string | undefined;
  readonly maxFileBytes: number;
  readonly intervalMs: number;
  readonly watchdogThresholdMs: number;
}

/** What the ingest loop reports; always called on the server's thread. */
export interface IngestHandlers {
  /** A containment violation. The watcher has already stopped itself. */
  onFatal(error: Error): void;
  onIngestEvent(event: IngestEvent): void;
  onIngestFailure(report: IngestFailureReport): void;
  onWarning(skipped: SkippedFile): void;
  onUsageCollisions(collisions: number): void;
  /** Outcome of every scheduled pass; the replay returns its own. */
  onTickOutcome(outcome: TickOutcome): void;
  onTickDuration(durationMs: number): void;
  /**
   * The thread running the ingest loop died after the replay. Nothing ingests
   * any more, so the process must not go on serving totals that stopped moving.
   */
  onCrash(error: Error): void;
}

export interface IngestHost {
  /** Run the startup replay to its end; rejects when the ingest loop dies in it. */
  replay(): Promise<TickOutcome>;
  /** Begin the scheduled poll. */
  start(): void;
  /** Stop for good; resolves once nothing of the ingest loop runs any more. */
  stop(): Promise<void>;
  exclusions(): IngestExclusions;
  rejectionOf(sessionId: string): IngestRejection | undefined;
  pollBackoffIntervals(): number;
}

/** The calling thread's own resources, for a host that ingests on it. */
export interface LocalIngestResources {
  readonly db: SqliteDatabase;
  readonly fs: CorpusFs;
}

export type HostIngest = (
  settings: IngestSettings,
  handlers: IngestHandlers,
  local: LocalIngestResources,
) => IngestHost;

/** The one place the corpus watcher is wired for production. */
export function createIngestWatcher(
  settings: IngestSettings,
  handlers: Omit<IngestHandlers, 'onCrash'>,
  { db, fs }: LocalIngestResources,
): CorpusWatcher {
  return createCorpusWatcher({
    db,
    // M-15: incremental transcript reads - a poll pass costs O(new bytes), not
    // O(corpus bytes). The decorator only ever falls back to the same full read
    // the bare adapter would have done.
    fs,
    limits: { maxFileBytes: settings.maxFileBytes },
    // A RESOLVER, not a snapshot: the watcher re-reads the pricing table every
    // pass, so seeding a missing model row unblocks parked sessions without a
    // restart (review M-2).
    pricing: () => loadPricing(db),
    // Minimal env hygiene: the watcher sees ONLY the two variables it resolves,
    // with config as the single source of truth for the root.
    env: {
      CLAUDE_PROJECTS_DIR: settings.corpusRoot ?? undefined,
      DASHBOARD_INSTANCE: settings.instance,
    },
    intervalMs: settings.intervalMs,
    watchdogThresholdMs: settings.watchdogThresholdMs,
    // OPS-21: the monotonic reference that tells a sleep/NTP jump of the wall
    // clock apart from real silence.
    monoMs: () => performance.now(),
    // WP-IN10 replay checkpoint: the boot re-reads only what changed while the
    // process was down. Correctness does not depend on it - the store hands
    // back a fingerprint only for a session whose row is still present, and
    // degrades to an empty map (a full replay) on any doubt.
    checkpoints: createReplayCheckpointStore(db),
    // ARC-5: the retry budget survives a restart, so the exclusion counts and
    // the per-session 409 are right from the first request after boot.
    // Best-effort like the checkpoint: a store fault boots an empty budget.
    failures: createIngestFailureStore(db),
    onFatal: handlers.onFatal,
    onIngestEvent: handlers.onIngestEvent,
    onIngestFailure: handlers.onIngestFailure,
    onWarning: handlers.onWarning,
    onUsageCollisions: handlers.onUsageCollisions,
    onTickOutcome: handlers.onTickOutcome,
    onTickDuration: handlers.onTickDuration,
  });
}

/** The startup replay as every host runs it: capped passes, one boot summary. */
export function replayCorpus(watcher: Pick<CorpusWatcher, 'tick'>): Promise<TickOutcome> {
  return runStartupReplay(watcher, {
    maxSessionsPerPass: REPLAY_MAX_SESSIONS_PER_PASS,
    maxBytesPerPass: REPLAY_MAX_BYTES_PER_PASS,
  });
}

/** Ingest on the calling thread. There is no second thread, so no crash to report. */
export const hostIngestInProcess: HostIngest = (settings, handlers, local) => {
  const watcher = createIngestWatcher(settings, handlers, local);
  return {
    replay: () => replayCorpus(watcher),
    start: () => {
      watcher.start();
    },
    stop: () => {
      watcher.stop();
      return Promise.resolve();
    },
    exclusions: () => watcher.exclusions(),
    rejectionOf: (sessionId) => watcher.rejectionOf(sessionId),
    pollBackoffIntervals: () => watcher.pollBackoffIntervals(),
  };
};
