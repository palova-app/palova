// jsdom (l'environnement par défaut de cette suite) n'implémente pas `crypto.subtle`
// (SubtleCrypto) — alors que `inviteCookie.ts` doit rester compatible Edge Runtime (le
// middleware Next n'a QUE le Web Crypto global, jamais le module `crypto` de Node), donc le
// fichier source ne peut pas importer 'crypto'. On complète juste l'objet `crypto` de jsdom
// avec le `.subtle` de Node pour ce test — le fichier source, lui, reste inchangé.
import { webcrypto } from 'node:crypto';
import { TextEncoder as NodeTextEncoder, TextDecoder as NodeTextDecoder } from 'node:util';
if (!globalThis.crypto.subtle) (globalThis.crypto as unknown as { subtle: unknown }).subtle = webcrypto.subtle;
if (typeof globalThis.TextEncoder === 'undefined') {
  (globalThis as unknown as { TextEncoder: unknown }).TextEncoder = NodeTextEncoder;
  (globalThis as unknown as { TextDecoder: unknown }).TextDecoder = NodeTextDecoder;
}

import { inviteOpens, scopeForDemo, signInviteCookie, verifyInviteCookie, INVITE_COOKIE, INVITE_MAX_AGE } from '@/lib/access/inviteCookie';

const SECRET = 'secret-de-test';

describe('inviteCookie', () => {
  it('aller-retour : le cookie signé rend l’id du prospect', async () => {
    const value = await signInviteCookie('p-123', 'invite', SECRET, new Date('2026-08-08T10:00:00Z'));
    expect(await verifyInviteCookie(value, SECRET, new Date('2026-08-09T10:00:00Z'))).toEqual({ prospectId: 'p-123', scope: 'invite' });
  });

  it('signature altérée → null', async () => {
    const value = await signInviteCookie('p-123', 'invite', SECRET, new Date('2026-08-08T10:00:00Z'));
    expect(await verifyInviteCookie(value.slice(0, -2) + 'aa', SECRET, new Date())).toBeNull();
  });

  it('autre secret → null', async () => {
    const value = await signInviteCookie('p-123', 'invite', SECRET, new Date('2026-08-08T10:00:00Z'));
    expect(await verifyInviteCookie(value, 'autre-secret', new Date())).toBeNull();
  });

  it('cookie expiré → null (l’expiration est DANS la signature, pas seulement dans l’en-tête)', async () => {
    const value = await signInviteCookie('p-123', 'invite', SECRET, new Date('2026-01-01T00:00:00Z'));
    expect(await verifyInviteCookie(value, SECRET, new Date('2026-08-08T00:00:00Z'))).toBeNull();
  });

  it('valeur vide ou malformée → null', async () => {
    expect(await verifyInviteCookie('', SECRET, new Date())).toBeNull();
    expect(await verifyInviteCookie('nimporte', SECRET, new Date())).toBeNull();
    expect(await verifyInviteCookie('a.b', SECRET, new Date())).toBeNull();
  });

  it('durée de vie de 90 jours', () => {
    expect(INVITE_MAX_AGE).toBe(90 * 24 * 3600);
    expect(INVITE_COOKIE).toBe('pv_invite');
  });
});

describe('portée de l’invitation', () => {
  const invite = (scope: Parameters<typeof signInviteCookie>[1]) => ({ prospectId: 'p', scope });

  it('une adresse laissée sur la vitrine n’ouvre que la démo générale', () => {
    expect(inviteOpens(invite('visite'), 'demo')).toBe(true);
    expect(inviteOpens(invite('visite'), null)).toBe(false);
    expect(inviteOpens(invite('visite'), 'demo-padel-du-lac')).toBe(false);
    expect(inviteOpens(invite('visite'), 'club-recette')).toBe(false);
  });

  it('un code ouvre la plateforme et SA démo, jamais celle d’un autre club', () => {
    const mine = invite(scopeForDemo('demo-padel-du-lac'));
    expect(inviteOpens(mine, null)).toBe(true);
    expect(inviteOpens(mine, 'demo')).toBe(true);
    expect(inviteOpens(mine, 'demo-padel-du-lac')).toBe(true);
    expect(inviteOpens(mine, 'demo-autre-club')).toBe(false);
    expect(inviteOpens(invite(scopeForDemo(null)), 'demo-autre-club')).toBe(false);
    expect(inviteOpens(null, 'demo')).toBe(false);
  });

  it('la portée est signée : la changer invalide le cookie', async () => {
    const value = await signInviteCookie('p-123', 'visite', SECRET);
    expect(await verifyInviteCookie(value.replace('.visite.', '.invite.'), SECRET)).toBeNull();
  });

  it('un cookie d’avant les portées vaut une simple visite', async () => {
    const payload = `p-123.${Date.now() + 60000}`;
    const { createHmac } = jest.requireActual('node:crypto');
    const sig = createHmac('sha256', SECRET).update(payload).digest('base64url');
    expect(await verifyInviteCookie(`${payload}.${sig}`, SECRET)).toEqual({ prospectId: 'p-123', scope: 'visite' });
  });
});
