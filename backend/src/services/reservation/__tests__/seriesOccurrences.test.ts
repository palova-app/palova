import { DateTime } from 'luxon';
import { seriesOccurrences, MAX_OCCURRENCES, type SeriesPlan } from '../recurrence';

const TZ = 'Europe/Paris';
const base = {
  startLocal: '18:00', durationMin: 90, tz: TZ,
} as const;

/** Les dates LOCALES des occurrences — c'est ce que le club lit dans l'aperçu. */
const dates = (plan: SeriesPlan) =>
  seriesOccurrences(plan).occurrences.map((o) => DateTime.fromJSDate(o.startUtc, { zone: TZ }).toISODate());

/** L'heure locale de chaque occurrence — pour les cas de changement d'heure. */
const hours = (plan: SeriesPlan) =>
  seriesOccurrences(plan).occurrences.map((o) => DateTime.fromJSDate(o.startUtc, { zone: TZ }).toFormat('HH:mm'));

describe('seriesOccurrences — les fréquences', () => {
  it('chaque jour', () => {
    // 2026-03-02 est un lundi.
    expect(dates({ ...base, freq: 'DAILY', startDate: '2026-03-02', end: { mode: 'DATE', date: '2026-03-05' } }))
      .toEqual(['2026-03-02', '2026-03-03', '2026-03-04', '2026-03-05']);
  });

  it('chaque semaine, un seul jour', () => {
    expect(dates({ ...base, freq: 'WEEKLY', weekdays: [1], startDate: '2026-03-02', end: { mode: 'DATE', date: '2026-03-23' } }))
      .toEqual(['2026-03-02', '2026-03-09', '2026-03-16', '2026-03-23']);
  });

  // ⚠️ « Lundi ET mercredi » est UNE série. Sans le tri dans la semaine, mercredi sortirait avant
  // lundi dès la deuxième semaine, et l'aperçu se lirait à l'envers.
  it('chaque semaine, plusieurs jours, dans l ORDRE chronologique', () => {
    expect(dates({ ...base, freq: 'WEEKLY', weekdays: [3, 1], startDate: '2026-03-02', end: { mode: 'DATE', date: '2026-03-12' } }))
      .toEqual(['2026-03-02', '2026-03-04', '2026-03-09', '2026-03-11']);
  });

  it('une semaine sur deux saute bien une semaine', () => {
    expect(dates({ ...base, freq: 'BIWEEKLY', weekdays: [1], startDate: '2026-03-02', end: { mode: 'DATE', date: '2026-04-06' } }))
      .toEqual(['2026-03-02', '2026-03-16', '2026-03-30']);
  });

  // ⚠️ Les semaines se comptent depuis celle de la PREMIÈRE séance, pas depuis un calendrier
  // absolu : « une semaine sur deux » se lit toujours par rapport au départ.
  it('« une semaine sur deux » part de la semaine du début, pas d un ancrage absolu', () => {
    expect(dates({ ...base, freq: 'BIWEEKLY', weekdays: [1], startDate: '2026-03-09', end: { mode: 'DATE', date: '2026-04-06' } }))
      .toEqual(['2026-03-09', '2026-03-23', '2026-04-06']);
  });

  it('chaque mois, le même jour du mois', () => {
    expect(dates({ ...base, freq: 'MONTHLY', startDate: '2026-03-10', end: { mode: 'DATE', date: '2026-06-30' } }))
      .toEqual(['2026-03-10', '2026-04-10', '2026-05-10', '2026-06-10']);
  });

  // ⚠️ Luxon borne au dernier jour du mois : le 31 janvier + 1 mois donne le 28 février, jamais
  // le 3 mars. Ne pas réécrire un `addMonths` à la main pour « corriger » ça.
  it('chaque mois : un 31 se replie sur le dernier jour du mois court', () => {
    expect(dates({ ...base, freq: 'MONTHLY', startDate: '2026-01-31', end: { mode: 'DATE', date: '2026-04-30' } }))
      .toEqual(['2026-01-31', '2026-02-28', '2026-03-31', '2026-04-30']);
  });
});

describe('seriesOccurrences — jusqu où elle va', () => {
  it('fin par DATE, borne incluse', () => {
    const d = dates({ ...base, freq: 'WEEKLY', weekdays: [1], startDate: '2026-03-02', end: { mode: 'DATE', date: '2026-03-09' } });
    expect(d).toEqual(['2026-03-02', '2026-03-09']);
  });

  it('fin par NOMBRE de séances', () => {
    expect(dates({ ...base, freq: 'WEEKLY', weekdays: [1], startDate: '2026-03-02', end: { mode: 'COUNT', count: 3 } }))
      .toEqual(['2026-03-02', '2026-03-09', '2026-03-16']);
  });

  // ⚠️ « 12 séances » veut dire douze séances JOUÉES. Une semaine de vacances au milieu ne doit
  // pas en manger une — sinon le trimestre se termine une semaine trop tôt, sans que rien le dise.
  it('en mode NOMBRE, une semaine exclue ne consomme PAS le compte', () => {
    const d = dates({
      ...base, freq: 'WEEKLY', weekdays: [1], startDate: '2026-03-02',
      end: { mode: 'COUNT', count: 3 },
      excludedPeriods: [{ start: '2026-03-09', end: '2026-03-09' }],
    });
    expect(d).toEqual(['2026-03-02', '2026-03-16', '2026-03-23']);
  });

  it('une date DÉCOCHÉE se comporte comme une exclusion', () => {
    const r = seriesOccurrences({
      ...base, freq: 'WEEKLY', weekdays: [1], startDate: '2026-03-02',
      end: { mode: 'DATE', date: '2026-03-16' }, skipDates: ['2026-03-09'],
    });
    expect(r.occurrences).toHaveLength(2);
    expect(r.excludedDates).toEqual(['2026-03-09']);
  });

  it('un nombre au-delà du plafond est refusé', () => {
    expect(() => seriesOccurrences({
      ...base, freq: 'WEEKLY', weekdays: [1], startDate: '2026-03-02',
      end: { mode: 'COUNT', count: MAX_OCCURRENCES + 1 },
    })).toThrow('SERIES_TOO_LONG');
  });

  it('une fin par DATE qui dépasse le plafond est refusée', () => {
    expect(() => seriesOccurrences({
      ...base, freq: 'DAILY', startDate: '2026-03-02', end: { mode: 'DATE', date: '2027-03-02' },
    })).toThrow('SERIES_TOO_LONG');
  });

  // ⚠️ Sans borne d'itérations indépendante, un compte qu'aucune date ne peut satisfaire
  // boucherait sans fin.
  it('un NOMBRE inatteignable s arrête, il ne boucle pas', () => {
    expect(() => seriesOccurrences({
      ...base, freq: 'WEEKLY', weekdays: [1], startDate: '2026-03-02',
      end: { mode: 'COUNT', count: 5 },
      excludedPeriods: [{ start: '2026-01-01', end: '2030-01-01' }],
    })).toThrow('SERIES_TOO_LONG');
  });
});

describe('seriesOccurrences — ce qu elle refuse', () => {
  const wk = { ...base, freq: 'WEEKLY' as const, startDate: '2026-03-02', end: { mode: 'DATE' as const, date: '2026-03-16' } };

  it('chaque semaine sans aucun jour coché', () => {
    expect(() => seriesOccurrences({ ...wk, weekdays: [] })).toThrow('VALIDATION_ERROR');
  });

  it('un jour de semaine hors 1–7', () => {
    expect(() => seriesOccurrences({ ...wk, weekdays: [8] })).toThrow('VALIDATION_ERROR');
  });

  it('une fin avant le début', () => {
    expect(() => seriesOccurrences({ ...wk, weekdays: [1], end: { mode: 'DATE', date: '2026-02-01' } }))
      .toThrow('VALIDATION_ERROR');
  });

  it('un nombre de séances nul', () => {
    expect(() => seriesOccurrences({ ...wk, weekdays: [1], end: { mode: 'COUNT', count: 0 } }))
      .toThrow('VALIDATION_ERROR');
  });

  it('une heure illisible', () => {
    expect(() => seriesOccurrences({ ...wk, weekdays: [1], startLocal: '25:00' })).toThrow('VALIDATION_ERROR');
  });

  it('tout exclu ne rend pas une série vide en silence', () => {
    expect(() => seriesOccurrences({
      ...wk, weekdays: [1], excludedPeriods: [{ start: '2026-03-01', end: '2026-03-31' }],
    })).toThrow('VALIDATION_ERROR');
  });

  // DAILY et MONTHLY n'ont pas de jour de semaine à cocher : en exiger un serait absurde.
  it('chaque jour et chaque mois n exigent aucun jour de semaine', () => {
    expect(dates({ ...base, freq: 'DAILY', startDate: '2026-03-02', end: { mode: 'COUNT', count: 2 } })).toHaveLength(2);
    expect(dates({ ...base, freq: 'MONTHLY', startDate: '2026-03-02', end: { mode: 'COUNT', count: 2 } })).toHaveLength(2);
  });
});

// ⚠️ L'heure est appliquée EN LOCAL à chaque date : elle doit rester la même de part et d'autre
// d'un changement d'heure. La garde est non-vacante — un moteur qui ajouterait 168 h au lieu de
// 7 jours décalerait la séance d'une heure après le passage.
describe('seriesOccurrences — le changement d heure', () => {
  it('chaque semaine : 18:00 reste 18:00 de part et d autre du passage de mars', () => {
    // Le passage à l'heure d'été 2026 en Europe/Paris a lieu le dimanche 29 mars.
    const h = hours({ ...base, freq: 'WEEKLY', weekdays: [3], startDate: '2026-03-25', end: { mode: 'DATE', date: '2026-04-08' } });
    expect(h).toEqual(['18:00', '18:00', '18:00']);
  });

  it('chaque jour : 18:00 reste 18:00 à travers le passage', () => {
    const h = hours({ ...base, freq: 'DAILY', startDate: '2026-03-28', end: { mode: 'DATE', date: '2026-03-31' } });
    expect(h).toEqual(['18:00', '18:00', '18:00', '18:00']);
  });

  it('chaque mois : 18:00 reste 18:00 à travers le passage', () => {
    const h = hours({ ...base, freq: 'MONTHLY', startDate: '2026-02-15', end: { mode: 'COUNT', count: 3 } });
    expect(h).toEqual(['18:00', '18:00', '18:00']);
  });
});
