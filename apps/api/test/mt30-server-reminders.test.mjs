import test from 'node:test';
import assert from 'node:assert/strict';
import { ReminderDispatcher } from '../../../dist/reminders.js';

test('MT-30: server-side ReminderDispatcher delivers via Web Push when subscribed and falls back to email when push is absent or fails', async () => {
  const notifications = [];
  const emails = [];
  const pushes = [];
  const claimed = new Set();

  const dueTasks = [
    {
      id: 't1', patientId: 'p1',
      kind: 'FOLLOW_UP',
      title: 'جرعة دواء الضغط',
      dueAt: new Date(Date.now() - 60_000),
      patient: {
        userId: 'u1',
        user: {
          id: 'u1',
          email: 'u1@example.com',
          displayName: 'Ahmed',
          pushSubscriptions: [{ id: 's1', endpoint: 'https://push.example.com/sub1', p256dh: 'k1', auth: 'a1' }],
        },
      },
    },
    {
      id: 't2', patientId: 'p2',
      kind: 'OTHER',
      title: 'متابعة تحليل',
      dueAt: new Date(Date.now() - 60_000),
      patient: {
        userId: 'u2',
        user: {
          id: 'u2',
          email: 'u2@example.com',
          displayName: 'Sara',
          pushSubscriptions: [], // denied/no push -> must fall back to email
        },
      },
    },
  ];

  const db = {
    $queryRaw: async (strings) => {
      const sql = Array.isArray(strings) ? strings.join(' ') : String(strings);
      if (sql.includes('pg_try_advisory_lock')) return [{ locked: true }];
      if (sql.includes('pg_advisory_unlock')) return [{ pg_advisory_unlock: true }];
      return dueTasks;
    },
    $transaction: async fn => fn({...db,$queryRaw:async()=>[]}),
    personalTask: {
      findUnique: async ({where}) => dueTasks.find(t=>t.id===where.id),
      updateMany: async ({ where }) => {
        if (claimed.has(where.id)) return { count: 0 };
        claimed.add(where.id);
        return { count: 1 };
      },
    },
    notification: {
      create: async ({ data }) => { notifications.push(data); return { id: `n-${notifications.length}` }; },
    },
  };
  const mail = {
    sendTransactionalEmail: async (to, subject, body) => {
      emails.push({ to, subject, body });
      return true;
    },
  };

  const dispatcher = new ReminderDispatcher(db, mail);
  const res = await dispatcher.dispatchDueReminders(new Date(), async (sub, payload) => {
    pushes.push({ endpoint: sub.endpoint, title: payload.title, body: payload.body });
    return true;
  });

  assert.equal(res.dispatched, 2);
  assert.equal(res.pushSent, 1);
  assert.equal(res.emailSent, 2);
  assert.equal(notifications.length, 2);
  assert.equal(pushes.length, 1);
  assert.equal(pushes[0].title,'mediTrust');
  assert.ok(!pushes[0].body.includes(dueTasks[0].title));
  assert.equal(emails.some((e) => e.to === 'u2@example.com'), true, 'must fall back to email when push is denied');
});

test('MT-30: 410 Gone push error deletes dead PushSubscription and falls back to email', async () => {
  const deletedSubs = [];
  const emails = [];
  const db = {
    $queryRaw: async (strings) => {
      const sql = Array.isArray(strings) ? strings.join(' ') : String(strings);
      if (sql.includes('pg_try_advisory_lock')) return [{ locked: true }];
      if (sql.includes('pg_advisory_unlock')) return [{ pg_advisory_unlock: true }];
      return [{id:'t-dead',patientId:'p-dead'}];
    },
    $transaction: async fn => fn({...db,$queryRaw:async()=>[]}),
    personalTask: {
      findUnique: async () => ({
        id: 't-dead',
        kind: 'OTHER',
        title: 'تذكير فحص',
        dueAt: new Date(Date.now() - 60_000),
        patient: {
          userId: 'u-dead',
          user: {
            id: 'u-dead',
            email: 'deadsub@example.com',
            displayName: 'Mona',
            pushSubscriptions: [{ id: 'sub-gone', endpoint: 'https://push.example.com/gone', p256dh: 'k', auth: 'a' }],
          },
        },
      }),
      updateMany: async () => ({ count: 1 }),
    },
    pushSubscription: {
      deleteMany: async ({ where }) => { deletedSubs.push(where.id); return { count: 1 }; },
    },
    notification: { create: async () => ({ id: 'n-dead' }) },
  };
  const mail = {
    sendTransactionalEmail: async (to) => { emails.push(to); return true; },
  };

  const dispatcher = new ReminderDispatcher(db, mail);
  const res = await dispatcher.dispatchDueReminders(new Date(), async () => {
    const err = new Error('Gone');
    err.statusCode = 410;
    throw err;
  });

  assert.equal(res.pushSent, 0);
  assert.equal(res.emailSent, 1);
  assert.deepEqual(deletedSubs, ['sub-gone']);
  assert.deepEqual(emails, ['deadsub@example.com']);
});
