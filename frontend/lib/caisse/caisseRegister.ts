import type { ClubReservation, Payment, PaymentMethod, ReservationType } from '@/lib/api';
import { deriveSlots, SlotEntry, toCents, PaymentDotsModel } from '@/lib/caisse/caisse';

// Helpers purs de la page « Caisse express » (/admin/encaissement).
// Miroir extrait de la logique de statut par place de ReservationCollect :
// 1 place = 1 part ÉGALE (dû ÷ capacité) ; une place nommée est « réglée »
// via SES paiements (participantId) ; les places génériques (titulaire/vides)
// sont couvertes de haut en bas par les paiements anonymes.

/** Reste remboursable d'un paiement (centimes). */
const refundable = (p: Payment) => toCents(p.amount) - toCents(p.refundedAmount ?? '0');

export interface SlotStatus {
  slot: SlotEntry;
  index: number;
  /** part à encaisser si on encaisse cette place maintenant (0 si réglée), centimes */
  amountCents: number;
  paid: boolean;
  /** paiements attribués à la place (remboursement ciblé « annuler ») */
  payments: Payment[];
  /** moyen affiché sur une place réglée (dernier paiement) */
  method: PaymentMethod | null;
  /** note du même paiement — porte le NOM d'un moyen nommé par le club (moyen `OTHER`) */
  methodNote: string | null;
  /** joueur identifié (soldes prépayés) — titulaire ou participant */
  userId: string | null;
  /** place nommée → cible de l'encaissement (body.participantId) */
  participantId: string | null;
}

export type RegisterReservation = Pick<ClubReservation, 'id' | 'user' | 'participants' | 'payments' | 'paidAmount'>;

/**
 * Nom posé sur un paiement fait pour une place SANS joueur (`payerName`) : « Joueur 3 » pour une
 * place vide, le nom du titulaire quand il occupe seul la réservation. `null` pour un joueur
 * inscrit — son paiement porte déjà `participantId`.
 *
 * ⚠️ C'est ce qui dit QUI a payé : sans lui, les paiements des places sans nom tombaient dans un
 * pot commun que la caisse répartissait de haut en bas — la liste écrivait « Réservation », et
 * la place « réglée » n'était pas celle qui avait payé.
 */
export function placeTag(slot: SlotEntry, index: number): string | null {
  if (slot.kind === 'participant') return null;
  if (slot.kind === 'holder') return `${slot.firstName} ${slot.lastName}`.trim();
  return `Joueur ${index + 1}`;
}

/**
 * Statut de paiement de chaque place d'une réservation COURT.
 *
 * ⚠️ UNE CASE = UNE PLACE (décision du 2026-09-28) : une case ne demande jamais plus que
 * `due ÷ places`, même quand le serveur fait porter à l'organisateur les places encore vides —
 * ces places-là sont représentées par leurs propres cases. Avant, l'organisateur seul affichait
 * 40 € ET chaque place vide 10 € : « Tout le reste · 70 € » pour un terrain à 40 €.
 *
 * ⚠️ Deux passes : les places NOMMÉES d'abord, puis les places génériques se partagent ce qui
 * reste VRAIMENT dû, de haut en bas. Ainsi la somme des cases ne dépasse jamais le reste dû, même
 * quand un joueur a payé plus que sa place (règlements faits sous l'ancien partage).
 *
 * `players` = nombre de places : 1 pour un sport loué en entier (simulateur de golf).
 */
export function slotStatuses(rv: RegisterReservation, players: number, due: number): SlotStatus[] {
  const paid = toCents(rv.paidAmount);
  const remaining = Math.max(0, due - paid);
  const settled = due > 0 && remaining <= 0;
  const capShare = players > 0 ? Math.round(due / players) : remaining;
  const bills = rv.participants ?? [];
  const slots = deriveSlots(rv, players);
  const anonPays = (rv.payments ?? []).filter((p) => !p.participantId && refundable(p) > 0);
  // Paiements rattachés à LEUR place par `placeTag`, et ceux d'avant (sans nom de place, ou
  // d'une place qui n'existe plus) : ces derniers restent au pot commun, de haut en bas.
  const tags = new Set(slots.map((s, i) => placeTag(s, i)).filter((t): t is string => !!t));
  const loosePays = anonPays.filter((p) => !p.payerName || !tags.has(p.payerName));
  const loosePaidCents = loosePays.reduce((sum, p) => sum + refundable(p), 0);
  const coveredGeneric = capShare > 0 ? Math.floor(loosePaidCents / capShare) : 0;
  // 1ʳᵉ passe : ce que doit encore chaque place NOMMÉE — sa part serveur, bornée à UNE place.
  const namedDue = new Map<string, number>();
  for (const slot of slots) {
    if (slot.kind !== 'participant') continue;
    const ownPaid = toCents(bills.find((b) => b.id === slot.participantId)?.paid ?? '0');
    namedDue.set(slot.participantId, Math.max(0, Math.min(slot.outstandingCents, capShare - ownPaid)));
  }
  // Ce qui reste pour les places génériques, une fois les places nommées servies.
  let genericLeft = Math.max(0, remaining - [...namedDue.values()].reduce((a, b) => a + b, 0));
  let genericSeen = 0;
  const out: SlotStatus[] = slots.map((slot, index) => {
    if (slot.kind === 'participant') {
      // ⚠️ `slot.outstandingCents` (déjà calculé par le serveur — `matchShares.ts`, plafonné au
      // reste dû du terrain) est la SEULE source : `due ÷ capacité` divise par les PLACES du
      // terrain, alors qu'une résa privée partage entre les joueurs RÉELLEMENT inscrits (souvent
      // moins nombreux tant que la partie n'est pas complète). Recalculer localement montrait un
      // joueur seul sur un terrain double comme ne devant que 25 % de sa vraie part — voire déjà
      // « réglé » dès qu'il avait payé plus que ce quart, alors qu'il devait encore les 3/4.
      const playerRemaining = namedDue.get(slot.participantId) ?? 0;
      const isPaid = playerRemaining <= 0 || settled;
      const ownPays = (rv.payments ?? []).filter((p) => p.participantId === slot.participantId);
      const bill = bills.find((b) => b.id === slot.participantId);
      return {
        slot, index,
        amountCents: isPaid ? 0 : Math.min(playerRemaining, remaining),
        paid: isPaid,
        payments: ownPays,
        method: ownPays.length ? ownPays[ownPays.length - 1].method : null,
        methodNote: ownPays.length ? ownPays[ownPays.length - 1].note ?? null : null,
        userId: bill?.userId ?? null,
        participantId: slot.participantId,
      };
    }
    const tag = placeTag(slot, index);
    const own = tag ? anonPays.filter((p) => p.payerName === tag) : [];
    if (own.length > 0) {
      const ownPaid = own.reduce((sum, p) => sum + refundable(p), 0);
      const share = settled ? 0 : Math.min(Math.max(0, capShare - ownPaid), genericLeft);
      genericLeft -= share;
      const last = own[own.length - 1];
      return {
        slot, index,
        amountCents: share,
        paid: settled || share <= 0,
        payments: own,
        method: last.method,
        methodNote: last.note ?? null,
        userId: slot.kind === 'holder' ? (rv.user?.id ?? null) : null,
        participantId: null,
      };
    }
    const g = genericSeen; genericSeen += 1;
    const covered = g < coveredGeneric;
    const anonPay = covered ? loosePays[g] ?? null : null;
    const share = covered || settled ? 0 : Math.min(capShare, genericLeft);
    genericLeft -= share;
    const isPaid = covered || settled || share <= 0;
    return {
      slot, index,
      amountCents: isPaid ? 0 : share,
      paid: isPaid,
      payments: anonPay ? [anonPay] : [],
      method: anonPay?.method ?? null,
      methodNote: anonPay?.note ?? null,
      userId: slot.kind === 'holder' ? (rv.user?.id ?? null) : null,
      participantId: null,
    };
  });
  // ⚠️ Le prix se conserve AU CENTIME : 25,01 € sur quatre places donnait quatre cases à 6,25 €,
  // et « Tout le reste » proposait 25,00 € — un centime que personne ne devait plus. Le reliquat
  // d'arrondi (toujours moins d'un centime par place) revient à la DERNIÈRE case encore due.
  // Un écart plus grand n'est pas un arrondi : on n'y touche pas.
  const owed = out.reduce((sum, s) => sum + s.amountCents, 0);
  const residue = remaining - owed;
  const last = [...out].reverse().find((s) => !s.paid && s.amountCents > 0);
  if (!settled && last && residue > 0 && residue < Math.max(1, players)) last.amountCents += residue;
  return out;
}

export interface PastilleSeat {
  seed: string;
  initials: string;
  name: string;
  paid: boolean;
  paidCents: number;
  outstandingCents: number;
}

export interface PastillesModel {
  /** Une entrée par place (capacité du terrain) ; `null` = place vide (non couverte). */
  seats: (PastilleSeat | null)[];
  settled: boolean;
  totalPaidCents: number;
  totalDueCents: number;
}

/**
 * Modèle des pastilles-initiales de paiement d'un bloc du planning : une
 * pastille par place, dérivée de `slotStatuses` — donc couvre aussi bien les
 * participants nommés que les places génériques (titulaire seul, ou réglées
 * par un paiement anonyme au comptoir), qui sont vertes dès qu'elles sont
 * couvertes même sans identité. Une place reste grise pointillée seulement
 * si elle n'est ni nommée ni couverte par un paiement. `null` si non
 * applicable (pas un créneau COURT payant) — miroir de `paymentDots`.
 */
export function participantPastilles(
  rv: RegisterReservation & { type: ReservationType },
  players: number,
  due: number,
): PastillesModel | null {
  if (rv.type !== 'COURT' || due <= 0) return null;
  const totalPaidCents = toCents(rv.paidAmount);
  const settled = totalPaidCents >= due;
  const capShare = players > 0 ? Math.round(due / players) : due;
  const seats: (PastilleSeat | null)[] = slotStatuses(rv, players, due).map((st) => {
    const s = st.slot;
    if (s.kind === 'empty') {
      if (!st.paid) return null;
      return { seed: `anon:${s.index}`, initials: '', name: `Joueur ${s.index + 1}`, paid: true, paidCents: capShare, outstandingCents: 0 };
    }
    return {
      seed: s.seed,
      initials: `${s.firstName[0] ?? ''}${s.lastName[0] ?? ''}`.toUpperCase(),
      name: `${s.firstName} ${s.lastName}`.trim(),
      paid: st.paid,
      paidCents: s.kind === 'participant' ? s.paidCents : (st.paid ? capShare : 0),
      outstandingCents: st.amountCents,
    };
  });
  return { seats, settled, totalPaidCents, totalDueCents: due };
}

/**
 * Pastilles de paiement de la file « Caisse express » (QueueList) : une pastille
 * par PLACE, pleine dès que la place est réglée — dérivé de `slotStatuses`, comme
 * les tuiles du CashRegister et les pastilles du planning (`participantPastilles`).
 * On compte les PLACES payées, PAS le nombre de transactions : un règlement annulé
 * (remboursé) ou fait en plusieurs fois ne gonfle donc plus le nombre de points
 * pleins — contrairement à `paymentDots` (planning historique) qui comptait
 * `payments.length`. `null` si non applicable (pas un créneau COURT payant).
 */
export function placePaymentDots(
  rv: RegisterReservation & { type: ReservationType },
  players: number,
  due: number,
): PaymentDotsModel | null {
  if (rv.type !== 'COURT' || due <= 0) return null;
  const paidPlaces = slotStatuses(rv, players, due).filter((s) => s.paid).length;
  return {
    filled: Math.min(paidPlaces, players),
    slots: players,
    overflow: 0,
    settled: toCents(rv.paidAmount) >= due,
  };
}

/**
 * Place à (auto-)sélectionner : la première non réglée après la dernière que
 * l'on vient d'encaisser (`justPaid`), sinon on reboucle en tête. null = tout réglé.
 */
export function nextSelectable(statuses: SlotStatus[], justPaid: ReadonlySet<number> = new Set()): number | null {
  const after = justPaid.size ? Math.max(...justPaid) : -1;
  const ok = (i: number) => {
    const s = statuses[i];
    return !!s && !s.paid && s.amountCents > 0 && !justPaid.has(i);
  };
  for (let i = after + 1; i < statuses.length; i++) if (ok(i)) return i;
  for (let i = 0; i < after; i++) if (ok(i)) return i;
  return null;
}

/** Montant cumulé (centimes) des places sélectionnées — le chiffre annoncé au client. */
export function selectionTotal(statuses: SlotStatus[], selected: ReadonlySet<number>): number {
  let total = 0;
  for (const i of selected) total += statuses[i]?.amountCents ?? 0;
  return total;
}

export interface QueueEntry<R extends { paidAmount: string }> { r: R; due: number; remaining: number }

/**
 * Clé de jour LOCAL (fuseau de la machine — même repère que les heures affichées par la
 * file) d'un instant ISO : « YYYY-MM-DD ». Sert au tri et aux séparateurs de date.
 */
export function queueDayKey(iso: string): string {
  const d = new Date(iso);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

/**
 * Groupes de la file : « à encaisser » (reste dû > 0) puis « soldées » (réglées ou dû nul).
 * Les annulées sont exclues. Ordre : par **jour** d'abord (une file multi-jours reste groupée
 * par date), puis par **rang de ressource** (ordre des terrains) si `resourceRank` est fourni,
 * puis par heure de début.
 */
export function queueGroups<R extends { status: string; startTime: string; paidAmount: string; resourceId?: string }>(
  reservations: R[],
  dueOf: (r: R) => number,
  resourceRank?: (resourceId: string) => number,
): { toCollect: QueueEntry<R>[]; settled: QueueEntry<R>[] } {
  const entries = reservations
    .filter((r) => r.status !== 'CANCELLED')
    .map((r) => {
      const due = dueOf(r);
      return { r, due, remaining: Math.max(0, due - toCents(r.paidAmount)) };
    });
  const rankOf = (e: QueueEntry<R>) =>
    resourceRank && e.r.resourceId != null ? resourceRank(e.r.resourceId) : 0;
  const cmp = (a: QueueEntry<R>, b: QueueEntry<R>) =>
    queueDayKey(a.r.startTime).localeCompare(queueDayKey(b.r.startTime)) ||
    (rankOf(a) - rankOf(b)) ||
    a.r.startTime.localeCompare(b.r.startTime);
  return {
    toCollect: entries.filter((e) => e.remaining > 0).sort(cmp),
    settled: entries.filter((e) => e.remaining <= 0).sort(cmp),
  };
}
