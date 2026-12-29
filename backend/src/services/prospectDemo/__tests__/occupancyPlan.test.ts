import { planOccupancy, slotsOfDay, type OccupancyOptions } from '../occupancyPlan';

/** Club vitrine : 4 terrains de double, ouverture 8h–22h, créneaux de 1 h 30, semaine du lundi. */
const OPTS: OccupancyOptions = { courts: 4, days: 7, openHour: 8, closeHour: 22, durationMin: 90, startWeekday: 1 };

const PLAN = planOccupancy(OPTS);
const parDay = (d: number) => PLAN.filter((s) => s.day === d);
const total = slotsOfDay(OPTS).length * OPTS.courts;

describe('slotsOfDay', () => {
  it('enchaîne les créneaux depuis l’ouverture, sans déborder la fermeture', () => {
    // 8h → 22h par pas de 1 h 30 : 8h00, 9h30, … 20h00 (le dernier finit pile à 21h30).
    const s = slotsOfDay(OPTS);
    expect(s[0]).toBe(8 * 60);
    expect(s[s.length - 1] + OPTS.durationMin).toBeLessThanOrEqual(22 * 60);
    expect(s).toHaveLength(9);
  });
});

describe('planOccupancy', () => {
  it('est déterministe — le décor se rejoue à l’identique', () => {
    expect(planOccupancy(OPTS)).toEqual(PLAN);
  });

  it('couvre tous les jours demandés', () => {
    for (let d = 0; d < OPTS.days; d++) expect(parDay(d).length).toBeGreaterThan(0);
  });

  it('LAISSE de quoi réserver, chaque jour', () => {
    // ⚠️ L'invariant qui compte : un prospect doit pouvoir cliquer un créneau libre le jour où
    // il ouvre le lien. Une grille pleine est aussi inutilisable qu'une grille vide — et c'est
    // ce qu'on veut lui faire essayer.
    for (let d = 0; d < OPTS.days; d++) {
      expect(parDay(d).length).toBeLessThanOrEqual(Math.floor(total * 0.85));
    }
  });

  it('remplit la SOIRÉE plus que la matinée en semaine', () => {
    // Un club de padel se remplit après le travail : une occupation plate se voit tout de suite.
    const semaine = PLAN.filter((s) => s.day < 5);
    const matin = semaine.filter((s) => s.minutes < 12 * 60).length;
    const soir = semaine.filter((s) => s.minutes >= 17 * 60).length;
    expect(soir).toBeGreaterThan(matin);
  });

  it('ne pose que des créneaux de la grille, sur des terrains existants', () => {
    const grille = new Set(slotsOfDay(OPTS));
    for (const s of PLAN) {
      expect(grille.has(s.minutes)).toBe(true);
      expect(s.courtIndex).toBeGreaterThanOrEqual(0);
      expect(s.courtIndex).toBeLessThan(OPTS.courts);
    }
  });

  it('ne pose jamais deux fois le même créneau sur le même terrain', () => {
    // Deux réservations superposées seraient un double booking visible à l'écran.
    const vus = new Set(PLAN.map((s) => `${s.day}:${s.minutes}:${s.courtIndex}`));
    expect(vus.size).toBe(PLAN.length);
  });

  it('remplit sérieusement — un club vivant, pas trois cases', () => {
    // Le décor d'avant posait SIX réservations sur toute la semaine, toutes sur un seul terrain :
    // le prospect ouvrait un planning désert et un tableau de bord à 2 % d'occupation.
    expect(PLAN.length).toBeGreaterThan(total * 0.35);
  });

  it('utilise TOUS les terrains', () => {
    const courts = new Set(PLAN.map((s) => s.courtIndex));
    expect(courts.size).toBe(OPTS.courts);
  });

  it('tient sur un club minuscule sans boucler', () => {
    const petit = planOccupancy({ ...OPTS, courts: 1, days: 1, openHour: 20, closeHour: 22 });
    expect(petit.length).toBeLessThanOrEqual(1);
  });
});
