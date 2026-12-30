import { NextRequest, NextResponse } from 'next/server';
import { isClubPublicPath, isPlatformPublicPath, loginRedirectQuery } from './lib/session/authGate';
import { clubSlugFromHost } from './lib/access/host';
import { ROOT_DOMAINS, rootForHost, CANONICAL_ROOT } from './lib/access/roots';
import { parseLockSlugs, lockApplies, openedBySlug } from './lib/access/siteLock';
import { visitorHomeFor } from './lib/access/platformHome';
import { INVITE_COOKIE, INVITE_MAX_AGE, inviteOpens, scopeForDemo, signInviteCookie, verifyInviteCookie, type InviteScope } from './lib/access/inviteCookie';
import { inviteDecision, isAuthDoor, isOpenToAll } from './lib/access/inviteGate';
import { isLegalPage, isSocialCrawler } from './lib/access/crawlers';
import { isOpenToEveryone } from './lib/access/openPaths';
import { isPalovaOfferPage } from './lib/platform/operator';
import { TOKEN_COOKIE, SESSION_COOKIE, AUTH_HINT_COOKIE } from './lib/access/roots';
import { legacyUpgrade } from './lib/session/legacySession';

const SESSION_MAX_AGE = 60 * 60 * 24 * 7; // 7 jours, aligné sur l'expiration du JWT

function portSuffix(host: string): string {
  const i = host.indexOf(':');
  return i >= 0 ? host.slice(i) : '';
}

/**
 * Vrai si une redirection vers `target` est irréalisable depuis cette requête, parce que Next
 * en ferait un `Location` RELATIF que le navigateur relancerait sur l'hôte courant — boucle.
 *
 * ⚠️ Next relativise le `Location` de toute réponse de middleware dont la cible partage
 * l'origine de `request.nextUrl`. En dev, `nextUrl.origin` est l'adresse d'écoute du serveur
 * (`http://localhost:3000`) et NON l'en-tête `Host` : or c'est aussi la racine plateforme.
 * Donc `<slug>.localhost:3000/clubs/new` → `localhost:3000/clubs/new` ressortait en
 * `location: /clubs/new`, que le navigateur rejouait sur le sous-domaine club.
 * ERR_TOO_MANY_REDIRECTS, constaté le 2026-08-03. Ni `NextResponse.redirect` ni un `Response`
 * construit à la main n'y échappent — la réécriture est en aval du middleware.
 *
 * Impossible en prod : la cible y est la racine (`palova.fr`) alors que ce code ne s'exécute
 * que sur un hôte club (`<slug>.palova.fr`). Les deux origines ne coïncident jamais.
 */
function redirectWouldLoop(target: string, origin: string): boolean {
  return target === origin || target.startsWith(`${origin}/`);
}

/**
 * La session est-elle celle d'un super-admin ? Demandé au backend (`GET /api/auth/superadmin`,
 * 204 = oui) : le proxy ne connaît pas le secret des jetons. Panne ou délai = non — on retombe
 * sur la page d'invitation, jamais sur une ouverture par défaut.
 */
async function isSuperAdminSession(token: string): Promise<boolean> {
  try {
    const r = await fetch(`${process.env.NEXT_PUBLIC_API_URL || 'http://localhost:3001'}/api/auth/superadmin`, {
      headers: { Authorization: `Bearer ${token}` },
      signal: AbortSignal.timeout(3000),
    });
    return r.status === 204;
  } catch {
    return false;
  }
}

export async function proxy(request: NextRequest) {
  const host = request.headers.get('host') || '';
  const url = request.nextUrl;
  // Racine du domaine effectivement visité (.fr ou .app) : les redirections same-host
  // doivent rester sur ce domaine, jamais sauter d'un domaine racine à l'autre.
  const currentRoot = rootForHost(host) || CANONICAL_ROOT;
  const slug = clubSlugFromHost(host, ROOT_DOMAINS);

  // Verrou d'accès privé (Basic Auth) — actif uniquement si SITE_USER/SITE_PASS sont définis
  // (donc inactif en local, et trivial à retirer en supprimant ces variables d'env).
  // `SITE_LOCK_SLUGS` en restreint la portée à quelques clubs (cf. lib/access/siteLock.ts) : c'est ce
  // qui permet d'ouvrir la plateforme et le club pilote en laissant l'écosystème de
  // démonstration derrière son mot de passe. Vide/absent = tout le site, comme avant.
  // ⚠️ Doit rester la PREMIÈRE décision : avant toute redirection, sinon un hôte verrouillé
  // renverrait un 302 vers /login (donc l'existence du club) au lieu d'un 401 muet.
  const U = process.env.SITE_USER, P = process.env.SITE_PASS;
  // ⚠️ La page vitrine et ses deux voisines sont servies à TOUT LE MONDE sur l'hôte plateforme,
  // pour que les posts LinkedIn/Instagram mènent quelque part (cf. `lib/access/openPaths.ts`). Traitées
  // comme un hôte non verrouillé : ni invitation, ni Basic Auth. Un code `?c=` y reste compté.
  const openToEveryone = !slug && isOpenToEveryone(url.pathname);
  // `SITE_OPEN_SLUGS` : clubs ouverts malgré un site entièrement fermé (la démo générale).
  const openClub = openedBySlug(slug, parseLockSlugs(process.env.SITE_OPEN_SLUGS), url.pathname);
  const locked = !openToEveryone && !openClub && !!(U && P) && lockApplies(slug, parseLockSlugs(process.env.SITE_LOCK_SLUGS));

  // Les identifiants d'accès sont-ils fournis et corrects ? Calculé ICI, pour servir aux deux
  // verrous ci-dessous. ⚠️ C'est la porte de service : sans elle, poser INVITE_COOKIE_SECRET
  // rendait SITE_USER/SITE_PASS totalement inopérants, et seul un code de prospect ouvrait
  // encore le site — y compris pour nous, alors que l'écran qui fabrique ces codes vit
  // derrière ce même verrou. Aucun 401 n'est renvoyé quand l'invitation est active : un
  // prospect sans identifiants voit la page d'invitation, jamais la fenêtre grise.
  const basicAuthOk = (() => {
    if (!U || !P) return false;
    const [scheme, encoded] = (request.headers.get('authorization') || '').split(' ');
    if (scheme !== 'Basic' || !encoded) return false;
    const [user, pass] = atob(encoded).split(':');
    return user === U && pass === P;
  })();

  // Invitation de la campagne de prospection — AVANT le Basic Auth, pour qu'un gérant
  // muni de son lien n'ait jamais la fenêtre grise du navigateur.
  const inviteSecret = process.env.INVITE_COOKIE_SECRET;
  if (inviteSecret) {
    const code = url.searchParams.get('c');
    const cookieValue = request.cookies.get(INVITE_COOKIE)?.value ?? '';
    const invite = cookieValue ? await verifyInviteCookie(cookieValue, inviteSecret) : null;
    // Robot d'aperçu de lien, sur un chemin DÉJÀ PUBLIC : il passe, pour que la vignette
    // WhatsApp/Facebook se fabrique. Sans ça, il lit `/invitation` et l'aperçu d'une partie
    // partagée est le générique « Palova · Réservez votre terrain… » (constaté le 2026-08-18).
    // ⚠️ Le croisement avec le chemin public est ici, jamais dans `inviteDecision` : un robot
    // n'entre pas sur `/admin`, `/me` ou `/reserver` sous prétexte qu'il s'annonce robot.
    const publicPath = slug ? isClubPublicPath(url.pathname) : isPlatformPublicPath(url.pathname);
    const crawler = publicPath && !isLegalPage(slug, url.pathname) && isSocialCrawler(request.headers.get('user-agent'));
    const gate = {
      locked, code, cookieValid: inviteOpens(invite, slug), basicAuthOk, crawler,
      openToAll: isOpenToAll(slug, url.pathname) || isAuthDoor(slug, url.pathname),
    };
    let decision = inviteDecision(gate);
    // Le super-admin connecté passe sans code. Appel au backend SEULEMENT quand la page
    // « sur invitation » allait être servie ET qu'une session existe : un visiteur sans session
    // ne coûte rien, et un invité muni de son cookie non plus.
    if (decision === 'invitation') {
      const sessionToken = request.cookies.get(SESSION_COOKIE)?.value ?? request.cookies.get(TOKEN_COOKIE)?.value;
      if (sessionToken && await isSuperAdminSession(sessionToken)) decision = inviteDecision({ ...gate, superAdmin: true });
    }

    if (decision === 'claim-code') {
      // Un seul appel réseau par prospect ET par navigateur : ensuite le cookie suffit.
      let prospectId: string | null = null;
      let scope: InviteScope = 'invite';
      try {
        const res = await fetch(`${process.env.NEXT_PUBLIC_API_URL || 'http://localhost:3001'}/api/invite/visit`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          // ⚠️ Le user-agent est RELAYÉ dans le corps : cet appel part du serveur, l'en-tête
          // que verrait le backend serait celui de `fetch`. C'est le premier indice pour
          // distinguer un gérant d'un antivirus de messagerie qui pré-clique le lien.
          body: JSON.stringify({ code, userAgent: request.headers.get('user-agent') || '' }),
        });
        if (res.ok) {
          const data = (await res.json()) as { prospectId?: string; demoSlug?: string | null };
          prospectId = data.prospectId ?? null;
          scope = scopeForDemo(data.demoSlug);
        }
      } catch {
        // Backend injoignable : on ne bloque pas le gérant sur une panne d'enregistrement.
        prospectId = null;
      }
      // ⚠️ On efface TOUJOURS le paramètre, code valide ou non : sinon il reste dans la barre
      // d'adresse, part dans une capture d'écran ou un lien recopié, et le compteur du club
      // se met à compter quelqu'un d'autre.
      const clean = url.clone();
      clean.searchParams.delete('c');
      const out = NextResponse.redirect(clean);
      if (prospectId) {
        out.cookies.set(INVITE_COOKIE, await signInviteCookie(prospectId, scope, inviteSecret), {
          domain: rootForHost(host) ? `.${currentRoot}` : undefined,
          path: '/', maxAge: INVITE_MAX_AGE, httpOnly: true, sameSite: 'lax',
          secure: url.protocol === 'https:',
        });
      }
      return out;
    }

    if (decision === 'invitation') {
      // L'accueil de palova.fr mène à la présentation, session ou pas : la démo ouvre une session
      // valable sur tout `.palova.fr`, et son visiteur tombait sur « sur invitation » en sortant.
      const home = visitorHomeFor(slug, url.pathname, false);
      if (home) return NextResponse.redirect(new URL(home, url));
      // Réécriture (pas redirection) : l'URL demandée est conservée, donc le lien complet
      // reste valable si le visiteur finit par coller son code.
      // ⚠️ `noindex` : la page répond 200, un moteur de recherche la prendrait pour le contenu
      // de l'adresse demandée.
      const out = NextResponse.rewrite(new URL('/invitation', url));
      out.headers.set('X-Robots-Tag', 'noindex');
      return out;
    }
    // decision === 'allow' → on tombe dans la suite sans repasser par le Basic Auth.
  } else if (locked) {
    if (!basicAuthOk && !isOpenToAll(slug, url.pathname)) {
      return new NextResponse('Authentification requise', {
        status: 401,
        headers: { 'WWW-Authenticate': 'Basic realm="palova", charset="UTF-8"' },
      });
    }
  }

  // Installation tierce : nos pages de présentation et de tarifs n'y ont pas de sens.
  if (isPalovaOfferPage(slug, url.pathname)) {
    const to = url.clone();
    to.pathname = '/';
    return NextResponse.redirect(to);
  }

  // Session : le cookie HttpOnly `pv_session`, ou un ancien `token` écrit par l'ancien site,
  // qu'on bascule ici (le proxy voit tous les cookies, HttpOnly compris — cf.
  // lib/session/legacySession.ts, spec 2026-09-30). Un seul appel au backend par navigateur : la
  // bascule efface l'ancien cookie.
  const legacy = request.cookies.get(TOKEN_COOKIE)?.value ?? null;
  const decision = await legacyUpgrade(legacy, async (t) => {
    const r = await fetch(`${process.env.NEXT_PUBLIC_API_URL || 'http://localhost:3001'}/api/auth/session`, {
      headers: { Authorization: `Bearer ${t}` },
    });
    return r.ok;
  });
  // Verrou de connexion : sans session et hors page publique → /login (même hôte).
  // Backend injoignable ('none' avec un ancien token) : l'ancien token ouvre encore les pages —
  // une panne ne doit pas renvoyer tout le monde vers /login ; la bascule se fera plus tard.
  const token = decision.action === 'promote'
    ? decision.token
    : (request.cookies.get(SESSION_COOKIE)?.value ?? (decision.action === 'none' ? legacy : null));
  /** Pose le résultat de la bascule sur la réponse, quelle qu'elle soit (page, redirection). */
  const withSession = <R extends NextResponse>(out: R): R => {
    if (decision.action === 'none') return out;
    const base = {
      path: '/', sameSite: 'lax' as const, secure: url.protocol === 'https:',
      ...(currentRoot !== 'localhost' && rootForHost(host) ? { domain: `.${currentRoot}` } : {}),
    };
    out.cookies.set(TOKEN_COOKIE, '', { ...base, maxAge: 0 });
    if (decision.action === 'promote') {
      out.cookies.set(SESSION_COOKIE, decision.token, { ...base, httpOnly: true, maxAge: SESSION_MAX_AGE });
      out.cookies.set(AUTH_HINT_COOKIE, '1', { ...base, maxAge: SESSION_MAX_AGE });
    }
    return out;
  };
  const redirectToLogin = () => {
    // Mémorise la page demandée en `?next=` pour y revenir après connexion (lien de mail
    // ouvert sans session). `to = url.clone()` n'est pas muté par le helper, qui lit l'URL
    // d'origine ; `finishAuth`/`safeNext` revalident le `next` côté client (même hôte).
    const to = url.clone();
    to.pathname = '/login';
    to.search = loginRedirectQuery(url.pathname, url.search);
    return withSession(NextResponse.redirect(to));
  };

  if (!slug) {
    // HOST PLATEFORME — rétro-compat /c/<slug> → racine du sous-domaine club
    const m = url.pathname.match(/^\/c\/([^/]+)\/?$/);
    if (m) return withSession(NextResponse.redirect(`${url.protocol}//${m[1]}.${currentRoot}${portSuffix(host)}/`));
    const visitorHome = visitorHomeFor(slug, url.pathname, !!token);
    if (visitorHome) {
      const to = url.clone();
      to.pathname = visitorHome;
      return withSession(NextResponse.redirect(to));
    }
    if (!token && !isPlatformPublicPath(url.pathname)) return redirectToLogin();
    // Hôte plateforme : on retire les en-têtes internes (sinon un client peut les forger
    // et déclencher la redirection d'alias du layout — vecteur d'open redirect / cache poisoning).
    const cleaned = new Headers(request.headers);
    cleaned.delete('x-club-slug');
    cleaned.delete('x-club-path');
    return withSession(NextResponse.next({ request: { headers: cleaned } }));
  }

  // HOST CLUB
  // L'annuaire et la création de club n'existent que sur la plateforme.
  if (url.pathname === '/clubs' || url.pathname.startsWith('/clubs/')) {
    const target = `${url.protocol}//${currentRoot}${portSuffix(host)}${url.pathname}`;
    // Cas normal (toute la prod). Sinon — dev seulement, cf. `redirectWouldLoop` — on NE
    // redirige pas et on laisse la requête suivre le chemin d'hôte club habituel : la page se
    // rend telle quelle, en repassant par le verrou de connexion. Mieux qu'une boucle, et sans
    // ouvrir de porte : `/clubs/new` est public, `/clubs` ne l'est pas et reste gardé.
    if (!redirectWouldLoop(target, url.origin)) return withSession(NextResponse.redirect(target));
  }
  if (!token && !isClubPublicPath(url.pathname)) return redirectToLogin();
  // Injecte le slug + le chemin complet pour le layout serveur (résolution d'alias → redirection 308).
  const headers = new Headers(request.headers);
  headers.set('x-club-slug', slug);
  headers.set('x-club-path', url.pathname + url.search);
  return withSession(NextResponse.next({ request: { headers } }));
}

export const config = {
  // Exclut les fichiers statiques (extension connue en fin de chemin) — ⚠️ pas « tout chemin
  // contenant un point » : ça excluait à tort des segments dynamiques comme les types d'email
  // (`registration.confirmed`), qui perdaient x-club-slug et restaient bloqués sur « Chargement… ».
  // ⚠️ mp4/webm : sans eux, les vidéos de la vitrine recevaient la page d'invitation.
  // ⚠️ `api/` exclu : `/api/*` de la page part au backend (Caddy en prod, réécriture de
  // next.config en dev) ; le verrou de connexion le renverrait sinon vers /login.
  matcher: [
    '/((?!api/|_next/static|_next/image|favicon.ico|.*\\.(?:ico|png|jpe?g|gif|svg|webp|mp4|webm|css|js|json|woff2?|ttf|map|txt|xml|webmanifest)$).*)',
  ],
};
