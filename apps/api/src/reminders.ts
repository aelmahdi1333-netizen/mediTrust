import { Injectable, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import * as webpush from 'web-push';
import { Db } from './db.js';
import { InvitationsMail } from './companies.js';
import { createUserNotification } from './v2-helpers.js';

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
      void this.dispatchClinicReminders().catch((err) => {
        console.error('Clinic reminder dispatch failed', err instanceof Error ? err.name : 'UnknownError');
      });
      void this.dispatchDueReminders().catch((err) => {
        console.error('Reminder dispatch failed', err instanceof Error ? err.name : 'UnknownError');
      });
    }, 60_000);
  }

  onModuleDestroy() {
    if (this.timer) clearInterval(this.timer);
  }

  async dispatchClinicReminders() {
    const [row] = await this.db.$queryRaw<{ count: number }[]>`SELECT public.clinic_dispatch_reminders() AS count`;
    return row.count;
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
    const dueTasks = await this.db.personalTask.findMany({
      where: {
        completedAt: null,
        remindedAt: null,
        dueAt: { lte: now },
      },
      include: {
        patient: {
          select: {
            userId: true,
            user: {
              select: {
                id: true,
                email: true,
                displayName: true,
                pushSubscriptions: { select: { id: true, endpoint: true, p256dh: true, auth: true } },
              },
            },
          },
        },
      },
      orderBy: { dueAt: 'asc' },
      take: 50,
    });

    let dispatched = 0;
    let pushSent = 0;
    let emailSent = 0;

    for (const task of dueTasks) {
      const claimed = await this.db.personalTask.updateMany({
        where: { id: task.id, remindedAt: null, completedAt: null },
        data: { remindedAt: now },
      });
      if (!claimed.count) continue;
      dispatched += 1;

      const user = task.patient?.user;
      if (!user) continue;

      const kindLabel =
        task.kind === 'APPOINTMENT'
          ? 'تذكير بموعد طبي'
          : task.kind === 'FOLLOW_UP'
            ? 'تذكير بمتابعة / دواء'
            : 'تذكير من ملفي';
      const title = `${kindLabel}: ${task.title}`;
      const body = `حان موعد التذكير المسجّل في ملفك الصحي: ${task.title}`;

      await createUserNotification(this.db, user.id, 'TASK_REMINDER', title, body, 'USER');

      const pushSignal = { title: 'mediTrust', body: 'Open the app to view your reminder.', url: '/' };
      let deliveredByPush = false;
      const subs = user.pushSubscriptions ?? [];
      if (subs.length > 0 && (deliverPush || this.vapidPublicKey())) {
        for (const sub of subs) {
          let delivered = false;
          try {
            delivered = deliverPush
              ? await deliverPush(sub, pushSignal)
              : await this.sendWebPushSignal(sub, pushSignal);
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
      if (!deliveredByPush || task.kind === 'APPOINTMENT' || task.kind === 'FOLLOW_UP') {
        const sent = await this.mail.sendTransactionalEmail(
          user.email,
          `mediTrust — ${title}`,
          `مرحبًا ${user.displayName || ''}،\n\n${body}\n\nيمكنك فتح تطبيق ملفي لتسجيل إتمام الموعد أو الجرعة.\n\nmediTrust`,
        );
        if (sent) emailSent += 1;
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
