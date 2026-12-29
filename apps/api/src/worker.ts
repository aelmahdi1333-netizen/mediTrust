import 'dotenv/config';
import { setTimeout as pause } from 'node:timers/promises';
import { ExtractionWorker, workerConcurrency, workerDatabase } from './extraction.js';

const db = workerDatabase();
const worker = new ExtractionWorker(db);
const concurrency = workerConcurrency();
let stopping = false;
process.on('SIGINT', () => { stopping = true; });
process.on('SIGTERM', () => { stopping = true; });

async function runSlot() {
  while (!stopping) {
    try {
      if (!await worker.tick()) await pause(1500);
    } catch (err) {
      const code = typeof err === 'object' && err !== null && 'code' in err ? String((err as { code?: unknown }).code) : undefined;
      console.error('Extraction worker could not access its queue', {
        error: err instanceof Error ? err.name : 'UnknownError',
        ...(code ? { code } : {}),
      });
      await pause(5000);
    }
  }
}

try {
  await Promise.all(Array.from({ length: concurrency }, () => runSlot()));
} finally {
  await db.$disconnect();
}
