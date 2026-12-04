import { createCipheriv, createDecipheriv, createHash, randomBytes } from 'node:crypto';

function keyBytes(): Buffer {
  const secret = process.env.AI_MODEL_KEY?.trim() || process.env.EMERGENCY_KEY?.trim() ||
    (process.env.NODE_ENV === 'production' ? '' : 'dev-only-ai-model-key');
  if (!secret) throw new Error('AI_MODEL_KEY is required to store or read model API keys');
  return createHash('sha256').update(secret).digest();
}

export function encryptModelApiKey(plaintext: string): string {
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', keyBytes(), iv);
  const encrypted = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return Buffer.concat([iv, tag, encrypted]).toString('base64url');
}

export function decryptModelApiKey(payload: string): string {
  const raw = Buffer.from(payload, 'base64url');
  if (raw.length < 29) throw new Error('Invalid encrypted API key');
  const iv = raw.subarray(0, 12);
  const tag = raw.subarray(12, 28);
  const encrypted = raw.subarray(28);
  const decipher = createDecipheriv('aes-256-gcm', keyBytes(), iv);
  decipher.setAuthTag(tag);
  return Buffer.concat([decipher.update(encrypted), decipher.final()]).toString('utf8');
}
