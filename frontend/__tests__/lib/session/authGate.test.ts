import { isPublicPath, isPlatformPublicPath, isClubPublicPath, loginRedirectQuery } from '../../../lib/session/authGate';

describe('isPublicPath', () => {
  it('autorise les portes d\'entrée', () => {
    expect(isPublicPath('/login')).toBe(true);
    expect(isPublicPath('/register')).toBe(true);
    expect(isPublicPath('/clubs/new')).toBe(true);
    expect(isPublicPath('/contact')).toBe(true); // un prospect n'a pas encore de compte
    expect(isPublicPath('/login/whatever')).toBe(true);
  });

  it('autorise la réinitialisation de mot de passe (utilisateur déconnecté)', () => {
    expect(isPublicPath('/forgot-password')).toBe(true);
  });

  it('verrouille le reste du site', () => {
    expect(isPublicPath('/')).toBe(false);
    expect(isPublicPath('/reserver')).toBe(false);
    expect(isPublicPath('/tournois')).toBe(false);
    expect(isPublicPath('/me/reservations')).toBe(false);
    expect(isPublicPath('/infos')).toBe(false);
  });

  it('distingue l\'annuaire /clubs (privé) de /clubs/new (public)', () => {
    expect(isPublicPath('/clubs')).toBe(false);
    expect(isPublicPath('/clubs/new')).toBe(true);
  });

  it('autorise les pages de contenu public (légales, FAQ, offres, tarifs)', () => {
    for (const p of ['/faq', '/cgu', '/cgv', '/mentions-legales', '/confidentialite', '/offres', '/tarifs']) {
      expect(isPublicPath(p)).toBe(true);
    }
  });

  // La landing B2B est faite pour un prospect sans compte — sur les deux hôtes, comme /tarifs.
  it('/pour-les-clubs est public sur les deux hôtes (landing B2B pour prospects sans compte)', () => {
    expect(isPublicPath('/pour-les-clubs')).toBe(true);
    expect(isClubPublicPath('/pour-les-clubs')).toBe(true);
    expect(isPlatformPublicPath('/pour-les-clubs')).toBe(true);
  });

  // ⚠️ Sans ça, un visiteur anonyme qui soumet « Voir la démo » est renvoyé vers /login AVANT
  // que la route ne s'exécute (constaté le 2026-09-23, en conditions réelles verrou posé) :
  // le mur de connexion et le verrou d'invitation sont deux murs séparés, et il faut passer
  // les deux, pas un seul.
  it('/api/vitrine/demo est public (route de « Voir la démo », sans session)', () => {
    expect(isPublicPath('/api/vitrine/demo')).toBe(true);
    expect(isPlatformPublicPath('/api/vitrine/demo')).toBe(true);
  });

  it('rend /parties public (parties ouvertes visibles sans login)', () => {
    expect(isPublicPath('/parties')).toBe(true);
  });

  it('rend /club public (présentation du club visible sans login)', () => {
    expect(isPublicPath('/club')).toBe(true);
  });

  it('ne rend PAS /decouvrir public ici (référencée explicitement par hôte, pas dans PUBLIC_PATHS)', () => {
    expect(isPublicPath('/decouvrir')).toBe(false);
  });

  it('/archive/* est public : l’archive de l’accueil VISITEUR doit s’ouvrir sans session', () => {
    expect(isPublicPath('/archive')).toBe(true);
    expect(isPublicPath('/archive/accueil-visiteur')).toBe(true);
    expect(isPlatformPublicPath('/archive/decouvrir')).toBe(true);
  });

  it('/aide est public (page Aide joueur)', () => {
    expect(isPublicPath('/aide')).toBe(true);
    expect(isClubPublicPath('/aide')).toBe(true);
    expect(isPlatformPublicPath('/aide')).toBe(true);
  });

  // La grille des 8 paliers est du contenu, pas une donnée de club : on doit pouvoir
  // l'envoyer à quelqu'un qui n'a pas de compte, depuis les deux hôtes.
  it('/niveaux est public sur les deux hôtes (grille des niveaux de padel)', () => {
    expect(isPublicPath('/niveaux')).toBe(true);
    expect(isClubPublicPath('/niveaux')).toBe(true);
    expect(isPlatformPublicPath('/niveaux')).toBe(true);
  });
});

describe('isPlatformPublicPath', () => {
  it('ouvre la racine `/` (vitrine marketing) — propre à l\'hôte plateforme', () => {
    expect(isPlatformPublicPath('/')).toBe(true);
  });

  it('hérite des chemins publics communs', () => {
    expect(isPlatformPublicPath('/tarifs')).toBe(true);
    expect(isPlatformPublicPath('/login')).toBe(true);
  });

  it('garde les chemins privés verrouillés', () => {
    expect(isPlatformPublicPath('/me/reservations')).toBe(false);
    expect(isPlatformPublicPath('/superadmin')).toBe(false);
  });

  it('/tournois est public sur l\'hôte plateforme (calendrier national)', () => {
    expect(isPlatformPublicPath('/tournois')).toBe(true);
  });

  it('/tournois/abc (fiche) n\'est PAS forcé public par cette règle (vit sur l\'hôte club)', () => {
    expect(isPlatformPublicPath('/tournois/abc')).toBe(false);
  });

  it('/decouvrir est public sur l\'hôte plateforme (la page y vit réellement)', () => {
    expect(isPlatformPublicPath('/decouvrir')).toBe(true);
  });

  it('n\'altère pas isPublicPath : `/` n\'y est pas (la racine club passe par isClubPublicPath)', () => {
    expect(isPublicPath('/')).toBe(false);
  });
});

describe('isClubPublicPath', () => {
  it('ouvre la racine `/` — le Club-house est la vitrine publique du club', () => {
    expect(isClubPublicPath('/')).toBe(true);
  });

  it('hérite des chemins publics communs (/parties, /club, légales…)', () => {
    expect(isClubPublicPath('/parties')).toBe(true);
    expect(isClubPublicPath('/club')).toBe(true);
    expect(isClubPublicPath('/login')).toBe(true);
  });

  it('garde les chemins privés verrouillés', () => {
    expect(isClubPublicPath('/me/reservations')).toBe(false);
    expect(isClubPublicPath('/admin')).toBe(false);
  });

  it('ouvre /reserver — la grille est la VITRINE du club, on réserve après s\'être connecté', () => {
    // ⚠️ Ouvert le 2026-08-10. `ClubReserve` est déjà écrit pour l'anonyme (chaque appel
    // personnel est gardé par `if (!token)`, et taper un créneau renvoie vers /login) : c'est
    // le proxy qui fermait la porte avant, et le visiteur tombait sur « Connectez-vous » là où
    // la démonstration envoyée aux clubs promet « promenez-vous dedans, rien à créer ».
    // Le verrou réel reste côté serveur — `holdSlot` exige un token, la grille non.
    expect(isClubPublicPath('/reserver')).toBe(true);
  });

  it('n\'ouvre PAS /reserver sur l\'hôte plateforme (la page n\'y existe pas)', () => {
    expect(isPlatformPublicPath('/reserver')).toBe(false);
  });

  it('ouvre /classement — même raison que /reserver, un jour plus tard', () => {
    // ⚠️ Ouvert le 2026-08-11. Le verrou n'a jamais été ici : ce qui protège les joueurs est
    // l'opt-in `showInLeaderboard` (faux par défaut), le `noindex` de la page, et le fait
    // qu'on n'y publie que nom + niveau — ce que /parties, publique, montre déjà de tout
    // joueur inscrit à une partie ouverte. Côté serveur, `clubLeaderboard` accepte désormais
    // un appelant nul et rend `me: null`.
    expect(isClubPublicPath('/classement')).toBe(true);
  });

  it('n\'ouvre PAS /classement sur l\'hôte plateforme (le classement est celui d\'UN club)', () => {
    expect(isPlatformPublicPath('/classement')).toBe(false);
  });

  it('ouvre les fiches et listes tournoi/event (liées depuis la vitrine, pensées pour l\'anonyme)', () => {
    expect(isClubPublicPath('/tournois')).toBe(true);
    expect(isClubPublicPath('/tournois/abc123')).toBe(true);
    expect(isClubPublicPath('/events')).toBe(true);
    expect(isClubPublicPath('/events/xyz789')).toBe(true);
  });

  it('/decouvrir est public sur un hôte club (la page s\'y renvoie elle-même vers la plateforme)', () => {
    expect(isClubPublicPath('/decouvrir')).toBe(true);
  });

  it('isClubPublicPath: /terrains et ses sous-chemins sont publics', () => {
    expect(isClubPublicPath('/terrains')).toBe(true);
    expect(isClubPublicPath('/terrains/abc123')).toBe(true);
  });
});

describe('loginRedirectQuery', () => {
  it('mémorise le chemin demandé en ?next= (encodé)', () => {
    expect(loginRedirectQuery('/me/matches')).toBe('?next=%2Fme%2Fmatches');
  });

  it('conserve la query string du chemin d\'origine', () => {
    expect(loginRedirectQuery('/parties', '?vue=matchs')).toBe('?next=%2Fparties%3Fvue%3Dmatchs');
  });

  it('round-trip : /login lit le next décodé via URLSearchParams (comme nextPath)', () => {
    const q = loginRedirectQuery('/me/matches', '?vue=matchs');
    expect(new URLSearchParams(q).get('next')).toBe('/me/matches?vue=matchs');
  });

  it('ne mémorise rien pour la racine (aucune cible utile à restaurer)', () => {
    expect(loginRedirectQuery('/')).toBe('');
    expect(loginRedirectQuery('/', '')).toBe('');
  });
});
