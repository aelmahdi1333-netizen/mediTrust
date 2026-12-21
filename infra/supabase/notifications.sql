-- Apply to the separate Supabase Realtime project; no medical tables are copied.
-- Configure the matching imported ES256 signing key and disable public channels.
BEGIN;
CREATE POLICY meditrust_notification_receive ON realtime.messages
  FOR SELECT TO authenticated
  USING (
    extension = 'broadcast'
    AND (auth.jwt()->>'notification_scope') = 'receive'
    AND realtime.topic() = 'notifications:' || auth.uid()::text
  );
COMMIT;
