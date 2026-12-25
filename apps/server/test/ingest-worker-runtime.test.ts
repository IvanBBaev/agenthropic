/**
 * The thread's side of the worker ingest host, over a recorded port and a real
 * temp corpus and database.
 */
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { IngestSettings } from '../src/ingest/ingest-host';
import {
  runIngestWorker,
  type IngestWorkerCommand,
  type IngestWorkerMessage,
  type IngestWorkerPort,
} from '../src/ingest/ingest-worker-runtime';
import { createTempCorpus, type TempCorpus } from './ingest-corpus-fixture';
import { poisonLines, REFUSED_REASON } from './helpers';

class RecordedPort implements IngestWorkerPort {
  readonly messages: IngestWorkerMessage[] = [];
  closed = 0;
  #listener: (command: IngestWorkerCommand) => void = () => undefined;

  postMessage(message: IngestWorkerMessage): void {
    // What a real port does to it: a message that cannot be cloned throws.
    this.messages.push(structuredClone(message));
  }
  on(_event: 'message', listener: (command: IngestWorkerCommand) => void): void {
    this.#listener = listener;
  }
  close(): void {
    this.closed += 1;
  }
  command(command: IngestWorkerCommand): void {
    this.#listener(command);
  }
  of<K extends IngestWorkerMessage['kind']>(kind: K) {
    return this.messages.filter(
      (message): message is Extract<IngestWorkerMessage, { kind: K }> => message.kind === kind,
    );
  }
}

describe('ingest worker runtime', () => {
  const running: { port: RecordedPort; corpus: TempCorpus }[] = [];

  function launch(overrides: Partial<IngestSettings> = {}) {
    const corpus = createTempCorpus(overrides);
    const port = new RecordedPort();
    runIngestWorker(port, corpus.settings);
    running.push({ port, corpus });
    return { corpus, port };
  }

  async function replayed(port: RecordedPort) {
    port.command('replay');
    await vi.waitFor(() => {
      expect(port.of('replayed')).toHaveLength(1);
    });
    return port.of('replayed')[0]!.outcome;
  }

  beforeEach(() => {
    for (const method of ['log', 'warn', 'error'] as const) {
      vi.spyOn(console, method).mockImplementation(() => undefined);
    }
  });

  afterEach(() => {
    vi.restoreAllMocks();
    for (const { port, corpus } of running.splice(0)) {
      if (port.closed === 0) {
        port.command('stop');
      }
      corpus.cleanup();
    }
  });

  it('does nothing until told to, then replays and reports', async () => {
    const { corpus, port } = launch();
    corpus.writeSession();
    expect(port.messages).toEqual([]);

    expect(await replayed(port)).toMatchObject({ kind: 'ingested', pending: false });

    expect(corpus.countSessions()).toBe(1);
    expect(port.of('event').map(({ event }) => event.type)).toContain('session-ingested');
    expect(port.of('state').at(-1)?.state).toEqual({
      exclusions: { failing: 0, quarantined: 0, stale: 0 },
      rejections: new Map(),
      pollBackoffIntervals: expect.any(Number) as number,
    });
  });

  it('polls after start, sending the state before the outcome it belongs to', async () => {
    const { corpus, port } = launch();
    await replayed(port);
    port.messages.length = 0;
    corpus.writeSession(poisonLines);
    port.command('start');
    await vi.waitFor(() => {
      expect(port.of('failure').length).toBeGreaterThan(0);
      expect(port.of('tick-outcome').length).toBeGreaterThan(0);
      expect(port.of('tick-duration').length).toBeGreaterThan(0);
    });

    expect(port.of('failure')[0]?.report).toMatchObject({
      sessionId: corpus.sessionId,
      attempt: 1,
      reason: expect.stringMatching(REFUSED_REASON) as string,
    });
    const kinds = port.messages.map(({ kind }) => kind);
    expect(kinds[kinds.indexOf('tick-outcome') - 1]).toBe('state');
    expect(port.of('state').at(-1)?.state.rejections.has(corpus.sessionId)).toBe(true);
  });

  it('reports a skipped file', async () => {
    const { corpus, port } = launch({ maxFileBytes: 10 });
    corpus.writeSession();
    await replayed(port);
    expect(port.of('warning')[0]?.skipped).toMatchObject({ reason: 'oversize' });
  });

  it('reports usage another session already owns', async () => {
    const { corpus, port } = launch();
    corpus.writeSession();
    corpus.writeCopy('99999999-9999-4999-8999-999999999999');
    await replayed(port);
    expect(port.of('collisions').reduce((sum, m) => sum + m.collisions, 0)).toBeGreaterThan(0);
  });

  it('reports a containment violation as fatal', async () => {
    const { corpus, port } = launch();
    mkdirSync(join(corpus.dir, 'projects', 'a\\b'));
    expect(await replayed(port)).toEqual({ kind: 'containment-halt' });
    expect(port.of('fatal')).toHaveLength(1);
  });

  it('stops in the middle of a replay without touching the closed database', async () => {
    const { corpus, port } = launch();
    corpus.writeSession();
    port.command('replay');
    const statesBefore = port.of('state').length;
    port.command('stop');
    expect(port.closed).toBe(1);
    await vi.waitFor(() => {
      expect(port.of('replayed')).toHaveLength(1);
    });
    expect(port.of('replayed')[0]?.outcome).toEqual({ kind: 'stopped' });
    expect(port.of('state')).toHaveLength(statesBefore);
  });
});
