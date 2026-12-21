BEGIN;
DROP POLICY IF EXISTS meditrust_notification_receive ON realtime.messages;
COMMIT;
