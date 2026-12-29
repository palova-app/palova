import type { AnnouncementKind } from '@/lib/api';

// Décide seul de l'apparence d'une annonce : quel traitement (couverture générée / affiche en
// héros / billet), quel motif, quelle teinte, et quelle date poser sur un talon.
//
// Module PUR : le seul import est un `import type`, effacé à la compilation — donc aucune
// dépendance à l'exécution, testable seul, et une seule source de vérité pour l'enum des natures.
// Les composants du kiosque appliquent ces décisions, ils n'en reprennent aucune.

export type CoverMotif = 'bracket' | 'arcs' | 'stripes' | 'grid';
export type CoverTint = 'accent' | 'apricot' | 'coral';
export type Treatment = 'cover' | 'poster' | 'ticket';

/** Le strict nécessaire pour décider — pas le DTO complet. */
export interface CoverInput {
  id: string;
  kind: AnnouncementKind;
  imageUrl?: string | null;
  eventAt?: string | null;
  validUntil?: string | null;
}

export interface Cover {
  motif: CoverMotif;
  tint: CoverTint;
  seed: number;
  /** Inclinaison du motif, -6..+6 degrés. */
  rotate: number;
  /** Densité du motif, 0..2. */
  density: 0 | 1 | 2;
}

/** FNV-1a 32 bits : quelques lignes, aucune dépendance, même résultat serveur et client. */
export function hashId(id: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < id.length; i++) {
    h ^= id.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h >>> 0;
}

const MOTIF_BY_KIND: Record<AnnouncementKind, CoverMotif> = {
  TOURNAMENT: 'bracket',  // l'arbre du tableau, mêmes coudes que DrawConnectors
  INFO: 'arcs',           // trajectoires de balle
  OFFER: 'stripes',       // obliques
  EVENT: 'grid',          // trame de points
};

const TINT_BY_KIND: Record<AnnouncementKind, CoverTint> = {
  TOURNAMENT: 'accent', INFO: 'accent', OFFER: 'coral', EVENT: 'apricot',
};

/**
 * La couverture d'une annonce : motif et teinte viennent de sa NATURE (lisible d'un coup d'œil),
 * inclinaison et densité viennent de son ID (deux tournois du même club ne se ressemblent pas).
 * Déterministe : pas de scintillement au re-rendu, et une couverture reconnaissable d'une visite
 * à l'autre.
 */
export function coverFor(a: Pick<CoverInput, 'id' | 'kind'>): Cover {
  const seed = hashId(a.id);
  return {
    motif: MOTIF_BY_KIND[a.kind] ?? 'arcs',
    tint: TINT_BY_KIND[a.kind] ?? 'accent',
    seed,
    rotate: ((seed >>> 3) % 13) - 6,
    density: ((seed >>> 7) % 3) as 0 | 1 | 2,
  };
}

/**
 * La date à poser sur le talon d'un billet, et son SENS — un talon ne doit pas faire passer une
 * échéance pour un rendez-vous. `validUntil` n'est accepté que pour une OFFRE (« −20 % jusqu'au
 * 12 juil. » informe ; pour un event, la fin d'affichage ne dit rien de la soirée).
 */
export function stub(a: CoverInput): { iso: string; sense: 'on' | 'until' } | null {
  if (a.eventAt) return { iso: a.eventAt, sense: 'on' };
  if (a.kind === 'OFFER' && a.validUntil) return { iso: a.validUntil, sense: 'until' };
  return null;
}

/**
 * Le traitement d'une diapo. Automatique et sans réglage club : un club ne peut pas se tromper.
 * Un billet se définit par son talon — sans date à y mettre, ce n'est pas un billet, et l'annonce
 * retombe sur la couverture générée (c'est ce qui garde les motifs « obliques » et « trame »
 * atteignables). Un tournoi daté reste en couverture : son sujet est le tableau, pas un talon.
 */
export function treatmentFor(a: CoverInput): Treatment {
  if (a.imageUrl) return 'poster';
  if ((a.kind === 'OFFER' || a.kind === 'EVENT') && stub(a)) return 'ticket';
  return 'cover';
}

/** Libellé de la pilule d'action, selon ce que l'annonce demande au joueur. */
export function actionLabel(kind: AnnouncementKind): string {
  if (kind === 'TOURNAMENT') return "Je m'inscris";
  if (kind === 'OFFER') return "J'en profite";
  return 'En savoir plus';
}
