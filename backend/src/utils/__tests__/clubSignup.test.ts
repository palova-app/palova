import { clubSelfSignupOpen } from '../clubSignup';

// Miroir exact de `frontend/lib/club/clubSignup.ts` : la même variable d'env est passée aux DEUX
// conteneurs depuis la même ligne de `.env.prod`, les deux doivent la lire pareil.
describe('clubSelfSignupOpen', () => {
  it('ouvre sur CLUB_SELF_SIGNUP=on', () => {
    expect(clubSelfSignupOpen({ CLUB_SELF_SIGNUP: 'on', NODE_ENV: 'production' })).toBe(true);
  });

  it('ferme sur CLUB_SELF_SIGNUP=off, même hors production', () => {
    expect(clubSelfSignupOpen({ CLUB_SELF_SIGNUP: 'off', NODE_ENV: 'development' })).toBe(false);
  });

  it('tolère la casse et les espaces (une valeur recopiée à la main dans .env.prod)', () => {
    expect(clubSelfSignupOpen({ CLUB_SELF_SIGNUP: '  ON  ', NODE_ENV: 'production' })).toBe(true);
    expect(clubSelfSignupOpen({ CLUB_SELF_SIGNUP: 'Off', NODE_ENV: 'development' })).toBe(false);
  });

  // ⚠️ LE défaut qui compte : un `.env.prod` qui ignore la variable — le cas réel, puisqu'on
  // n'a rien à y ajouter — laisse la création de club FERMÉE. Le jour où le verrou par hôte
  // ouvre la plateforme au public, /clubs/new ne doit pas s'ouvrir avec.
  it('fermé par défaut en production (variable absente ou vide)', () => {
    expect(clubSelfSignupOpen({ NODE_ENV: 'production' })).toBe(false);
    expect(clubSelfSignupOpen({ CLUB_SELF_SIGNUP: '', NODE_ENV: 'production' })).toBe(false);
  });

  // Le symétrique : en dev et sous jest, le parcours reste testable sans rien configurer,
  // sinon toute la suite existante de createClub tomberait et le chantier du parcours de
  // création serait bloqué en local.
  it('ouvert par défaut hors production (dev, test)', () => {
    expect(clubSelfSignupOpen({ NODE_ENV: 'development' })).toBe(true);
    expect(clubSelfSignupOpen({ NODE_ENV: 'test' })).toBe(true);
    expect(clubSelfSignupOpen({})).toBe(true);
  });

  // Une valeur fantaisiste (`true`, `1`, `oui`) ne doit pas ouvrir la porte en prod par
  // accident : seul `on` ouvre, tout le reste retombe sur le défaut du contexte.
  it('ne reconnaît que « on » / « off » — toute autre valeur retombe sur le défaut', () => {
    expect(clubSelfSignupOpen({ CLUB_SELF_SIGNUP: 'true', NODE_ENV: 'production' })).toBe(false);
    expect(clubSelfSignupOpen({ CLUB_SELF_SIGNUP: '1', NODE_ENV: 'production' })).toBe(false);
  });
});
