import { createCipheriv, createDecipheriv, randomBytes, scryptSync } from 'node:crypto';

/**
 * Admin-stored API keys are encrypted at rest with APP_SECRET (AES-256-GCM). The key is
 * derived with scrypt. If APP_SECRET changes, old ciphertext no longer decrypts and the
 * key is treated as not set (the admin sees "key not set" and re-enters it).
 */
const SALT = 'asha-saathi/provider-keys/v1';
const keyCache = new Map<string, Buffer>();

function derive(secret: string): Buffer {
  let k = keyCache.get(secret);
  if (!k) {
    k = scryptSync(secret, SALT, 32);
    keyCache.set(secret, k);
  }
  return k;
}

export function encryptSecret(plain: string, secret: string): string {
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', derive(secret), iv);
  const body = Buffer.concat([cipher.update(plain, 'utf8'), cipher.final()]);
  return [
    'v1',
    iv.toString('base64url'),
    cipher.getAuthTag().toString('base64url'),
    body.toString('base64url'),
  ].join(':');
}

/** Returns null if the text is malformed, tampered with, or the secret differs. */
export function decryptSecret(text: string, secret: string): string | null {
  const [v, iv, tag, body] = text.split(':');
  if (v !== 'v1' || !iv || !tag || !body) return null;
  try {
    const d = createDecipheriv('aes-256-gcm', derive(secret), Buffer.from(iv, 'base64url'));
    d.setAuthTag(Buffer.from(tag, 'base64url'));
    return Buffer.concat([d.update(Buffer.from(body, 'base64url')), d.final()]).toString('utf8');
  } catch {
    return null;
  }
}
