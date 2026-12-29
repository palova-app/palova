import '../../../__mocks__/prisma';
import { Prisma } from '@prisma/client';
import { prismaMock } from '../../../__mocks__/prisma';
import { validateWeeklyHoursInput, alertHourBounds, gridHourBounds, DEFAULT_ALERT_BOUNDS } from '../openingHours';

// Toute écriture qui change une disponibilité doit purger le micro-cache du club
// (sinon la page Réserver sert l'ancienne grille pendant tout le TTL).
const mockInvalidateAvailability = jest.fn();
jest.mock('../availabilityCache', () => ({
  invalidateClubAvailability: (...a: unknown[]) => mockInvalidateAvailability(...a),
}));

import { ClubService } from '../../club/club.service';
import { ResourceService } from '../resource.service';

// ⚠️ Les feuilles d'alerte proposaient une grille de repères figée 8h–23h, sans rapport avec
// les horaires du club. Un club ouvert à 7h ne pouvait donc viser AUCUN de ses créneaux de 7h :
// la feuille pré-remplissait « 8h → 9h », l'alerte se créait et restait MUETTE, sans que rien
// ne l'explique. Même classe de silence que la règle de contenance, abandonnée le 2026-08-09.
// Les bornes sont dérivées ICI, côté serveur, parce que lui seul connaît la semaine EFFECTIVE
// de chaque terrain (override de terrain + repli sur les heures entières historiques).
describe('alertHourBounds — bornes de la grille d’alerte', () => {
  const week = (open: string, close: string) =>
    Object.fromEntries([1, 2, 3, 4, 5, 6, 7].map((d) => [d, { open, close }]));

  it('aucune semaine : repli 8h–23h', () => {
    expect(alertHourBounds([])).toEqual(DEFAULT_ALERT_BOUNDS);
    expect(alertHourBounds([{}])).toEqual(DEFAULT_ALERT_BOUNDS);
  });

  it('club matinal : la borne basse descend à son ouverture', () => {
    expect(alertHourBounds([week('07:00', '21:00')])).toEqual({ open: 7, close: 21 });
  });

  it('« 24:00 » ne devient jamais un repère : le plafond reste 23h', () => {
    expect(alertHourBounds([week('09:00', '24:00')])).toEqual({ open: 9, close: 23 });
  });

  // Un terrain détaché avec des horaires plus larges DOIT élargir la grille, sinon ses
  // créneaux redeviennent inatteignables — le trou qu'on ferme, rouvert d'un cran.
  it('plusieurs terrains : union du plus tôt et du plus tard', () => {
    expect(alertHourBounds([week('09:00', '22:00'), week('06:30', '24:00')]))
      .toEqual({ open: 6, close: 23 });
  });

  it('ouverture à la demie : arrondie vers le bas (7h30 reste visé par la bande 7h→8h)', () => {
    expect(alertHourBounds([week('07:30', '20:30')])).toEqual({ open: 7, close: 21 });
  });

  it('journée dégénérée : toujours au moins deux repères', () => {
    expect(alertHourBounds([week('21:00', '21:30')])).toEqual({ open: 21, close: 22 });
  });
});

/**
 * ⚠️ SŒUR d'`alertHourBounds`, et surtout PAS la même question.
 *
 * `alertHourBounds` borne des heures de DÉBUT (« à quelle heure un créneau peut-il
 * commencer ? »), d'où son plafond à 23h — un créneau ne démarre pas à 24:00.
 * `gridHourBounds` borne des PLAGES à afficher (« quelle heure de la journée dessiner ? »),
 * et doit donc aller jusqu'à la fermeture réelle : sans elle, la dernière heure d'un club
 * ouvert jusqu'à minuit disparaîtrait de la carte d'occupation, en silence.
 */
describe('gridHourBounds — bornes de la carte d’occupation', () => {
  const week = (open: string, close: string) =>
    Object.fromEntries([1, 2, 3, 4, 5, 6, 7].map((d) => [d, { open, close }]));

  it('aucune semaine : même repli que la grille d’alerte', () => {
    expect(gridHourBounds([])).toEqual(DEFAULT_ALERT_BOUNDS);
  });

  it('club ordinaire : ouverture au plancher, fermeture au plafond', () => {
    expect(gridHourBounds([week('08:00', '22:00')])).toEqual({ open: 8, close: 22 });
  });

  // ⚠️ LA différence avec `alertHourBounds`, qui rendrait 23 ici et perdrait une heure entière
  // de capacité. Ce test rougit si on fusionne les deux fonctions.
  it('club ouvert jusqu’à minuit : la dernière heure reste dessinée', () => {
    expect(gridHourBounds([week('09:00', '24:00')])).toEqual({ open: 9, close: 24 });
    expect(alertHourBounds([week('09:00', '24:00')]).close).toBe(23); // la sœur, elle, plafonne
  });

  it('union du plus tôt et du plus tard sur plusieurs terrains', () => {
    expect(gridHourBounds([week('09:00', '22:00'), week('06:30', '24:00')]))
      .toEqual({ open: 6, close: 24 });
  });

  it('fermeture à la demie : arrondie vers le haut', () => {
    expect(gridHourBounds([week('07:30', '20:30')])).toEqual({ open: 7, close: 21 });
  });
});

describe('validateWeeklyHoursInput', () => {
  it('accepte une semaine bien formée', () => {
    expect(validateWeeklyHoursInput({ 1: { open: '08:00', close: '22:00' } }))
      .toEqual({ 1: { open: '08:00', close: '22:00' } });
  });

  it('accepte null (le terrain hérite / le club n’a rien réglé)', () => {
    expect(validateWeeklyHoursInput(null)).toBeNull();
  });

  it('laisse tomber les jours vides plutôt que de les garder', () => {
    expect(validateWeeklyHoursInput({ 1: { open: '08:00', close: '22:00' }, 2: null }))
      .toEqual({ 1: { open: '08:00', close: '22:00' } });
  });

  it('rend null pour une semaine entièrement vide', () => {
    expect(validateWeeklyHoursInput({})).toBeNull();
  });

  it('refuse une clé qui n’est pas un jour de 1 à 7', () => {
    expect(() => validateWeeklyHoursInput({ 0: { open: '08:00', close: '22:00' } })).toThrow('VALIDATION_ERROR');
    expect(() => validateWeeklyHoursInput({ 8: { open: '08:00', close: '22:00' } })).toThrow('VALIDATION_ERROR');
  });

  it('refuse une heure malformée ou une fermeture avant l’ouverture', () => {
    expect(() => validateWeeklyHoursInput({ 1: { open: '8:00', close: '22:00' } })).toThrow('VALIDATION_ERROR');
    expect(() => validateWeeklyHoursInput({ 1: { open: '22:00', close: '08:00' } })).toThrow('VALIDATION_ERROR');
    expect(() => validateWeeklyHoursInput({ 1: { open: '08:00', close: '08:00' } })).toThrow('VALIDATION_ERROR');
  });

  it('refuse un tableau (une semaine est un objet indexé par jour)', () => {
    expect(() => validateWeeklyHoursInput([{ open: '08:00', close: '22:00' }])).toThrow('VALIDATION_ERROR');
  });
});

describe('updateClub — purge du cache de disponibilité', () => {
  let service: ClubService;

  beforeEach(() => {
    jest.clearAllMocks();
    service = new ClubService();
    prismaMock.club.update.mockResolvedValue({ id: 'club-demo' } as never);
  });

  it('purge quand les horaires changent', async () => {
    await service.updateClub('club-demo', { weeklyHours: { 1: { open: '08:00', close: '22:00' } } });
    expect(mockInvalidateAvailability).toHaveBeenCalledWith('club-demo');
  });

  it('purge aussi quand le club ferme tous ses jours (horaires remis à null)', async () => {
    await service.updateClub('club-demo', { weeklyHours: null });
    expect(mockInvalidateAvailability).toHaveBeenCalledWith('club-demo');
  });

  it('ne purge PAS quand rien d’horaire n’a bougé', async () => {
    // Jeter le cache à chaque renommage ruinerait le bénéfice du rush de minuit.
    await service.updateClub('club-demo', { name: 'Nouveau nom' });
    expect(mockInvalidateAvailability).not.toHaveBeenCalled();
  });

  it('lève AVANT d’écrire quand la semaine est malformée', async () => {
    await expect(service.updateClub('club-demo', { weeklyHours: { 1: { open: 'nawak', close: '22:00' } } }))
      .rejects.toThrow('VALIDATION_ERROR');
    expect(prismaMock.club.update).not.toHaveBeenCalled();
    expect(mockInvalidateAvailability).not.toHaveBeenCalled();
  });
});

describe('updateResource — détacher / rattacher un terrain', () => {
  let service: ResourceService;
  const dataOf = () => (prismaMock.resource.update as jest.Mock).mock.calls[0][0].data;

  beforeEach(() => {
    jest.clearAllMocks();
    service = new ResourceService();
    // openHour/closeHour/price : colonnes héritées, encore validées par updateResource tant
    // qu'elles n'ont pas été supprimées (elles ne sont simplement plus LUES par la grille).
    prismaMock.resource.findUnique.mockResolvedValue({
      id: 'court-3', clubId: 'club-demo', photoUrl: null,
      openHour: 8, closeHour: 22, price: 25,
    } as never);
    prismaMock.resource.update.mockResolvedValue({ id: 'court-3' } as never);
  });

  it('détache le terrain avec ses propres horaires et purge le cache', async () => {
    await service.updateResource('court-3', 'club-demo', {
      weeklyHours: { 1: { open: '09:00', close: '19:00' } },
    });
    expect(dataOf().weeklyHours).toEqual({ 1: { open: '09:00', close: '19:00' } });
    expect(mockInvalidateAvailability).toHaveBeenCalledWith('club-demo');
  });

  it('le rattache au club sur un null explicite', async () => {
    // ⚠️ Doit écrire un NULL en base (Prisma.DbNull), pas le JSON `null` — sinon le terrain
    // porterait la valeur JSON null et `effectiveWeeklyHours` ne saurait plus qu'il hérite.
    await service.updateResource('court-3', 'club-demo', { weeklyHours: null });
    expect(dataOf().weeklyHours).toBe(Prisma.DbNull);
    expect(mockInvalidateAvailability).toHaveBeenCalledWith('club-demo');
  });

  it('ne touche pas aux horaires quand le champ est absent', async () => {
    await service.updateResource('court-3', 'club-demo', { name: 'Terrain 3 bis' });
    expect(dataOf()).not.toHaveProperty('weeklyHours');
    expect(mockInvalidateAvailability).not.toHaveBeenCalled();
  });

  it('refuse une semaine malformée sans rien écrire', async () => {
    await expect(service.updateResource('court-3', 'club-demo', {
      weeklyHours: { 1: { open: '20:00', close: '08:00' } },
    })).rejects.toThrow('VALIDATION_ERROR');
    expect(prismaMock.resource.update).not.toHaveBeenCalled();
  });
});
