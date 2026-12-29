import { buildSeriesPreview } from '../seriesPreview';
import type { OccupantRow } from '../slotOccupants';
import type { SeriesPlan } from '../recurrence';

const TZ = 'Europe/Paris';
const OPEN = { 1: { open: '08:00', close: '22:00' }, 3: { open: '08:00', close: '22:00' } };

const plan = (over: Partial<SeriesPlan> = {}): SeriesPlan => ({
  freq: 'WEEKLY', weekdays: [1], startLocal: '18:00', durationMin: 90,
  startDate: '2026-03-02', end: { mode: 'DATE', date: '2026-03-23' }, tz: TZ,
  ...over,
});

/** Une résa qui occupe le lundi 9 mars 18:00–19:30 heure de Paris (UTC+1 en mars). */
const occupant = (over: Partial<OccupantRow> = {}): OccupantRow => ({
  id: 'busy1', resourceId: 'c1', status: 'CONFIRMED',
  startTime: new Date('2026-03-09T17:00:00Z'),
  endTime: new Date('2026-03-09T18:30:00Z'),
  user: { firstName: 'Marc', lastName: 'Dupont' },
  participants: [], payments: [{ amount: 25, refundedAmount: 0 }],
  ...over,
});

const build = (over: Parameters<typeof buildSeriesPreview>[0] extends infer T ? Partial<T> : never = {}) =>
  buildSeriesPreview({
    plan: plan(), resourceId: 'c1', occupants: [],
    clubWeekly: OPEN, resourceWeekly: null, legacyHours: { openHour: 8, closeHour: 22 },
    ...over,
  });

describe('buildSeriesPreview — ce que la série va produire', () => {
  it('une ligne par date, dans l ordre du calendrier', () => {
    const p = build();
    expect(p.rows.map((r) => r.date)).toEqual(['2026-03-02', '2026-03-09', '2026-03-16', '2026-03-23']);
    expect(p.willCreate).toBe(4);
  });

  it('porte les heures de chaque séance', () => {
    const r = build().rows[0];
    expect(r.startTime).toBe('18:00');
    expect(r.endTime).toBe('19:30');
  });

  // ⚠️ Le remplacement d'un `alert()` d'après-coup qui disait « 3 ignorée(s) » sans dire
  // lesquelles ni pourquoi : ici la ligne NOMME qui occupe la place.
  it('une date déjà vendue est marquée TAKEN et nomme son titulaire', () => {
    const p = build({ occupants: [occupant()] });
    const taken = p.rows.find((r) => r.state === 'TAKEN');
    expect(taken?.date).toBe('2026-03-09');
    expect(taken?.conflict?.holderName).toBe('Marc Dupont');
    expect(taken?.conflict?.paidCents).toBe(2500);
    expect(p.taken).toBe(1);
    expect(p.willCreate).toBe(3);
  });

  it('une occupation sur un AUTRE terrain ne compte pas', () => {
    const p = build({ occupants: [occupant({ resourceId: 'c2' })] });
    expect(p.taken).toBe(0);
  });

  // ⚠️ Un jour fermé est SIGNALÉ, jamais filtré : un club pose légitimement un cours ou un
  // entretien un jour de fermeture, et il compte donc dans ce qui sera créé.
  it('un jour fermé est marqué CLOSED mais reste dans ce qui sera créé', () => {
    const p = build({ clubWeekly: { 3: { open: '08:00', close: '22:00' } } }); // lundi absent = fermé
    expect(p.rows.every((r) => r.state === 'CLOSED')).toBe(true);
    expect(p.willCreate).toBe(4);
  });

  // ⚠️ Le repli sur les heures entières du terrain est ce que le SERVEUR applique : sans lui,
  // une base migrée mais pas encore remplie afficherait sept jours « fermés ».
  it('semaine vide : le repli sur les heures du terrain joue, rien n est « fermé »', () => {
    const p = build({ clubWeekly: null, resourceWeekly: null });
    expect(p.rows.every((r) => r.state === 'FREE')).toBe(true);
  });

  it('une date exclue est rendue à sa place dans le calendrier, sans heures', () => {
    const p = build({ plan: plan({ excludedPeriods: [{ start: '2026-03-09', end: '2026-03-09' }] }) });
    expect(p.rows.map((r) => r.state)).toEqual(['FREE', 'EXCLUDED', 'FREE', 'FREE']);
    const ex = p.rows[1];
    expect(ex.startTime).toBeNull();
    expect(p.excluded).toBe(1);
    expect(p.willCreate).toBe(3);
  });

  it('une date décochée à la main se lit comme une exclusion', () => {
    const p = build({ plan: plan({ skipDates: ['2026-03-16'] }) });
    expect(p.rows.find((r) => r.date === '2026-03-16')?.state).toBe('EXCLUDED');
    expect(p.willCreate).toBe(3);
  });

  it('plusieurs jours de semaine restent dans l ordre', () => {
    const p = build({ plan: plan({ weekdays: [3, 1], end: { mode: 'DATE', date: '2026-03-11' } }) });
    expect(p.rows.map((r) => r.date)).toEqual(['2026-03-02', '2026-03-04', '2026-03-09', '2026-03-11']);
  });

  it('une fin par NOMBRE rend exactement ce nombre de séances créables', () => {
    const p = build({ plan: plan({ end: { mode: 'COUNT', count: 6 } }) });
    expect(p.willCreate).toBe(6);
  });
});
