// Côté de jeu déclaré (padel) → place dans l'équipe. Module PUR, aucun I/O, aucun import.
//
// ⚠️ INVARIANT DE LA SPEC 2026-08-15 : ce module ne sert QU'À L'ÉCRITURE — au moment où un
// joueur entre dans une partie. Il ne doit JAMAIS être appelé depuis une dérivation à la
// lecture (`effectiveTeams`, ni son miroir client `frontend/lib/match/matchSlots.ts`) : la préférence
// lue au rendu déplacerait des joueurs dans des parties déjà organisées dès que quelqu'un
// modifie son profil, et les deux implémentations deviendraient des calculs jumeaux divergents.
export type PlayingSideValue = 'LEFT' | 'RIGHT' | 'BOTH';

/** Place souhaitée dans une équipe (0 = G … half-1 = D). `null` = peu importe. */
export function wantedSlot(side: PlayingSideValue | null | undefined, half: number): number | null {
  if (side === 'LEFT') return 0;
  if (side === 'RIGHT') return Math.max(0, half - 1);
  return null;
}

/**
 * Attribue une place à chaque entrant d'UNE équipe, selon son côté déclaré.
 * `taken` = places déjà occupées de cette équipe (jamais réattribuées).
 *
 * Ordre de service : les côtés déclarés d'abord (premier arrivé servi), puis les déclarés dont
 * le côté était déjà pris, puis les « peu importe » — servis EN DERNIER, par remplissage
 * ascendant. Un entrant qui ne trouve plus de place n'apparaît pas dans le résultat :
 * l'appelant laisse alors son `slot` à `null` et la dérivation à la lecture s'en occupe.
 */
export function placeBySide(
  entrants: Array<{ userId: string; side: PlayingSideValue | null | undefined }>,
  half: number,
  taken: number[] = [],
): Record<string, number> {
  const used = new Set(taken.filter((s) => Number.isInteger(s) && s >= 0 && s < half));
  const out: Record<string, number> = {};
  const bumped: string[] = [];   // côté déclaré, mais déjà pris
  const anywhere: string[] = []; // « peu importe » — servis en dernier

  for (const e of entrants) {
    const want = wantedSlot(e.side, half);
    if (want === null) { anywhere.push(e.userId); continue; }
    if (used.has(want)) { bumped.push(e.userId); continue; }
    used.add(want);
    out[e.userId] = want;
  }

  for (const userId of [...bumped, ...anywhere]) {
    let s = 0;
    while (s < half && used.has(s)) s++;
    if (s >= half) continue; // plus de place : on ne force rien
    used.add(s);
    out[userId] = s;
  }

  return out;
}
