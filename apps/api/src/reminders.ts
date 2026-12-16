import { Injectable, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { Db } from './db.js';
import { InvitationsMail } from './companies.js';
import { createUserNotification } from './v2-helpers.js';

export type PushDeliveryFn = (sub: { endpoint: string; p256dh: string; auth: string }, payload: { title: string; body: string; url: string }) => Promise<boolean>;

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

      let deliveredByPush = false;
      const subs = user.pushSubscriptions ?? [];
      if (subs.length > 0 && (deliverPush || this.vapidPublicKey())) {
        for (const sub of subs) {
          try {
            const ok = deliverPush
              ? await deliverPush(sub, { title, body, url: '/' })
              : await this.sendWebPushSignal(sub);
            if (ok) {
              deliveredByPush = true;
              pushSent += 1;
            }
          } catch {
            // Fall through to email fallback below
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

  private async sendWebPushSignal(sub: { endpoint: string }): Promise<boolean> {
    if (!this.vapidPublicKey() || !process.env.VAPID_PRIVATE_KEY?.trim()) return false;
    // Validate HTTPS endpoint before sending Web Push wake-up signal
    const parsed = new URL(sub.endpoint);
    if (parsed.protocol !== 'https:') return false;
    const res = await fetch(sub.endpoint, {
      method: 'POST',
      headers: { TTL: '300' },
      signal: AbortSignal.timeout(5000),
    });
    return res.ok || res.status === 201;
  }
}
