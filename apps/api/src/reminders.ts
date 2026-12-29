import { Injectable, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import * as webpush from 'web-push';
import { Db } from './db.js';
import { InvitationsMail } from './companies.js';
import { createUserNotification } from './v2-helpers.js';

export const REMINDER_EMAIL_SUBJECT = 'mediTrust — لديك تذكير جديد';
export const REMINDER_EMAIL_BODY =
  'مرحبًا،\n\nلديك تذكير جديد في حسابك الصحي. افتح تطبيق mediTrust للاطلاع على التفاصيل.\n\nmediTrust';

export type PushDeliveryFn = (
  sub: { id?: string; endpoint: string; p256dh: string; auth: string },
  payload: { title: string; body: string; url: string },
) => Promise<boolean>;

@Injectable()
export class ReminderDispatcher implements OnModuleInit, OnModuleDestroy {
  private timer?: ReturnType<typeof setInterval>;

  constructor(
    private readonly db: Db,
    private readonly mail: InvitationsMail,
  ) {}

  onModuleInit() {
    if (process.env.NODE_ENV === 'test' || process.env.REMINDERS_SCHEDULER_ENABLED === 'false') return;
    this.timer = setInterval(() => {
      void this.dispatchDueReminders().catch((err) => {
        console.error('Reminder dispatch failed', err instanceof Error ? err.name : 'UnknownError');
      });
    }, 60_000);
  }

  onModuleDestroy() {
    if (this.timer) clearInterval(this.timer);
  }

  vapidPublicKey(): string | null {
    const key = process.env.VAPID_PUBLIC_KEY?.trim();
    return key || null;
  }

  /**
   * Server-side reminder dispatcher: finds due uncompleted tasks, marks remindedAt atomically,
   * delivers via Web Push when subscribed (and VAPID configured), and falls back to / includes SMTP email.
   */
  async dispatchDueReminders(now = new Date(), deliverPush?: PushDeliveryFn) {
    const [lockRow] = await this.db.$queryRaw<{ locked: boolean }[]>`
      SELECT pg_try_advisory_lock(73019) AS locked
    `;
    if (!lockRow?.locked) {
      return { dispatched: 0, pushSent: 0, emailSent: 0 };
    }
    try {
      return await this.runReminderSweep(now, deliverPush);
    } finally {
      await this.db.$queryRaw`SELECT pg_advisory_unlock(73019)`.catch(() => undefined);
    }
  }

  private async runReminderSweep(now = new Date(), deliverPush?: PushDeliveryFn) {
    // The definer function exposes only due task identifiers. All task reads and writes
    // remain under the owning patient's normal RLS context.
    const dueTasks = await this.db.$queryRaw<{id:string; patientId:string}[]>`
      SELECT id, "patientId" FROM public.medical_due_reminder_tasks(${now}::timestamptz)
    `;

    let dispatched = 0;
    let pushSent = 0;
    let emailSent = 0;

    for (const candidate of dueTasks) {
      const result = await this.db.$transaction(async tx => {
        await tx.$queryRaw`SELECT set_config('medical.patient_id', ${candidate.patientId}, true)`;
        const claimed = await tx.personalTask.updateMany({
          where: { id: candidate.id, patientId: candidate.patientId, remindedAt: null, completedAt: null, dueAt: { lte: now } },
          data: { remindedAt: now },
        });
        if (!claimed.count) return null;
        const task = await tx.personalTask.findUnique({
          where: { id: candidate.id },
          include: { patient: { select: { user: { select: {
            id: true, email: true, displayName: true, disabledAt: true,
            pushSubscriptions: { select: { id: true, endpoint: true, p256dh: true, auth: true } },
          } } } } },
        });
        if (!task || task.patient.user.disabledAt) return null;
        const user = task.patient.user;
        const kindLabel = task.kind === 'APPOINTMENT' ? 'تذكير بموعد طبي'
          : task.kind === 'FOLLOW_UP' ? 'تذكير بمتابعة / دواء' : 'تذكير من ملفي';
        const title = `${kindLabel}: ${task.title}`;
        const body = `حان موعد التذكير المسجّل في ملفك الصحي: ${task.title}`;
        await createUserNotification(tx, user.id, 'TASK_REMINDER', title, body, 'USER');
        return {task,user,title,body};
      });
      if (!result) continue;
      dispatched += 1;
      const {task,user} = result;

      let deliveredByPush = false;
      const subs = user.pushSubscriptions ?? [];
      if (subs.length > 0 && (deliverPush || this.vapidPublicKey())) {
        for (const sub of subs) {
          let delivered = false;
          try {
            delivered = deliverPush
              ? await deliverPush(sub, { title: 'mediTrust', body: 'لديك تذكير جديد. افتح التطبيق للاطلاع عليه.', url: '/' })
              : await this.sendWebPushSignal(sub, { title: 'mediTrust', body: 'لديك تذكير جديد. افتح التطبيق للاطلاع عليه.', url: '/' });
          } catch (err: unknown) {
            const statusCode = typeof err === 'object' && err !== null && 'statusCode' in err
              ? Number((err as { statusCode?: unknown }).statusCode)
              : 0;
            if ((statusCode === 404 || statusCode === 410) && sub.id) {
              await this.db.pushSubscription.deleteMany({ where: { id: sub.id } }).catch(() => {});
            }
          }
          console.info('Reminder push delivery attempt', { delivered });
          if (delivered) {
            deliveredByPush = true;
            pushSent += 1;
          }
        }
      }

      // Always send email for medication/appointment reminders, or whenever push was unavailable/denied.
      // Email subject and body stay strictly PHI-free to avoid exposing medical details over email.
      if (!deliveredByPush || task.kind === 'APPOINTMENT' || task.kind === 'FOLLOW_UP') {
        let sent = false;
        try {
          sent = await this.mail.sendTransactionalEmail(
            user.email,
            REMINDER_EMAIL_SUBJECT,
            REMINDER_EMAIL_BODY,
          );
        } catch (err) {
          console.warn('Reminder email delivery error', {
            kind: task.kind,
            error: err instanceof Error ? err.name : 'UnknownError',
          });
        }
        if (sent) emailSent += 1;
        else console.warn('Reminder email delivery not sent', { kind: task.kind, delivered: false });
      }
    }

    return { checked: dueTasks.length, dispatched, pushSent, emailSent };
  }

  private async sendWebPushSignal(
    sub: { id: string; endpoint: string; p256dh: string; auth: string },
    payload: { title: string; body: string; url: string },
  ): Promise<boolean> {
    const publicKey = this.vapidPublicKey();
    const privateKey = process.env.VAPID_PRIVATE_KEY?.trim();
    if (!publicKey || !privateKey) return false;
    const parsed = new URL(sub.endpoint);
    if (parsed.protocol !== 'https:') return false;
    const subject = process.env.VAPID_SUBJECT?.trim() || 'mailto:support@meditrust.eg';
    webpush.setVapidDetails(subject, publicKey, privateKey);
    const res = await webpush.sendNotification(
      { endpoint: sub.endpoint, keys: { p256dh: sub.p256dh, auth: sub.auth } },
      JSON.stringify(payload),
      { TTL: 300 },
    );
    return res.statusCode >= 200 && res.statusCode < 300;
  }
}
