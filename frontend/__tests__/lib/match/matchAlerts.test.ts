import {
  alertWindowForSlot, snapAlertWindow, ALERT_MARKS, alertRowLabel, formatDaysOfWeek,
  daysRecapLabel, isoWeekdayOf, hmLabel, sortDaysOfWeek,
  alertHourBounds, alertMarks, DEFAULT_ALERT_BOUNDS, pickHourMark, localParts,
} from '@/lib/match/matchAlerts';
import type { MatchAlert } from '@/lib/api';

// ⚠️ La grille de repères était figée 8h→23h, sans rapport avec les horaires du club. Un club
// qui ouvre à 7h ne pouvait donc viser AUCUN de ses créneaux de 7h : la feuille pré-remplissait
// « 8h → 9h », l'alerte partait, et elle ne sonnait jamais — sans que rien à l'écran le dise.
// Même classe de silence que la règle de contenance abandonnée le 2026-08-09.
//
// Les bornes sont CALCULÉES PAR LE SERVEUR (`club.alertHours`, cf. `openingHours.alertHourBounds`) :
// lui seul voit les horaires propres à un terrain détaché et le repli sur les heures entières
// historiques. Ici on ne fait que rendre le champ inoffensif s'il manque ou s'il est aberrant.
describe('alertHourBounds — assainit les bornes servies par l’API', () => {
  it('champ absent (payload partiel, vieux client) : repli sur 8h–23h', () => {
    expect(alertHourBounds(undefined)).toEqual(DEFAULT_ALERT_BOUNDS);
    expect(alertHourBounds(null)).toEqual(DEFAULT_ALERT_BOUNDS);
  });

  it('bornes du club reprises telles quelles', () => {
    expect(alertHourBounds({ open: 7, close: 21 })).toEqual({ open: 7, close: 21 });
    expect(alertMarks({ open: 7, close: 21 })[0]).toBe('07:00');
    expect(alertMarks({ open: 10, close: 20 })).toHaveLength(11);
  });

  it('valeurs aberrantes : ramenées dans une grille utilisable, jamais une grille vide', () => {
    expect(alertHourBounds({ open: -3, close: 99 })).toEqual({ open: 0, close: 23 });
    expect(alertHourBounds({ open: 20, close: 20 })).toEqual({ open: 20, close: 21 });
    expect(alertHourBounds({ open: 1.5, close: 9 } as never)).toEqual(DEFAULT_ALERT_BOUNDS);
  });
});

describe('snapAlertWindow / alertWindowForSlot avec des bornes de club', () => {
  const bounds = { open: 7, close: 21 };

  it('le pré-remplissage vise l’heure du créneau, pas la borne par défaut', () => {
    // 07:00 locales (été = UTC+2) : c'était « 08:00 → 09:00 », donc une alerte muette.
    expect(alertWindowForSlot('2026-07-16T05:00:00.000Z', 'Europe/Paris', bounds))
      .toEqual({ date: '2026-07-16', from: '07:00', to: '08:00' });
  });

  it('l’alignement borne à la grille du club, pas à 8h–23h', () => {
    expect(snapAlertWindow('06:15', '23:45', bounds)).toEqual({ from: '07:00', to: '21:00' });
  });

  it('sans bornes, le comportement par défaut est inchangé', () => {
    expect(snapAlertWindow('06:15', '23:45')).toEqual({ from: '08:00', to: '23:00' });
  });
});

// Une alerte retient ce qui COMMENCE dans sa fenêtre : le pré-remplissage vise donc l'heure
// pleine du début du créneau tapé, et rien de plus. (Remplace un élargissement de ±1 h,
// hérité de la règle de contenance abandonnée le 2026-08-09.)
describe('alertWindowForSlot — fenêtre pré-remplie depuis un créneau (fuseau du club)', () => {
  const tz = 'Europe/Paris'; // été = UTC+2

  it('resserre sur l’heure pleine du début, et l’heure suivante', () => {
    // 18h30 locales → la bande 18h→19h retient bien ce créneau, quelle que soit sa durée.
    expect(alertWindowForSlot('2026-07-16T16:30:00.000Z', tz))
      .toEqual({ date: '2026-07-16', from: '18:00', to: '19:00' });
  });

  it('borne basse : un créneau de 8h reste 8h→9h', () => {
    expect(alertWindowForSlot('2026-07-16T06:00:00.000Z', tz))
      .toEqual({ date: '2026-07-16', from: '08:00', to: '09:00' });
  });

  it('borne haute : au dernier repère on recule d’un cran plutôt que de sortir de la grille', () => {
    // 23h locales : pas d'heure suivante à proposer.
    expect(alertWindowForSlot('2026-07-16T21:00:00.000Z', tz))
      .toEqual({ date: '2026-07-16', from: '22:00', to: '23:00' });
  });
});

describe('snapAlertWindow — alignement sur les repères de la grille (8h→23h)', () => {
  it('couvre les 16 heures pleines d\'ouverture', () => {
    expect(ALERT_MARKS[0]).toBe('08:00');
    expect(ALERT_MARKS[ALERT_MARKS.length - 1]).toBe('23:00');
    // ⚠️ 16 repères, pas 15 : le plafond est passé de 22h à 23h pour qu'un créneau démarrant
    // à 22h30 soit atteignable. 16 = 4 rangées pleines de 4 colonnes dans les deux feuilles.
    expect(ALERT_MARKS).toHaveLength(16);
  });

  it('n\'arrondit QUE vers l\'extérieur : la fenêtre ne rétrécit jamais', () => {
    expect(snapAlertWindow('17:30', '20:30')).toEqual({ from: '17:00', to: '21:00' });
    expect(snapAlertWindow('18:00', '21:00')).toEqual({ from: '18:00', to: '21:00' });
  });

  it('borne à 8h–23h', () => {
    expect(snapAlertWindow('06:15', '23:45')).toEqual({ from: '08:00', to: '23:00' });
  });

  it('garantit au moins une heure, y compris collée à la fermeture', () => {
    expect(snapAlertWindow('18:00', '18:00')).toEqual({ from: '18:00', to: '19:00' });
    expect(snapAlertWindow('23:00', '23:00')).toEqual({ from: '22:00', to: '23:00' });
  });
});

describe('hmLabel', () => {
  it('heure pleine sans minutes, demie explicite', () => {
    expect(hmLabel('08:00')).toBe('8h');
    expect(hmLabel('18:30')).toBe('18h30');
  });
});

describe('sortDaysOfWeek / formatDaysOfWeek / daysRecapLabel', () => {
  it('normalise l\'ordre lundi→dimanche quel que soit l\'ordre de saisie', () => {
    expect(sortDaysOfWeek([6, 1, 3])).toEqual([1, 3, 6]);
  });

  it('formatDaysOfWeek rend les jours abrégés, ou « Tous les jours » si les 7 sont cochés', () => {
    expect(formatDaysOfWeek([3, 1])).toBe('Lun. Mer.');
    expect(formatDaysOfWeek([1, 2, 3, 4, 5, 6, 7])).toBe('Tous les jours');
  });

  it('daysRecapLabel : singulier, pluriel avec « et », tous les jours', () => {
    expect(daysRecapLabel([1])).toBe('chaque lundi');
    expect(daysRecapLabel([1, 3])).toBe('chaque lundi et mercredi');
    expect(daysRecapLabel([1, 3, 5])).toBe('chaque lundi, mercredi et vendredi');
    expect(daysRecapLabel([1, 2, 3, 4, 5, 6, 7])).toBe('chaque jour');
  });
});

describe('isoWeekdayOf', () => {
  it('rend le jour ISO (1=lundi..7=dimanche) d\'une date calendaire', () => {
    expect(isoWeekdayOf('2026-08-14')).toBe(5); // vendredi
    expect(isoWeekdayOf('2026-08-16')).toBe(7); // dimanche
    expect(isoWeekdayOf('2026-08-17')).toBe(1); // lundi
  });
});

describe('alertRowLabel', () => {
  const tz = 'Europe/Paris';

  it('ponctuelle sans niveau : jour/heure en main, « Tous niveaux » en sub', () => {
    const alert: MatchAlert = {
      id: 'a', recurring: false,
      windowStart: '2026-07-16T16:30:00.000Z', windowEnd: '2026-07-16T18:00:00.000Z',
      daysOfWeek: [], fromHm: null, toHm: null, endsAt: null,
      targetLevelMin: null, targetLevelMax: null,
    };
    const { main, sub } = alertRowLabel(alert, tz);
    expect(main).toContain('18h30 → 20h');
    expect(main).not.toContain('20h00');
    expect(sub).toBe('Tous niveaux');
  });

  it('ponctuelle avec niveau : la fourchette apparaît en sub', () => {
    const alert: MatchAlert = {
      id: 'a', recurring: false,
      windowStart: '2026-07-16T16:30:00.000Z', windowEnd: '2026-07-16T18:00:00.000Z',
      daysOfWeek: [], fromHm: null, toHm: null, endsAt: null,
      targetLevelMin: 3, targetLevelMax: 6,
    };
    expect(alertRowLabel(alert, tz).sub).toBe('Niveau 3–6');
  });

  it('récurrente : jours + horaire en main, niveau + date de fin en sub', () => {
    const alert: MatchAlert = {
      id: 'a', recurring: true, windowStart: null, windowEnd: null,
      daysOfWeek: [3, 1], fromHm: '08:00', toHm: '09:00', endsAt: '2026-09-30T21:59:59.000Z',
      targetLevelMin: 3, targetLevelMax: 6,
    };
    const { main, sub } = alertRowLabel(alert, tz);
    expect(main).toBe('Lun. Mer. · 8h → 9h');
    expect(sub).toBe('Niveau 3–6 · jusqu\'au 30 sept.');
  });

  it('récurrente sans niveau ni date de fin', () => {
    const alert: MatchAlert = {
      id: 'a', recurring: true, windowStart: null, windowEnd: null,
      daysOfWeek: [6], fromHm: '10:00', toHm: '12:00', endsAt: null,
      targetLevelMin: null, targetLevelMax: null,
    };
    expect(alertRowLabel(alert, tz)).toEqual({ main: 'Sam. · 10h → 12h', sub: 'Tous niveaux' });
  });

  // Club sans classement : chaque ligne du panneau annonçait « Tous niveaux » — un attribut
  // qui n'existe pas là-bas, répété sur toutes les alertes du joueur.
  describe('club à niveau désactivé (levelEnabled = false)', () => {
    it('ponctuelle : plus de sub du tout', () => {
      const alert: MatchAlert = {
        id: 'a', recurring: false,
        windowStart: '2026-07-16T16:30:00.000Z', windowEnd: '2026-07-16T18:00:00.000Z',
        daysOfWeek: [], fromHm: null, toHm: null, endsAt: null,
        targetLevelMin: 3, targetLevelMax: 6,
      };
      const { main, sub } = alertRowLabel(alert, tz, false);
      expect(main).toContain('18h30 → 20h');
      expect(sub).toBe('');
    });

    // ⚠️ Le point médian séparait niveau et date de fin : sans le niveau il ne doit pas rester
    // en tête (« · jusqu'au 30 sept. »).
    it('récurrente : la date de fin subsiste SEULE, sans séparateur orphelin', () => {
      const alert: MatchAlert = {
        id: 'a', recurring: true, windowStart: null, windowEnd: null,
        daysOfWeek: [3, 1], fromHm: '08:00', toHm: '09:00', endsAt: '2026-09-30T21:59:59.000Z',
        targetLevelMin: 3, targetLevelMax: 6,
      };
      expect(alertRowLabel(alert, tz, false).sub).toBe("jusqu'au 30 sept.");
    });

    it('récurrente sans date de fin : sub vide', () => {
      const alert: MatchAlert = {
        id: 'a', recurring: true, windowStart: null, windowEnd: null,
        daysOfWeek: [6], fromHm: '10:00', toHm: '12:00', endsAt: null,
        targetLevelMin: null, targetLevelMax: null,
      };
      expect(alertRowLabel(alert, tz, false)).toEqual({ main: 'Sam. · 10h → 12h', sub: '' });
    });
  });
});

describe('pickHourMark — résolution d’un tap sur la grille de repères', () => {
  const bounds = { open: 8, close: 23 };

  it('1er tap : pose l’ancre, ne touche pas from/to', () => {
    expect(pickHourMark('18:00', null, '08:00', '09:00', bounds))
      .toEqual({ from: '08:00', to: '09:00', pending: '18:00' });
  });

  it('2e tap après : borne haute devient le nouveau tap, pending vidé', () => {
    expect(pickHourMark('20:00', '18:00', '08:00', '09:00', bounds))
      .toEqual({ from: '18:00', to: '20:00', pending: null });
  });

  it('2e tap avant : ordre libre, from/to remis dans l’ordre chronologique', () => {
    expect(pickHourMark('16:00', '18:00', '08:00', '09:00', bounds))
      .toEqual({ from: '16:00', to: '18:00', pending: null });
  });

  it('même repère deux fois : fenêtre d’une heure, jamais un cul-de-sac', () => {
    expect(pickHourMark('20:00', '20:00', '08:00', '09:00', bounds))
      .toEqual({ from: '20:00', to: '21:00', pending: null });
  });

  it('même repère deux fois AU DERNIER repère de la grille : la fenêtre reste dans les bornes', () => {
    expect(pickHourMark('23:00', '23:00', '08:00', '09:00', bounds))
      .toEqual({ from: '22:00', to: '23:00', pending: null });
  });
});

describe('localParts (export) — utilisée par lib/match/partiesWhen.ts', () => {
  it('date + heure locales d’un instant ISO, dans le fuseau donné', () => {
    expect(localParts('2026-07-16T05:30:00.000Z', 'Europe/Paris')).toEqual({ date: '2026-07-16', hm: '07:30' });
  });
});
