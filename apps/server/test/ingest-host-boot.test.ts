/**
 * The composition root over its ingest host: what a host that fails means for
 * the server. The real thread has its own suite in `ingest-worker-host.test.ts`.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { start } from '../src/index';
import type { HostIngest, IngestHandlers, IngestHost } from '../src/ingest/ingest-host';
import { createTempCorpus, type TempCorpus } from './ingest-corpus-fixture';
import { TEST_TOKEN } from './helpers';

function stubHost(overrides: Partial<IngestHost> = {}): IngestHost {
  return {
    replay: () => Promise.resolve({ kind: 'unchanged' }),
    start: () => undefined,
    stop: () => Promise.resolve(),
    exclusions: () => ({ failing: 0, quarantined: 0, stale: 0 }),
    rejectionOf: () => undefined,
    pollBackoffIntervals: () => 0,
    ...overrides,
  };
}

describe('server over an ingest host', () => {
  let corpus: TempCorpus;

  beforeEach(() => {
    corpus = createTempCorpus();
    for (const method of ['log', 'warn', 'error'] as const) {
      vi.spyOn(console, method).mockImplementation(() => undefined);
    }
  });

  afterEach(() => {
    vi.restoreAllMocks();
    corpus.cleanup();
  });

  function env(): NodeJS.ProcessEnv {
    return {
      DASHBOARD_TOKEN: TEST_TOKEN,
      DASHBOARD_PORT: '0',
      DASHBOARD_DB_PATH: corpus.settings.dbPath,
      CLAUDE_PROJECTS_DIR: corpus.settings.corpusRoot!,
    };
  }

  it('fails the boot and releases everything when the replay rejects', async () => {
    const stop = vi.fn(() => Promise.resolve());
    const startPolling = vi.fn();
    const hostIngest: HostIngest = () =>
      stubHost({
        replay: () => Promise.reject(new Error('the thread is gone')),
        start: startPolling,
        stop,
      });

    await expect(start(env(), hostIngest)).rejects.toThrow('the thread is gone');

    expect(stop).toHaveBeenCalledOnce();
    expect(startPolling).not.toHaveBeenCalled();
  });

  it('exits the process when the ingest loop dies later', async () => {
    const exit = vi.spyOn(process, 'exit').mockImplementation((() => undefined) as never);
    let handlers: IngestHandlers | undefined;
    const server = await start(env(), (_settings, given) => {
      handlers = given;
      return stubHost();
    });

    handlers!.onCrash(new Error('out of memory'));

    expect(exit).toHaveBeenCalledExactlyOnceWith(1);
    expect(console.error).toHaveBeenCalledWith(
      'FATAL: the ingest loop died - out of memory; shutting down.',
    );
    await server.close().catch(() => undefined);
  });
});
