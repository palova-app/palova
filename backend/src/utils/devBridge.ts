import crypto from 'crypto';

/**
 * Pont de session du DEV : Chrome refuse un cookie partagé entre `*.localhost`, donc le
 * passage de `localhost` au sous-domaine d'un club perd la session. On transporte un code à
 * usage unique (60 s), jamais le jeton. Mémoire du process : c'est un outil de dev, un seul
 * backend tourne. Les routes qui s'en servent n'existent pas en production.
 */
const TTL_MS = 60_000;
const codes = new Map<string, { token: string; expiresAt: number }>();

export function createBridgeCode(token: string, now = Date.now()): string {
  for (const [k, v] of codes) if (v.expiresAt <= now) codes.delete(k);
  const code = crypto.randomBytes(24).toString('base64url');
  codes.set(code, { token, expiresAt: now + TTL_MS });
  return code;
}

export function consumeBridgeCode(code: string, now = Date.now()): string | null {
  const entry = codes.get(code);
  codes.delete(code);
  if (!entry || entry.expiresAt <= now) return null;
  return entry.token;
}
