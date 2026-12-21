BEGIN;
CREATE TABLE "RealtimeNotificationOutbox" (
  "notificationId" uuid PRIMARY KEY REFERENCES "Notification"(id) ON DELETE CASCADE ON UPDATE CASCADE,
  "userId" uuid NOT NULL,
  "createdAt" timestamptz(3) NOT NULL DEFAULT now(),
  "nextAttemptAt" timestamptz(3) NOT NULL DEFAULT now(),
  attempts integer NOT NULL DEFAULT 0 CHECK (attempts BETWEEN 0 AND 8),
  "dispatchedAt" timestamptz(3), "failedAt" timestamptz(3)
);
CREATE INDEX realtime_outbox_due ON "RealtimeNotificationOutbox" ("nextAttemptAt") WHERE "dispatchedAt" IS NULL AND "failedAt" IS NULL;
CREATE FUNCTION public.enqueue_realtime_signal() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $$
BEGIN
  INSERT INTO public."RealtimeNotificationOutbox" ("notificationId","userId") VALUES (NEW.id,NEW."userId");
  RETURN NEW;
END; $$;
REVOKE ALL ON FUNCTION public.enqueue_realtime_signal() FROM PUBLIC;
CREATE TRIGGER enqueue_realtime_signal AFTER INSERT ON "Notification" FOR EACH ROW EXECUTE FUNCTION public.enqueue_realtime_signal();
GRANT SELECT ON "RealtimeNotificationOutbox" TO medical_worker;
GRANT UPDATE (attempts,"nextAttemptAt","dispatchedAt","failedAt") ON "RealtimeNotificationOutbox" TO medical_worker;
GRANT DELETE ON "RealtimeNotificationOutbox" TO medical_worker;
COMMIT;
