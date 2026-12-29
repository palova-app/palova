import { DateTime } from 'luxon';
import { slotGridError, effectiveDurations, effectiveSlotStep, bookableCellsWithin } from '../slotGrid';
import type { WeeklyHours } from '../openingHours';

const TZ = 'Europe/Paris';

/** Date locale du club (heure de Paris) → Date JS, comme le ferait le client. */
const at = (iso: string) => DateTime.fromISO(iso, { zone: TZ }).toJSDate();

/** Même plage les sept jours — l'équivalent de l'ancien couple openHour/closeHour. */
const weekly = (open: string, close: string): WeeklyHours =>
  Object.fromEntries([1, 2, 3, 4, 5, 6, 7].map((d) => [d, { open, close }]));

/** Terrain ouvert 8h-22h proposant 60 et 90 min, sans pas réglé (créneaux qui s'enchaînent). */
const check = (startLocal: string, endLocal: string, over: Record<string, unknown> = {}) => {
  const start = at(startLocal);
  const end = at(endLocal);
  return slotGridError({
    startTime: start, endTime: end,
    weeklyHours: weekly('08:00', '22:00'), timezone: TZ, allowedDurationsMin: [60, 90],
    // Pas absent = pas égal à la durée, ce que rend `effectiveSlotStep` sans réglage.
    slotStepMin: (end.getTime() - start.getTime()) / 60_000,
    ...over,
  });
};

// ⚠️ Un intervalle qui redevient libre n'est PAS forcément une case de la grille : un
// gestionnaire bloque un terrain 8h→20h pour un événement, puis annule. Annoncé tel quel,
// l'email d'alerte offrait « Terrain 1 — de 08:00 à 20:00, 25 € » : une offre qui n'existe
// nulle part, avec un lien profond que la grille ne peut pas résoudre.
describe('bookableCellsWithin — un intervalle libéré, découpé en cases RÉELLEMENT réservables', () => {
  const cells = (startLocal: string, endLocal: string, over: Record<string, unknown> = {}) =>
    bookableCellsWithin({
      startTime: at(startLocal), endTime: at(endLocal),
      weeklyHours: weekly('08:00', '22:00'), timezone: TZ,
      allowedDurationsMin: [60, 90], resourceStepMin: null, clubSportStepMin: null,
      ...over,
    }).map((c) => [
      DateTime.fromJSDate(c.startTime).setZone(TZ).toFormat('HH:mm'),
      DateTime.fromJSDate(c.endTime).setZone(TZ).toFormat('HH:mm'),
    ]);

  // Le cas courant, et de loin : une vraie réservation joueur annulée. Elle doit ressortir
  // à l'identique, sinon on abîmerait 99 % des alertes pour réparer le 1 % restant.
  it('une réservation ordinaire ressort inchangée', () => {
    // 17h→18h30 : une vraie case (ouverture 8h, créneaux d'1 h 30 enchaînés).
    expect(cells('2026-08-14T17:00', '2026-08-14T18:30')).toEqual([['17:00', '18:30']]);
  });

  // Le pendant du test précédent : un intervalle de la bonne DURÉE mais décalé de la grille
  // (blocage admin 18h→19h30, alors que les départs tombent à 17h et 18h30) n'est vendable
  // nulle part — l'annoncer enverrait le joueur sur un créneau que `holdSlot` refuse.
  it('une durée valide mais désalignée de la grille ne rend rien', () => {
    expect(cells('2026-08-14T18:00', '2026-08-14T19:30')).toEqual([]);
  });

  it('un blocage administratif de 12 h se découpe en cases vendables', () => {
    const out = cells('2026-08-14T08:00', '2026-08-14T20:00');
    expect(out[0]).toEqual(['08:00', '09:30']);
    expect(out).toHaveLength(8); // 8h→20h = 12 h, soit huit créneaux de 1 h 30 enchaînés
    expect(out[out.length - 1]).toEqual(['18:30', '20:00']);
  });

  // Sinon on annoncerait un créneau que `holdSlot` refuserait aussitôt — l'inverse exact du
  // but recherché.
  it('chaque case rendue est acceptée par la grille d’ÉCRITURE', () => {
    for (const c of bookableCellsWithin({
      startTime: at('2026-08-14T08:00'), endTime: at('2026-08-14T20:00'),
      weeklyHours: weekly('08:00', '22:00'), timezone: TZ,
      allowedDurationsMin: [60, 90], resourceStepMin: null, clubSportStepMin: null,
    })) {
      expect(slotGridError({
        startTime: c.startTime, endTime: c.endTime,
        weeklyHours: weekly('08:00', '22:00'), timezone: TZ, allowedDurationsMin: [60, 90],
        slotStepMin: (c.endTime.getTime() - c.startTime.getTime()) / 60_000,
      })).toBeNull();
    }
  });

  it('un intervalle plus court que la plus petite durée vendue ne rend rien', () => {
    expect(cells('2026-08-14T18:00', '2026-08-14T18:45')).toEqual([]);
  });

  // Un blocage posé hors des heures d'ouverture ne libère rien de vendable.
  it('hors des heures d’ouverture : aucune case', () => {
    expect(cells('2026-08-14T05:00', '2026-08-14T07:00')).toEqual([]);
  });

  it('jour fermé : aucune case', () => {
    expect(cells('2026-08-14T10:00', '2026-08-14T13:00', { weeklyHours: {} })).toEqual([]);
  });

  // Le pas de la grille commande les DÉPARTS possibles : avec un pas de 30 min, un blocage
  // de 8h à 11h offre des départs échelonnés, pas seulement enchaînés.
  it('respecte le pas de la grille du club', () => {
    const out = cells('2026-08-14T08:00', '2026-08-14T11:00', { resourceStepMin: 30 });
    expect(out).toEqual([['08:00', '09:30'], ['08:30', '10:00'], ['09:00', '10:30'], ['09:30', '11:00']]);
  });

  // Un blocage qui déborde sur le lendemain (22h→02h) : chaque jour a ses propres bornes.
  it('un intervalle à cheval sur deux jours ne rend que ce qui tient dans chaque journée', () => {
    // Le 14, la dernière case part à 20h : rien ne tient dans 21h→22h. Le 15, la grille
    // reprend à 8h et seule la première case finit avant 10h.
    expect(cells('2026-08-14T21:00', '2026-08-15T10:00')).toEqual([['08:00', '09:30']]);
  });
});

describe('effectiveDurations', () => {
  it('prend l override du club quand il est renseigné', () => {
    expect(effectiveDurations([60], [90, 120])).toEqual([60]);
  });

  it('retombe sur les durées du sport quand le club n en impose aucune', () => {
    expect(effectiveDurations([], [90, 60])).toEqual([60, 90]); // trié
  });

  it('retombe sur 90 min quand rien n est défini nulle part', () => {
    expect(effectiveDurations(null, null)).toEqual([90]);
  });
});

describe('slotGridError — créneaux légitimes', () => {
  it('accepte le premier créneau de la journée', () => {
    expect(check('2026-08-05T08:00', '2026-08-05T09:00')).toBeNull();
  });

  it('accepte un créneau aligné en milieu de journée', () => {
    expect(check('2026-08-05T14:00', '2026-08-05T15:00')).toBeNull();
  });

  it('accepte le dernier créneau, qui finit pile à la fermeture', () => {
    expect(check('2026-08-05T21:00', '2026-08-05T22:00')).toBeNull();
  });

  it('accepte une durée de 90 min sur sa propre grille (8h, 9h30, 11h…)', () => {
    expect(check('2026-08-05T09:30', '2026-08-05T11:00')).toBeNull();
  });

  it('accepte un créneau un jour de passage à l heure d hiver', () => {
    // Le changement d'heure a lieu à 3h du matin : la grille 8h-22h n'est pas concernée,
    // mais le calcul d'offset se fait en millisecondes réelles — vérifions-le.
    expect(check('2026-10-25T10:00', '2026-10-25T11:00')).toBeNull();
  });
});

describe('slotGridError — la journée entière au prix d un créneau', () => {
  it('refuse une réservation de 8h à 20h', () => {
    expect(check('2026-08-05T08:00', '2026-08-05T20:00')).toBe('VALIDATION_ERROR');
  });

  it('refuse une durée non proposée par le club, même alignée', () => {
    expect(check('2026-08-05T08:00', '2026-08-05T10:00')).toBe('VALIDATION_ERROR'); // 120 min
  });
});

describe('slotGridError — durées dégénérées', () => {
  it('refuse une durée nulle (verrou fantôme : le créneau paraissait libre)', () => {
    expect(check('2026-08-05T08:00', '2026-08-05T08:00')).toBe('VALIDATION_ERROR');
  });

  it('refuse une durée négative', () => {
    expect(check('2026-08-05T09:00', '2026-08-05T08:00')).toBe('VALIDATION_ERROR');
  });

  it('refuse une date illisible (NaN passait les comparaisons de dates)', () => {
    expect(slotGridError({
      startTime: new Date('pas une date'), endTime: at('2026-08-05T09:00'),
      weeklyHours: weekly('08:00', '22:00'), timezone: TZ, allowedDurationsMin: [60],
      slotStepMin: 60,
    })).toBe('VALIDATION_ERROR');
  });
});

describe('slotGridError — hors des heures d ouverture', () => {
  it('refuse un créneau à 3h du matin', () => {
    expect(check('2026-08-05T03:00', '2026-08-05T04:00')).toBe('OUT_OF_HOURS');
  });

  it('refuse un créneau qui déborde après la fermeture', () => {
    expect(check('2026-08-05T21:30', '2026-08-05T22:30', { allowedDurationsMin: [60] })).toBe('OUT_OF_HOURS');
  });

  it('refuse un créneau avant l ouverture', () => {
    expect(check('2026-08-05T07:00', '2026-08-05T08:00')).toBe('OUT_OF_HOURS');
  });

  it('refuse un créneau à cheval sur la grille (9h30 pour une durée de 60 min)', () => {
    expect(check('2026-08-05T09:30', '2026-08-05T10:30', { allowedDurationsMin: [60] })).toBe('OUT_OF_HOURS');
  });

  it('respecte les heures propres au terrain, pas une constante 8h-22h', () => {
    const h = { weeklyHours: weekly('10:00', '20:00') };
    expect(check('2026-08-05T08:00', '2026-08-05T09:00', h)).toBe('OUT_OF_HOURS');
    expect(check('2026-08-05T10:00', '2026-08-05T11:00', h)).toBeNull();
  });

  // Remplace l'ancien test « closeHour: 26 déborde sur le lendemain ». Une fermeture au-delà
  // de minuit n'est plus REPRÉSENTABLE (parseHm plafonne à 24:00) : c'est un durcissement
  // assumé du modèle, l'ancien comportement n'étant qu'un effet de bord de `set({ hour })`.
  // La grille affichée applique la même règle — la parité entre lecture et écriture tient.
  it('va jusqu à minuit avec 24:00, et pas au-delà', () => {
    expect(check('2026-08-05T23:00', '2026-08-06T00:00', { weeklyHours: weekly('08:00', '24:00') })).toBeNull();
    expect(check('2026-08-05T23:00', '2026-08-06T00:00', { weeklyHours: weekly('08:00', '22:00') })).toBe('OUT_OF_HOURS');
    // Une heure aberrante ferme le jour au lieu d'élargir la grille : on préfère refuser.
    expect(check('2026-08-05T10:00', '2026-08-05T11:00', { weeklyHours: weekly('08:00', '26:00') })).toBe('OUT_OF_HOURS');
  });
});

describe('slotGridError — horaires par jour', () => {
  // 2026-08-10 = lundi, 2026-08-09 = dimanche.
  const parJour: WeeklyHours = {
    1: { open: '08:30', close: '22:00' },
    7: { open: '09:00', close: '21:00' },
  };
  const base = { timezone: TZ, allowedDurationsMin: [60], weeklyHours: parJour, slotStepMin: 60 };

  it('accepte un créneau posé sur la grille du lundi', () => {
    expect(slotGridError({
      ...base, startTime: at('2026-08-10T08:30'), endTime: at('2026-08-10T09:30'),
    })).toBeNull();
  });

  it('refuse le même horaire le dimanche, où l ouverture est plus tardive', () => {
    expect(slotGridError({
      ...base, startTime: at('2026-08-09T08:30'), endTime: at('2026-08-09T09:30'),
    })).toBe('OUT_OF_HOURS');
  });

  it('refuse tout créneau un jour non déclaré', () => {
    expect(slotGridError({
      ...base, weeklyHours: { 1: { open: '08:00', close: '22:00' } },
      startTime: at('2026-08-09T10:00'), endTime: at('2026-08-09T11:00'),
    })).toBe('OUT_OF_HOURS');
  });

  it('refuse un créneau décalé de la grille (l origine est 08:30, pas 08:00)', () => {
    expect(slotGridError({
      ...base, startTime: at('2026-08-10T09:00'), endTime: at('2026-08-10T10:00'),
    })).toBe('OUT_OF_HOURS');
  });
});

describe('effectiveSlotStep', () => {
  // ⚠️ Le défaut est la DURÉE, jamais `Sport.defaultSlotStepMin` (30 partout au catalogue) :
  // s'en servir échelonnerait d'un coup les départs de tous les clubs.
  it('sans réglage : pas égal à la durée, donc créneaux qui s enchaînent', () => {
    expect(effectiveSlotStep(null, null, 90)).toBe(90);
    expect(effectiveSlotStep(undefined, undefined, 60)).toBe(60);
  });

  it('le pas du terrain l emporte sur celui du sport-de-club', () => {
    expect(effectiveSlotStep(60, 30, 90)).toBe(60);
  });

  it('à défaut de terrain, celui du sport-de-club s applique', () => {
    expect(effectiveSlotStep(null, 30, 90)).toBe(30);
  });

  it('ignore une valeur inexploitable plutôt que de fabriquer une grille absurde', () => {
    expect(effectiveSlotStep(0, null, 90)).toBe(90);
    expect(effectiveSlotStep(-30, null, 90)).toBe(90);
    expect(effectiveSlotStep(22.5, null, 90)).toBe(90);
  });
});
