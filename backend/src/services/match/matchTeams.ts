import type { Prisma } from '@prisma/client';

// Attribue un côté d'équipe (1 = gauche, 2 = droite) ET une place au sein de l'équipe
// (0 = G, 1 = D…) à CHAQUE participant d'un match padel.
// `team` explicite (1/2) est honoré tant que le côté n'est pas plein (maxPlayers/2) ;
// les `null` (et tout surplus) sont répartis dans l'ordre d'entrée (joinedAt) : côté 1 tant
// qu'il reste de la place, sinon côté 2. Une fois le côté résolu, `slot` explicite
// (0 ≤ slot < half) est honoré s'il est libre dans son équipe (premier arrivé — ordre du
// tableau — gagne en cas de collision) ; les non-assignés/invalides remplissent les places
// libres restantes dans l'ordre croissant, ordre d'entrée. Pur, déterministe, sans effet de bord.
export function effectiveTeams<T extends { team: number | null; slot?: number | null }>(
  participants: T[],
  maxPlayers: number,
): Array<T & { team: 1 | 2; slot: number }> {
  const half = Math.max(1, Math.floor(maxPlayers / 2));
  const count: Record<1 | 2, number> = { 1: 0, 2: 0 };
  const teamOut: Array<1 | 2 | undefined> = new Array(participants.length);

  // Passe 1 : team explicite qui tient dans son côté.
  participants.forEach((p, i) => {
    if ((p.team === 1 || p.team === 2) && count[p.team] < half) {
      count[p.team]++;
      teamOut[i] = p.team;
    }
  });
  // Passe 2 : remplissage des non-assignés, ordre d'entrée.
  participants.forEach((_p, i) => {
    if (teamOut[i]) return;
    const side: 1 | 2 = count[1] < half ? 1 : 2;
    count[side]++;
    teamOut[i] = side;
  });

  // Résolution des slots par équipe.
  const takenSlots: Record<1 | 2, Set<number>> = { 1: new Set(), 2: new Set() };
  const slotOut: Array<number | undefined> = new Array(participants.length);

  // Passe 1 : slot explicite valide et libre (premier arrivé — ordre du tableau — gagne).
  participants.forEach((p, i) => {
    const team = teamOut[i]!;
    const s = p.slot;
    if (typeof s === 'number' && Number.isInteger(s) && s >= 0 && s < half && !takenSlots[team].has(s)) {
      takenSlots[team].add(s);
      slotOut[i] = s;
    }
  });
  // Passe 2 : remplissage ascendant des non-assignés/invalides/en collision.
  participants.forEach((_p, i) => {
    if (slotOut[i] !== undefined) return;
    const team = teamOut[i]!;
    let s = 0;
    while (takenSlots[team].has(s)) s++;
    takenSlots[team].add(s);
    slotOut[i] = s;
  });

  return participants.map((p, i) => ({ ...p, team: teamOut[i]!, slot: slotOut[i]! }));
}

// Valide + persiste l'assignation complète d'équipes (et, optionnellement, de places G/D)
// d'un match. `teamsByUserId` DOIT couvrir tous les participants ; chaque côté ≤ maxPlayers/2 ;
// valeurs ∈ {1,2}. `slotsByUserId`, si fourni, DOIT lui aussi couvrir tous les participants,
// valeurs entières ∈ [0, half[ ; deux joueurs sur la même paire (équipe, slot) → TEAM_SLOT_TAKEN.
// Sans `slotsByUserId`, le slot existant n'est jamais touché (comportement inchangé).
// Transactionnel (tx fourni).
export async function applyTeams(
  tx: Prisma.TransactionClient,
  reservationId: string,
  teamsByUserId: Record<string, number>,
  maxPlayers: number,
  slotsByUserId?: Record<string, number>,
): Promise<void> {
  const parts = await tx.reservationParticipant.findMany({
    where: { reservationId },
    select: { id: true, userId: true },
  });
  const half = Math.max(1, Math.floor(maxPlayers / 2));
  const count: Record<number, number> = { 1: 0, 2: 0 };
  for (const p of parts) {
    const t = teamsByUserId[p.userId];
    if (t !== 1 && t !== 2) throw new Error('TEAM_INVALID');
    count[t]++;
    if (count[t] > half) throw new Error('TEAM_SIDE_FULL');
  }
  if (slotsByUserId) {
    const seenPairs = new Set<string>();
    for (const p of parts) {
      const s = slotsByUserId[p.userId];
      if (!Number.isInteger(s) || s < 0 || s >= half) throw new Error('TEAM_INVALID');
      const key = `${teamsByUserId[p.userId]}:${s}`;
      if (seenPairs.has(key)) throw new Error('TEAM_SLOT_TAKEN');
      seenPairs.add(key);
    }
  }
  for (const p of parts) {
    const data: { team: number; slot?: number } = { team: teamsByUserId[p.userId] };
    if (slotsByUserId) data.slot = slotsByUserId[p.userId];
    await tx.reservationParticipant.update({ where: { id: p.id }, data });
  }
}

export type OpenMatchGenderValue = 'WOMEN' | 'MIXED';
type Sx = 'MALE' | 'FEMALE' | null | undefined;

// Validation d'UN joueur qui rejoint une partie ouverte genrée.
// `sameSexOnTargetTeam` = nb de joueurs déjà présents du MÊME sexe, sur l'équipe visée
// (mixte seulement ; passer 0 pour WOMEN). Pur.
export function assertOpenMatchGender(
  matchGender: OpenMatchGenderValue | null,
  newSex: Sx,
  sameSexOnTargetTeam: number,
): void {
  if (matchGender == null) return;
  if (!newSex) throw new Error('SEX_REQUIRED');
  if (matchGender === 'WOMEN') {
    if (newSex !== 'FEMALE') throw new Error('GENDER_NOT_FEMALE');
    return;
  }
  // MIXED : au plus 1 joueur de chaque sexe par équipe.
  if (sameSexOnTargetTeam >= 1) throw new Error('GENDER_TEAM_FULL');
}

/**
 * Admission d'UN entrant sur une partie GENRÉE — point de passage UNIQUE des quatre chemins
 * qui font entrer quelqu'un sur un terrain déjà genré : rejoindre (`joinOpenMatch`),
 * l'organisateur qui ajoute depuis /parties (`addOpenMatchPlayer`), l'organisateur qui compose
 * depuis Mon agenda et le comptoir (`applyAddParticipant`, `changeReservationParticipant`).
 *
 * Rend l'ÉQUIPE que le genre impose (mixte, aucune place visée), ou `null` quand il n'en impose
 * aucune (partie non genrée, Féminine, ou place déjà visée par un tap). Lève sinon.
 *
 * ⚠️ `layout` doit être le layout EFFECTIF (`effectiveTeams`), jamais la colonne `team` brute :
 * un participant que personne n'a placé occupe quand même une place à l'écran.
 * ⚠️ Les deux chemins côté RÉSERVATION ne validaient rien du tout jusqu'au 2026-08-18 — un
 * organisateur pouvait donc réunir deux hommes dans l'équipe d'une partie mixte depuis Mon
 * agenda, pendant que les mêmes gestes étaient refusés depuis /parties. Même famille de piège
 * que les « DEUX grilles jumelles » des horaires : deux surfaces, un seul geste, une seule règle.
 */
export function admitToGenderedMatch(
  matchGender: OpenMatchGenderValue | null,
  newSex: Sx,
  layout: Array<{ team: 1 | 2; sex: Sx }>,
  half: number,
  targetTeam?: 1 | 2 | null,
): 1 | 2 | null {
  if (matchGender == null) return null;
  if (!newSex) throw new Error('SEX_REQUIRED');
  if (matchGender === 'WOMEN') { assertOpenMatchGender('WOMEN', newSex, 0); return null; }
  // Place visée par un tap : l'équipe est déjà décidée, on ne fait que la valider.
  if (targetTeam === 1 || targetTeam === 2) {
    assertOpenMatchGender('MIXED', newSex, layout.filter((p) => p.team === targetTeam && p.sex === newSex).length);
    return null;
  }
  for (const t of [1, 2] as const) {
    const side = layout.filter((p) => p.team === t);
    if (side.length < half && !side.some((p) => p.sex === newSex)) return t;
  }
  throw new Error('GENDER_TEAM_FULL');
}

/**
 * Un découpage d'équipes PROPOSÉ tient-il la règle du mixte (au plus un joueur de chaque sexe
 * par équipe) ? Point de passage unique des deux surfaces qui recomposent les paires :
 * `OpenMatchService.setTeams` (/parties) et `ReservationService.setReservationTeams` (le
 * mini-terrain de Mon agenda et de l'écran de succès).
 * ⚠️ Seule la première contrôlait quoi que ce soit avant le 2026-08-18.
 * `WOMEN` n'a pas de contrainte d'équipe : tout le monde y est déjà du même sexe.
 */
export function assertMixedTeams(
  matchGender: OpenMatchGenderValue | null,
  roster: Array<{ userId: string; sex: Sx }>,
  teamsByUserId: Record<string, number>,
): void {
  if (matchGender !== 'MIXED') return;
  for (const t of [1, 2] as const) {
    const side = roster.filter((p) => teamsByUserId[p.userId] === t);
    if (side.filter((p) => p.sex === 'MALE').length > 1)   throw new Error('GENDER_TEAM_FULL');
    if (side.filter((p) => p.sex === 'FEMALE').length > 1) throw new Error('GENDER_TEAM_FULL');
  }
}

// Validation d'un ENSEMBLE de participants (avec leur équipe effective) contre un genre —
// à la création (applyHoldSetup) et à l'ouverture (setReservationVisibility). Toute
// violation (sexe manquant, sexe interdit, 2 mêmes sexes sur une équipe mixte) →
// GENDER_PARTICIPANTS_CONFLICT. Pur.
export function assertRosterGender(
  matchGender: OpenMatchGenderValue | null,
  roster: Array<{ sex: Sx; team: 1 | 2; isOrganizer?: boolean }>,
): void {
  if (matchGender == null) return;

  // L'organisateur d'abord, et avec un code qui le VISE : « les joueurs déjà présents ne
  // correspondent pas » est incompréhensible quand le joueur en cause est lui-même — le cas
  // le plus fréquent (un homme qui ouvre une partie Féminine, seul sur sa réservation).
  // Le mixte, lui, ne dépend pas du sexe de l'organisateur : rien de spécifique à dire.
  if (matchGender === 'WOMEN') {
    const organizer = roster.find((p) => p.isOrganizer);
    if (organizer) {
      if (!organizer.sex) throw new Error('SEX_REQUIRED');
      if (organizer.sex !== 'FEMALE') throw new Error('GENDER_ORGANIZER_NOT_FEMALE');
    }
  }

  for (const p of roster) {
    if (!p.sex) throw new Error('GENDER_PARTICIPANTS_CONFLICT');
    if (matchGender === 'WOMEN' && p.sex !== 'FEMALE') throw new Error('GENDER_PARTICIPANTS_CONFLICT');
  }
  if (matchGender === 'MIXED') {
    for (const team of [1, 2] as const) {
      const side = roster.filter((p) => p.team === team);
      const males = side.filter((p) => p.sex === 'MALE').length;
      const females = side.filter((p) => p.sex === 'FEMALE').length;
      if (males > 1 || females > 1) throw new Error('GENDER_PARTICIPANTS_CONFLICT');
    }
  }
}
