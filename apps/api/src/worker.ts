import 'dotenv/config';
import { setTimeout as pause } from 'node:timers/promises';
import { ExtractionWorker, workerDatabase } from './extraction.js';
import { RealtimeNotificationWorker } from './realtime-notification-worker.js';
import { broadcastNotification, supabaseUrl } from './supabase-realtime.js';

const db = workerDatabase();
const worker = new ExtractionWorker(db);
const realtimeEnabled = !!(process.env.SUPABASE_URL && process.env.SUPABASE_SECRET_KEY);
if (realtimeEnabled) supabaseUrl(process.env.SUPABASE_URL!);
const realtime = realtimeEnabled ? new RealtimeNotificationWorker(db, id => broadcastNotification(id)) : null;
let nextCleanup = 0;
let stopping = false;
process.on('SIGINT', () => { stopping = true; });
process.on('SIGTERM', () => { stopping = true; });

async function extractionLoop() {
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

async function realtimeLoop() {
  while (!stopping) {
    try {
      // Cleanup also runs with no credentials; no stale queue may grow forever.
      if (Date.now() >= nextCleanup) {
        await db.$executeRaw`DELETE FROM "RealtimeNotificationOutbox" WHERE "createdAt"<now()-interval '90 days'`;
        nextCleanup = Date.now()+86_400_000;
      }
      if (!realtime || !await realtime.tick()) await pause(1500);
    } catch {
      console.error('Realtime notification queue temporarily unavailable');
      await pause(5000);
    }
  }
}

try {
  await Promise.all([extractionLoop(), realtimeLoop()]);
} finally {
  await db.$disconnect();
}
