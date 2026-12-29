import { planOccupancy, fadeFactor, type OccupancyOptions } from '../occupancyPlan';
import { phoneFor, fictionalPhones } from '../populate';

const OPTS: OccupancyOptions = { courts: 4, days: 7, openHour: 8, closeHour: 22, durationMin: 90, startWeekday: 1 };

// ⚠️ Constat du 2026-12-04 sur la prod : planning VIDE au-delà de J+7, alors que le joueur de
// démonstration (abonné) ouvre deux semaines. Le prospect qui cliquait « › » voyait un club mort.
describe('planOccupancy — les semaines suivantes', () => {
  const LONG = planOccupancy({ ...OPTS, days: 29, fadeFromDay: 15 });
  const parJour = (d: number) => LONG.filter((s) => s.day === d).length;
  const semaine = (a: number) => [0, 1, 2, 3, 4, 5, 6].reduce((n, i) => n + parJour(a + i), 0);

  it('aucun jour vide jusqu’à J+21', () => {
    for (let d = 0; d < 29; d++) expect(parJour(d)).toBeGreaterThan(0);
  });

  it('se remplit moins loin dans le temps, sans jamais s’éteindre', () => {
    expect(semaine(22)).toBeLessThan(semaine(8));
    expect(semaine(22)).toBeGreaterThan(semaine(8) * 0.3);
  });

  it('ne change rien avant le jour de décroissance', () => {
    const court = planOccupancy({ ...OPTS, days: 15 });
    expect(LONG.filter((s) => s.day < 15)).toEqual(court);
  });

  it('fadeFactor : 1 avant, plancher à 0,4 ensuite', () => {
    expect(fadeFactor(3, 15)).toBe(1);
    expect(fadeFactor(3)).toBe(1);
    expect(fadeFactor(15, 15)).toBeCloseTo(0.95);
    expect(fadeFactor(60, 15)).toBe(0.4);
  });
});

// ⚠️ Le numéro du club de démonstration s'affiche sur sa page « Le club » : il doit être dans
// la plage que l'ARCEP réserve à la fiction, sinon un prospect qui appelle tombe sur un inconnu.
describe('phoneFor', () => {
  it('reste dans la plage fictive 06 39 98 xx xx', () => {
    for (const [a, b] of [[0, 0], [0, 1], [3, 2], [12, 110], [99, 9999]]) {
      expect(phoneFor(a, b)).toMatch(/^063998\d{4}$/);
    }
  });

  it('ramène dans la plage fictive le numéro gardé par une démo ancienne', () => {
    // Le numéro réellement affiché sur demo.palova.fr le 2026-12-04. Attendu CALCULÉ : la copie
    // publique remplace ce numéro (opensource/scrub.py), le test doit y rester vrai.
    const old = '0639980004';
    const data = fictionalPhones({ contactPhone: old, legalPhone: '06 10 00 00 00', name: 'X' });
    expect(data).toEqual({ contactPhone: `063998${old.slice(-4)}`, legalPhone: '0639980000', name: 'X' });
    expect(fictionalPhones({ contactPhone: '0639981234' }).contactPhone).toBe('0639981234');
    expect(fictionalPhones({ contactPhone: null })).toEqual({ contactPhone: null });
  });
});
