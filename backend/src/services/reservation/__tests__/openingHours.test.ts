import { DateTime } from 'luxon';
import {
  parseHm, formatHm, effectiveWeeklyHours, resolveWeeklyHours, dayHours, dayBounds,
  pickClubDefaultHours, weeklyFromLegacy, WeeklyHours,
} from '../openingHours';

describe('parseHm / formatHm', () => {
  it('convertit une heure murale en minutes depuis minuit', () => {
    expect(parseHm('00:00')).toBe(0);
    expect(parseHm('08:30')).toBe(510);
    expect(parseHm('23:59')).toBe(1439);
  });

  it('accepte 24:00 comme fin de journée', () => {
    expect(parseHm('24:00')).toBe(1440);
  });

  it('refuse ce qui n’est pas une heure murale', () => {
    for (const bad of ['', '8:30', '08:5', '24:01', '25:00', '08:60', 'abc', '-1:00']) {
      expect(parseHm(bad)).toBeNull();
    }
  });

  it('reformate sans perte', () => {
    expect(formatHm(510)).toBe('08:30');
    expect(formatHm(1440)).toBe('24:00');
  });
});

describe('effectiveWeeklyHours', () => {
  const club: WeeklyHours = { 1: { open: '07:00', close: '23:00' } };
  const court: WeeklyHours = { 1: { open: '09:00', close: '19:00' } };

  it('rend les horaires du terrain quand il en a', () => {
    expect(effectiveWeeklyHours(club, court)).toEqual(court);
  });

  it('rend ceux du club quand le terrain hérite', () => {
    expect(effectiveWeeklyHours(club, null)).toEqual(club);
  });

  it('rend un objet vide quand personne n’a rien réglé', () => {
    expect(effectiveWeeklyHours(null, null)).toEqual({});
  });

  it('ne fusionne JAMAIS jour par jour : un terrain détaché est détaché en entier', () => {
    // Le club ouvre 7 jours, le terrain ne déclare que le lundi → le terrain est fermé
    // les six autres jours. Une fusion par jour rouvrirait le mardi en douce.
    expect(effectiveWeeklyHours(
      { 1: { open: '07:00', close: '23:00' }, 2: { open: '07:00', close: '23:00' } },
      court,
    )).toEqual(court);
  });
});

describe('resolveWeeklyHours', () => {
  const legacy = { openHour: 9, closeHour: 23 };

  it('rend les horaires réglés dès qu’il y en a', () => {
    const club: WeeklyHours = { 1: { open: '07:00', close: '23:00' } };
    expect(resolveWeeklyHours(club, null, legacy)).toEqual(club);
  });

  // Le filet de sécurité du déploiement : la migration ajoute la colonne VIDE, et le
  // remplissage est un script à part. Sans ce repli, un environnement migré mais pas encore
  // rempli ferme toutes ses grilles — plus un seul créneau réservable, nulle part.
  it('retombe sur les heures entières du terrain quand RIEN n’est enregistré', () => {
    expect(resolveWeeklyHours(null, null, legacy)).toEqual(weeklyFromLegacy(9, 23));
  });

  it('ne rebouche JAMAIS un jour délibérément fermé', () => {
    // Le club n'ouvre que le lundi : le repli ne doit pas rouvrir les six autres jours.
    const lundiSeul: WeeklyHours = { 1: { open: '07:00', close: '23:00' } };
    expect(resolveWeeklyHours(lundiSeul, null, legacy)).toEqual(lundiSeul);
  });
});

describe('dayHours', () => {
  const weekly: WeeklyHours = {
    1: { open: '07:00', close: '23:00' },
    7: { open: '09:00', close: '21:00' },
  };

  it('rend les bornes en minutes pour un jour ouvert', () => {
    expect(dayHours(weekly, 1)).toEqual({ openMin: 420, closeMin: 1380 });
    expect(dayHours(weekly, 7)).toEqual({ openMin: 540, closeMin: 1260 });
  });

  it('rend null pour un jour absent — jour absent = fermé', () => {
    expect(dayHours(weekly, 3)).toBeNull();
  });

  it('rend null pour un jour dont les bornes sont incohérentes', () => {
    expect(dayHours({ 1: { open: '20:00', close: '08:00' } }, 1)).toBeNull();
    expect(dayHours({ 1: { open: '08:00', close: '08:00' } }, 1)).toBeNull();
    expect(dayHours({ 1: { open: 'nawak', close: '20:00' } }, 1)).toBeNull();
  });
});

describe('dayBounds', () => {
  const tz = 'Europe/Paris';
  const day = (iso: string) => DateTime.fromISO(iso, { zone: tz }).startOf('day');

  it('pose les bornes sur la journée locale', () => {
    const b = dayBounds(day('2026-03-10'), { openMin: 510, closeMin: 1290 })!;
    expect(b.open.toISO()).toBe('2026-03-10T08:30:00.000+01:00');
    expect(b.close.toISO()).toBe('2026-03-10T21:30:00.000+01:00');
  });

  it('traite 24:00 comme le minuit SUIVANT, pas comme 1440 minutes ajoutées', () => {
    // 2026-03-29 est le passage à l'heure d'été à Paris : la journée ne fait que 23 h.
    // `plus({ minutes: 1440 })` tomberait à 01:00 le lendemain. Il faut minuit pile.
    const b = dayBounds(day('2026-03-29'), { openMin: 480, closeMin: 1440 })!;
    expect(b.close.toISO()).toBe('2026-03-30T00:00:00.000+02:00');
  });

  it('rend null quand il n’y a pas d’horaires ce jour-là', () => {
    expect(dayBounds(day('2026-03-10'), null)).toBeNull();
  });
});

describe('weeklyFromLegacy', () => {
  it('étale une paire d’heures entières sur les sept jours', () => {
    expect(weeklyFromLegacy(8, 22)[3]).toEqual({ open: '08:00', close: '22:00' });
    expect(Object.keys(weeklyFromLegacy(8, 22))).toHaveLength(7);
  });

  it('rend 24:00 pour une fermeture à minuit', () => {
    expect(weeklyFromLegacy(8, 24)[1]).toEqual({ open: '08:00', close: '24:00' });
  });
});

describe('pickClubDefaultHours', () => {
  it('retient la paire la plus répandue', () => {
    expect(pickClubDefaultHours([
      { openHour: 8, closeHour: 22 }, { openHour: 8, closeHour: 22 }, { openHour: 9, closeHour: 19 },
    ])).toEqual({ openHour: 8, closeHour: 22 });
  });

  it('départage à égalité par l’ouverture la plus tôt, puis la fermeture la plus tard', () => {
    expect(pickClubDefaultHours([
      { openHour: 9, closeHour: 21 }, { openHour: 9, closeHour: 21 },
      { openHour: 8, closeHour: 22 }, { openHour: 8, closeHour: 22 },
    ])).toEqual({ openHour: 8, closeHour: 22 });
  });

  it('départage de façon STABLE quel que soit l’ordre de lecture', () => {
    const a = pickClubDefaultHours([{ openHour: 8, closeHour: 20 }, { openHour: 8, closeHour: 22 }]);
    const b = pickClubDefaultHours([{ openHour: 8, closeHour: 22 }, { openHour: 8, closeHour: 20 }]);
    expect(a).toEqual(b);
    expect(a).toEqual({ openHour: 8, closeHour: 22 });
  });

  it('rend 8h-22h pour un club sans aucun terrain', () => {
    expect(pickClubDefaultHours([])).toEqual({ openHour: 8, closeHour: 22 });
  });
});
