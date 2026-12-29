'use client';
import { useTheme } from '@/lib/theme/ThemeProvider';
import { ACCENTS } from '@/lib/theme/theme';
import { Icon } from '@/components/ui/Icon';

/**
 * Bande de preuves tarifaires de l'écran de création de club.
 *
 * ⚠️ Vit dans la COLONNE DU FORMULAIRE, jamais dans le panneau de marque : en mobile,
 * `AuthShell` réduit le panneau au bandeau `auth-banner` (une ligne + trois pastilles), et une
 * preuve posée là disparaîtrait sur l'appareil où le parcours est le plus souvent essayé.
 *
 * ⚠️ Texte provisoire (2026-11-29) : Palova gratuit pour les clubs, plus de paliers. Même
 * message que /tarifs. Jamais « aucune commission » : un frais de réservation en ligne payé par
 * le joueur peut s'appliquer aux paiements en ligne. Texte définitif au chantier 3.
 */
export function PlanProof() {
  const { th } = useTheme();
  const claims = [
    'Gratuit pour les clubs',
    'Sans engagement',
    'Aucune carte bancaire',
  ];
  return (
    <ul style={{
      listStyle: 'none', margin: 0, padding: 0,
      display: 'flex', flexWrap: 'wrap', gap: '6px 14px',
    }}>
      {claims.map((c) => (
        <li key={c} style={{
          display: 'inline-flex', alignItems: 'center', gap: 6,
          fontFamily: th.fontUI, fontSize: 12.5, fontWeight: 600, color: th.textMute,
        }}>
          <Icon name="check" size={12} color={ACCENTS.emerald} />
          {c}
        </li>
      ))}
    </ul>
  );
}
