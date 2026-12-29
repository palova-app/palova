// `import type` uniquement : le module reste pur (rien n'en subsiste à l'exécution).
import type { StatsClosedReason, StatsVisibility, PlayPattern } from '../api';

// Statistiques joueur dérivées de l'historique de matchs, côté client.
// Helpers PURS : aucune horloge (les fenêtres temporelles s'ancrent sur les dates des données),
// aucun appel réseau — testables en isolation.
//
// ⚠️ **Il n'y a plus d'agrégat calculé côté client.** `computePlayerStats` a été supprimé le
// 2026-08-11 : il servait « Mon profil › Niveau » pendant que la fiche d'un joueur lisait
// l'agrégat du SERVEUR (`PlayerAggregate`). Deux calculs jumeaux pour la même chose, deux
// graphismes différents — un joueur ne lisait pas le même bilan sur sa page que celui que son
// partenaire lisait sur sa fiche. Les deux écrans lisent désormais le même agrégat serveur.

export interface LevelPoint { playedAt: string; level: number; }

/**
 * Tendance de niveau : delta entre le dernier point et le niveau ~`days` jours avant CE point
 * (ancré sur les dates des données — pas d'horloge). Baseline = dernier point antérieur ou égal
 * à la fenêtre, sinon le tout premier point. null si < 2 points.
 */
export function levelTrend(history: LevelPoint[], days = 30): number | null {
  if (history.length < 2) return null;
  const sorted = history.slice().sort((a, b) => Date.parse(a.playedAt) - Date.parse(b.playedAt));
  const last = sorted[sorted.length - 1];
  const cutoff = Date.parse(last.playedAt) - days * 86400e3;
  let baseline = sorted[0];
  for (const p of sorted) {
    if (Date.parse(p.playedAt) <= cutoff) baseline = p;
    else break;
  }
  return Math.round((last.level - baseline.level) * 10) / 10;
}

/**
 * Fiabilité dite en mots, jamais en pourcentage brut (spec 2026-08-09 §3.1 : un % n'aide
 * personne à décider, savoir que le chiffre est encore flou, si). Réutilise directement
 * `isProvisional`, déjà calculé côté serveur — aucun nouveau seuil à inventer côté client.
 */
export function reliabilityLabel(isProvisional: boolean): string {
  return isProvisional ? 'encore en calibrage' : 'niveau bien établi';
}

/** ⚠️ Convention Luxon, 1 = lundi — la même que `offPeakHours` et les horaires d'ouverture,
 *  et NON celle de `Date.getDay()` (0 = dimanche). L'index 0 reste vide pour que `WEEKDAYS[1]`
 *  soit lundi sans arithmétique. */
const WEEKDAYS = ['', 'lundi', 'mardi', 'mercredi', 'jeudi', 'vendredi', 'samedi', 'dimanche'];

const SLOT_LABEL: Record<string, string> = {
  MORNING: 'en matinée',
  NOON: 'sur la pause déjeuner',
  AFTERNOON: 'l’après-midi',
  EVENING: 'en soirée',
};

/**
 * « Joue surtout le jeudi, en soirée. » — les habitudes de jeu en une phrase.
 *
 * ⚠️ Rend `null` plutôt qu'une phrase prudente quand rien ne se dégage : le serveur ne renvoie
 * un `playPattern` que si une habitude ressort vraiment, et « joue un peu à toute heure »
 * n'aide personne à décider s'il peut proposer un match (même règle que le silence de la
 * phrase d'équilibre, spec 2026-08-09 §4.3).
 *
 * `self` : le même bilan est affiché sur la fiche d'un autre joueur ET sur mon propre onglet
 * Niveau. Sans ce basculement, je lisais « Joue surtout le jeudi » sur MA page — une phrase
 * qui parle de moi à la troisième personne.
 */
export function playPatternSentence(pattern: PlayPattern | null, self = false): string | null {
  if (!pattern) return null;
  const day = pattern.weekday != null ? `le ${WEEKDAYS[pattern.weekday]}` : null;
  const slot = pattern.slot ? SLOT_LABEL[pattern.slot] : null;
  const verb = self ? 'Vous jouez surtout' : 'Joue surtout';
  if (day && slot) return `${verb} ${day}, ${slot}.`;
  if (day) return `${verb} ${day}.`;
  if (slot) return `${verb} ${slot}.`;
  return null;
}

/**
 * Qui voit MES statistiques, dit à la première personne — affiché sous mes propres chiffres.
 * ⚠️ Ce n'est pas de la décoration : depuis que le défaut est « tout joueur Palova », c'est la
 * possibilité de s'y opposer facilement qui rend ce défaut tenable (RGPD art. 25.2 et 21 — le
 * texte parle de données rendues accessibles « sans l'intervention de la personne »). Un
 * réglage qui n'existe que dans un onglet qu'on ne visite jamais n'est pas une intervention
 * possible : il faut le dire là où l'on regarde ses stats.
 */
export function statsAudienceSentence(visibility: StatsVisibility): string {
  switch (visibility) {
    case 'NOBODY': return 'Vos statistiques ne sont visibles par personne.';
    case 'FRIENDS': return 'Vos statistiques sont visibles par vos amis confirmés.';
    case 'CLUB_MEMBERS': return 'Vos statistiques sont visibles par les membres de vos clubs.';
    case 'PALOVA': return 'Vos statistiques sont visibles par tout joueur Palova connecté.';
  }
}

/**
 * Phrase à afficher quand les stats sont fermées. ⚠️ Elle dit le RÉGLAGE de la cible, jamais
 * « vous n'êtes pas dans son cercle » : le lecteur n'a pas à savoir ce qu'il n'est pas, et
 * seule la première formulation reste vraie si la cible change d'avis. Le cas historique
 * (« X n'a pas ouvert ses statistiques » quel que soit le motif) accusait la cible d'un refus
 * qui venait souvent du lecteur — un gérant non adhérent le lisait sur TOUS ses membres.
 * `BLOCKED` ne révèle rien du réglage : on ne renseigne pas quelqu'un qu'on a bloqué.
 */
export function statsClosedSentence(reason: StatsClosedReason | null, name: string): string {
  switch (reason) {
    case 'FRIENDS_ONLY': return `${name} réserve ses statistiques à ses amis.`;
    case 'CLUB_MEMBERS_ONLY': return `${name} réserve ses statistiques aux membres de ses clubs.`;
    case 'NOBODY': return `${name} n’a pas ouvert ses statistiques.`;
    default: return 'Ces statistiques ne sont pas visibles.';
  }
}
