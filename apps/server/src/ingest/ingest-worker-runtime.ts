/**
 * The worker-thread side of the ingest host: the same watcher as in-process,
 * over a database connection and a transcript cache of its own, reporting
 * through messages. See `ingest-worker-host.ts` for the server's side.
 */
import type { SkippedFile } from '../corpus/fs-port';
import { nodeCorpusFs } from '../corpus/node-corpus-fs';
import { createTailCachingFs } from '../corpus/tail-cache';
import { openDatabase } from '../db/connection';
import type {
  IngestExclusions,
  IngestFailureReport,
  IngestRejection,
  TickOutcome,
} from './corpus-watcher';
import type { IngestEvent } from './ingest-events';
import { createIngestWatcher, replayCorpus, type IngestSettings } from './ingest-host';

export type IngestWorkerCommand = 'replay' | 'start' | 'stop';

/**
 * What the server answers synchronously about the ingest loop. A request cannot
 * ask the other thread, so the worker sends this after every pass.
 */
export interface IngestWorkerState {
  readonly exclusions: IngestExclusions;
  readonly rejections: ReadonlyMap<string, IngestRejection>;
  readonly pollBackoffIntervals: number;
}

export type IngestWorkerMessage =
  | { readonly kind: 'state'; readonly state: IngestWorkerState }
  | { readonly kind: 'replayed'; readonly outcome: TickOutcome }
  | { readonly kind: 'fatal'; readonly message: string }
  | { readonly kind: 'event'; readonly event: IngestEvent }
  | { readonly kind: 'failure'; readonly report: IngestFailureReport }
  | { readonly kind: 'warning'; readonly skipped: SkippedFile }
  | { readonly kind: 'collisions'; readonly collisions: number }
  | { readonly kind: 'tick-outcome'; readonly outcome: TickOutcome }
  | { readonly kind: 'tick-duration'; readonly durationMs: number };

/** The slice of a `MessagePort` the runtime uses. */
export interface IngestWorkerPort {
  postMessage(message: IngestWorkerMessage): void;
  on(event: 'message', listener: (command: IngestWorkerCommand) => void): unknown;
  close(): void;
}

/**
 * Serve ingest commands from `port` until 'stop'. Errors are not caught here:
 * an uncaught one ends the thread, which is how the server learns of it.
 */
export function runIngestWorker(port: IngestWorkerPort, settings: IngestSettings): void {
  const db = openDatabase(settings.dbPath);
  let stopped = false;
  const watcher = createIngestWatcher(
    settings,
    {
      onFatal: (error) => {
        port.postMessage({ kind: 'fatal', message: error.message });
      },
      onIngestEvent: (event) => {
        port.postMessage({ kind: 'event', event });
      },
      onIngestFailure: (report) => {
        port.postMessage({ kind: 'failure', report });
      },
      onWarning: (skipped) => {
        port.postMessage({ kind: 'warning', skipped });
      },
      onUsageCollisions: (collisions) => {
        port.postMessage({ kind: 'collisions', collisions });
      },
      onTickOutcome: (outcome) => {
        // State first: whoever reacts to the outcome reads the matching state.
        postState();
        port.postMessage({ kind: 'tick-outcome', outcome });
      },
      onTickDuration: (durationMs) => {
        port.postMessage({ kind: 'tick-duration', durationMs });
      },
    },
    { db, fs: createTailCachingFs(nodeCorpusFs()) },
  );

  function postState(): void {
    port.postMessage({
      kind: 'state',
      state: {
        exclusions: watcher.exclusions(),
        rejections: watcher.rejections(),
        pollBackoffIntervals: watcher.pollBackoffIntervals(),
      },
    });
  }

  async function replay(): Promise<void> {
    const outcome = await replayCorpus({
      tick: (options) => {
        const pass = watcher.tick(options);
        // A stop between two passes has closed the database already.
        if (!stopped) {
          postState();
        }
        return pass;
      },
    });
    port.postMessage({ kind: 'replayed', outcome });
  }

  port.on('message', (command) => {
    switch (command) {
      case 'replay':
        void replay();
        break;
      case 'start':
        watcher.start();
        break;
      case 'stop':
        stopped = true;
        watcher.stop();
        db.close();
        // The last thing keeping the thread alive; it exits by itself.
        port.close();
        break;
    }
  });
}
