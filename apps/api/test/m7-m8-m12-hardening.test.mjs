import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, rm, utimes, writeFile, access } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { retryBackoffMs, workerConcurrency } from '../../../dist/extraction.js';
import { ReminderDispatcher, REMINDER_EMAIL_SUBJECT } from '../../../dist/reminders.js';
import { isSuspiciousPdf, PrivateImages, safeDocument } from '../../../dist/storage.js';

test('M7: retryBackoffMs uses capped exponential backoff with bounded jitter', () => {
  assert.equal(retryBackoffMs(1, () => 0), 10_000);
  assert.equal(retryBackoffMs(2, () => 0), 20_000);
  assert.equal(retryBackoffMs(3, () => 0), 40_000);
  assert.equal(retryBackoffMs(10, () => 0), 300_000);
  assert.equal(retryBackoffMs(1, () => 1), 12_000);
  assert.equal(retryBackoffMs(10, () => 1), 360_000);
});

test('M7: workerConcurrency defaults to 1 and clamps to 1..8', () => {
  assert.equal(workerConcurrency(undefined), 1);
  assert.equal(workerConcurrency('0'), 1);
  assert.equal(workerConcurrency('abc'), 1);
  assert.equal(workerConcurrency('3'), 3);
  assert.equal(workerConcurrency('99'), 8);
});

test('M8: reminder email subject and body contain no PHI or task title', async () => {
  const emails = [];
  const taskTitle = 'Insulin 10 units before dinner';
  const displayName = 'Ahmed Secret Patient';
  const dueTask = {
    id: 't-phi',
    patientId: 'p-phi',
    kind: 'FOLLOW_UP',
    title: taskTitle,
    dueAt: new Date(Date.now() - 60_000),
    patient: {
      user: {
        id: 'u-phi',
        email: 'patient@example.test',
        displayName,
        disabledAt: null,
        pushSubscriptions: [],
      },
    },
  };
  const db = {
    $queryRaw: async (strings) => {
      const sql = Array.isArray(strings) ? strings.join(' ') : String(strings);
      if (sql.includes('pg_try_advisory_lock')) return [{ locked: true }];
      if (sql.includes('pg_advisory_unlock')) return [{ pg_advisory_unlock: true }];
      return [dueTask];
    },
    $transaction: async (fn) => fn({ ...db, $queryRaw: async () => [] }),
    personalTask: {
      updateMany: async () => ({ count: 1 }),
      findUnique: async () => dueTask,
    },
    notification: { create: async () => ({ id: 'n-1' }) },
  };
  const mail = {
    sendTransactionalEmail: async (to, subject, body) => {
      emails.push({ to, subject, body });
      return true;
    },
  };

  const dispatcher = new ReminderDispatcher(db, mail);
  const res = await dispatcher.dispatchDueReminders(new Date());
  assert.equal(res.emailSent, 1);
  assert.equal(emails.length, 1);
  assert.equal(emails[0].subject, REMINDER_EMAIL_SUBJECT);
  assert.ok(!emails[0].subject.includes(taskTitle));
  assert.ok(!emails[0].subject.includes(displayName));
  assert.ok(!emails[0].body.includes(taskTitle));
  assert.ok(!emails[0].body.includes(displayName));
});

test('M12: PDF quarantine rejects active content and allows clean PDFs', async () => {
  const cleanPdf = Buffer.from('%PDF-1.4\n1 0 obj << /Type /Catalog >> endobj\n%%EOF\n', 'latin1');
  const jsPdf = Buffer.from('%PDF-1.4\n1 0 obj << /OpenAction << /S /JavaScript /JS (app.alert(1)) >> >> endobj\n%%EOF\n', 'latin1');
  const launchPdf = Buffer.from('%PDF-1.4\n1 0 obj << /Launch /File (cmd.exe) >> endobj\n%%EOF\n', 'latin1');

  assert.equal(isSuspiciousPdf(cleanPdf), false);
  assert.equal(isSuspiciousPdf(jsPdf), true);
  assert.equal(isSuspiciousPdf(launchPdf), true);

  const accepted = await safeDocument(cleanPdf, 'application/pdf');
  assert.equal(accepted.mimeType, 'application/pdf');
  await assert.rejects(() => safeDocument(jsPdf, 'application/pdf'), /unsupported active content/);
  await assert.rejects(() => safeDocument(launchPdf, 'application/pdf'), /unsupported active content/);
});

test('M12: stale temp cleanup removes only old .tmp files and findOrphanKeys is read-only', async () => {
  const root = await mkdtemp(join(tmpdir(), 'meditrust-storage-'));
  const prevDir = process.env.PRIVATE_UPLOAD_DIR;
  const prevEnv = process.env.NODE_ENV;
  process.env.PRIVATE_UPLOAD_DIR = root;
  process.env.NODE_ENV = 'test';
  try {
    const pid = '11111111-1111-4111-8111-111111111111';
    const knownKey = `${pid}/LAB_REPORT/${'a'.repeat(64)}.pdf`;
    const orphanKey = `${pid}/PRESCRIPTION/${'b'.repeat(64)}.jpg`;
    const staleTmp = join(root, pid, 'LAB_REPORT', `${'a'.repeat(64)}.pdf.old.tmp`);
    const freshTmp = join(root, pid, 'LAB_REPORT', `${'a'.repeat(64)}.pdf.new.tmp`);

    await mkdir(join(root, pid, 'LAB_REPORT'), { recursive: true });
    await mkdir(join(root, pid, 'PRESCRIPTION'), { recursive: true });
    await writeFile(join(root, knownKey), 'known');
    await writeFile(join(root, orphanKey), 'orphan');
    await writeFile(staleTmp, 'stale');
    await writeFile(freshTmp, 'fresh');
    const oldTime = new Date(Date.now() - 2 * 60 * 60 * 1000);
    await utimes(staleTmp, oldTime, oldTime);

    const store = new PrivateImages();
    const cleaned = await store.cleanupStaleTempFiles(60 * 60 * 1000);
    assert.deepEqual(cleaned, { scanned: 2, removed: 1 });
    await assert.rejects(() => access(staleTmp));
    await access(freshTmp);

    const orphans = await store.findOrphanKeys(new Set([knownKey]));
    assert.deepEqual(orphans, { scanned: 2, orphanKeys: [orphanKey] });
    // Dry-run guarantee: orphan file still exists on disk
    await access(join(root, orphanKey));
  } finally {
    process.env.PRIVATE_UPLOAD_DIR = prevDir;
    process.env.NODE_ENV = prevEnv;
    await rm(root, { recursive: true, force: true });
  }
});
