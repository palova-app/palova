import { hmToMinutes, alertCoversStart } from '../alertWindow';

const TZ = 'Europe/Paris';
// Jeudi 13 août 2026, 19h00 → 20h30 heure de Paris (UTC+2 en août).
const START = new Date('2026-08-13T17:00:00Z');

describe('hmToMinutes', () => {
  it('convertit un "HH:mm" valide', () => {
    expect(hmToMinutes('08:30')).toBe(510);
    expect(hmToMinutes('00:00')).toBe(0);
  });
  it('refuse un format ou une valeur invalide', () => {
    expect(hmToMinutes('8:30')).toBeNull();
    expect(hmToMinutes('24:00')).toBeNull();
    expect(hmToMinutes('12:60')).toBeNull();
  });
});

// ⚠️ Règle UNIQUE aux deux familles d'alertes depuis le 2026-08-09 : l'objet (créneau ou
// partie) doit COMMENCER dans la fenêtre. La contenance a été abandonnée — elle rendait
// muette toute fenêtre plus courte que l'objet, sans rien dire à l'écran.
describe('alertCoversStart', () => {
  const oneOff = {
    recurring: false,
    windowStart: new Date('2026-08-13T16:00:00Z'), // 18h locales
    windowEnd: new Date('2026-08-13T19:00:00Z'),   // 21h locales
    daysOfWeek: [] as number[], fromHm: null, toHm: null, endsAt: null,
  };
  const rec = {
    recurring: true, windowStart: null, windowEnd: null,
    daysOfWeek: [4], fromHm: '18:00', toHm: '21:00', endsAt: null as Date | null,
  };

  it('ponctuelle : retient un objet qui démarre dans la fenêtre', () => {
    expect(alertCoversStart(oneOff, START, TZ)).toBe(true);
  });

  it("ponctuelle : la FIN de l'objet n'entre pas en ligne de compte", () => {
    // Fenêtre 18h→19h30 locales : l'objet démarre à 19h et finirait à 20h30, donc DEHORS
    // sous l'ancienne règle de contenance. C'est le cas qui rendait l'alerte muette.
    const courte = { ...oneOff, windowEnd: new Date('2026-08-13T17:30:00Z') };
    expect(alertCoversStart(courte, START, TZ)).toBe(true);
  });

  it('ponctuelle : ne retient pas un objet qui démarre avant la fenêtre', () => {
    expect(alertCoversStart({ ...oneOff, windowStart: new Date('2026-08-13T17:30:00Z') }, START, TZ)).toBe(false);
  });

  it('ponctuelle : ne retient pas un objet qui démarre après la fenêtre', () => {
    expect(alertCoversStart({ ...oneOff, windowEnd: new Date('2026-08-13T16:30:00Z') }, START, TZ)).toBe(false);
  });

  it('ponctuelle : bornes inclusives des deux côtés', () => {
    const pile = { ...oneOff, windowStart: START, windowEnd: START };
    expect(alertCoversStart(pile, START, TZ)).toBe(true);
  });

  it('récurrente : bon jour + heure de début dans la bande, en heure LOCALE', () => {
    expect(alertCoversStart(rec, START, TZ)).toBe(true);
    expect(alertCoversStart({ ...rec, daysOfWeek: [1] }, START, TZ)).toBe(false);
    // 19h de Paris = 13h à New York : hors de la bande 18h-21h locale de ce club-là.
    expect(alertCoversStart(rec, START, 'America/New_York')).toBe(false);
  });

  it("récurrente : bande d'une heure — l'objet de 19h passe même s'il dure 1 h 30", () => {
    expect(alertCoversStart({ ...rec, fromHm: '19:00', toHm: '20:00' }, START, TZ)).toBe(true);
  });

  it('récurrente : endsAt est comparé au DÉBUT de l’objet testé, jamais à maintenant', () => {
    expect(alertCoversStart({ ...rec, endsAt: new Date('2026-08-01T00:00:00Z') }, START, TZ)).toBe(false);
    expect(alertCoversStart({ ...rec, endsAt: new Date('2026-09-01T00:00:00Z') }, START, TZ)).toBe(true);
  });

  it('récurrente sans heures (donnée corrompue) : ne retient rien', () => {
    expect(alertCoversStart({ ...rec, fromHm: null, toHm: null }, START, TZ)).toBe(false);
  });
});
