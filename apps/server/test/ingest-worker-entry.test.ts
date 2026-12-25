/**
 * The two ends of the thread boundary with `node:worker_threads` replaced: what
 * the server hands the thread, and what the thread's entry file does with it.
 */
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { IngestSettings } from '../src/ingest/ingest-host';

const threads = vi.hoisted(() => ({
  created: [] as { file: URL; options: Record<string, unknown> }[],
  parentPort: { postMessage: () => undefined, on: () => undefined, close: () => undefined },
  workerData: { marker: 'settings' },
}));
const runIngestWorker = vi.hoisted(() => vi.fn());

vi.mock('node:worker_threads', () => ({
  Worker: class {
    constructor(file: URL, options: Record<string, unknown>) {
      threads.created.push({ file, options });
    }
  },
  parentPort: threads.parentPort,
  workerData: threads.workerData,
}));
vi.mock('../src/ingest/ingest-worker-runtime', () => ({ runIngestWorker }));

afterEach(() => {
  vi.unstubAllEnvs();
});

describe('ingest worker thread boundary', () => {
  it('gives the thread the settings and none of the environment secrets', async () => {
    vi.stubEnv('DASHBOARD_TOKEN', 'must-not-cross');
    vi.stubEnv('HOME', '/home/someone');
    vi.stubEnv('TMPDIR', undefined);
    const { spawnIngestWorker } = await import('../src/ingest/ingest-worker-host');
    const settings: IngestSettings = {
      dbPath: 'agent.db',
      corpusRoot: null,
      instance: undefined,
      maxFileBytes: 1,
      intervalMs: 1,
      watchdogThresholdMs: 1,
    };

    spawnIngestWorker(settings);

    const [thread] = threads.created;
    expect(fileURLToPath(thread!.file)).toMatch(/src\/ingest\/ingest-worker-entry\.ts$/);
    expect(thread!.options).toEqual({
      name: 'ingest',
      workerData: settings,
      execArgv: process.execArgv,
      env: { HOME: '/home/someone', TMPDIR: undefined },
    });
  });

  it('runs the ingest loop on the port and settings the thread was given', async () => {
    await import('../src/ingest/ingest-worker-entry');
    expect(runIngestWorker).toHaveBeenCalledExactlyOnceWith(threads.parentPort, threads.workerData);
  });
});
