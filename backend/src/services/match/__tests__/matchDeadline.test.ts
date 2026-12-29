import { correctedDeadline, CORRECTION_FLOOR_HOURS, CORRECTION_HARD_CAP_HOURS } from '../matchDeadline';

const H = 3600 * 1000;
const created = new Date('2026-08-12T08:00:00Z');

describe('correctedDeadline', () => {
  it('laisse l échéance tranquille quand elle est encore loin', () => {
    const deadline = new Date(created.getTime() + 24 * H);
    const now = new Date(created.getTime() + 2 * H);
    expect(correctedDeadline(created, deadline, now)).toEqual(deadline);
  });

  // ⚠️ Une correction à h+23 sur une fenêtre de 24 h ne doit pas passer en force pendant que
  // les autres dorment : on leur laisse un plancher.
  it('repousse au plancher quand l échéance est trop proche', () => {
    const deadline = new Date(created.getTime() + 24 * H);
    const now = new Date(created.getTime() + 23 * H);
    expect(correctedDeadline(created, deadline, now))
      .toEqual(new Date(now.getTime() + CORRECTION_FLOOR_HOURS * H));
  });

  // ⚠️ Le plancher SEUL reboucle (h+23 → h+35 → h+47…) : c'est la borne dure qui tue la boucle,
  // sans compteur de corrections à porter.
  it('ne dépasse JAMAIS la borne dure', () => {
    const deadline = new Date(created.getTime() + 40 * H);
    const now = new Date(created.getTime() + 39 * H);
    expect(correctedDeadline(created, deadline, now))
      .toEqual(new Date(created.getTime() + CORRECTION_HARD_CAP_HOURS * H));
  });

  it('corriger en boucle converge vers la borne, il n y a pas de fuite en avant', () => {
    let deadline = new Date(created.getTime() + 24 * H);
    for (let i = 0; i < 20; i++) {
      const now = new Date(deadline.getTime() - H);
      deadline = correctedDeadline(created, deadline, now);
    }
    expect(deadline.getTime()).toBe(created.getTime() + CORRECTION_HARD_CAP_HOURS * H);
  });

  it('la borne l emporte sur le plancher, jamais l inverse', () => {
    expect(CORRECTION_HARD_CAP_HOURS).toBeGreaterThan(CORRECTION_FLOOR_HOURS);
  });
});
