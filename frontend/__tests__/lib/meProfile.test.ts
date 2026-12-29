import { PROFILE_TABS, parseProfileTab, buildProfileBody, isDirty, licenceDirty, memberSinceYear, suggestedVisibilityFromQuery, phoneLooksValid, postalCodeLooksValid } from '../../lib/meProfile';
import type { MyProfile } from '../../lib/api';

const base: MyProfile = {
  id: 'u1', email: 'emil@palova.fr', firstName: 'Emil', lastName: 'Norvilede', pseudo: null,
  phone: '0639980001', sex: 'MALE', playingSide: null, dominantHand: null,
  birthDate: '1973-07-08T00:00:00.000Z',
  avatarUrl: null, locale: 'fr', isSuperAdmin: false,
  showInLeaderboard: false, autoMatchProposals: false,
  acceptsFriendRequests: true, acceptsDirectMessages: true, statsVisibility: 'NOBODY',
  preferredSport: { id: 'sport-padel', key: 'padel', name: 'Padel' },
  address: null, postalCode: null, city: null,
};

describe('meProfile helpers', () => {
  it('expose 7 onglets dans l’ordre', () => {
    expect(PROFILE_TABS.map((t) => t.key)).toEqual(['identite', 'clubs', 'niveau', 'preferences', 'confidentialite', 'portefeuille', 'securite']);
  });

  it('expose les libellés des onglets (accents compris)', () => {
    expect(PROFILE_TABS.map((t) => t.label)).toEqual(['Identité', 'Mes clubs', 'Niveau', 'Préférences', 'Confidentialité', 'Portefeuille', 'Sécurité']);
  });

  it('parseProfileTab lit ?tab= et retombe sur identite', () => {
    expect(parseProfileTab('?tab=clubs')).toBe('clubs');
    expect(parseProfileTab('?tab=preferences')).toBe('preferences');
    expect(parseProfileTab('?tab=securite')).toBe('securite');
    expect(parseProfileTab('')).toBe('identite');
    expect(parseProfileTab('?tab=nimportequoi')).toBe('identite');
  });

  it('buildProfileBody expose les 15 champs enregistrés (plus de pseudo)', () => {
    expect(Object.keys(buildProfileBody(base)).sort()).toEqual([
      'acceptsDirectMessages', 'acceptsFriendRequests', 'address', 'autoMatchProposals',
      'birthDate', 'city', 'dominantHand', 'locale', 'phone', 'playingSide', 'postalCode',
      'preferredSportId', 'sex', 'showInLeaderboard', 'statsVisibility',
    ]);
  });

  it('buildProfileBody porte côté de jeu et main dominante', () => {
    expect(buildProfileBody({ ...base, playingSide: 'LEFT' }).playingSide).toBe('LEFT');
    expect(buildProfileBody({ ...base, dominantHand: 'LEFT' }).dominantHand).toBe('LEFT');
    expect(buildProfileBody(base).playingSide).toBeNull();
    expect(buildProfileBody(base).dominantHand).toBeNull();
  });

  it('buildProfileBody dérive preferredSportId de l’objet preferredSport', () => {
    expect(buildProfileBody(base).preferredSportId).toBe('sport-padel');
    expect(buildProfileBody({ ...base, preferredSport: null }).preferredSportId).toBeNull();
  });

  it('buildProfileBody normalise birthDate ISO en YYYY-MM-DD et vide → null', () => {
    expect(buildProfileBody(base).birthDate).toBe('1973-07-08');
    expect(buildProfileBody({ ...base, birthDate: null }).birthDate).toBeNull();
  });

  it('buildProfileBody trim le téléphone, vide → null', () => {
    expect(buildProfileBody({ ...base, phone: '  06 09  ' }).phone).toBe('06 09');
    expect(buildProfileBody({ ...base, phone: '   ' }).phone).toBeNull();
  });

  // Le pseudo a été retiré du site le 2026-07-29 : la colonne reste en base et le payload
  // de lecture la porte encore, mais elle ne doit PLUS partir dans le PATCH. Test de
  // non-régression : le jour où quelqu'un remet `pseudo` dans buildProfileBody, il tombe ici.
  it('buildProfileBody n’envoie plus le pseudo, même s’il est présent en lecture', () => {
    expect(buildProfileBody({ ...base, pseudo: 'SmashMaster' })).not.toHaveProperty('pseudo');
    expect(Object.keys(buildProfileBody({ ...base, pseudo: 'SmashMaster' }))).not.toContain('pseudo');
  });

  it('buildProfileBody porte adresse/CP/ville (trim, vide → null)', () => {
    const body = buildProfileBody({ ...base, address: ' 12 rue des Sports ', postalCode: '31000', city: '' });
    expect(body).toMatchObject({ address: '12 rue des Sports', postalCode: '31000', city: null });
  });

  it('buildProfileBody normalise une locale absente en « fr » (miroir du <select>)', () => {
    // Le sélecteur de langue affiche `locale ?? 'fr'`. On normalise donc les DEUX côtés
    // vers ce que l'écran montre : sinon un joueur à locale null qui choisit « Français »
    // rendrait la page dirty alors que rien n'a visuellement changé.
    expect(buildProfileBody({ ...base, locale: null }).locale).toBe('fr');
    expect(isDirty({ ...base, locale: null }, { ...base, locale: 'fr' })).toBe(false);
    expect(isDirty({ ...base, locale: null }, { ...base, locale: 'es' })).toBe(true);
  });

  it('isDirty est faux à l’identique et vrai après chaque champ enregistré', () => {
    expect(isDirty(base, { ...base })).toBe(false);
    expect(isDirty(base, { ...base, phone: '0700000000' })).toBe(true);
    expect(isDirty(base, { ...base, sex: 'FEMALE' })).toBe(true);
    expect(isDirty(base, { ...base, playingSide: 'LEFT' })).toBe(true);
    expect(isDirty(base, { ...base, dominantHand: 'LEFT' })).toBe(true);
    expect(isDirty(base, { ...base, locale: 'es' })).toBe(true);
    expect(isDirty(base, { ...base, showInLeaderboard: true })).toBe(true);
    expect(isDirty(base, { ...base, autoMatchProposals: true })).toBe(true);
    expect(isDirty(base, { ...base, acceptsFriendRequests: false })).toBe(true);
    expect(isDirty(base, { ...base, acceptsDirectMessages: false })).toBe(true);
    expect(isDirty(base, { ...base, preferredSport: null })).toBe(true);
    expect(isDirty(base, { ...base, birthDate: '1980-01-01' })).toBe(true);
    expect(isDirty(base, { ...base, address: '1 av. du Club' })).toBe(true);
    expect(isDirty(base, { ...base, postalCode: '31000' })).toBe(true);
    expect(isDirty(base, { ...base, city: 'Toulouse' })).toBe(true);
    expect(isDirty(base, { ...base, statsVisibility: 'FRIENDS' })).toBe(true);
  });

  it('isDirty ignore les champs NON enregistrés (avatar, pseudo)', () => {
    expect(isDirty(base, { ...base, avatarUrl: '/uploads/avatars/u1-2.png' })).toBe(false);
    // Le pseudo n'est plus éditable : un payload qui en porte un ne doit jamais rendre la
    // page dirty (sinon la SaveBar s'ouvrirait toute seule au chargement).
    expect(isDirty(base, { ...base, pseudo: 'SmashMaster' })).toBe(false);
  });

  it('isDirty est insensible à un retour serveur en ISO complet (régression normalisation)', () => {
    // Le serveur renvoie l'ISO complet, le formulaire manipule YYYY-MM-DD :
    // sans normalisation dans buildProfileBody, la page serait dirty au chargement.
    expect(isDirty(base, { ...base, birthDate: '1973-07-08' })).toBe(false);
  });

  it('licenceDirty compare en ignorant les espaces de bord', () => {
    expect(licenceDirty('LIC42', 'LIC42')).toBe(false);
    expect(licenceDirty('LIC42', '  LIC42  ')).toBe(false);
    expect(licenceDirty('LIC42', 'LIC99')).toBe(true);
    expect(licenceDirty('', 'LIC1')).toBe(true);
  });
});

describe('phoneLooksValid', () => {
  it('accepte vide/blanc (champ optionnel, pas encore rempli)', () => {
    expect(phoneLooksValid('')).toBe(true);
    expect(phoneLooksValid('   ')).toBe(true);
  });

  it('accepte les formats courants FR et international', () => {
    expect(phoneLooksValid('06 39 98 00 01')).toBe(true);
    expect(phoneLooksValid('0639980001')).toBe(true);
    expect(phoneLooksValid('+33 6 39 98 00 01')).toBe(true);
    expect(phoneLooksValid('089090909')).toBe(true);
    expect(phoneLooksValid('01-23-45-67-89')).toBe(true);
    expect(phoneLooksValid('(01) 23 45 67 89')).toBe(true);
  });

  it('refuse les lettres', () => {
    expect(phoneLooksValid('06 09 abcd')).toBe(false);
    expect(phoneLooksValid('0639980001 ext 12')).toBe(false);
  });

  it('refuse trop peu ou trop de chiffres', () => {
    expect(phoneLooksValid('123')).toBe(false);
    expect(phoneLooksValid('0'.repeat(16))).toBe(false);
  });
});

describe('postalCodeLooksValid', () => {
  it('accepte vide/blanc (champ optionnel, pas encore rempli)', () => {
    expect(postalCodeLooksValid('')).toBe(true);
    expect(postalCodeLooksValid('   ')).toBe(true);
  });

  it('accepte un code postal FR à 5 chiffres', () => {
    expect(postalCodeLooksValid('31000')).toBe(true);
    expect(postalCodeLooksValid(' 75012 ')).toBe(true);
  });

  it('refuse un nombre de chiffres différent de 5', () => {
    expect(postalCodeLooksValid('3100')).toBe(false);
    expect(postalCodeLooksValid('310000')).toBe(false);
  });

  it('refuse les lettres', () => {
    expect(postalCodeLooksValid('3100A')).toBe(false);
  });
});

describe('memberSinceYear', () => {
  it('extrait l’année d’un ISO', () => {
    expect(memberSinceYear('2024-03-01T10:00:00.000Z')).toBe(2024);
  });

  it('renvoie null sans date', () => {
    expect(memberSinceYear(null)).toBeNull();
    expect(memberSinceYear(undefined)).toBeNull();
    expect(memberSinceYear('')).toBeNull();
  });

  it('renvoie null sur une date illisible', () => {
    expect(memberSinceYear('bientôt')).toBeNull();
    expect(memberSinceYear('0024-03-01T10:00:00.000Z')).toBeNull();
  });
});

describe('suggestedVisibilityFromQuery', () => {
  it('lit ?suggest=CLUB_MEMBERS', () => {
    expect(suggestedVisibilityFromQuery('?tab=confidentialite&suggest=CLUB_MEMBERS')).toBe('CLUB_MEMBERS');
  });
  it('ignore toute autre valeur (seule CLUB_MEMBERS est jamais suggérée par la notif)', () => {
    expect(suggestedVisibilityFromQuery('?suggest=PALOVA')).toBeNull();
    expect(suggestedVisibilityFromQuery('')).toBeNull();
  });
});
