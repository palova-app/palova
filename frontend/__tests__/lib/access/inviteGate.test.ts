import { inviteDecision, isAuthDoor, isOpenToAll } from '@/lib/access/inviteGate';

describe('inviteDecision', () => {
  it('un code dans l’URL passe avant tout le reste', () => {
    expect(inviteDecision({ locked: true, code: 'K7M2QX', cookieValid: true })).toBe('claim-code');
  });

  it('cookie valide → laisser passer, sans appel réseau', () => {
    expect(inviteDecision({ locked: true, code: null, cookieValid: true })).toBe('allow');
  });

  it('ni code ni cookie, verrou actif → page d’invitation', () => {
    expect(inviteDecision({ locked: true, code: null, cookieValid: false })).toBe('invitation');
  });

  it('verrou inactif → laisser passer, quoi qu’il arrive', () => {
    expect(inviteDecision({ locked: false, code: null, cookieValid: false })).toBe('allow');
  });

  it('un code sur un hôte NON verrouillé est quand même réclamé (on veut la visite)', () => {
    // Quand la plateforme s'ouvrira au public, le lien codé continuera de compter les visites.
    expect(inviteDecision({ locked: false, code: 'K7M2QX', cookieValid: false })).toBe('claim-code');
  });

  // ⚠️ Sans ceci, poser INVITE_COOKIE_SECRET neutralise ENTIÈREMENT SITE_USER/SITE_PASS : plus
  // personne n'entre sans code de prospect — pas même nous. Et comme l'écran qui fabrique les
  // codes (/superadmin/prospection) est derrière ce même verrou, on se retrouve enfermé dehors,
  // sans autre issue que de retirer la variable. Vérifié en préprod le 2026-08-08 : identifiants
  // corrects ou pas, la page d'invitation était servie à l'identique.
  it('des identifiants d’accès valides laissent passer, même sans code ni cookie', () => {
    expect(inviteDecision({ locked: true, code: null, cookieValid: false, basicAuthOk: true })).toBe('allow');
  });

  it('des identifiants absents ou faux ne changent rien (page d’invitation, jamais de 401)', () => {
    expect(inviteDecision({ locked: true, code: null, cookieValid: false, basicAuthOk: false })).toBe('invitation');
  });

  // Le code reste prioritaire : c'est lui qui compte la visite du prospect.
  it('un code l’emporte encore sur des identifiants valides', () => {
    expect(inviteDecision({ locked: true, code: 'K7M2QX', cookieValid: false, basicAuthOk: true })).toBe('claim-code');
  });

  // ⚠️ Sans cette exemption, le robot d'aperçu reçoit la page « sur invitation » : titre
  // « Palova », description générique, icône 192 px — exactement l'aperçu laid constaté le
  // 2026-08-18. La carte de partie n'avait jamais été vue par personne en production.
  it('un robot social passe le verrou (l’aperçu du lien doit se fabriquer)', () => {
    expect(inviteDecision({ locked: true, code: null, cookieValid: false, crawler: true })).toBe('allow');
  });

  // ⚠️ Le robot ne « clique » pas : lui laisser réclamer le code ferait compter une visite de
  // prospect à chaque partage d'un lien codé, et poserait un cookie à un client qui n'en a que
  // faire.
  it('un robot ne réclame JAMAIS un code (pas de visite comptée)', () => {
    expect(inviteDecision({ locked: true, code: 'K7M2QX', cookieValid: false, crawler: true })).toBe('allow');
  });

  it('sans le drapeau, rien ne change pour un humain', () => {
    expect(inviteDecision({ locked: true, code: null, cookieValid: false, crawler: false })).toBe('invitation');
  });
});

describe('isOpenToAll — /pour-les-clubs ouverte malgré le verrou', () => {
  it('ouvre /pour-les-clubs sur la plateforme, même sans code ni cookie', () => {
    expect(isOpenToAll(null, '/pour-les-clubs')).toBe(true);
    expect(isOpenToAll(null, '/pour-les-clubs/')).toBe(true);
    expect(inviteDecision({ locked: true, code: null, cookieValid: false, openToAll: true })).toBe('allow');
  });

  it('ne l’ouvre pas sur un hôte club, qui doit rester derrière son verrou', () => {
    expect(isOpenToAll('demo', '/pour-les-clubs')).toBe(false);
  });

  it('n’ouvre rien d’autre : ni l’accueil, ni un chemin qui commence pareil', () => {
    for (const p of ['/', '/parties', '/pour-les-clubs-bis', '/pour-les-clubs/x', '/admin']) {
      expect(isOpenToAll(null, p)).toBe(false);
    }
  });

  it('un code sur la page ouverte est quand même réclamé (la visite compte)', () => {
    expect(inviteDecision({ locked: true, code: 'K7M2QX', cookieValid: false, openToAll: true })).toBe('claim-code');
  });
});

it('ouvre aussi les deux destinations des boutons de la page : /clubs/new et /tarifs', () => {
  expect(isOpenToAll(null, '/clubs/new')).toBe(true);
  expect(isOpenToAll(null, '/tarifs')).toBe(true);
});

// 2026-12-08 : sans cookie d'invitation sur un nouvel appareil, Emil ne pouvait plus atteindre
// /superadmin — l'écran même qui fabrique les codes.
describe('super-admin connecté et portes de connexion', () => {
  it('un super-admin (vérifié par le backend) passe sans code ni cookie', () => {
    expect(inviteDecision({ locked: true, code: null, cookieValid: false, superAdmin: true })).toBe('allow');
  });
  it('une session ordinaire reste devant la page d’invitation', () => {
    expect(inviteDecision({ locked: true, code: null, cookieValid: false, superAdmin: false })).toBe('invitation');
  });
  it('les pages de connexion de la plateforme sont des portes, chemin exact', () => {
    expect(isAuthDoor(null, '/login')).toBe(true);
    expect(isAuthDoor(null, '/login/')).toBe(true);
    expect(isAuthDoor(null, '/reset-password')).toBe(true);
    expect(isAuthDoor(null, '/login-x')).toBe(false);
    expect(isAuthDoor(null, '/superadmin')).toBe(false);
    expect(isAuthDoor('demo', '/login')).toBe(false);
  });
});
