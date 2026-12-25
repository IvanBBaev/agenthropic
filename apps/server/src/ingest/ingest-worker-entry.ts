/** Entry file of the ingest worker thread; everything testable is in the runtime. */
import { parentPort, workerData } from 'node:worker_threads';
import type { IngestSettings } from './ingest-host';
import { runIngestWorker, type IngestWorkerPort } from './ingest-worker-runtime';

runIngestWorker(parentPort as IngestWorkerPort, workerData as IngestSettings);
