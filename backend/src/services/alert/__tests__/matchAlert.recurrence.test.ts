import { alertCoversStart } from '../matchAlert.service';

const TZ = 'Europe/Paris';
// Vendredi 14/08/2026, 18:30→20:00 Paris (été, UTC+2) = 16:30→18:00 UTC.
const FRI_START = new Date('2026-08-14T16:30:00Z');

/** Règle récurrente sous la forme attendue par le prédicat partagé. */
const rec = (over: Partial<{ daysOfWeek: number[]; fromHm: string; toHm: string; endsAt: Date | null }> = {}) => ({
  recurring: true, windowStart: null, windowEnd: null,
  daysOfWeek: [5], fromHm: '18:00', toHm: '21:00', endsAt: null as Date | null,
  ...over,
});

// ⚠️ Depuis le 2026-08-09, une alerte de partie retient ce qui COMMENCE dans sa fenêtre —
// exactement comme une alerte de créneau. La contenance (« la partie doit tenir en entier »)
// a été abandonnée : elle rendait muettes toutes les fenêtres plus courtes que la partie, et
// mettait hors d'atteinte toute partie finissant après le dernier repère de la grille.
describe('alertCoversStart — règle récurrente des alertes de partie', () => {
  it('bon jour + heure de début dans la bande → true', () => {
    expect(alertCoversStart(rec(), FRI_START, TZ)).toBe(true);
  });

  it('mauvais jour de la semaine → false', () => {
    expect(alertCoversStart(rec({ daysOfWeek: [1] }), FRI_START, TZ)).toBe(false);
  });

  it('la partie commence AVANT fromHm → false', () => {
    // 17:00 Paris = 15:00 UTC, avant la bande 18h-21h.
    expect(alertCoversStart(rec(), new Date('2026-08-14T15:00:00Z'), TZ)).toBe(false);
  });

  it('la partie commence APRÈS toHm → false', () => {
    // 21:30 Paris = 19:30 UTC, après la bande.
    expect(alertCoversStart(rec(), new Date('2026-08-14T19:30:00Z'), TZ)).toBe(false);
  });

  it("la FIN de la partie n'entre plus en compte — une bande d'1 h retient une partie d'1 h 30", () => {
    // Bande 18h→19h, partie 18h30→20h : refusée sous l'ancienne contenance, retenue désormais.
    expect(alertCoversStart(rec({ toHm: '19:00' }), FRI_START, TZ)).toBe(true);
  });

  it('endsAt antérieure au DÉBUT de la partie → false', () => {
    expect(alertCoversStart(rec({ endsAt: new Date('2026-08-01T00:00:00Z') }), FRI_START, TZ)).toBe(false);
  });

  it('endsAt postérieure → true', () => {
    expect(alertCoversStart(rec({ endsAt: new Date('2026-09-01T00:00:00Z') }), FRI_START, TZ)).toBe(true);
  });

  it('endsAt exactement au début de la partie → true (borne inclusive)', () => {
    expect(alertCoversStart(rec({ endsAt: FRI_START }), FRI_START, TZ)).toBe(true);
  });

  it('dimanche = 7 (convention Luxon), pas 0', () => {
    const start = new Date('2026-08-16T16:30:00Z'); // dimanche 18h30 Paris
    expect(alertCoversStart(rec({ daysOfWeek: [7] }), start, TZ)).toBe(true);
    expect(alertCoversStart(rec({ daysOfWeek: [0] }), start, TZ)).toBe(false);
  });

  it('début exactement à fromHm → true (borne inclusive)', () => {
    expect(alertCoversStart(rec(), new Date('2026-08-14T16:00:00Z'), TZ)).toBe(true);
  });

  it('heures MURALES du club, jamais UTC', () => {
    // Même instant : 18h30 à Paris, 12h30 à New York → hors bande là-bas.
    expect(alertCoversStart(rec(), FRI_START, 'America/New_York')).toBe(false);
  });
});
