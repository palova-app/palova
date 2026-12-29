import { occupancyPercent, formatMinutes, deltaLabel, tileTrend, nextReservations, closingSoon, pointsUnit, eurosUnit } from '../../../lib/admin/dashboard';

describe('occupancyPercent', () => {
  it('arrondit le rapport vendu / capacité', () => {
    expect(occupancyPercent(840, 1680)).toBe(50);
    expect(occupancyPercent(1000, 1680)).toBe(60);
  });

  // ⚠️ Pas de « 0 % » quand il n'y a rien d'ouvert : ce serait un mensonge, pas une mesure.
  it('capacité nulle ou absente → null, jamais 0', () => {
    expect(occupancyPercent(0, 0)).toBeNull();
    expect(occupancyPercent(120, undefined)).toBeNull();
  });

  it('journée vide dans un club ouvert → 0 %', () => {
    expect(occupancyPercent(0, 1680)).toBe(0);
  });
});

describe('formatMinutes', () => {
  it('rend des heures lisibles', () => {
    expect(formatMinutes(840)).toBe('14 h');
    expect(formatMinutes(90)).toBe('1 h 30');
    expect(formatMinutes(45)).toBe('45 min');
    expect(formatMinutes(0)).toBe('0 min');
  });
});

describe('deltaLabel', () => {
  it('signe l écart et nomme le jour', () => {
    expect(deltaLabel(12, 9, { weekday: 'mercredi' })).toBe('+3 vs mercredi dernier');
    expect(deltaLabel(9, 12, { weekday: 'mercredi' })).toBe('−3 vs mercredi dernier');
  });

  it('égalité : on le dit, on n affiche pas « +0 »', () => {
    expect(deltaLabel(9, 9, { weekday: 'mardi' })).toBe('identique à mardi dernier');
  });

  it('porte son unité et une décimale française', () => {
    expect(deltaLabel(32.5, 30, { weekday: 'lundi', unit: ' €' })).toBe('+2,5 € vs lundi dernier');
  });

  // ⚠️ Sans comparaison, la tuile reste muette — elle n'invente pas un « +0 ».
  it('comparaison absente → null', () => {
    expect(deltaLabel(12, null, { weekday: 'mercredi' })).toBeNull();
    expect(deltaLabel(null, 9, { weekday: 'mercredi' })).toBeNull();
  });

  it('délègue l écriture de la valeur à formatValue', () => {
    expect(deltaLabel(3, 2, { weekday: 'lundi', formatValue: pointsUnit })).toBe('+1 pt vs lundi dernier');
  });

  // ⚠️ Arrondi au CENTIME : au dixième, « 60,50 € » s'affichait « 60,5 € ».
  it('arrondit au centime, pas au dixième', () => {
    expect(deltaLabel(60.5, 0, { weekday: 'lundi', formatValue: eurosUnit })).toBe('+60,50 € vs lundi dernier');
  });
});

describe('pointsUnit', () => {
  // ⚠️ « +1 pts » se lisait à l'écran sur la tuile Occupation.
  it('un point reste au singulier', () => {
    expect(pointsUnit(1)).toBe('1 pt');
  });

  it('au-delà, pluriel', () => {
    expect(pointsUnit(3)).toBe('3 pts');
  });
});

describe('eurosUnit', () => {
  // ⚠️ Même porte que la valeur de la tuile (fmtAmount) : « 25 € » au-dessus et
  // « −60,5 € » en dessous, c'était deux écritures de l'euro dans le même bloc.
  it('pas de décimales inutiles', () => {
    expect(eurosUnit(60)).toBe('60 €');
  });

  it('garde les centimes', () => {
    expect(eurosUnit(60.5)).toBe('60,50 €');
  });
});

describe('nextReservations', () => {
  const now = new Date('2026-08-12T10:00:00Z');
  const rows = [
    { id: 'a', status: 'CONFIRMED', startTime: '2026-08-12T09:00:00Z' },
    { id: 'b', status: 'CONFIRMED', startTime: '2026-08-12T14:00:00Z' },
    { id: 'c', status: 'CANCELLED', startTime: '2026-08-12T11:00:00Z' },
    { id: 'd', status: 'PENDING',   startTime: '2026-08-12T12:00:00Z' },
    { id: 'e', status: 'CONFIRMED', startTime: '2026-08-12T16:00:00Z' },
  ];

  it('rend les prochaines, dans l ordre, annulées exclues', () => {
    expect(nextReservations(rows, now, 3).map((r) => r.id)).toEqual(['d', 'b', 'e']);
  });

  it('journée terminée → liste vide', () => {
    expect(nextReservations(rows, new Date('2026-08-12T23:00:00Z'), 3)).toEqual([]);
  });
});

describe('closingSoon', () => {
  const now = new Date('2026-08-12T10:00:00Z');
  const base = { id: 't1', name: 'P100 Mixte', status: 'PUBLISHED' as const, maxTeams: 16, confirmedCount: 12 };

  it('retient une clôture sous 48 h avec des places libres', () => {
    expect(closingSoon([{ ...base, registrationDeadline: '2026-08-13T18:00:00Z' }], now)).toHaveLength(1);
  });

  it('écarte une clôture au-delà de 48 h', () => {
    expect(closingSoon([{ ...base, registrationDeadline: '2026-08-20T18:00:00Z' }], now)).toEqual([]);
  });

  it('écarte une clôture déjà passée', () => {
    expect(closingSoon([{ ...base, registrationDeadline: '2026-08-11T18:00:00Z' }], now)).toEqual([]);
  });

  it('écarte un tournoi complet — il n y a plus rien à remplir', () => {
    expect(closingSoon([{ ...base, confirmedCount: 16, registrationDeadline: '2026-08-13T18:00:00Z' }], now)).toEqual([]);
  });

  // ⚠️ Sans plafond, « places libres » n'a pas de sens : on ne peut pas dire qu'il en manque.
  it('sans maxTeams → écarté', () => {
    expect(closingSoon([{ ...base, maxTeams: null, registrationDeadline: '2026-08-13T18:00:00Z' }], now)).toEqual([]);
  });

  it('écarte les brouillons et les annulés', () => {
    const rows = [
      { ...base, status: 'DRAFT' as const,     registrationDeadline: '2026-08-13T18:00:00Z' },
      { ...base, status: 'CANCELLED' as const, registrationDeadline: '2026-08-13T18:00:00Z' },
    ];
    expect(closingSoon(rows, now)).toEqual([]);
  });
});

describe('tileTrend', () => {
  it('rend la variation au format de StatTile, sans le signe dans la valeur', () => {
    expect(tileTrend(12, 9, { weekday: 'mardi' })).toEqual({
      value: '3', up: true, since: 'vs mardi dernier', goodWhenUp: true,
    });
  });

  it('une baisse porte up: false', () => {
    expect(tileTrend(9, 12, { weekday: 'mardi' })).toEqual({
      value: '3', up: false, since: 'vs mardi dernier', goodWhenUp: true,
    });
  });

  // ⚠️ Une hausse du reste dû n'est pas une bonne nouvelle : la tuile doit pouvoir le dire.
  it('goodWhenUp est transmis tel quel', () => {
    expect(tileTrend(50, 10, { weekday: 'lundi', goodWhenUp: false })?.goodWhenUp).toBe(false);
  });

  it('formatValue met la valeur dans la même écriture que la tuile', () => {
    expect(tileTrend(50, 10, { weekday: 'lundi', formatValue: (a) => `${a} €` })?.value).toBe('40 €');
  });

  // ⚠️ Rien à comparer ⇒ pas de variation. StatTile n'écrit alors rien, plutôt qu'un « +0 »
  // qu'aucune mesure ne soutient (même règle que deltaLabel).
  it('comparaison manquante ou écart nul ⇒ undefined', () => {
    expect(tileTrend(12, null, { weekday: 'mardi' })).toBeUndefined();
    expect(tileTrend(null, 9, { weekday: 'mardi' })).toBeUndefined();
    expect(tileTrend(9, 9, { weekday: 'mardi' })).toBeUndefined();
  });
});
