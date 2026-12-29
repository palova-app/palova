import { findChurn, OBSERVED_DAYS, SILENT_DAYS, LOST_DAYS, MIN_VISITS } from '../insights/churn';

const JOUR = 86_400_000;
const now = new Date('2026-09-13T12:00:00Z').getTime();
const visites = (userId: string, joursAvant: number[]) =>
  joursAvant.map((j) => ({ userId, startMs: now - j * JOUR }));

const base = {
  now,
  historyStartMs: now - 400 * JOUR,
  spendCentsByUser: new Map<string, number>(),
};

describe('findChurn', () => {
  it('repere un habitue silencieux depuis 30 a 120 jours', () => {
    const out = findChurn({ ...base, visits: visites('u1', [40, 55, 70, 85, 100, 115]) });
    expect(out.churned.map((c) => c.userId)).toEqual(['u1']);
    expect(out.churned[0].visits).toBe(6);
    expect(out.churned[0].lastMs).toBe(now - 40 * JOUR);
  });

  // ⚠️ Moins de six visites sur la fenêtre d'observation : ce n'est pas un habitué, et lui
  // téléphoner pour son absence serait absurde.
  it('ignore qui n etait pas un habitue', () => {
    expect(findChurn({ ...base, visits: visites('u1', [40, 55, 70]) }).churned).toEqual([]);
  });

  it('ignore qui est venu cette semaine', () => {
    const out = findChurn({ ...base, visits: visites('u1', [3, 40, 55, 70, 85, 100, 115]) });
    expect(out.churned).toEqual([]);
  });

  /**
   * ⚠️ Au-delà de LOST_DAYS ce n'est plus un décrochage, c'est un DÉPART. On ne liste plus —
   * on n'appelle pas quelqu'un disparu depuis quatre mois, et sans cette borne la liste enfle
   * jusqu'à devenir du bruit. On COMPTE, et c'est le bloc « croissance » qui l'affiche.
   */
  it('au-dela de 120 jours il est compte comme parti, pas liste', () => {
    const out = findChurn({ ...base, visits: visites('u1', [150, 160, 170, 180, 190, 200]) });
    expect(out.churned).toEqual([]);
    expect(out.lostCount).toBe(1);
  });

  it('classe par ce qu il rapportait, decroissant', () => {
    const out = findChurn({
      ...base,
      visits: [...visites('u1', [40, 55, 70, 85, 100, 115]), ...visites('u2', [45, 60, 75, 90, 105, 120])],
      spendCentsByUser: new Map([['u1', 12_000], ['u2', 60_000]]),
    });
    expect(out.churned.map((c) => c.userId)).toEqual(['u2', 'u1']);
  });

  it('ramene le rythme et la depense au mois', () => {
    const out = findChurn({
      ...base,
      visits: visites('u1', [40, 55, 70, 85, 100, 115, 130]),
      spendCentsByUser: new Map([['u1', 70_000]]),
    });
    // 7 visites sur 210 jours = 7 mois → 1 par mois, 100 € par mois.
    expect(out.churned[0].ratePerMonth).toBe(1);
    expect(out.churned[0].perMonthCents).toBe(10_000);
  });

  /**
   * ⚠️ Garde « jeune club » : désigner des « décrocheurs » sur trois semaines de données,
   * c'est envoyer un gérant appeler des gens qui n'ont rien fait.
   */
  it('un club trop jeune ne nomme personne', () => {
    const out = findChurn({
      ...base,
      historyStartMs: now - 60 * JOUR,
      visits: visites('u1', [40, 55, 70, 85, 100, 115]),
    });
    expect(out.young).toBe(true);
    expect(out.churned).toEqual([]);
    expect(out.lostCount).toBe(0);
  });

  it('un club sans la moindre reservation est traite comme jeune', () => {
    expect(findChurn({ ...base, historyStartMs: null, visits: [] }).young).toBe(true);
  });

  // ⚠️ Les visites hors fenêtre d'observation ne comptent pas dans l'habitude.
  it('ne compte pas les visites anterieures a la fenetre', () => {
    const out = findChurn({
      ...base,
      visits: [...visites('u1', [40, 55, 70]), ...visites('u1', [300, 310, 320])],
    });
    expect(out.churned).toEqual([]);
  });

  it('plafonne la liste', () => {
    const beaucoup = Array.from({ length: 20 }, (_, i) => visites(`u${i}`, [40, 55, 70, 85, 100, 115])).flat();
    expect(findChurn({ ...base, visits: beaucoup }).churned.length).toBeLessThanOrEqual(8);
  });

  it('expose ses constantes', () => {
    expect([OBSERVED_DAYS, SILENT_DAYS, LOST_DAYS, MIN_VISITS]).toEqual([210, 30, 120, 6]);
  });
});
