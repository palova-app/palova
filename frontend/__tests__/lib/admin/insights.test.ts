import { cellRate, weekdayName, gapLabel, nextDateForWeekday, windowRate } from '../../../lib/admin/insights';

describe('cellRate', () => {
  it('rend le taux d une case ouverte', () => {
    expect(cellRate({ weekday: 1, hour: 8, openMin: 120, soldMin: 60 })).toBe(0.5);
  });

  // ⚠️ Fermé ≠ vide. `null` et `0` ne disent PAS la même chose : un club fermé le dimanche
  // n'a pas raté son dimanche, rien n'y était en vente.
  it('rend null — et jamais 0 — sur une case fermee', () => {
    expect(cellRate({ weekday: 7, hour: 8, openMin: 0, soldMin: 0 })).toBeNull();
    expect(cellRate({ weekday: 1, hour: 8, openMin: 120, soldMin: 0 })).toBe(0);
  });
});

describe('windowRate', () => {
  it('pondere par les minutes ouvrables, pas par le nombre de cases', () => {
    // Une grosse case à 0 % et une petite à 100 % ne font pas 50 %.
    expect(windowRate([
      { weekday: 1, hour: 8, openMin: 300, soldMin: 0 },
      { weekday: 1, hour: 9, openMin: 60, soldMin: 60 },
    ])).toBe(0.167);
  });

  // ⚠️ Les cases FERMÉES ne comptent ni au numérateur ni au dénominateur : un club fermé le
  // dimanche ne doit pas voir sa moyenne plonger à cause de ses jours de fermeture.
  it('ignore les cases fermees', () => {
    expect(windowRate([
      { weekday: 1, hour: 8, openMin: 100, soldMin: 50 },
      { weekday: 7, hour: 8, openMin: 0, soldMin: 0 },
    ])).toBe(0.5);
  });

  it('rend null quand rien n etait ouvert', () => {
    expect(windowRate([{ weekday: 1, hour: 8, openMin: 0, soldMin: 0 }])).toBeNull();
    expect(windowRate([])).toBeNull();
  });
});

describe('weekdayName', () => {
  // ⚠️ Convention Luxon 1 = lundi … 7 = dimanche — la même que `weeklyHours` et `offPeakHours`.
  it('suit la convention 1 = lundi', () => {
    expect(weekdayName(1)).toBe('lundi');
    expect(weekdayName(7)).toBe('dimanche');
  });

  it('rend une chaine vide sur un jour hors bornes plutot que « undefined »', () => {
    expect(weekdayName(0)).toBe('');
    expect(weekdayName(8)).toBe('');
  });
});

describe('gapLabel', () => {
  it('nomme la plage en toutes lettres', () => {
    expect(gapLabel({ weekday: 2, fromHour: 14, toHour: 16, rate: 0.11, unsoldCentsPerWeek: 34000 }))
      .toBe('mardi 14h–16h');
  });
});

describe('nextDateForWeekday', () => {
  // Dimanche 13 septembre 2026.
  const dimanche = new Date('2026-09-13T12:00:00Z');

  it('rend la prochaine occurrence du jour vise', () => {
    expect(nextDateForWeekday(2, dimanche)).toBe('2026-09-15'); // mardi suivant
    expect(nextDateForWeekday(6, dimanche)).toBe('2026-09-19'); // samedi suivant
  });

  // ⚠️ « Le prochain dimanche » depuis un dimanche, c'est dans SEPT jours, pas aujourd'hui :
  // le créneau d'aujourd'hui est en partie passé, et le planning s'ouvrirait sur des heures
  // qu'on ne peut plus vendre.
  it('depuis le jour lui-meme, renvoie a la semaine suivante', () => {
    expect(nextDateForWeekday(7, dimanche)).toBe('2026-09-20');
  });
});
