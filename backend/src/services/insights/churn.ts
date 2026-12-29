/**
 * Qui décroche — module PUR (aucun import, aucun I/O, l'horloge toujours en argument).
 *
 * ⚠️ Une « visite » est le `startTime` d'une réservation CONFIRMED, jamais sa date de
 * création : c'est le jour où le joueur est venu JOUER qui compte.
 */

/** Fenêtre d'observation de l'habitude : sept mois, assez pour lisser une saison. */
export const OBSERVED_DAYS = 210;
/** En deçà, il n'est pas silencieux : il vient encore. */
export const SILENT_DAYS = 30;
/** Au-delà, ce n'est plus un décrochage mais un départ. */
export const LOST_DAYS = 120;
/** Nombre de visites au-dessous duquel on ne parle pas d'un habitué. */
export const MIN_VISITS = 6;
/** Plafond d'affichage : une liste d'appels, pas un fichier. */
export const CHURN_LIMIT = 8;

const DAY = 86_400_000;

export interface Visit { userId: string; startMs: number }

export interface Churned {
  userId: string;
  visits: number;
  lastMs: number;
  /** Visites par mois sur la fenêtre observée. */
  ratePerMonth: number;
  /** Ce qu'il rapportait par mois, en centimes. */
  perMonthCents: number;
}

export interface ChurnResult {
  /** Le club n'a pas assez de recul : on ne nomme personne. */
  young: boolean;
  churned: Churned[];
  /** Habitués silencieux au-delà de `LOST_DAYS` — comptés, jamais listés. */
  lostCount: number;
}

export function findChurn(p: {
  visits: readonly Visit[];
  spendCentsByUser: ReadonlyMap<string, number>;
  now: number;
  historyStartMs: number | null;
  limit?: number;
}): ChurnResult {
  // ⚠️ Garde « jeune club » : moins de sept mois d'historique, on ne désigne personne.
  // Nommer des « décrocheurs » sur trois semaines de données, c'est envoyer un gérant
  // appeler des gens qui n'ont rien fait.
  if (p.historyStartMs == null || p.now - p.historyStartMs < OBSERVED_DAYS * DAY) {
    return { young: true, churned: [], lostCount: 0 };
  }

  const debut = p.now - OBSERVED_DAYS * DAY;
  const silence = p.now - SILENT_DAYS * DAY;
  const perdu = p.now - LOST_DAYS * DAY;

  const parJoueur = new Map<string, { count: number; lastMs: number }>();
  for (const v of p.visits) {
    if (v.startMs < debut || v.startMs > p.now) continue;
    const e = parJoueur.get(v.userId);
    if (e) { e.count++; e.lastMs = Math.max(e.lastMs, v.startMs); }
    else parJoueur.set(v.userId, { count: 1, lastMs: v.startMs });
  }

  const mois = OBSERVED_DAYS / 30;
  const churned: Churned[] = [];
  let lostCount = 0;

  for (const [userId, e] of parJoueur) {
    if (e.count < MIN_VISITS) continue;      // pas un habitué
    if (e.lastMs > silence) continue;         // il vient encore
    if (e.lastMs < perdu) { lostCount++; continue; } // parti : compté, pas listé
    churned.push({
      userId,
      visits: e.count,
      lastMs: e.lastMs,
      ratePerMonth: Math.round((e.count / mois) * 10) / 10,
      perMonthCents: Math.round((p.spendCentsByUser.get(userId) ?? 0) / mois),
    });
  }

  // Par ce qu'il rapportait : c'est le chiffre qui fait décrocher le téléphone.
  churned.sort((a, b) => b.perMonthCents - a.perMonthCents || b.visits - a.visits);
  return { young: false, churned: churned.slice(0, p.limit ?? CHURN_LIMIT), lostCount };
}
