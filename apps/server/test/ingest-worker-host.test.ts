/**
 * The server's side of ingest in a worker thread: what it relays, what it
 * answers from the replicated state, and what it does when the thread dies.
 * A scripted worker drives every arm; the last suite runs the real thread.
 */
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { TickOutcome } from '../src/ingest/corpus-watcher';
import type {
  IngestHandlers,
  IngestSettings,
  LocalIngestResources,
} from '../src/ingest/ingest-host';
import {
  createWorkerIngestHost,
  spawnIngestWorker,
  type IngestWorker,
} from '../src/ingest/ingest-worker-host';
import type { IngestWorkerCommand, IngestWorkerMessage } from '../src/ingest/ingest-worker-runtime';
import { createTempCorpus, type TempCorpus } from './ingest-corpus-fixture';
import { poisonLines, REFUSED_REASON } from './helpers';

const SETTINGS: IngestSettings = {
  dbPath: '/nowhere/agent.db',
  corpusRoot: null,
  instance: undefined,
  maxFileBytes: 1,
  intervalMs: 1,
  watchdogThresholdMs: 1,
};
/** The worker host never touches the caller's connection or file system. */
const NO_LOCAL = {} as LocalIngestResources;
const UNCHANGED: TickOutcome = { kind: 'unchanged' };

function recordingHandlers() {
  return {
    onFatal: vi.fn<IngestHandlers['onFatal']>(),
    onIngestEvent: vi.fn<IngestHandlers['onIngestEvent']>(),
    onIngestFailure: vi.fn<IngestHandlers['onIngestFailure']>(),
    onWarning: vi.fn<IngestHandlers['onWarning']>(),
    onUsageCollisions: vi.fn<IngestHandlers['onUsageCollisions']>(),
    onTickOutcome: vi.fn<IngestHandlers['onTickOutcome']>(),
    onTickDuration: vi.fn<IngestHandlers['onTickDuration']>(),
    onCrash: vi.fn<IngestHandlers['onCrash']>(),
  };
}

/** A worker whose thread is this test. */
class ScriptedWorker implements IngestWorker {
  readonly commands: IngestWorkerCommand[] = [];
  terminated = 0;
  readonly #listeners = new Map<string, (value: never) => void>();

  postMessage(command: IngestWorkerCommand): void {
    this.commands.push(command);
  }
  on(event: string, listener: (value: never) => void): this {
    this.#listeners.set(event, listener);
    return this;
  }
  terminate(): Promise<number> {
    this.terminated += 1;
    this.emit('exit', 1);
    return Promise.resolve(1);
  }
  emit(event: 'error' | 'exit' | 'message', value: unknown): void {
    this.#listeners.get(event)?.(value as never);
  }
  send(message: IngestWorkerMessage): void {
    this.emit('message', message);
  }
}

function scriptedHost(stopGraceMs?: number) {
  const worker = new ScriptedWorker();
  const spawn = vi.fn<(settings: IngestSettings) => IngestWorker>(() => worker);
  const handlers = recordingHandlers();
  const host = createWorkerIngestHost(spawn, stopGraceMs)(SETTINGS, handlers, NO_LOCAL);
  return { worker, spawn, handlers, host };
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe('worker ingest host: relaying', () => {
  it('starts the thread with the replay and resolves with its outcome', async () => {
    const { worker, spawn, handlers, host } = scriptedHost();
    expect(spawn).not.toHaveBeenCalled();

    const replay = host.replay();
    expect(spawn).toHaveBeenCalledExactlyOnceWith(SETTINGS);
    expect(worker.commands).toEqual(['replay']);
    worker.send({ kind: 'replayed', outcome: UNCHANGED });

    await expect(replay).resolves.toEqual(UNCHANGED);
    host.start();
    expect(worker.commands).toEqual(['replay', 'start']);
    expect(handlers.onCrash).not.toHaveBeenCalled();
  });

  it('hands every report to its handler', () => {
    const { worker, handlers, host } = scriptedHost();
    void host.replay();
    const event = {
      type: 'agent-status-changed',
      sessionId: 's',
      agentId: 'a',
      oldStatus: null,
      newStatus: 'completed',
    } as const;
    const report = { sessionId: 's', reason: 'r', attempt: 1, willRetry: true };
    const skipped = { path: 'p', reason: 'oversize' } as never;

    worker.send({ kind: 'fatal', message: 'escaped' });
    worker.send({ kind: 'event', event });
    worker.send({ kind: 'failure', report });
    worker.send({ kind: 'warning', skipped });
    worker.send({ kind: 'collisions', collisions: 3 });
    worker.send({ kind: 'tick-outcome', outcome: UNCHANGED });
    worker.send({ kind: 'tick-duration', durationMs: 12 });

    expect(handlers.onFatal).toHaveBeenCalledExactlyOnceWith(new Error('escaped'));
    expect(handlers.onIngestEvent).toHaveBeenCalledExactlyOnceWith(event);
    expect(handlers.onIngestFailure).toHaveBeenCalledExactlyOnceWith(report);
    expect(handlers.onWarning).toHaveBeenCalledExactlyOnceWith(skipped);
    expect(handlers.onUsageCollisions).toHaveBeenCalledExactlyOnceWith(3);
    expect(handlers.onTickOutcome).toHaveBeenCalledExactlyOnceWith(UNCHANGED);
    expect(handlers.onTickDuration).toHaveBeenCalledExactlyOnceWith(12);
  });

  it('answers from the state the thread last sent, and from a clean one before that', () => {
    const { worker, host } = scriptedHost();
    expect(host.exclusions()).toEqual({ failing: 0, quarantined: 0, stale: 0 });
    expect(host.rejectionOf('s')).toBeUndefined();
    expect(host.pollBackoffIntervals()).toBe(0);

    void host.replay();
    const rejection = { code: 'quarantined', reason: 'r' } as const;
    worker.send({
      kind: 'state',
      state: {
        exclusions: { failing: 1, quarantined: 1, stale: 0 },
        rejections: new Map([['s', rejection]]),
        pollBackoffIntervals: 4,
      },
    });

    expect(host.exclusions()).toEqual({ failing: 1, quarantined: 1, stale: 0 });
    expect(host.rejectionOf('s')).toEqual(rejection);
    expect(host.rejectionOf('other')).toBeUndefined();
    expect(host.pollBackoffIntervals()).toBe(4);
  });
});

describe('worker ingest host: a thread that dies', () => {
  it('rejects a running replay, once, and reports no crash for it', async () => {
    const { worker, handlers, host } = scriptedHost();
    const replay = host.replay();
    worker.emit('error', new Error('out of memory'));
    worker.emit('exit', 1);

    await expect(replay).rejects.toThrow('out of memory');
    expect(handlers.onCrash).not.toHaveBeenCalled();
  });

  it('reports a crash after the replay exactly once', () => {
    const { worker, handlers, host } = scriptedHost();
    void host.replay();
    worker.send({ kind: 'replayed', outcome: UNCHANGED });
    worker.emit('error', new Error('out of memory'));
    worker.emit('exit', 1);

    expect(handlers.onCrash).toHaveBeenCalledExactlyOnceWith(new Error('out of memory'));
  });

  it('treats an exit nobody asked for as a crash, whatever its code', () => {
    const { worker, handlers, host } = scriptedHost();
    void host.replay();
    worker.send({ kind: 'replayed', outcome: UNCHANGED });
    worker.emit('exit', 0);

    expect(handlers.onCrash).toHaveBeenCalledExactlyOnceWith(
      new Error('the ingest worker thread exited with code 0'),
    );
  });
});

describe('worker ingest host: stopping', () => {
  it('has nothing to start or stop before the replay', async () => {
    const { spawn, host } = scriptedHost();
    host.start();
    await host.stop();
    expect(spawn).not.toHaveBeenCalled();
  });

  it('waits for the thread to exit, asks it once, and calls it no crash', async () => {
    const { worker, handlers, host } = scriptedHost();
    void host.replay();
    worker.send({ kind: 'replayed', outcome: UNCHANGED });

    let resolved = false;
    const stopping = host.stop().then(() => {
      resolved = true;
    });
    const again = host.stop();
    await Promise.resolve();
    expect(resolved).toBe(false);
    worker.emit('exit', 0);
    await Promise.all([stopping, again]);

    expect(worker.commands).toEqual(['replay', 'stop']);
    expect(worker.terminated).toBe(0);
    expect(handlers.onCrash).not.toHaveBeenCalled();
  });

  it('resolves an interrupted replay as stopped', async () => {
    const { worker, host } = scriptedHost();
    const replay = host.replay();
    const stopping = host.stop();
    // The thread still answers the replay it was asked for; nobody waits on it.
    worker.send({ kind: 'replayed', outcome: { kind: 'stopped' } });
    worker.emit('exit', 0);

    await expect(replay).resolves.toEqual({ kind: 'stopped' });
    await stopping;
  });

  it('ends a thread that does not stop within the grace period', async () => {
    const { worker, host } = scriptedHost(5);
    void host.replay();
    await host.stop();
    expect(worker.terminated).toBe(1);
  });

  it('logs an error thrown while stopping instead of reporting a crash', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const { worker, handlers, host } = scriptedHost();
    void host.replay();
    const stopping = host.stop();
    worker.emit('error', new Error('disk gone'));
    worker.emit('exit', 1);
    await stopping;

    expect(error).toHaveBeenCalledExactlyOnceWith(
      'ingest: the worker thread failed while stopping: disk gone',
    );
    expect(handlers.onCrash).not.toHaveBeenCalled();
  });
});

describe('worker ingest host: the real thread', () => {
  const corpora: TempCorpus[] = [];
  afterEach(() => {
    for (const corpus of corpora.splice(0)) {
      corpus.cleanup();
    }
  });
  /** The service runs under this loader; the test runner does not. */
  const TSX = ['--import', pathToFileURL(createRequire(import.meta.url).resolve('tsx')).href];
  const hostWithLoader = createWorkerIngestHost((settings) => spawnIngestWorker(settings, TSX));

  it('replays, polls and stops, and replicates a rejection', async () => {
    const corpus = createTempCorpus();
    corpora.push(corpus);
    corpus.writeSession();
    const handlers = recordingHandlers();
    const host = hostWithLoader(corpus.settings, handlers, NO_LOCAL);

    const outcome = await host.replay();
    expect(outcome).toMatchObject({ kind: 'ingested', summary: { sessionsOk: 1 } });
    expect(corpus.countSessions()).toBe(1);
    expect(host.rejectionOf(corpus.sessionId)).toBeUndefined();

    corpus.writeSession(poisonLines);
    host.start();
    await vi.waitFor(
      () => {
        expect(host.rejectionOf(corpus.sessionId)?.reason).toMatch(REFUSED_REASON);
      },
      { timeout: 20_000, interval: 20 },
    );
    expect(handlers.onIngestFailure).toHaveBeenCalled();

    await host.stop();
    expect(handlers.onCrash).not.toHaveBeenCalled();
    expect(handlers.onFatal).not.toHaveBeenCalled();
  });

  it('rejects the replay when the thread cannot open its database', async () => {
    const corpus = createTempCorpus();
    corpora.push(corpus);
    const host = hostWithLoader(
      { ...corpus.settings, dbPath: `${corpus.dir}/missing/agent.db` },
      recordingHandlers(),
      NO_LOCAL,
    );
    await expect(host.replay()).rejects.toThrow();
    await host.stop();
  });
});
