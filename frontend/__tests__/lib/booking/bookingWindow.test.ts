import { bookingWindow, addDaysToKey } from '../../../lib/booking/bookingWindow';

const tz = 'Europe/Paris';

describe('addDaysToKey', () => {
  it('ajoute des jours en arithmétique calendaire', () => {
    expect(addDaysToKey('2026-06-15', 7)).toBe('2026-06-22');
    expect(addDaysToKey('2026-06-30', 1)).toBe('2026-07-01');
  });
});

describe('bookingWindow', () => {
  it('DAY_AT_HOUR : avant l’heure ⇒ maxDayKey = aujourd’hui + (W-1)', () => {
    const now = new Date('2026-06-15T04:00:00.000Z'); // 06:00 Paris < 8h
    const w = bookingWindow(now, tz, 7, 'DAY_AT_HOUR', 8);
    expect(w.maxDayKey).toBe('2026-06-21');
    expect(w.slotAllowed('2026-06-21T17:00:00.000Z')).toBe(true); // journée entière ouverte
  });

  it('DAY_AT_HOUR : après l’heure ⇒ maxDayKey = aujourd’hui + W', () => {
    const now = new Date('2026-06-15T07:00:00.000Z'); // 09:00 Paris >= 8h
    const w = bookingWindow(now, tz, 7, 'DAY_AT_HOUR', 8);
    expect(w.maxDayKey).toBe('2026-06-22');
  });

  it('ROLLING_SLOT : un créneau au-delà de now + W jours est fermé', () => {
    const now = new Date('2026-06-15T10:00:00.000Z');
    const w = bookingWindow(now, tz, 7, 'ROLLING_SLOT', 8);
    expect(w.slotAllowed('2026-06-22T09:00:00.000Z')).toBe(true);  // <= now+7j
    expect(w.slotAllowed('2026-06-22T11:00:00.000Z')).toBe(false); // > now+7j
  });

  it('WINDOW_SHIFT : le dernier jour n’est ouvert que jusqu’à H:00 (heure club)', () => {
    const now = new Date('2026-06-15T10:00:00.000Z');
    const w = bookingWindow(now, tz, 7, 'WINDOW_SHIFT', 8);
    expect(w.maxDayKey).toBe('2026-06-22');
    // 2026-06-22 06:00 Paris (= 04:00Z) <= 8h => ouvert ; 10:00 Paris (= 08:00Z) > 8h => fermé
    expect(w.slotAllowed('2026-06-22T04:00:00.000Z')).toBe(true);
    expect(w.slotAllowed('2026-06-22T08:00:00.000Z')).toBe(false);
  });
});

import { nextOpening, countdownParts, countdownLabel, releaseRuleLabel } from '@/lib/booking/bookingWindow';

describe('nextOpening (rendez-vous d\'ouverture)', () => {
  const tz2 = 'Europe/Paris';

  it('DAY_AT_HOUR H=0 avant minuit : ouvre au prochain minuit local, jour = aujourd\'hui + W', () => {
    // 2026-07-18 23:30 Paris (été, UTC+2) = 21:30 UTC
    const now = new Date('2026-07-18T21:30:00.000Z');
    const o = nextOpening(now, tz2, 7, 'DAY_AT_HOUR', 0)!;
    // prochain minuit local = 2026-07-19T00:00 Paris = 18T22:00Z
    expect(o.opensAtMs).toBe(new Date('2026-07-18T22:00:00.000Z').getTime());
    expect(o.dayKey).toBe('2026-07-26'); // 19 juillet + 7 jours
  });

  it('DAY_AT_HOUR H=8 : à 7h59 ouvre à 8h du même jour ; à 8h01 ouvre demain 8h', () => {
    const before = nextOpening(new Date('2026-07-18T05:59:00.000Z'), tz2, 7, 'DAY_AT_HOUR', 8)!; // 07:59 Paris
    expect(before.opensAtMs).toBe(new Date('2026-07-18T06:00:00.000Z').getTime()); // 08:00 Paris
    expect(before.dayKey).toBe('2026-07-25');

    const after = nextOpening(new Date('2026-07-18T06:01:00.000Z'), tz2, 7, 'DAY_AT_HOUR', 8)!; // 08:01 Paris
    expect(after.opensAtMs).toBe(new Date('2026-07-19T06:00:00.000Z').getTime()); // demain 08:00
    expect(after.dayKey).toBe('2026-07-26');
  });

  it('DAY_AT_HOUR : calculé à une seconde quelconque (page chargée en cours de minute) ⇒ cible pile à HH:00:00, pas HH:00:xx', () => {
    // 07:59:45 Paris (45 s avant l'heure) — reproduit le cas réel (chargement de page hors minute pile)
    const o = nextOpening(new Date('2026-07-18T05:59:45.000Z'), tz2, 7, 'DAY_AT_HOUR', 8)!;
    expect(o.opensAtMs).toBe(new Date('2026-07-18T06:00:00.000Z').getTime()); // 08:00:00 Paris pile, pas 08:00:45
  });

  it('WINDOW_SHIFT : bascule au prochain minuit local', () => {
    const o = nextOpening(new Date('2026-07-18T10:00:00.000Z'), tz2, 14, 'WINDOW_SHIFT', 12)!;
    expect(o.opensAtMs).toBe(new Date('2026-07-18T22:00:00.000Z').getTime()); // minuit Paris
    expect(o.dayKey).toBe('2026-08-02'); // 19 juillet + 14
  });

  it('ROLLING_SLOT (fenêtre glissante continue) : pas de rendez-vous', () => {
    expect(nextOpening(new Date(), tz2, 7, 'ROLLING_SLOT', 0)).toBeNull();
  });

  it('fenêtre de 0 jour : pas de rendez-vous', () => {
    expect(nextOpening(new Date(), tz2, 0, 'DAY_AT_HOUR', 0)).toBeNull();
  });
});

describe('countdownParts / countdownLabel', () => {
  it('porte l\'unité de chaque segment — « 37:58 » ne disait pas s\'il comptait des minutes ou des heures', () => {
    expect(countdownLabel(3 * 3600_000 + 12 * 60_000 + 45_000)).toBe('3 h 12 min 45 s');
    expect(countdownLabel(37 * 60_000 + 58_000)).toBe('37 min 58 s');
    expect(countdownLabel(42_000)).toBe('42 s');
    expect(countdownLabel(0)).toBe('0 s');
    expect(countdownLabel(-500)).toBe('0 s');
  });

  it('23 h ne se lit plus comme une heure de la journée', () => {
    // `formatCountdown` rendait « 23:00:00 » ici : indistinguable de 23 heures pile.
    expect(countdownLabel(23 * 3600_000)).toBe('23 h 00 min 00 s');
  });

  it('heures non paddées, minutes/secondes paddées quand un segment les précède', () => {
    expect(countdownParts(3 * 3600_000 + 5 * 60_000 + 2_000))
      .toEqual([{ value: '3', unit: 'h' }, { value: '05', unit: 'min' }, { value: '02', unit: 's' }]);
    expect(countdownParts(5 * 60_000 + 2_000))
      .toEqual([{ value: '5', unit: 'min' }, { value: '02', unit: 's' }]);
  });
});

describe('releaseRuleLabel', () => {
  it('DAY_AT_HOUR : la règle du club en une phrase', () => {
    expect(releaseRuleLabel('DAY_AT_HOUR', 7, 10)).toBe('Ce club ouvre ses créneaux 7 jours à l’avance, chaque jour à 10h00.');
    expect(releaseRuleLabel('DAY_AT_HOUR', 1, 8)).toBe('Ce club ouvre ses créneaux 1 jour à l’avance, chaque jour à 8h00.');
  });

  it('minuit s\'écrit « minuit », jamais « 0h00 »', () => {
    expect(releaseRuleLabel('DAY_AT_HOUR', 7, 0)).toContain('à minuit');
  });

  it('WINDOW_SHIFT : la fenêtre avance chaque nuit', () => {
    expect(releaseRuleLabel('WINDOW_SHIFT', 14, 10)).toBe('Ce club ouvre ses créneaux 14 jours à l’avance : chaque nuit, une journée de plus devient réservable.');
  });

  it('pas de règle là où il n\'y a pas de rendez-vous (miroir de nextOpening)', () => {
    expect(releaseRuleLabel('ROLLING_SLOT', 7, 10)).toBeNull();
    expect(releaseRuleLabel('DAY_AT_HOUR', 0, 10)).toBeNull();
  });
});
