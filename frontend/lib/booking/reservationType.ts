import type { ReservationType } from '@/lib/api';
import { activityTint } from '@/lib/theme/activityTheme';
import type { IconName } from '@/components/ui/Icon';
import { nounForms, resourceWord } from '@/lib/booking/resourceNoun';

/**
 * ⚠️ `icon` sert au GLYPHE de la carte hero de la modale de création : le seul endroit où la
 * nature du créneau se lit avant son nom. La couleur reste la source du repérage sur la grille.
 */
export const TYPE_META: Record<ReservationType, { label: string; color: string; icon: IconName }> = {
  COURT:      { label: 'Terrain',   color: '#5e93da',      icon: 'ball' },
  COACHING:   { label: 'Coaching',  color: activityTint('lesson'), icon: 'whistle' },
  TOURNAMENT: { label: 'Tournoi',   color: activityTint('tournament'),      icon: 'trophy' },
  EVENT:      { label: 'Événement', color: activityTint('event'),      icon: 'flag' },
};

export const TYPE_ORDER: ReservationType[] = ['COURT', 'COACHING', 'TOURNAMENT', 'EVENT'];

/**
 * Libellé d'un type de créneau. Le type COURT porte le mot de SA ressource (« Simulateur »),
 * jamais « Terrain » en dur ; plusieurs mots différents (légende d'un club mixte) → « Réservation ».
 */
export function typeLabel(type: ReservationType, nouns?: string | null | Array<string | null | undefined>): string {
  if (type !== 'COURT') return TYPE_META[type].label;
  const list = Array.isArray(nouns) ? nouns : [nouns];
  const distinct = Array.from(new Set(list.map((n) => nounForms(n).one)));
  if (distinct.length > 1) return 'Réservation';
  return resourceWord(distinct[0], { capital: true });
}
