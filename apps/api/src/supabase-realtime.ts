import { importJWK, SignJWT, type JWK } from 'jose';

export function supabaseUrl(raw: string) {
  const url = new URL(raw);
  if (url.protocol !== 'https:' || !/^[a-z0-9-]+\.supabase\.co$/.test(url.hostname) ||
      url.port || url.username || url.password || url.pathname !== '/' || url.search || url.hash) {
    throw new Error('Invalid Supabase project URL');
  }
  return url;
}

export function notificationTopic(userId: string) {
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(userId)) throw new Error('Invalid recipient');
  return `notifications:${userId.toLowerCase()}`;
}

export async function realtimeSession(userId: string, env = process.env) {
  if (!env.SUPABASE_URL || !env.SUPABASE_PUBLISHABLE_KEY || !env.SUPABASE_REALTIME_SIGNING_JWK) return { enabled: false } as const;
  const url = supabaseUrl(env.SUPABASE_URL);
  let jwk: JWK;
  try { jwk = JSON.parse(env.SUPABASE_REALTIME_SIGNING_JWK); }
  catch { throw new Error('Invalid notification signing key'); }
  if (jwk.kty !== 'EC' || jwk.crv !== 'P-256' || !jwk.d || !jwk.kid) throw new Error('Invalid notification signing key');
  const key = await importJWK(jwk, 'ES256');
  const topic = notificationTopic(userId);
  const token = await new SignJWT({ role: 'authenticated', notification_scope: 'receive' })
    .setProtectedHeader({ alg: 'ES256', kid: jwk.kid })
    .setSubject(userId.toLowerCase()).setAudience('authenticated').setIssuedAt().setExpirationTime('4m').sign(key);
  return { enabled: true, url: url.origin, publishableKey: env.SUPABASE_PUBLISHABLE_KEY, topic, token, expiresIn: 240 } as const;
}

export async function broadcastNotification(userId: string, env = process.env, request = fetch) {
  if (!env.SUPABASE_URL || !env.SUPABASE_SECRET_KEY) throw new Error('Supabase broadcast is not configured');
  const url = new URL('/realtime/v1/api/broadcast/'+encodeURIComponent(notificationTopic(userId))+'/events/refresh?private=true', supabaseUrl(env.SUPABASE_URL));
  const result = await request(url, { method: 'POST',
    headers: { apikey: env.SUPABASE_SECRET_KEY, 'Content-Type': 'application/json' },
    body: JSON.stringify({}),
    signal: AbortSignal.timeout(8000), redirect: 'error' });
  if (!result.ok) throw new Error('Realtime broadcast failed');
}
