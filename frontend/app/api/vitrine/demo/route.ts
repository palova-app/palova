import { NextRequest, NextResponse } from 'next/server';
import { INVITE_COOKIE, INVITE_MAX_AGE, signInviteCookie, verifyInviteCookie } from '@/lib/access/inviteCookie';
import { rootForHost } from '@/lib/access/roots';
import { demoUrlFor } from '@/lib/club/vitrineDemo';

/**
 * « Voir la démo » : enregistre le visiteur côté backend, puis pose le cookie d'invitation.
 *
 * ⚠️ C'est Next qui signe le cookie (le backend ne connaît pas `INVITE_COOKIE_SECRET`, cf.
 * `lib/access/inviteCookie.ts`) : cette route est donc le seul endroit où les deux se rejoignent.
 * ⚠️ Options du cookie IDENTIQUES à celles de `proxy.ts` (bloc `claim-code`) : domaine racine,
 * sinon `demo.palova.fr` ne le verrait pas.
 * ⚠️ Portée `visite` : l'adresse n'est pas vérifiée, elle n'ouvre donc QUE la démo générale, ni
 * `palova.fr` (pages légales) ni la démo d'un autre club. Et un visiteur déjà muni d'une invitation
 * valide la garde : celle-ci est plus étroite, elle lui retirerait l'accès donné par notre lettre.
 * ⚠️ Sans secret (dev), rien n'est verrouillé : on rend l'adresse de la démo sans cookie.
 */
export async function POST(req: NextRequest) {
  const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
  const str = (v: unknown) => (typeof v === 'string' ? v : '');
  const host = req.headers.get('host') || '';

  const res = await fetch(`${process.env.NEXT_PUBLIC_API_URL || 'http://localhost:3001'}/api/invite/demo-request`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email: str(body.email), club: str(body.club), via: str(body.via), website: str(body.website) }),
  }).catch(() => null);

  if (!res) return NextResponse.json({ error: 'UNAVAILABLE' }, { status: 503 });
  const data = (await res.json().catch(() => ({}))) as { prospectId?: string | null; error?: string };
  if (!res.ok) return NextResponse.json({ error: data.error || 'UNAVAILABLE' }, { status: res.status });

  const out = NextResponse.json({ url: demoUrlFor(host, req.nextUrl.protocol) });
  const secret = process.env.INVITE_COOKIE_SECRET;
  const root = rootForHost(host);
  const held = secret ? await verifyInviteCookie(req.cookies.get(INVITE_COOKIE)?.value ?? '', secret) : null;
  if (secret && data.prospectId && !held) {
    out.cookies.set(INVITE_COOKIE, await signInviteCookie(data.prospectId, 'visite', secret), {
      domain: root ? `.${root}` : undefined,
      path: '/', maxAge: INVITE_MAX_AGE, httpOnly: true, sameSite: 'lax',
      secure: req.nextUrl.protocol === 'https:',
    });
  }
  return out;
}
