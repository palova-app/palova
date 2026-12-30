jest.mock('../../../lib/api', () => ({
  api: { joinClub: jest.fn().mockResolvedValue({ ok: true }) },
}));
jest.mock('../../../lib/session/session', () => ({
  setClubContext: jest.fn(), sessionCookieIsHostOnly: jest.fn(() => true), getCookie: jest.fn(() => null),
}));
jest.mock('../../../lib/access/clubUrl', () => ({
  clubUrl: (s: string, p: string) => `https://${s}.test${p}`,
  platformUrl: (p: string) => `https://test${p}`,
}));
jest.mock('../../../lib/nav', () => ({ hardNavigate: jest.fn(), currentHost: jest.fn(() => 'localhost:3000') }));

import {
  bridgeOutUrl, clubHref, finishAuth, goToClub, goToPlatform, safeNext, startClubImpersonation,
} from '../../../lib/session/postAuth';
import { api } from '../../../lib/api';
import { getCookie, sessionCookieIsHostOnly, setClubContext } from '../../../lib/session/session';
import { hardNavigate } from '../../../lib/nav';

// Les clubs gérés voyagent DANS la réponse de connexion (plus de 2e aller-retour
// api.getMyClubs) : chaque test pose directement la liste que finishAuth doit router.
const auth = (memberships: { slug: string; clubId: string; role: string }[] = []) =>
  ({ token: 't', user: { isSuperAdmin: false }, memberships }) as never;

/** Fragment d'une URL de pont, décodé. */
const frag = (url: string) => new URLSearchParams(url.split('#')[1]);

describe('safeNext (anti open-redirect)', () => {
  it('accepte un chemin interne', () => { expect(safeNext('/parties')).toBe('/parties'); });
  it('accepte un chemin interne avec query', () => { expect(safeNext('/parties?x=1')).toBe('/parties?x=1'); });
  it('rejette une URL absolue', () => { expect(safeNext('https://evil.example')).toBeUndefined(); });
  it('rejette le protocol-relative //', () => { expect(safeNext('//evil.example')).toBeUndefined(); });
  it('rejette la ruse backslash', () => { expect(safeNext('/\\evil.example')).toBeUndefined(); });
  it('rejette vide ou indéfini', () => { expect(safeNext(undefined)).toBeUndefined(); expect(safeNext('')).toBeUndefined(); });
});

describe('finishAuth — retour next', () => {
  beforeEach(() => jest.clearAllMocks());

  it('hôte club, non-staff, avec next → redirige vers next', async () => {
    const push = jest.fn();
    await finishAuth(auth(), 'demo', { push }, '/parties'); // pas staff de ce club
    expect(push).toHaveBeenCalledWith('/parties');
  });

  // Se connecter n'est PAS un acte d'adhésion : cette ligne défaisait le « Quitter » de
  // /me/profile?tab=clubs dès la connexion suivante.
  it('hôte club → n\'adhère PAS automatiquement au club de l\'hôte', async () => {
    await finishAuth(auth(), 'demo', { push: jest.fn() }, '/parties');
    expect(api.joinClub).not.toHaveBeenCalled();
  });

  it('hôte club, non-staff, sans next → redirige vers /', async () => {
    const push = jest.fn();
    await finishAuth(auth(), 'demo', { push });
    expect(push).toHaveBeenCalledWith('/');
  });

  it('hôte club, staff → ignore next, va sur /admin, retient le club géré', async () => {
    const push = jest.fn();
    await finishAuth(auth([{ slug: 'demo', clubId: 'c1', role: 'OWNER' }]), 'demo', { push }, '/parties');
    expect(push).toHaveBeenCalledWith('/admin');
    expect(setClubContext).toHaveBeenCalledWith('c1');
  });

  it('hôte club, non-staff, next malveillant → ignoré, redirige vers /', async () => {
    const push = jest.fn();
    await finishAuth(auth(), 'demo', { push }, 'https://evil.example');
    expect(push).toHaveBeenCalledWith('/');
  });
});

describe('finishAuth — administrateur de la plateforme', () => {
  const admin = { token: 't', user: { isSuperAdmin: true }, memberships: [] } as never;
  it.each([
    ['/superadmin/clubs/new', '/superadmin/clubs/new'],
    [undefined, '/superadmin'],
    ['/parties', '/superadmin'],
    ['/superadminx', '/superadmin'],
    ['//evil.example/superadmin', '/superadmin'],
  ])('next %s → %s', async (next, to) => {
    const push = jest.fn();
    await finishAuth(admin, null, { push }, next);
    expect(push).toHaveBeenCalledWith(to);
  });
});

describe('finishAuth — hôte plateforme, gérant → admin du sous-domaine club', () => {
  const managed = () => auth([{ slug: 'demo', clubId: 'c1', role: 'OWNER' }]);
  beforeEach(() => jest.clearAllMocks());

  it('en dev (cookie host-only, *.localhost) → pont de session, SANS jeton dans l\'URL', async () => {
    (sessionCookieIsHostOnly as jest.Mock).mockReturnValue(true);
    await finishAuth(managed(), null, { push: jest.fn() });
    expect(hardNavigate).toHaveBeenCalledTimes(1);
    const url = (hardNavigate as jest.Mock).mock.calls[0][0] as string;
    expect(url.startsWith('/session-bridge/depart#')).toBe(true);
    expect(url).not.toContain('token');
    expect(frag(url).get('target')).toBe('https://demo.test');
    expect(frag(url).get('to')).toBe('/admin');
    expect(frag(url).get('clubId')).toBe('c1');
  });

  it('en prod (cookie partagé entre sous-domaines) → redirige direct vers /admin, sans pont', async () => {
    (sessionCookieIsHostOnly as jest.Mock).mockReturnValue(false);
    await finishAuth(managed(), null, { push: jest.fn() });
    expect(hardNavigate).toHaveBeenCalledWith('https://demo.test/admin');
  });
});

// Toute navigation plateforme → sous-domaine club doit passer par le même pont, pas
// seulement celle du back-office : sinon, en dev (cookie host-only), on débarque sur le
// club avec l'ancien cookie du compte précédent (bug « je me retrouve Jean Dupont »).
describe('goToClub — navigation joueur vers un club', () => {
  beforeEach(() => jest.clearAllMocks());

  it('en dev (cookie host-only) → passe par le pont de session, sans jeton', () => {
    (sessionCookieIsHostOnly as jest.Mock).mockReturnValue(true);
    goToClub('demo', 'session-cookie');
    const url = (hardNavigate as jest.Mock).mock.calls[0][0] as string;
    expect(url.startsWith('/session-bridge/depart#')).toBe(true);
    expect(url).not.toContain('token');
    expect(frag(url).get('to')).toBe('/');
  });

  it('en prod (cookie partagé) → navigation directe, sans pont', () => {
    (sessionCookieIsHostOnly as jest.Mock).mockReturnValue(false);
    goToClub('demo', 'session-cookie');
    expect(hardNavigate).toHaveBeenCalledWith('https://demo.test/');
  });

  it('visiteur non connecté → navigation directe même en dev : rien à ponter', () => {
    (sessionCookieIsHostOnly as jest.Mock).mockReturnValue(true);
    goToClub('demo', null);
    expect(hardNavigate).toHaveBeenCalledWith('https://demo.test/');
  });

  it('destination explicite conservée', () => {
    (sessionCookieIsHostOnly as jest.Mock).mockReturnValue(false);
    goToClub('demo', 'session-cookie', '/parties');
    expect(hardNavigate).toHaveBeenCalledWith('https://demo.test/parties');
  });
});

// Les liens vers un club sont des <a> : les intercepter au clic casserait le clic-milieu et
// les target="_blank". On produit donc directement le bon href. La session est lue sur le
// témoin pv_auth (comme useAuth).
describe('clubHref — href d\'un lien vers un club', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    (getCookie as jest.Mock).mockReturnValue('1');
  });

  it('en dev (cookie host-only) + connecté → href vers le pont, sans jeton', () => {
    (sessionCookieIsHostOnly as jest.Mock).mockReturnValue(true);
    const url = clubHref('demo', '/parties/p1');
    expect(url.startsWith('/session-bridge/depart#')).toBe(true);
    expect(url).not.toContain('token');
    expect(frag(url).get('to')).toBe('/parties/p1');
  });

  it('en prod (cookie partagé) → href club direct', () => {
    (sessionCookieIsHostOnly as jest.Mock).mockReturnValue(false);
    expect(clubHref('demo', '/parties/p1')).toBe('https://demo.test/parties/p1');
  });

  it('visiteur non connecté → href direct même en dev (rien à ponter)', () => {
    (sessionCookieIsHostOnly as jest.Mock).mockReturnValue(true);
    (getCookie as jest.Mock).mockReturnValue(null);
    expect(clubHref('demo', '/parties/p1')).toBe('https://demo.test/parties/p1');
  });

  it('destination par défaut = racine du club', () => {
    (sessionCookieIsHostOnly as jest.Mock).mockReturnValue(false);
    expect(clubHref('demo')).toBe('https://demo.test/');
  });
});

describe('finishAuth — hôte plateforme, joueur (pas staff) → accueil plateforme', () => {
  beforeEach(() => jest.clearAllMocks());

  it('sans club géré → redirige vers / (accueil personnalisé), pas /clubs', async () => {
    const push = jest.fn();
    await finishAuth(auth(), null, { push });
    expect(push).toHaveBeenCalledWith('/');
    expect(hardNavigate).not.toHaveBeenCalled();
  });
});

describe('startClubImpersonation — démarrage d\'un emprunt d\'identité', () => {
  beforeEach(() => jest.clearAllMocks());

  // Le serveur a déjà posé la session empruntée et rangé la session super-admin dans
  // pv_restore (HttpOnly) : plus aucun jeton ne transite par la page.
  it('prod : navigation directe vers le club, club retenu, aucun jeton dans l\'URL', () => {
    (sessionCookieIsHostOnly as jest.Mock).mockReturnValue(false);
    startClubImpersonation('arena', '/admin', 'club-1');
    expect(setClubContext).toHaveBeenCalledWith('club-1');
    expect(hardNavigate).toHaveBeenCalledWith('https://arena.test/admin');
  });

  it('dev : passe par le pont, sans jeton', () => {
    (sessionCookieIsHostOnly as jest.Mock).mockReturnValue(true);
    startClubImpersonation('arena', '/admin', 'club-1');
    const url = (hardNavigate as jest.Mock).mock.calls[0][0] as string;
    expect(url.startsWith('/session-bridge/depart#')).toBe(true);
    expect(url).not.toContain('token');
    expect(frag(url).get('target')).toBe('https://arena.test');
  });
});

describe('goToPlatform — saut vers la plateforme', () => {
  beforeEach(() => jest.clearAllMocks());

  it('en dev (cookie host-only) → passe par le pont de session, sans jeton', () => {
    (sessionCookieIsHostOnly as jest.Mock).mockReturnValue(true);
    goToPlatform('session-cookie', '/superadmin/clubs');
    const url = (hardNavigate as jest.Mock).mock.calls[0][0] as string;
    expect(url.startsWith('/session-bridge/depart#')).toBe(true);
    expect(frag(url).get('target')).toBe('https://test');
    expect(frag(url).get('to')).toBe('/superadmin/clubs');
  });

  it('en prod (cookie partagé) → navigation directe, sans pont', () => {
    (sessionCookieIsHostOnly as jest.Mock).mockReturnValue(false);
    goToPlatform('session-cookie', '/superadmin/clubs');
    expect(hardNavigate).toHaveBeenCalledWith('https://test/superadmin/clubs');
  });
});

describe('bridgeOutUrl', () => {
  it('encode la cible, la page visée et le club', () => {
    const p = frag(bridgeOutUrl('http://demo.localhost:3000', '/admin', 'c1'));
    expect(p.get('target')).toBe('http://demo.localhost:3000');
    expect(p.get('to')).toBe('/admin');
    expect(p.get('clubId')).toBe('c1');
  });
});
