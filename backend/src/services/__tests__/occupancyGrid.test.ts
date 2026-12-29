import { DateTime } from 'luxon';
import { buildOccupancyGrid, cellRate, type GridResource, type GridDay } from '../insights/occupancyGrid';

const TZ = 'Europe/Paris';
const ms = (iso: string) => new Date(iso).getTime();

/** Un terrain ouvert le lundi de 8h à 12h. */
const terrain = (id: string, weekly: GridResource['weeklyHours'] = { 1: { open: '08:00', close: '12:00' } }): GridResource => ({
  id, weeklyHours: weekly, priceCents: 2500, offPeakCents: null, durationsMin: [90],
});
const lundi: GridDay = { isoDate: '2026-09-07', weekday: 1 };
const cellule = (g: ReturnType<typeof buildOccupancyGrid>, weekday: number, hour: number) =>
  g.cells.find((c) => c.weekday === weekday && c.hour === hour)!;

describe('buildOccupancyGrid', () => {
  it('compte les minutes ouvrables par case horaire', () => {
    const g = buildOccupancyGrid({
      resources: [terrain('r1')], bookings: [], days: [lundi],
      fromHour: 8, toHour: 12, timezone: TZ,
    });
    expect(cellule(g, 1, 8).openMin).toBe(60);
    expect(cellule(g, 1, 11).openMin).toBe(60);
  });

  // ⚠️ Fermé ≠ vide : une case sans capacité n'est pas « occupée à 0 % », rien n'y était en
  // vente. C'est `cellRate` qui porte la distinction, par un `null` et jamais un 0.
  it('une heure hors ouverture a zero minute ouvrable, et pas de taux', () => {
    const g = buildOccupancyGrid({
      resources: [terrain('r1')], bookings: [], days: [lundi],
      fromHour: 7, toHour: 13, timezone: TZ,
    });
    expect(cellule(g, 1, 7).openMin).toBe(0);
    expect(cellule(g, 1, 12).openMin).toBe(0);
    expect(cellRate(cellule(g, 1, 7))).toBeNull();
    expect(cellRate(cellule(g, 1, 8))).toBe(0);
  });

  it('repartit au prorata une reservation a cheval sur deux heures', () => {
    const g = buildOccupancyGrid({
      resources: [terrain('r1')],
      // 9h30 → 11h00, heure locale de Paris (UTC+2 en septembre).
      bookings: [{ resourceId: 'r1', startMs: ms('2026-09-07T07:30:00Z'), endMs: ms('2026-09-07T09:00:00Z') }],
      days: [lundi], fromHour: 8, toHour: 12, timezone: TZ,
    });
    expect(cellule(g, 1, 9).soldMin).toBe(30);
    expect(cellule(g, 1, 10).soldMin).toBe(60);
    expect(cellule(g, 1, 8).soldMin).toBe(0);
  });

  // ⚠️ Le comptoir peut poser un créneau HORS horaires (un blocage, un tournoi) : sans
  // plafond, la case passerait au-dessus de 100 % et la carte deviendrait illisible.
  it('plafonne le vendu aux minutes ouvrables, terrain par terrain', () => {
    const g = buildOccupancyGrid({
      resources: [terrain('r1')],
      // 6h → 10h locales : deux heures avant l'ouverture.
      bookings: [{ resourceId: 'r1', startMs: ms('2026-09-07T04:00:00Z'), endMs: ms('2026-09-07T08:00:00Z') }],
      days: [lundi], fromHour: 6, toHour: 12, timezone: TZ,
    });
    expect(cellule(g, 1, 6).soldMin).toBe(0); // fermé : rien à vendre, donc rien de vendu
    expect(cellule(g, 1, 8).soldMin).toBe(60);
    expect(cellRate(cellule(g, 1, 8))).toBe(1);
  });

  it('cumule les terrains', () => {
    const g = buildOccupancyGrid({
      resources: [terrain('r1'), terrain('r2')], bookings: [], days: [lundi],
      fromHour: 8, toHour: 12, timezone: TZ,
    });
    expect(cellule(g, 1, 8).openMin).toBe(120);
  });

  it('compte les journees observees par jour de semaine', () => {
    const g = buildOccupancyGrid({
      resources: [terrain('r1')], bookings: [],
      days: [lundi, { isoDate: '2026-09-14', weekday: 1 }],
      fromHour: 8, toHour: 12, timezone: TZ,
    });
    expect(g.daysByWeekday[1]).toBe(2);
    expect(cellule(g, 1, 8).openMin).toBe(120); // deux lundis
  });

  // ⚠️ Un jour de changement d'heure ne fait pas 24 h : « 00:00 → 06:00 » au cadran n'y dure
  // que cinq heures réelles. Les bornes suivent donc `set({ hour })`, la convention de
  // `dayBounds` — jamais une addition de minutes, qui déraperait d'une heure.
  it('survit au passage a l heure d ete', () => {
    const dimancheDst: GridDay = { isoDate: '2027-03-28', weekday: 7 };
    // Garde de non-vacuité : ce jour-là est bien le jour du saut d'heure à Paris.
    const debut = DateTime.fromISO('2027-03-28', { zone: TZ }).startOf('day');
    expect(debut.plus({ days: 1 }).diff(debut, 'hours').hours).toBe(23);

    const g = buildOccupancyGrid({
      resources: [terrain('r1', { 7: { open: '00:00', close: '06:00' } })],
      bookings: [], days: [dimancheDst], fromHour: 0, toHour: 6, timezone: TZ,
    });
    const total = g.cells.reduce((s, c) => s + c.openMin, 0);
    expect(total).toBe(300); // six heures au cadran, cinq réelles
  });

  // ⚠️ « 24:00 » est le minuit SUIVANT (règle de `dayBounds`) : la dernière heure d'un club
  // ouvert jusqu'à minuit doit compter, sinon une heure de capacité disparaît de la carte.
  it('compte la derniere heure d un club ouvert jusqu a minuit', () => {
    const g = buildOccupancyGrid({
      resources: [terrain('r1', { 1: { open: '22:00', close: '24:00' } })],
      bookings: [], days: [lundi], fromHour: 22, toHour: 24, timezone: TZ,
    });
    expect(cellule(g, 1, 22).openMin).toBe(60);
    expect(cellule(g, 1, 23).openMin).toBe(60);
  });
});
