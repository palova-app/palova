import {
  planBackfill, lapsedMembers, memberSinceDaysAgo,
  BACKFILL_FROM_DAYS, BACKFILL_TO_DAYS, LAPSED_STOP_DAYS,
} from '../backfillPlan';

const opts = { courts: 4, openHour: 8, closeHour: 22, durationMin: 90, todayWeekday: 2, poolSize: 88 };
const plan = planBackfill(opts);

describe('planBackfill — le passé long du club de démonstration', () => {
  it('est déterministe', () => {
    expect(planBackfill(opts)).toEqual(plan);
  });

  it('couvre de J−400 à J−8, jamais la semaine de la grille', () => {
    const ages = plan.map((s) => s.daysAgo);
    expect(Math.max(...ages)).toBe(BACKFILL_FROM_DAYS);
    expect(Math.min(...ages)).toBe(BACKFILL_TO_DAYS);
  });

  it('assez ancien pour que le club ne soit plus « trop jeune » (210 j) ni sans repère annuel (13 mois)', () => {
    expect(plan.some((s) => s.daysAgo >= 395)).toBe(true);
  });

  it('un club qui grandit : plus dense il y a un mois qu il y a un an', () => {
    const recent = plan.filter((s) => s.daysAgo <= 38).length;
    const old = plan.filter((s) => s.daysAgo > 370).length;
    expect(recent).toBeGreaterThan(old * 1.5);
  });

  it('jamais deux réservations dans la même case', () => {
    const keys = plan.map((s) => `${s.daysAgo}:${s.minutes}:${s.courtIndex}`);
    expect(new Set(keys).size).toBe(keys.length);
  });

  it('quelques annulations, pas trop', () => {
    const rate = plan.filter((s) => s.status === 'CANCELLED').length / plan.length;
    expect(rate).toBeGreaterThan(0.02);
    expect(rate).toBeLessThan(0.1);
  });

  it('les habitués qui décrochent : assez de visites, puis plus rien, dans la fenêtre 30–120 j', () => {
    const lapsed = lapsedMembers(opts.poolSize);
    expect(lapsed.length).toBe(LAPSED_STOP_DAYS.length);
    lapsed.forEach((m, j) => {
      const visits = plan.filter((s) => s.status === 'CONFIRMED' && (s.holder === m || s.partners.includes(m)));
      const within210 = visits.filter((s) => s.daysAgo <= 210);
      expect(within210.length).toBeGreaterThanOrEqual(6);
      const last = Math.min(...visits.map((s) => s.daysAgo));
      expect(last).toBeGreaterThan(30);
      expect(last).toBeGreaterThan(LAPSED_STOP_DAYS[j]);
      expect(last).toBeLessThanOrEqual(120);
    });
  });

  it('les habitués qui décrochent sont hors du noyau des matchs', () => {
    const core = Math.floor(opts.poolSize / 3);
    for (const m of lapsedMembers(opts.poolSize)) expect(m).toBeGreaterThanOrEqual(core);
  });

  it('un terrain à plusieurs : quatre joueurs distincts', () => {
    const shared = plan.filter((s) => s.partners.length > 0);
    expect(shared.length).toBeGreaterThan(0);
    for (const s of shared) expect(new Set([s.holder, ...s.partners]).size).toBe(4);
  });

  it('les adhésions sont étalées, et trois membres sont arrivés ce mois-ci', () => {
    const ages = Array.from({ length: opts.poolSize }, (_, i) => memberSinceDaysAgo(i, opts.poolSize));
    expect(ages.filter((d) => d < 28).length).toBe(3);
    expect(Math.max(...ages)).toBeGreaterThan(365);
  });

  it('un vivier trop petit ne plante pas', () => {
    expect(planBackfill({ ...opts, poolSize: 3 })).toEqual([]);
  });
});
