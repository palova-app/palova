import {
  monthWindow, activityByMonth, spendByMonth, typeBreakdown, playedWith, organizerShare,
  averageDurationMin, weekdayTotals, hourTotals, weeklyRhythm, visitRhythm, comparePeriods,
  outstandingRows, moneyPace, engagement, milestones, durationLabel, hourBands, peakSlot,
  type InsightRow,
} from '../../../lib/admin/memberInsights';

// Toutes les dates de ce fichier sont posées en heure LOCALE (le module découpe mois et
// semaines à l'heure du navigateur, comme tout l'affichage de la fiche) — d'où `new Date(y, m, d)`
// plutôt qu'une chaîne ISO en Z, qui basculerait de mois selon le fuseau de la machine de test.
const iso = (y: number, m: number, d: number, h = 18) => new Date(y, m - 1, d, h, 0, 0).toISOString();

const row = (over: Partial<InsightRow> = {}): InsightRow => ({
  status: 'CONFIRMED', type: 'COURT',
  startTime: iso(2026, 6, 15), endTime: iso(2026, 6, 15, 19),
  lateCancel: false, isOrganizer: true, attributedAmount: '25.00', dueAmount: '25.00',
  participants: [{ userId: 'me', firstName: 'Jean', lastName: 'Dupont' }],
  ...over,
});

const NOW = new Date(2026, 8, 13, 12, 0, 0); // 13 septembre 2026, midi (local)

describe('fenêtre de mois', () => {
  it('est contiguë et se termine au mois courant', () => {
    expect(monthWindow('2026-06', NOW, 12)).toEqual(['2026-06', '2026-07', '2026-08', '2026-09']);
  });

  it('ne remonte jamais au-delà du plafond de mois demandé', () => {
    expect(monthWindow('2020-01', NOW, 3)).toEqual(['2026-07', '2026-08', '2026-09']);
  });

  it('sans première date, rend la fenêtre pleine', () => {
    expect(monthWindow(null, NOW, 2)).toEqual(['2026-08', '2026-09']);
  });

  it('COMBLE les mois muets au lieu de les sauter (le creux de l\'été doit se voir)', () => {
    const series = [{ month: '2026-06', net: '100.00' }, { month: '2026-09', net: '50.00' }];
    expect(spendByMonth(series, NOW, 12).map((m) => [m.key, m.cents])).toEqual([
      ['2026-06', 10000], ['2026-07', 0], ['2026-08', 0], ['2026-09', 5000],
    ]);
  });
});

describe('activité par mois', () => {
  it('sépare confirmées et annulées', () => {
    const rows = [
      row({ startTime: iso(2026, 8, 3) }),
      row({ startTime: iso(2026, 8, 10) }),
      row({ startTime: iso(2026, 8, 12), status: 'CANCELLED' }),
      row({ startTime: iso(2026, 9, 2) }),
    ];
    expect(activityByMonth(rows, NOW, 12)).toEqual([
      { key: '2026-08', label: 'août', confirmed: 2, cancelled: 1, total: 3 },
      { key: '2026-09', label: 'sept.', confirmed: 1, cancelled: 0, total: 1 },
    ]);
  });
});

describe('décomposition par type', () => {
  it('compte et additionne hors annulées, dans l\'ordre du catalogue', () => {
    const rows = [
      row({ type: 'COURT', attributedAmount: '25.00' }),
      row({ type: 'TOURNAMENT', attributedAmount: '20.00' }),
      row({ type: 'COURT', attributedAmount: '15.00' }),
      row({ type: 'COURT', status: 'CANCELLED', attributedAmount: '99.00' }),
    ];
    expect(typeBreakdown(rows)).toEqual([
      { type: 'COURT', count: 2, cents: 4000 },
      { type: 'TOURNAMENT', count: 1, cents: 2000 },
    ]);
  });

  it('la somme des parts retombe sur le total (aucun euro ne se perd en route)', () => {
    const rows = [row({ attributedAmount: '25.00' }), row({ type: 'COACHING', attributedAmount: '33.50' })];
    expect(typeBreakdown(rows).reduce((s, t) => s + t.cents, 0)).toBe(2500 + 3350);
  });
});

describe('avec qui il joue', () => {
  const withBob = (startTime: string, extra: string[] = []) => row({
    startTime,
    participants: [
      { userId: 'me', firstName: 'Jean', lastName: 'D' },
      { userId: 'bob', firstName: 'Bob', lastName: 'B' },
      ...extra.map((id) => ({ userId: id, firstName: id, lastName: 'X' })),
    ],
  });

  it('classe par nombre de parties et exclut le membre lui-même', () => {
    const rows = [withBob(iso(2026, 6, 1)), withBob(iso(2026, 7, 1), ['zoe']), withBob(iso(2026, 8, 1))];
    const top = playedWith(rows, 'me');
    expect(top.map((p) => [p.userId, p.played])).toEqual([['bob', 3], ['zoe', 1]]);
    expect(top[0].lastAt).toBe(iso(2026, 8, 1));
  });

  it('ignore les réservations annulées', () => {
    const rows = [withBob(iso(2026, 6, 1)), { ...withBob(iso(2026, 7, 1)), status: 'CANCELLED' }];
    expect(playedWith(rows, 'me')[0].played).toBe(1);
  });
});

describe('rôle et créneaux', () => {
  it('mesure la part de réservations initiées', () => {
    const rows = [row({ isOrganizer: true }), row({ isOrganizer: true }), row({ isOrganizer: false })];
    expect(organizerShare(rows)).toEqual({ organized: 2, joined: 1, pct: 67 });
  });

  it('moyenne la durée des créneaux', () => {
    const rows = [
      row({ startTime: iso(2026, 6, 1, 18), endTime: iso(2026, 6, 1, 19) }),   // 60
      row({ startTime: iso(2026, 6, 2, 18), endTime: iso(2026, 6, 2, 20) }),   // 120
    ];
    expect(averageDurationMin(rows)).toBe(90);
    expect(durationLabel(90)).toBe('1 h 30');
    expect(durationLabel(45)).toBe('45 min');
  });

  it('arrondit la durée moyenne au quart d\'heure (« 1 h 27 » n\'est la durée d\'aucun créneau)', () => {
    const rows = [
      row({ startTime: iso(2026, 6, 1, 18), endTime: iso(2026, 6, 1, 19) }),        // 60
      row({ startTime: iso(2026, 6, 2, 18), endTime: iso(2026, 6, 2, 19) }),        // 60
      row({ startTime: iso(2026, 6, 3, 18), endTime: new Date(2026, 5, 3, 19, 30).toISOString() }), // 90
    ];
    expect(averageDurationMin(rows)).toBe(75); // moyenne exacte 70 → 75
  });

  it('agrège la heatmap servie par jour et par heure', () => {
    const hm = Array.from({ length: 7 }, (_, d) => Array.from({ length: 24 }, (_, h) => (h === 20 ? d + 1 : 0)));
    expect(weekdayTotals(hm)).toEqual([1, 2, 3, 4, 5, 6, 7]);
    expect(hourTotals(hm)[20]).toBe(28);
    expect(hourTotals(hm)[8]).toBe(0);
  });

  it('résume la journée en trois moments, et nomme le créneau de pointe', () => {
    const hm = Array.from({ length: 7 }, () => new Array(24).fill(0));
    hm[1][20] = 6;  // mardi 20h
    hm[3][9] = 2;   // jeudi 9h
    hm[5][14] = 2;  // samedi 14h
    expect(hourBands(hm)).toEqual([
      { key: 'matin', label: 'Matin', count: 2, pct: 20 },
      { key: 'apresmidi', label: 'Après-midi', count: 2, pct: 20 },
      { key: 'soiree', label: 'Soirée', count: 6, pct: 60 },
    ]);
    expect(peakSlot(hm)).toEqual({ weekday: 2, hour: 20, count: 6 });
  });

  it('sans historique, aucun créneau de pointe et aucune part inventée', () => {
    const empty = Array.from({ length: 7 }, () => new Array(24).fill(0));
    expect(peakSlot(empty)).toBeNull();
    expect(hourBands(empty).every((b) => b.pct === 0)).toBe(true);
  });
});

describe('régularité hebdomadaire', () => {
  const daysAgo = (n: number) => new Date(NOW.getTime() - n * 86_400_000).toISOString();

  it('compte les semaines actives et la meilleure série', () => {
    const rows = [row({ startTime: daysAgo(1) }), row({ startTime: daysAgo(8) }), row({ startTime: daysAgo(15) })];
    const r = weeklyRhythm(rows, NOW, 14);
    expect(r.cells).toHaveLength(14);
    expect(r.activeWeeks).toBe(3);
    expect(r.currentStreak).toBe(3);
    expect(r.bestStreak).toBe(3);
  });

  it('la semaine courante encore vide ne rompt pas la série (grâce du lundi matin)', () => {
    const rows = [row({ startTime: daysAgo(8) }), row({ startTime: daysAgo(15) })];
    expect(weeklyRhythm(rows, NOW, 14).currentStreak).toBe(2);
  });

  it('deux semaines de silence rompent la série', () => {
    const rows = [row({ startTime: daysAgo(15) }), row({ startTime: daysAgo(22) })];
    expect(weeklyRhythm(rows, NOW, 14).currentStreak).toBe(0);
  });

  it('ignore le futur (une résa déjà prise n\'est pas une semaine jouée)', () => {
    const rows = [row({ startTime: new Date(NOW.getTime() + 3 * 86_400_000).toISOString() })];
    expect(weeklyRhythm(rows, NOW, 14).activeWeeks).toBe(0);
  });
});

describe('rythme de visite', () => {
  it('prend la MÉDIANE des écarts, pas la moyenne (un trou de six mois ne fait pas le rythme)', () => {
    const rows = [
      row({ startTime: iso(2026, 1, 1) }), row({ startTime: iso(2026, 1, 8) }),
      row({ startTime: iso(2026, 1, 15) }), row({ startTime: iso(2026, 9, 1) }),
    ];
    const r = visitRhythm(rows, NOW);
    expect(r.typicalGapDays).toBe(7);
    expect(r.averageGapDays).toBeGreaterThan(60);
    expect(r.visits).toBe(4);
  });

  it('signale le retard sur son propre rythme', () => {
    const rows = [row({ startTime: iso(2026, 8, 1) }), row({ startTime: iso(2026, 8, 8) })];
    const r = visitRhythm(rows, NOW); // dernier jeu le 8 août, rythme 7 j
    expect(r.daysSinceLast).toBe(36);
    expect(r.overdueDays).toBe(29);
  });

  it('une seule visite : aucun rythme à annoncer', () => {
    expect(visitRhythm([row({ startTime: iso(2026, 9, 1) })], NOW)).toMatchObject({ typicalGapDays: null, visits: 1 });
  });

  it('compte les JOURS de jeu, pas les réservations (deux terrains le même soir = une visite)', () => {
    const rows = [row({ startTime: iso(2026, 9, 1, 18) }), row({ startTime: iso(2026, 9, 1, 20) })];
    expect(visitRhythm(rows, NOW).visits).toBe(1);
  });
});

describe('comparaison de périodes', () => {
  const daysAgo = (n: number) => new Date(NOW.getTime() - n * 86_400_000).toISOString();

  it('oppose les 90 derniers jours aux 90 précédents', () => {
    const rows = [
      row({ startTime: daysAgo(10), attributedAmount: '30.00' }),
      row({ startTime: daysAgo(40), attributedAmount: '20.00' }),
      row({ startTime: daysAgo(100), attributedAmount: '25.00' }),
    ];
    const c = comparePeriods(rows, NOW, 90);
    expect(c.plays).toEqual({ current: 2, previous: 1, deltaPct: 100 });
    expect(c.spend.current).toBe(5000);
  });

  it('aucun pourcentage quand la période précédente est vide', () => {
    expect(comparePeriods([row({ startTime: daysAgo(5) })], NOW, 90).plays.deltaPct).toBeNull();
  });
});

describe('reste dû', () => {
  it('ne garde que les confirmées incomplètement réglées, récentes d\'abord', () => {
    const rows = [
      { ...row({ startTime: iso(2026, 8, 1), attributedAmount: '10.00', dueAmount: '25.00' }), id: 'a', resourceName: 'Court 1' },
      { ...row({ startTime: iso(2026, 9, 1), attributedAmount: '0.00', dueAmount: '20.00' }), id: 'b', resourceName: 'Court 2' },
      { ...row({ attributedAmount: '25.00', dueAmount: '25.00' }), id: 'c', resourceName: 'Court 3' },
      { ...row({ status: 'CANCELLED', attributedAmount: '0.00', dueAmount: '25.00' }), id: 'd', resourceName: 'Court 4' },
    ];
    expect(outstandingRows(rows).map((r) => [r.id, r.remainingCents])).toEqual([['b', 2000], ['a', 1500]]);
  });
});

describe('rythme de dépense', () => {
  it('rapporte la dépense aux mois d\'ancienneté et sort le meilleur mois', () => {
    const months = spendByMonth([{ month: '2026-07', net: '100.00' }, { month: '2026-09', net: '40.00' }], NOW, 12);
    const pace = moneyPace(months, 14000, 90);
    expect(pace.monthsCounted).toBe(3);
    expect(pace.perMonthCents).toBe(4667);
    expect(pace.bestMonth?.key).toBe('2026-07');
    expect(pace.lastMonthCents).toBe(4000);
  });
});

describe('engagement', () => {
  const base = { playsPerMonth: 4, tenureDays: 400, daysSinceLastVisit: 3, cancellationRate: 0, hasSubscription: true, hasPackage: false, upcoming: 2 };

  it('un abonné assidu est un pilier, et les quatre facteurs sont toujours rendus', () => {
    const e = engagement(base);
    expect(e.band).toBe('pilier');
    expect(e.score).toBeGreaterThanOrEqual(72);
    expect(e.factors.map((f) => f.key)).toEqual(['fraicheur', 'assiduite', 'ancrage', 'fiabilite']);
  });

  it('l\'absence prime sur la note : un ancien abonné disparu n\'est plus un pilier', () => {
    const e = engagement({ ...base, daysSinceLastVisit: 80 });
    expect(e.band).toBe('endormi');
    expect(e.advice).toMatch(/80 jours/);
  });

  it('au-delà de 120 jours, le membre est perdu de vue', () => {
    expect(engagement({ ...base, daysSinceLastVisit: 200 }).band).toBe('risque');
  });

  it('inscrit sans jamais jouer : un état à part, pas un score bas', () => {
    const e = engagement({ ...base, daysSinceLastVisit: null, upcoming: 0, playsPerMonth: 0 });
    expect(e.band).toBe('nouveau');
    expect(e.label).toBe('Inscrit, jamais venu');
  });

  it('un arrivant récent est « nouveau venu », quel que soit son score', () => {
    expect(engagement({ ...base, tenureDays: 20 }).band).toBe('nouveau');
  });

  it('le taux d\'annulation pèse sur la fiabilité', () => {
    const e = engagement({ ...base, cancellationRate: 0.5 });
    expect(e.factors.find((f) => f.key === 'fiabilite')?.pct).toBe(50);
  });
});

describe('jalons', () => {
  it('annonce le dernier franchi et le prochain', () => {
    const m = milestones(37, 400, NOW, '2025-01-01T00:00:00.000Z');
    expect(m[0]).toEqual({ label: '25 réservations', done: true, hint: 'jalon franchi' });
    expect(m[1]).toEqual({ label: '50 réservations', done: false, hint: 'encore 13' });
    expect(m[2]).toMatchObject({ label: '1 an de club', done: true });
  });

  it('annonce le premier anniversaire quand il approche', () => {
    const m = milestones(5, 300, NOW, '2025-11-01T00:00:00.000Z');
    expect(m.some((x) => x.label === '1 an de club' && !x.done)).toBe(true);
  });
});
