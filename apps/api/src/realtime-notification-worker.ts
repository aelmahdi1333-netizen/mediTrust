import type { PrismaClient } from './generated/prisma/client.js';

type Pending = { notificationId: string; userId: string; attempts: number };
export class RealtimeNotificationWorker {
  constructor(private readonly db: PrismaClient, private readonly send: (userId: string) => Promise<void>) {}

  async tick() {
    return this.db.$transaction(async tx => {
      const [row] = await tx.$queryRaw<Pending[]>`SELECT "notificationId","userId",attempts FROM "RealtimeNotificationOutbox"
        WHERE "dispatchedAt" IS NULL AND "failedAt" IS NULL AND "nextAttemptAt"<=clock_timestamp() AND "createdAt">now()-interval '90 days'
        ORDER BY "nextAttemptAt","notificationId" LIMIT 1 FOR UPDATE SKIP LOCKED`;
      if (!row) return false;
      try {
        await this.send(row.userId);
      } catch {
        const attempts = row.attempts + 1;
        await tx.realtimeNotificationOutbox.update({ where: { notificationId: row.notificationId }, data: {
          attempts, nextAttemptAt: new Date(Date.now()+Math.min(3600000,30000*2**(attempts-1))),
          ...(attempts>=8 ? { failedAt: new Date() } : {}),
        } });
        return true;
      }
      await tx.realtimeNotificationOutbox.update({ where: { notificationId: row.notificationId }, data: { dispatchedAt: new Date() } });
      return true;
    }, { timeout: 15_000 });
  }

  async cleanup() {
    await this.db.$executeRaw`DELETE FROM "RealtimeNotificationOutbox" WHERE "createdAt"<now()-interval '90 days'`;
  }
}
