import { slotAlertRowLabel, loadReserveAlertsOpenPref, saveReserveAlertsOpenPref } from '../../../lib/booking/slotAlerts';
import type { SlotAlert } from '../../../lib/api';

const TZ = 'Europe/Paris';
const base: SlotAlert = {
  id: 'sa1', recurring: false,
  windowStart: '2026-08-13T16:00:00.000Z', windowEnd: '2026-08-13T19:00:00.000Z',
  daysOfWeek: [], fromHm: null, toHm: null, endsAt: null,
};

describe('slotAlertRowLabel', () => {
  it('ponctuelle : jour + plage horaire, aucun étage de niveau', () => {
    const { main, sub } = slotAlertRowLabel(base, TZ);
    expect(main).toMatch(/18h.*→.*21h/);
    expect(sub).toBe('');
  });

  it('récurrente : jours + plage, et la date de fin en sous-titre', () => {
    const rec: SlotAlert = {
      ...base, recurring: true, windowStart: null, windowEnd: null,
      daysOfWeek: [3, 1], fromHm: '18:00', toHm: '21:00', endsAt: '2026-12-31T22:59:59.000Z',
    };
    const { main, sub } = slotAlertRowLabel(rec, TZ);
    expect(main).toBe('Lun. Mer. · 18h → 21h');
    expect(sub).toMatch(/jusqu'au/);
  });

  it('récurrente sans date de fin : pas de sous-titre orphelin', () => {
    const rec: SlotAlert = {
      ...base, recurring: true, windowStart: null, windowEnd: null,
      daysOfWeek: [1], fromHm: '18:00', toHm: '21:00', endsAt: null,
    };
    expect(slotAlertRowLabel(rec, TZ).sub).toBe('');
  });
});

describe('mémorisation du repli du panneau', () => {
  beforeEach(() => window.localStorage.clear());

  it('replié par défaut (aucune préférence stockée)', () => {
    expect(loadReserveAlertsOpenPref()).toBe(false);
  });

  it('relit ce qui a été enregistré', () => {
    saveReserveAlertsOpenPref(true);
    expect(loadReserveAlertsOpenPref()).toBe(true);
    saveReserveAlertsOpenPref(false);
    expect(loadReserveAlertsOpenPref()).toBe(false);
  });

  it('utilise une clé DÉDIÉE, distincte de celle des alertes de parties', () => {
    saveReserveAlertsOpenPref(true);
    expect(window.localStorage.getItem('palova:reserve-alerts-open')).toBe('1');
    expect(window.localStorage.getItem('palova:parties-alerts-open')).toBeNull();
  });
});
