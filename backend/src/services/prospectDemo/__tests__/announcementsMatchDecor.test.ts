import { ANNOUNCEMENT_SEED_ITEMS } from '../../../utils/announcementSeed';
import { EVENTS_VITRINE, TOURNAMENTS_VITRINE } from '../populate';

// ⚠️ Constat du 2026-12-04 sur la prod : l'accueil de la démo mettait en avant des épreuves
// (« Open du club P250 », « Soirée mix & match », « Stage jeunes ») qu'aucune liste du club ne
// contenait. Chaque annonce datée doit reprendre une épreuve du décor, même nom, même jour.
describe('annonces du décor ↔ épreuves du club vitrine', () => {
  const datees = ANNOUNCEMENT_SEED_ITEMS.filter((a) => a.kind === 'TOURNAMENT' || a.kind === 'EVENT');

  it.each(datees.map((a) => [a.title, a] as const))('« %s » existe dans le décor, le même jour', (_t, a) => {
    expect(a.eventAtDays).toBeDefined();
    const nom = a.title.split(' — P')[0];
    const pool = a.kind === 'TOURNAMENT'
      ? TOURNAMENTS_VITRINE.filter((t) => t.status === 'PUBLISHED')
      : EVENTS_VITRINE;
    const trouve = pool.find((e) => e.name === nom || e.name === a.title);
    expect(trouve).toBeDefined();
    expect(trouve!.startInDays).toBe(a.eventAtDays);
  });

  it('chaque annonce datée mène à la liste où elle se trouve', () => {
    for (const a of datees) {
      expect(a.linkPath).toBe(a.kind === 'TOURNAMENT' ? '/tournois' : '/events');
    }
  });
});
