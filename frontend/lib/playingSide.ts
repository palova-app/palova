// Libellés côté de jeu / main déclarés (padel) — module PUR. Jamais de déduction : une valeur
// absente ne fabrique jamais de texte (spec 2026-08-09 §5).
import type { Handedness, PlayingSide } from '@/lib/api';

const SIDE_LABEL: Record<PlayingSide, string> = { LEFT: 'à gauche', RIGHT: 'à droite', BOTH: 'aux deux côtés' };
const HAND_LABEL: Record<Handedness, string> = { RIGHT: 'droitier', LEFT: 'gaucher' };

/** Libellés COURTS du choix (sélecteur), distincts des libellés de phrase ci-dessus.
 *  ⚠️ `BOTH` est « Peu importe », pas « les deux » : c'est une VRAIE réponse — le joueur qui la
 *  donne est servi en dernier au placement (`sidePlacement` côté serveur). C'est elle qui permet
 *  de rendre le champ obligatoire sans coincer qui n'a pas de côté de prédilection. */
export const SIDE_CHOICES: Array<{ value: PlayingSide; label: string }> = [
  { value: 'LEFT', label: 'Gauche' },
  { value: 'RIGHT', label: 'Droite' },
  { value: 'BOTH', label: 'Peu importe' },
];

/** `null` si rien n'est renseigné — l'appelant n'affiche alors rien. */
export function playingSideAndHandLabel(side: PlayingSide | null, hand: Handedness | null): string | null {
  const parts: string[] = [];
  if (side) parts.push(`joue ${SIDE_LABEL[side]}`);
  if (hand) parts.push(HAND_LABEL[hand]);
  return parts.length > 0 ? parts.join(' · ') : null;
}
