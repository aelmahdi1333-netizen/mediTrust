BEGIN;
DROP TRIGGER enqueue_realtime_signal ON "Notification";
DROP FUNCTION public.enqueue_realtime_signal();
DROP TABLE "RealtimeNotificationOutbox";
COMMIT;
