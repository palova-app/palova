import { scopedCookieName } from './roots';
// Cookie d'invitation de la campagne de prospection.
//
// ⚠️ Signé et vérifié UNIQUEMENT ici. Le backend valide le CODE et enregistre la visite ;
// il ne voit jamais ce cookie. C'est ce qui évite d'entretenir deux implémentations HMAC
// dans deux conteneurs (le piège du miroir `scoreFormat.ts`).
//
// ⚠️ Web Crypto et non le module `crypto` de Node : ce code tourne dans le middleware Next
// (Edge Runtime), qui n'expose que le Web Crypto global.

// ⚠️ Nom propre à l'environnement : la préprod reçoit aussi le cookie d'invitation de la
// prod (posé sur `.palova.fr`), cf. `scopedCookieName`.
export const INVITE_COOKIE = scopedCookieName('pv_invite');
export const INVITE_MAX_AGE = 90 * 24 * 3600; // 90 jours, en secondes

const enc = new TextEncoder();

function b64url(bytes: ArrayBuffer): string {
  const bin = String.fromCharCode(...new Uint8Array(bytes));
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

async function sign(payload: string, secret: string): Promise<string> {
  const key = await crypto.subtle.importKey('raw', enc.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return b64url(await crypto.subtle.sign('HMAC', key, enc.encode(payload)));
}

/**
 * Ce que le cookie ouvre (2026-12-28) — signé avec lui :
 * - `visite` : une adresse laissée sur la vitrine, jamais vérifiée. N'ouvre QUE la démo générale ;
 * - `invite` : un code que NOUS avons donné, sans démo dédiée ;
 * - un slug `demo-<club>` : un code que nous avons donné, avec la démo de CE club.
 */
export type InviteScope = 'visite' | 'invite' | `demo-${string}`;

export interface Invite { prospectId: string; scope: InviteScope }

/** La portée d'un code, d'après la démo préparée pour ce prospect (rendue par le backend). */
export function scopeForDemo(demoSlug: string | null | undefined): InviteScope {
  return demoSlug && demoSlug.startsWith('demo-') ? (demoSlug as InviteScope) : 'invite';
}

/**
 * Cette invitation ouvre-t-elle cet hôte ? (`slug` nul = la plateforme)
 * ⚠️ Une démo porte le nom d'un vrai club démarché : un autre prospect ne doit pas l'ouvrir.
 */
export function inviteOpens(invite: Invite | null, slug: string | null): boolean {
  if (!invite) return false;
  if (invite.scope === 'visite') return slug === 'demo';
  return !slug?.startsWith('demo-') || slug === invite.scope;
}

/** `<prospectId>.<expiration ms>.<portée>.<signature>` — tout est signé, donc non falsifiable. */
export async function signInviteCookie(prospectId: string, scope: InviteScope, secret: string, now = new Date()): Promise<string> {
  const exp = now.getTime() + INVITE_MAX_AGE * 1000;
  const payload = `${prospectId}.${exp}.${scope}`;
  return `${payload}.${await sign(payload, secret)}`;
}

/**
 * L'invitation si la signature tient ET que le cookie n'est pas périmé, null sinon.
 * ⚠️ Un cookie d'AVANT les portées (3 morceaux) ne dit pas s'il vient d'un code ou d'une simple
 * adresse : il vaut `visite`, la portée la plus étroite. Rouvrir le lien reçu rend l'accès complet.
 */
export async function verifyInviteCookie(value: string, secret: string, now = new Date()): Promise<Invite | null> {
  const parts = (value || '').split('.');
  if (parts.length !== 3 && parts.length !== 4) return null;
  const sig = parts[parts.length - 1]!;
  const payload = parts.slice(0, -1).join('.');
  const [prospectId, expRaw] = parts as [string, string];
  const scope = (parts.length === 4 ? parts[2] : 'visite') as InviteScope;
  const exp = Number(expRaw);
  if (!prospectId || !Number.isFinite(exp) || exp <= now.getTime()) return null;
  const expected = await sign(payload, secret);
  // Comparaison en temps constant : longueurs égales puis XOR cumulé.
  if (sig.length !== expected.length) return null;
  let diff = 0;
  for (let i = 0; i < sig.length; i++) diff |= sig.charCodeAt(i) ^ expected.charCodeAt(i);
  return diff === 0 ? { prospectId, scope } : null;
}
