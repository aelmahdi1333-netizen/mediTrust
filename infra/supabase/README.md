# mediTrust private realtime notifications
The original Keycloak identity and PostgreSQL Notification inbox remain authoritative.
Supabase receives only an opaque account-topic and an empty refresh signal. No medical
record, appointment ID, name, category or message text is sent to Supabase.

## Configuration
- Create a dedicated Supabase project. Disable public channels. Import the corresponding
  ES256 signing key and use its key ID. Apply notifications.sql in that project, not
  mediTrust PostgreSQL, and verify no broader RLS policies grant access.
- In protected API env: SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY,
  SUPABASE_REALTIME_SIGNING_JWK (private JWK). Never commit the actual values.
- In protected worker env: SUPABASE_URL and SUPABASE_SECRET_KEY.
- Deploy both database migrations before starting API/worker. Existing extraction
  worker runs an independent Realtime queue loop with bounded retries and 90-day queue
  retention. No service key or private JWK is returned to a client.
- GET /v1/me/notifications/realtime-session requires the existing authenticated account.

## Acceptance
Test two unrelated synthetic accounts, private topic isolation, reconnection, failure
and retry, and refresh of the authenticated inbox. Test with actual Web/Flutter
subscribers after client integration. The inbox continues to work without Supabase.
Realtime is a live connection, not an Android/iOS background push provider.
