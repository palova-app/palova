import { rankGaps, type GridResource, type OccupancyGrid } from '../insights/occupancyGrid';

const TZ = 'Europe/Paris';

/** Un terrain ouvert 8h–22h les jours cités. */
const terrain = (over: Partial<GridResource> = {}): GridResource => ({
  id: 'r1',
  weeklyHours: {
    1: { open: '08:00', close: '22:00' },
    2: { open: '08:00', close: '22:00' },
    6: { open: '08:00', close: '22:00' },
  },
  priceCents: 3000, offPeakCents: null, durationsMin: [90],
  ...over,
});

const grille = (
  cells: Array<[weekday: number, hour: number, openMin: number, soldMin: number]>,
  daysByWeekday: Record<number, number>,
): OccupancyGrid => ({
  fromHour: 8, toHour: 22, daysByWeekday,
  cells: cells.map(([weekday, hour, openMin, soldMin]) => ({ weekday, hour, openMin, soldMin })),
});

describe('rankGaps', () => {
  /**
   * ⚠️ ON CLASSE PAR ARGENT, JAMAIS PAR TAUX.
   *
   * Ici le mardi après-midi est à 10 % sur UN terrain à tarif creux, le samedi soir à 30 %
   * sur QUATRE terrains plein tarif. Trier par taux mettrait le mardi en tête et enverrait le
   * gérant travailler le creux qui rapporte le moins. Ce test rougit si on y revient.
   */
  it('classe par argent invendu, pas par taux', () => {
    const g = grille([
      [1, 10, 480, 480],   // lundi 10h : plein — tire la moyenne du club vers le haut
      [2, 14, 480, 48],    // mardi 14h–16h : 10 %, un terrain, tarif creux
      [2, 15, 480, 48],
      [6, 19, 1920, 576],  // samedi 19h–21h : 30 %, quatre terrains, plein tarif
      [6, 20, 1920, 576],
    ], { 1: 8, 2: 8, 6: 8 });

    const gaps = rankGaps(g, {
      timezone: TZ,
      offPeakHours: { 2: [{ start: 13, end: 17 }] },
      resources: [terrain({ offPeakCents: 1200 })],
    });

    expect(gaps).toHaveLength(2);
    expect(gaps[0]).toMatchObject({ weekday: 6, fromHour: 19, toHour: 21 });
    expect(gaps[1]).toMatchObject({ weekday: 2, fromHour: 14, toHour: 16 });
    // …et le samedi a pourtant le TAUX le plus élevé des deux.
    expect(gaps[0].rate).toBeGreaterThan(gaps[1].rate);
  });

  it('agrege les heures contigues d un meme jour en une plage', () => {
    const g = grille([[2, 14, 60, 0], [2, 15, 60, 0], [2, 16, 60, 60]], { 2: 1 });
    const gaps = rankGaps(g, { timezone: TZ, offPeakHours: null, resources: [terrain()] });
    expect(gaps).toHaveLength(1);
    expect(gaps[0]).toMatchObject({ weekday: 2, fromHour: 14, toHour: 16 });
  });

  it('deux trous separes dans la journee font deux plages', () => {
    const g = grille([
      [2, 9, 60, 0], [2, 10, 60, 60], [2, 11, 60, 60], [2, 12, 60, 60],
      [2, 14, 60, 0], [2, 15, 60, 0],
    ], { 2: 1 });
    const gaps = rankGaps(g, { timezone: TZ, offPeakHours: null, resources: [terrain({ durationsMin: [60] })] });
    expect(gaps.map((x) => [x.fromHour, x.toHour])).toEqual([[14, 16], [9, 10]]);
  });

  // ⚠️ Une case FERMÉE n'est pas un creux : rien n'y était en vente.
  it('ignore les cases sans capacite', () => {
    const g = grille([[2, 14, 0, 0], [2, 15, 0, 0]], { 2: 1 });
    expect(rankGaps(g, { timezone: TZ, offPeakHours: null, resources: [terrain()] })).toEqual([]);
  });

  /**
   * ⚠️ Un pas de grille plus court que la durée fait se CHEVAUCHER les créneaux : un trou de
   * 3 h avec un pas de 30 min offre 8h00, 8h30, 9h00… qui se recouvrent. Compter les cases
   * de `bookableCellsWithin` TRIPLERAIT le manque à gagner. On avance par DURÉE, pas par pas.
   */
  it('un trou de 3 h a 90 min de duree vaut 2 creneaux, pas 5', () => {
    const g = grille([[2, 14, 60, 0], [2, 15, 60, 0], [2, 16, 60, 0]], { 2: 1 });
    const gaps = rankGaps(g, { timezone: TZ, offPeakHours: null, resources: [terrain()] });
    expect(gaps[0].unsoldCentsPerWeek).toBe(2 * 3000);
  });

  // ⚠️ Un trou plus court que la plus courte durée vendue n'est pas vendable : pas un creux.
  it('ecarte un trou plus court que la duree vendue', () => {
    const g = grille([[2, 14, 30, 0]], { 2: 1 });
    expect(rankGaps(g, { timezone: TZ, offPeakHours: null, resources: [terrain()] })).toEqual([]);
  });

  /**
   * ⚠️ Un club ENTIÈREMENT vide a une moyenne nulle : « sous la moyenne » n'y désigne
   * personne, et la carte n'aurait montré aucun creux au moment précis où tout en est un.
   */
  it('un club entierement vide a bien des creux', () => {
    const g = grille([[2, 14, 60, 0], [2, 15, 60, 0]], { 2: 1 });
    const gaps = rankGaps(g, { timezone: TZ, offPeakHours: null, resources: [terrain()] });
    expect(gaps).toHaveLength(1);
    expect(gaps[0].rate).toBe(0);
  });

  // ⚠️ L'argent est ramené à la SEMAINE : la grille observe huit occurrences de ce mardi.
  it('ramene le montant a la semaine depuis le nombre de journees observees', () => {
    const g = grille([[2, 14, 480, 0], [2, 15, 480, 0]], { 2: 8 });
    const gaps = rankGaps(g, { timezone: TZ, offPeakHours: null, resources: [terrain()] });
    // 960 min libres / 90 = 10 créneaux sur huit semaines, à 30 € → 300 € / 8.
    expect(gaps[0].unsoldCentsPerWeek).toBe(Math.round(10 * 3000 / 8));
  });

  /**
   * ⚠️ **Un creux est une plage sur laquelle on peut AGIR**, pas un constat.
   *
   * Sur un club peu rempli — ou neuf —, tout passe sous la moyenne : la fusion contiguë
   * avalait la journée entière et rendait « jeudi 8h–17h · 4 317 €/semaine ». Vrai, inutile,
   * et trois journées à 50 € d'écart ne sont pas un classement. Constaté à l'écran sur le
   * décor de démo (5 % d'occupation) le 2026-09-13.
   *
   * La plage est donc bornée à MAX_GAP_HOURS, et c'est la FENÊTRE LA PIRE qu'on retient.
   */
  it('borne un trou de toute une journee a la pire fenetre de quatre heures', () => {
    const g = grille([
      // Lundi plein toute la journée : la moyenne du club monte à 65 %…
      ...[8, 9, 10, 11, 12, 13, 14, 15, 16].map((h) => [1, h, 60, 60] as [number, number, number, number]),
      // …donc TOUTES les heures du mardi passent dessous, et la plage contiguë fait 9 h.
      [2, 8, 60, 30], [2, 9, 60, 30],
      [2, 10, 60, 6], [2, 11, 60, 0], [2, 12, 60, 0], [2, 13, 60, 6], // le vrai creux : 10h–14h
      [2, 14, 60, 30], [2, 15, 60, 30], [2, 16, 60, 30],
    ], { 1: 1, 2: 1 });
    const gaps = rankGaps(g, { timezone: TZ, offPeakHours: null, resources: [terrain({ durationsMin: [60] })] });
    expect(gaps[0]).toMatchObject({ weekday: 2, fromHour: 10, toHour: 14 });
  });

  it('ne borne pas une plage deja courte', () => {
    const g = grille([[2, 14, 60, 0], [2, 15, 60, 0], [1, 10, 60, 60]], { 1: 1, 2: 1 });
    const gaps = rankGaps(g, { timezone: TZ, offPeakHours: null, resources: [terrain({ durationsMin: [60] })] });
    expect(gaps[0]).toMatchObject({ fromHour: 14, toHour: 16 });
  });

  it('ne rend que les trois pires', () => {
    const g = grille([
      [1, 14, 60, 0], [2, 14, 60, 0], [3, 14, 60, 0], [4, 14, 60, 0], [5, 14, 60, 0],
    ], { 1: 1, 2: 1, 3: 1, 4: 1, 5: 1 });
    const ouvertPartout = terrain({
      weeklyHours: Object.fromEntries([1, 2, 3, 4, 5].map((d) => [d, { open: '08:00', close: '22:00' }])),
      durationsMin: [60],
    });
    expect(rankGaps(g, { timezone: TZ, offPeakHours: null, resources: [ouvertPartout] })).toHaveLength(3);
  });
});
