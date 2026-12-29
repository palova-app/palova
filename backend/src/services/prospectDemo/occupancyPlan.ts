/**
 * CE QU'IL FAUT OCCUPER dans la grille du club de démonstration — pur, sans I/O.
 *
 * Séparé de `populate.ts` pour la même raison que `historyPlan` : la règle qui rend une grille
 * CRÉDIBLE est une règle produit (un club de padel se remplit le soir et le week-end, pas à
 * 10 h un mardi), et elle se teste sans base.
 *
 * ⚠️ Le décor d'avant posait SIX réservations sur toute la semaine, toutes sur le même terrain.
 * Le prospect ouvrait donc un planning désert — et son tableau de bord annonçait 2 %
 * d'occupation. C'est exactement l'inverse de ce qu'une démonstration doit prouver.
 *
 * ⚠️ Mais une grille PLEINE est aussi inutilisable qu'une grille vide : le prospect doit pouvoir
 * cliquer un créneau libre le jour où il ouvre le lien. D'où le plafond de `fillRate`, jamais
 * 1, et le test de garde qui l'exige jour par jour.
 */

export interface OccupancyOptions {
  /** Nombre de terrains éligibles (index 0..courts-1). */
  courts: number;
  /** Combien de jours à partir d'aujourd'hui (0 = aujourd'hui). */
  days: number;
  openHour: number;
  closeHour: number;
  durationMin: number;
  /** Jour de semaine du jour 0, convention Luxon (1 = lundi … 7 = dimanche). */
  startWeekday: number;
  /**
   * À partir de ce jour (index du plan), le remplissage décroît : un club réel est plein cette
   * semaine, à moitié la suivante, plus clairsemé ensuite — mais JAMAIS vide (cf. `fadeFactor`).
   * Absent = aucune décroissance.
   */
  fadeFromDay?: number;
}

/**
 * ⚠️ Plancher à 0,4 : le planning était VIDE au-delà de J+7 (constat du 2026-12-04 sur la prod),
 * alors que le joueur de démonstration, abonné, ouvre deux semaines. Un prospect qui cliquait
 * « › » voyait un club mort la semaine d'après.
 */
export function fadeFactor(day: number, fadeFromDay?: number): number {
  if (fadeFromDay === undefined || day < fadeFromDay) return 1;
  return Math.max(0.4, 1 - (day - fadeFromDay + 1) * 0.05);
}

/** Un créneau à occuper : `minutes` = minutes depuis minuit, dans le fuseau du club. */
export interface OccupiedSlot {
  day: number;
  minutes: number;
  courtIndex: number;
}

/**
 * Les départs possibles d'une journée : de l'ouverture à la fermeture, par pas d'une durée —
 * le dernier créneau doit FINIR avant la fermeture, pas commencer avant.
 */
export function slotsOfDay(o: Pick<OccupancyOptions, 'openHour' | 'closeHour' | 'durationMin'>): number[] {
  const out: number[] = [];
  for (let m = o.openHour * 60; m + o.durationMin <= o.closeHour * 60; m += o.durationMin) out.push(m);
  return out;
}

/**
 * Le taux de remplissage visé pour une tranche.
 *
 * ⚠️ Jamais 1 : au plus fort du rush il reste de quoi réserver. Et jamais 0 : un club désert à
 * 10 h du matin est aussi faux qu'un club plein — il y a toujours deux retraités sur le court.
 */
function fillRate(weekday: number, minutes: number): number {
  const h = minutes / 60;
  if (weekday >= 6) {                       // samedi et dimanche : la journée, pas la soirée
    if (h < 10) return 0.35;
    if (h < 19) return 0.75;
    return 0.45;
  }
  if (h < 12) return 0.25;                  // le creux du matin, celui qu'un club cherche à vendre
  if (h < 14) return 0.55;                  // pause déjeuner
  if (h < 17) return 0.30;
  if (h < 22) return 0.85;                  // le rush d'après-travail
  return 0.40;
}

/**
 * Décision déterministe et bien répartie pour une case donnée.
 *
 * ⚠️ Pas de `Math.random` : le décor doit se rejouer à l'identique, sinon deux exécutions du
 * seed donnent deux clubs différents et plus rien n'est reproductible. Le mélange entier
 * ci-dessous suffit à casser les alignements visibles (des colonnes entières occupées, ou un
 * terrain systématiquement libre).
 */
function bucket(day: number, slotIndex: number, courtIndex: number): number {
  let x = (day + 1) * 73856093 ^ (slotIndex + 1) * 19349663 ^ (courtIndex + 1) * 83492791;
  x = Math.imul(x ^ (x >>> 15), 2246822519);
  x = Math.imul(x ^ (x >>> 13), 3266489917);
  return ((x ^ (x >>> 16)) >>> 0) % 100;
}

/** La liste des créneaux à occuper, jour par jour. Déterministe. */
export function planOccupancy(o: OccupancyOptions): OccupiedSlot[] {
  const grille = slotsOfDay(o);
  const out: OccupiedSlot[] = [];
  for (let day = 0; day < o.days; day++) {
    // 1 = lundi … 7 = dimanche, en tournant sur la semaine.
    const weekday = ((o.startWeekday - 1 + day) % 7) + 1;
    for (let s = 0; s < grille.length; s++) {
      const seuil = fillRate(weekday, grille[s]) * fadeFactor(day, o.fadeFromDay) * 100;
      for (let c = 0; c < o.courts; c++) {
        if (bucket(day, s, c) < seuil) out.push({ day, minutes: grille[s], courtIndex: c });
      }
    }
  }
  return out;
}
