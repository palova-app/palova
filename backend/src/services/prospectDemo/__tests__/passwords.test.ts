import { demoPasswordsFromEnv } from '../passwords';

const ORIGINAL = { ...process.env };

afterEach(() => {
  process.env = { ...ORIGINAL };
});

describe('demoPasswordsFromEnv', () => {
  it('rend le mot de passe du staff', () => {
    process.env.DEMO_PASSWORD = 'staff-motdepasse';
    delete process.env.DEMO_PLAYER_PASSWORD;
    expect(demoPasswordsFromEnv().password).toBe('staff-motdepasse');
  });

  it('lève quand le mot de passe du staff manque', () => {
    delete process.env.DEMO_PASSWORD;
    expect(() => demoPasswordsFromEnv()).toThrow('DEMO_PASSWORD_MISSING');
  });

  it('lève quand le mot de passe du staff est trop court', () => {
    process.env.DEMO_PASSWORD = 'court';
    expect(() => demoPasswordsFromEnv()).toThrow('DEMO_PASSWORD_MISSING');
  });

  it('rend le mot de passe joueur quand il est posé', () => {
    process.env.DEMO_PASSWORD = 'staff-motdepasse';
    process.env.DEMO_PLAYER_PASSWORD = 'joueur-motdepasse';
    expect(demoPasswordsFromEnv().playerPassword).toBe('joueur-motdepasse');
  });

  it('traite un mot de passe joueur ABSENT comme absent, sans lever', () => {
    // ⚠️ La tâche de nuit appelle cette fonction : une variable manquante ne doit pas
    // empêcher les démonstrations de se remettre à neuf.
    process.env.DEMO_PASSWORD = 'staff-motdepasse';
    delete process.env.DEMO_PLAYER_PASSWORD;
    expect(demoPasswordsFromEnv().playerPassword).toBeUndefined();
  });

  it('traite un mot de passe joueur TROP COURT comme absent, sans lever', () => {
    process.env.DEMO_PASSWORD = 'staff-motdepasse';
    process.env.DEMO_PLAYER_PASSWORD = 'court';
    expect(demoPasswordsFromEnv().playerPassword).toBeUndefined();
  });

  it('ne fait JAMAIS retomber le mot de passe joueur sur celui du staff', () => {
    // ⚠️ C'est l'invariant central : le mot de passe annoncé au prospect ne doit jamais être
    // celui qui ouvre le compte gérant (`gerant.<slug>@demo.palova.fr`, adresse devinable
    // depuis l'URL). Un repli silencieux rouvrirait la faille en croyant bien faire.
    process.env.DEMO_PASSWORD = 'staff-motdepasse';
    delete process.env.DEMO_PLAYER_PASSWORD;
    expect(demoPasswordsFromEnv().playerPassword).not.toBe('staff-motdepasse');
  });
});
