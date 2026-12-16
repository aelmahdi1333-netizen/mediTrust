-- MT-05: Add NotificationAudience enum and audience column on Notification for strict recipient/audience isolation.
-- Reversible: ALTER TABLE "Notification" DROP COLUMN "audience"; DROP TYPE "NotificationAudience";
CREATE TYPE "NotificationAudience" AS ENUM ('USER', 'OPERATOR', 'COMPANY_ADMIN');
ALTER TABLE "Notification" ADD COLUMN "audience" "NotificationAudience" NOT NULL DEFAULT 'USER';
CREATE INDEX "Notification_userId_audience_createdAt_idx" ON "Notification"("userId", "audience", "createdAt");
