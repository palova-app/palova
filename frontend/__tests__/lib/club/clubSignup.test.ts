import { clubSelfSignupOpen } from '../../../lib/club/clubSignup';

// Miroir de `backend/src/utils/clubSignup.ts` — même variable, lue depuis la même ligne de
// `.env.prod` par les deux conteneurs. Les cas testés ici sont volontairement les mêmes.
describe('clubSelfSignupOpen (miroir frontend)', () => {
  it('ouvre sur CLUB_SELF_SIGNUP=on', () => {
    expect(clubSelfSignupOpen({ CLUB_SELF_SIGNUP: 'on', NODE_ENV: 'production' })).toBe(true);
  });

  it('ferme sur CLUB_SELF_SIGNUP=off, même hors production', () => {
    expect(clubSelfSignupOpen({ CLUB_SELF_SIGNUP: 'off', NODE_ENV: 'development' })).toBe(false);
  });

  it('tolère la casse et les espaces', () => {
    expect(clubSelfSignupOpen({ CLUB_SELF_SIGNUP: '  ON  ', NODE_ENV: 'production' })).toBe(true);
    expect(clubSelfSignupOpen({ CLUB_SELF_SIGNUP: 'Off', NODE_ENV: 'development' })).toBe(false);
  });

  it('fermé par défaut en production (variable absente ou vide)', () => {
    expect(clubSelfSignupOpen({ NODE_ENV: 'production' })).toBe(false);
    expect(clubSelfSignupOpen({ CLUB_SELF_SIGNUP: '', NODE_ENV: 'production' })).toBe(false);
  });

  it('ouvert par défaut hors production (dev, test)', () => {
    expect(clubSelfSignupOpen({ NODE_ENV: 'development' })).toBe(true);
    expect(clubSelfSignupOpen({})).toBe(true);
  });

  it('ne reconnaît que « on » / « off » — toute autre valeur retombe sur le défaut', () => {
    expect(clubSelfSignupOpen({ CLUB_SELF_SIGNUP: 'true', NODE_ENV: 'production' })).toBe(false);
  });
});
