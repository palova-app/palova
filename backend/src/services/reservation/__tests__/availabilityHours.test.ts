import { DateTime } from 'luxon';
import { buildSlotsForHours } from '../availability.service';

const TZ = 'Europe/Paris';
const day = (iso: string) => DateTime.fromISO(iso, { zone: TZ }).startOf('day');

const resource = { id: 'r1', price: 25, offPeakPrice: null };
const hhmm = (iso: string) => DateTime.fromISO(iso, { zone: TZ }).toFormat('HH:mm');

describe('buildSlotsForHours', () => {
  it('ouvre à l’heure du jour demandé, pas à une heure unique', () => {
    const weekly = { 1: { open: '07:00', close: '09:00' }, 7: { open: '09:00', close: '11:00' } };
    // 2026-08-10 est un lundi, 2026-08-09 un dimanche.
    const lundi = buildSlotsForHours(resource, TZ, null, day('2026-08-10'), 60, [], [], weekly);
    const dimanche = buildSlotsForHours(resource, TZ, null, day('2026-08-09'), 60, [], [], weekly);

    expect(lundi.map((s) => hhmm(s.startTime))).toEqual(['07:00', '08:00']);
    expect(dimanche.map((s) => hhmm(s.startTime))).toEqual(['09:00', '10:00']);
  });

  it('rend une grille VIDE un jour non déclaré', () => {
    const weekly = { 1: { open: '07:00', close: '09:00' } };
    expect(buildSlotsForHours(resource, TZ, null, day('2026-08-09'), 60, [], [], weekly)).toEqual([]);
  });

  it('respecte les minutes', () => {
    const weekly = { 1: { open: '08:30', close: '10:30' } };
    expect(buildSlotsForHours(resource, TZ, null, day('2026-08-10'), 60, [], [], weekly).map((s) => hhmm(s.startTime)))
      .toEqual(['08:30', '09:30']);
  });

  it('va jusqu’à minuit avec 24:00', () => {
    const weekly = { 1: { open: '22:00', close: '24:00' } };
    const slots = buildSlotsForHours(resource, TZ, null, day('2026-08-10'), 60, [], [], weekly);
    expect(slots).toHaveLength(2);
    expect(DateTime.fromISO(slots[1]!.endTime, { zone: TZ }).toFormat('yyyy-MM-dd HH:mm'))
      .toBe('2026-08-11 00:00');
  });

  it('marque indisponible un créneau déjà réservé', () => {
    const weekly = { 1: { open: '08:00', close: '10:00' } };
    const taken = [{
      startTime: DateTime.fromISO('2026-08-10T08:00', { zone: TZ }).toJSDate(),
      endTime: DateTime.fromISO('2026-08-10T09:00', { zone: TZ }).toJSDate(),
    }];
    const slots = buildSlotsForHours(resource, TZ, null, day('2026-08-10'), 60, taken, [], weekly);
    expect(slots.map((s) => s.available)).toEqual([false, true]);
  });
});
