import crypto from 'crypto';

/**
 * Chiffre les secrets confiés par un club (mot de passe de sa serrure, codes) avant la base.
 * AES-256-GCM, clé `ACCESS_ENCRYPTION_KEY` (32 octets en base64).
 * ⚠️ Pas de repli en clair : sans clé valable, rien ne s'enregistre.
 */
function key(): Buffer {
  const raw = process.env.ACCESS_ENCRYPTION_KEY;
  const buf = raw ? Buffer.from(raw, 'base64') : Buffer.alloc(0);
  if (buf.length !== 32) throw new Error('ACCESS_KEY_INVALID');
  return buf;
}

export function hasSecretKey(): boolean {
  try { key(); return true; } catch { return false; }
}

export function seal(plain: string): string {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key(), iv);
  const enc = Buffer.concat([cipher.update(plain, 'utf8'), cipher.final()]);
  return ['v1', iv.toString('base64'), cipher.getAuthTag().toString('base64'), enc.toString('base64')].join(':');
}

export function open(sealed: string): string {
  const k = key();
  try {
    const [version, iv, tag, enc] = sealed.split(':');
    if (version !== 'v1' || !iv || !tag || enc === undefined) throw new Error('format');
    const d = crypto.createDecipheriv('aes-256-gcm', k, Buffer.from(iv, 'base64'), { authTagLength: 16 });
    d.setAuthTag(Buffer.from(tag, 'base64'));
    return Buffer.concat([d.update(Buffer.from(enc, 'base64')), d.final()]).toString('utf8');
  } catch {
    throw new Error('ACCESS_SECRET_UNREADABLE');
  }
}
