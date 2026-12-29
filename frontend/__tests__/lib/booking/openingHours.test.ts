import fs from 'fs';
import path from 'path';
import {
  parseHm, formatHm, dayLabel, weeklySummary, effectiveWeeklyHours, resolveWeeklyHours,
  weeklyFromLegacy, dayHours, DAYS,
} from '@/lib/booking/openingHours';

describe('miroir client des horaires', () => {
  it('parse et reformate comme le serveur', () => {
    expect(parseHm('08:30')).toBe(510);
    expect(parseHm('24:00')).toBe(1440);
    expect(parseHm('8:30')).toBeNull();
    expect(parseHm('24:01')).toBeNull();
    expect(formatHm(510)).toBe('08:30');
    expect(formatHm(1440)).toBe('24:00');
  });

  it('nomme les sept jours dans l’ordre Luxon', () => {
    expect(DAYS).toHaveLength(7);
    expect(dayLabel(1)).toBe('Lundi');
    expect(dayLabel(7)).toBe('Dimanche');
  });

  it('résout l’héritage comme le serveur : tout ou rien', () => {
    const club = { 1: { open: '07:00', close: '23:00' }, 2: { open: '07:00', close: '23:00' } };
    const court = { 1: { open: '09:00', close: '19:00' } };
    expect(effectiveWeeklyHours(club, court)).toEqual(court);
    expect(effectiveWeeklyHours(club, null)).toEqual(club);
    expect(effectiveWeeklyHours(null, null)).toEqual({});
  });

  it('replie sur les heures entières quand PERSONNE n’a rien réglé', () => {
    const legacy = { openHour: 8, closeHour: 22 };
    expect(resolveWeeklyHours(null, null, legacy)).toEqual(weeklyFromLegacy(8, 22));
    expect(weeklySummary(resolveWeeklyHours(null, null, legacy))).toBe('Lun-Dim 08:00-22:00');
    // ⚠️ Le repli ne rebouche JAMAIS les trous d'une semaine réglée : un dimanche fermé
    // exprès doit le rester.
    const club = { 1: { open: '07:00', close: '23:00' } };
    expect(resolveWeeklyHours(club, null, legacy)).toEqual(club);
  });

  it('rend les bornes du jour, ou null si fermé', () => {
    const w = { 1: { open: '07:00', close: '23:00' } };
    expect(dayHours(w, 1)).toEqual({ openMin: 420, closeMin: 1380 });
    expect(dayHours(w, 2)).toBeNull();
    expect(dayHours({ 1: { open: '20:00', close: '08:00' } }, 1)).toBeNull();
  });

  it('résume une semaine en regroupant les jours identiques', () => {
    const weekly = {
      1: { open: '07:00', close: '23:00' }, 2: { open: '07:00', close: '23:00' },
      3: { open: '07:00', close: '23:00' }, 4: { open: '07:00', close: '23:00' },
      5: { open: '07:00', close: '23:00' }, 6: { open: '09:00', close: '21:00' },
      7: { open: '09:00', close: '21:00' },
    };
    expect(weeklySummary(weekly)).toBe('Lun-Ven 07:00-23:00 · Sam-Dim 09:00-21:00');
  });

  it('dit « fermé » pour les jours absents', () => {
    expect(weeklySummary({ 1: { open: '08:00', close: '22:00' } }))
      .toBe('Lun 08:00-22:00 · Mar-Dim fermé');
  });

  it('rend une semaine vide lisible', () => {
    expect(weeklySummary({})).toBe('Fermé toute la semaine');
    expect(weeklySummary(null)).toBe('Fermé toute la semaine');
  });
});

// Même garde-fou que `scoreFormat.test.ts` : ce test LIT le fichier backend. Une règle changée
// d'un seul côté fait échouer la suite — sans quoi les deux moitiés dériveraient en silence, et
// le client proposerait des créneaux que le serveur refuse (ou l'inverse).
describe('alignement avec le module backend', () => {
  const src = fs.readFileSync(
    path.join(__dirname, '..', '..', '..', '..', 'backend', 'src', 'services', 'reservation', 'openingHours.ts'),
    'utf8',
  );

  it('applique la MÊME expression d’heure murale', () => {
    expect(src).toContain('/^([0-9]{2}):([0-9]{2})$/');
  });

  it('plafonne au même 24:00', () => {
    expect(src).toMatch(/total > 1440/);
  });

  it('résout l’héritage tout-ou-rien de la même façon', () => {
    // La condition qui distingue « le terrain a des horaires » de « il hérite ».
    expect(src).toContain('if (resourceHours && Object.keys(resourceHours).length > 0) return resourceHours;');
  });

  it('refuse une journée dont l’ouverture n’est pas avant la fermeture', () => {
    expect(src).toMatch(/openMin >= closeMin/);
  });

  it('déclenche le repli sur la MÊME condition — semaine totalement vide', () => {
    expect(src).toContain('if (Object.keys(weekly).length > 0) return weekly;');
    expect(src).toContain('return weeklyFromLegacy(legacy.openHour, legacy.closeHour);');
  });
});
