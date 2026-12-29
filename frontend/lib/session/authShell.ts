import type { IconName } from '@/components/ui/Icon';

export type AuthAudience = 'player' | 'club';

export interface AuthPanelCopy {
  headline: string;
  line: string;
  chips: { icon: IconName; label: string }[];
}

/** Copy du panneau de marque des pages d'auth, par audience (hôte plateforme). */
export const PANEL_COPY: Record<AuthAudience, AuthPanelCopy> = {
  player: {
    headline: 'Le sport en club, simplifié.',
    line: 'Réservation en direct, tournois, parties ouvertes — dans tous les clubs Palova.',
    chips: [
      { icon: 'bolt', label: 'Dispos en direct' },
      { icon: 'trophy', label: 'Tournois & events' },
      { icon: 'users', label: 'Parties ouvertes' },
    ],
  },
  club: {
    headline: 'Votre club en ligne, simplement.',
    line: 'Planning, encaissement, tournois : le quotidien du club géré depuis un seul endroit.',
    // Registre de la RÉVERSIBILITÉ, pas de la fonctionnalité : ce qui arrête un gérant devant
    // ce formulaire, c'est la peur de l'enfermement, pas le doute sur les fonctions (la ligne
    // au-dessus les énumère déjà). Les trois affirmations sont vérifiables — direct charges
    // sans application_fee, GET /api/me/export.
    // ⚠️ Pas de prix ici : en mobile ce panneau se réduit à `auth-banner`. Le prix vit dans la
    // colonne du formulaire (`PlanProof`), qui survit au téléphone.
    chips: [
      { icon: 'card', label: 'Vous encaissez sur VOTRE compte Stripe' },
      { icon: 'chart', label: 'Vos données sont exportables' },
      { icon: 'bolt', label: 'En ligne en 5 minutes' },
    ],
  },
};

/** Ligne du panneau quand l'identité d'un club habille la page (hôte club). */
export const CLUB_PANEL_LINE =
  'Réservez vos terrains, rejoignez les tournois et les parties ouvertes du club.';

/**
 * Lavis clair dérivé de la couleur d'accent d'un club : dégradé de deux mixes
 * très clairs de l'accent vers un blanc cassé. L'encre fixe HERO_INK reste
 * lisible quelle que soit la couleur du club (jamais de panneau saturé/sombre).
 */
export function clubPanelWash(accent: string): string {
  return `linear-gradient(115deg, color-mix(in srgb, ${accent} 12%, #fdfdfc), color-mix(in srgb, ${accent} 30%, #fdfdfc))`;
}

/**
 * Voile posé SUR la photo de couverture du club, dans le panneau desktop :
 * transparent en haut (on voit la photo), plein avant le premier texte.
 *
 * ⚠️ L'encre du panneau reste HERO_INK, sombre et fixe : le voile DOIT être plein
 * là où commencent le nom et l'accroche (43 %), sinon la lisibilité dépendrait de
 * la photo téléversée par le club. Jamais de bascule en encre claire ici — un
 * panneau sombre n'est pas le registre de Palova.
 * ⚠️ Le fondu part de `rgba(255,255,255,0)`, PAS du mot-clé `transparent`
 * (= `rgba(0,0,0,0)`) : en sRGB, le second fait passer le dégradé par un gris sale
 * avant d'atteindre un lavis quasi blanc.
 */
export function clubPanelCoverScrim(accent: string): string {
  const haut = `color-mix(in srgb, ${accent} 12%, #fdfdfc)`;
  const bas = `color-mix(in srgb, ${accent} 30%, #fdfdfc)`;
  return `linear-gradient(to bottom, rgba(255,255,255,0) 0%, rgba(255,255,255,0) 15%, `
    + `color-mix(in srgb, ${haut} 60%, rgba(255,255,255,0)) 29%, ${haut} 43%, ${bas} 100%)`;
}
