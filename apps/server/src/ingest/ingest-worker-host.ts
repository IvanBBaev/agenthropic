/**
 * The server's side of ingest in a worker thread: start the thread, relay its
 * messages to the handlers, and answer the synchronous questions of the API
 * from the state it last sent.
 *
 * The thread is not a subprocess and runs one fixed file of this package. It is
 * given the ingest settings and nothing else - in particular not the
 * environment, which holds the dashboard token.
 */
import { Worker } from 'node:worker_threads';
import type { TickOutcome } from './corpus-watcher';
import type { HostIngest, IngestSettings } from './ingest-host';
import type {
  IngestWorkerCommand,
  IngestWorkerMessage,
  IngestWorkerState,
} from './ingest-worker-runtime';

/**
 * How long `stop()` waits for the pass in progress before it ends the thread.
 * Half of the server's shutdown grace. Ending a pass midway loses nothing: its
 * open transaction rolls back and the next boot reads the session again.
 */
export const INGEST_STOP_GRACE_MS = 5_000;

/** The slice of a `Worker` the host uses. */
export interface IngestWorker {
  postMessage(command: IngestWorkerCommand): void;
  on(event: 'message', listener: (message: IngestWorkerMessage) => void): unknown;
  on(event: 'error', listener: (error: Error) => void): unknown;
  on(event: 'exit', listener: (code: number) => void): unknown;
  terminate(): Promise<number>;
}

/** The environment variables the thread gets: where the TypeScript loader caches. */
const WORKER_ENV_KEYS = ['HOME', 'TMPDIR'] as const;

/**
 * Start the thread. It inherits the process's `execArgv`, hence the TypeScript
 * loader the server itself runs under; `execArgv` replaces that where the
 * process has no such loader.
 */
export function spawnIngestWorker(
  settings: IngestSettings,
  execArgv: string[] = process.execArgv,
): IngestWorker {
  return new Worker(new URL('./ingest-worker-entry.ts', import.meta.url), {
    name: 'ingest',
    workerData: settings,
    execArgv,
    env: Object.fromEntries(WORKER_ENV_KEYS.map((key) => [key, process.env[key]])),
  });
}

/** Before the first pass nothing is known to be missing, as for a fresh watcher. */
const INITIAL_STATE: IngestWorkerState = {
  exclusions: { failing: 0, quarantined: 0, stale: 0 },
  rejections: new Map(),
  pollBackoffIntervals: 0,
};

interface RunningWorker {
  worker: IngestWorker;
  /** Settles when the thread has ended, for whatever reason. */
  exited: Promise<void>;
}

interface PendingReplay {
  resolve(outcome: TickOutcome): void;
  reject(error: Error): void;
}

/** A {@link HostIngest} over a worker thread; both parameters are for tests. */
export function createWorkerIngestHost(
  spawn: (settings: IngestSettings) => IngestWorker = spawnIngestWorker,
  stopGraceMs: number = INGEST_STOP_GRACE_MS,
): HostIngest {
  return (settings, handlers) => {
    let state = INITIAL_STATE;
    let running: RunningWorker | null = null;
    let pendingReplay: PendingReplay | null = null;
    let stopping: Promise<void> | null = null;
    let failed = false;

    function onMessage(message: IngestWorkerMessage): void {
      switch (message.kind) {
        case 'state':
          state = message.state;
          break;
        case 'replayed':
          pendingReplay?.resolve(message.outcome);
          pendingReplay = null;
          break;
        case 'fatal':
          handlers.onFatal(new Error(message.message));
          break;
        case 'event':
          handlers.onIngestEvent(message.event);
          break;
        case 'failure':
          handlers.onIngestFailure(message.report);
          break;
        case 'warning':
          handlers.onWarning(message.skipped);
          break;
        case 'collisions':
          handlers.onUsageCollisions(message.collisions);
          break;
        case 'tick-outcome':
          handlers.onTickOutcome(message.outcome);
          break;
        case 'tick-duration':
          handlers.onTickDuration(message.durationMs);
          break;
      }
    }

    /** The thread ended, or is ending, without having been asked to. */
    function onFailure(error: Error): void {
      if (failed) {
        return; // 'exit' always follows 'error'; one report is enough.
      }
      failed = true;
      if (pendingReplay !== null) {
        pendingReplay.reject(error);
        pendingReplay = null;
        return;
      }
      handlers.onCrash(error);
    }

    function spawnWorker(): RunningWorker {
      const spawned = spawn(settings);
      spawned.on('message', onMessage);
      spawned.on('error', (error) => {
        if (stopping === null) {
          onFailure(error);
        } else {
          console.error(`ingest: the worker thread failed while stopping: ${error.message}`);
        }
      });
      const exited = new Promise<void>((resolve) => {
        spawned.on('exit', (code) => {
          resolve();
          if (stopping === null) {
            onFailure(new Error(`the ingest worker thread exited with code ${String(code)}`));
          }
        });
      });
      return { worker: spawned, exited };
    }

    async function stopWorker({ worker, exited }: RunningWorker): Promise<void> {
      pendingReplay?.resolve({ kind: 'stopped' });
      pendingReplay = null;
      worker.postMessage('stop');
      const timer = setTimeout(() => {
        void worker.terminate();
      }, stopGraceMs);
      await exited;
      clearTimeout(timer);
    }

    return {
      replay: () => {
        const spawned = spawnWorker();
        running = spawned;
        return new Promise<TickOutcome>((resolve, reject) => {
          pendingReplay = { resolve, reject };
          spawned.worker.postMessage('replay');
        });
      },
      start: () => {
        running?.worker.postMessage('start');
      },
      stop: () => {
        stopping ??= running === null ? Promise.resolve() : stopWorker(running);
        return stopping;
      },
      exclusions: () => state.exclusions,
      rejectionOf: (sessionId) => state.rejections.get(sessionId),
      pollBackoffIntervals: () => state.pollBackoffIntervals,
    };
  };
}

/** Production: ingest in a worker thread of its own. */
export const hostIngestInWorker: HostIngest = createWorkerIngestHost();
