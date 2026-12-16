-- MT-30: Add PushSubscription table and PersonalTask.remindedAt for server-side email + Web Push reminder delivery.
-- Reversible: DROP TABLE "PushSubscription"; ALTER TABLE "PersonalTask" DROP COLUMN "remindedAt";
ALTER TABLE "PersonalTask" ADD COLUMN "remindedAt" TIMESTAMPTZ(3);
CREATE INDEX "PersonalTask_dueAt_completedAt_remindedAt_idx" ON "PersonalTask"("dueAt", "completedAt", "remindedAt");

CREATE TABLE "PushSubscription" (
  "id" UUID NOT NULL,
  "userId" UUID NOT NULL,
  "endpoint" TEXT NOT NULL,
  "p256dh" TEXT NOT NULL,
  "auth" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "PushSubscription_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "PushSubscription_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE UNIQUE INDEX "PushSubscription_userId_endpoint_key" ON "PushSubscription"("userId", "endpoint");
CREATE INDEX "PushSubscription_userId_createdAt_idx" ON "PushSubscription"("userId", "createdAt");
