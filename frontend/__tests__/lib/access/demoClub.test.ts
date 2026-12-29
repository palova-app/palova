import { isDemoClub } from '@/lib/access/demoClub';

describe('isDemoClub', () => {
  it('reconnaît le club vitrine et les démonstrations préparées par prospect', () => {
    expect(isDemoClub('demo')).toBe(true);
    expect(isDemoClub('demo-padel-du-lac')).toBe(true);
  });

  it('laisse tranquille un vrai club', () => {
    expect(isDemoClub('padel-arena-paris')).toBe(false);
    expect(isDemoClub(null)).toBe(false);
    // ⚠️ Même règle de préfixe que `lockApplies` : `demo-` doit être suivi d'au moins un
    // caractère, et un slug qui COMMENCE par « demo » sans tiret est un club comme un autre.
    expect(isDemoClub('demo-')).toBe(false);
    expect(isDemoClub('democratie-padel')).toBe(false);
  });

  it('ignore la casse', () => {
    expect(isDemoClub('DEMO')).toBe(true);
    expect(isDemoClub('Demo-Padel-Du-Lac')).toBe(true);
  });
});
