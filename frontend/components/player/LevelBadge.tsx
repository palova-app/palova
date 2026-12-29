'use client';
import { MyRating } from '@/lib/api';
import { useLevelSystemEnabled } from '@/lib/hooks/useLevelSystem';
import { useTheme } from '@/lib/theme/ThemeProvider';
import { inkOn } from '@/lib/theme/theme';
import { ReliabilityMeter } from './ReliabilityMeter';
import { reliabilityLabel } from '@/lib/level/playerStats';

// Pastille niveau réutilisable (profil v1 ; pastilles joueurs au Lot 3).
// `wordedReliability` : sur la fiche d'un AUTRE joueur, un pourcentage exact n'aide personne à
// décider — dit en mots à la place (spec 2026-08-09 §3.1). Faux par défaut : la vue sur SOI
// (onglet Niveau de /me/profile) garde le pourcentage exact.
export function LevelBadge({ rating, wordedReliability = false }: { rating: MyRating; wordedReliability?: boolean }) {
  const enabled = useLevelSystemEnabled();
  // Hooks toujours appelés avant le return conditionnel (même règle que LevelChip).
  const { th } = useTheme();
  if (!enabled) return null;
  return (
    // flexWrap + maxWidth : sur un mobile 390px, la pastille (niveau + palier + jauge + %)
    // dépassait de sa carte et le pourcentage se faisait couper au bord — la fiche joueur
    // étant désormais LA destination du tap sur un joueur, ça se voyait à chaque visite.
    <span style={{ display: 'inline-flex', flexWrap: 'wrap', maxWidth: '100%', alignItems: 'center', gap: 6, borderRadius: 999, padding: '4px 12px', fontSize: 14, fontWeight: 600, background: th.surface2 }}>
      {rating.level != null ? (
        <>
          <strong>{rating.level.toFixed(1)}</strong>
          <span style={{ opacity: 0.7 }}>{rating.tier}</span>
        </>
      ) : (
        <span style={{ opacity: 0.7 }}>Non calibré</span>
      )}
      {/* ⚠️ En mots, la fiabilité n'est dite QUE si le niveau est établi : sur un niveau
          provisoire, « encore en calibrage » doublonnait mot pour mot la pastille orange
          affichée 4 px plus loin — la même information deux fois dans la même ligne. */}
      {wordedReliability ? (
        !rating.isProvisional && <span style={{ fontSize: 12, opacity: 0.75 }}>{reliabilityLabel(false)}</span>
      ) : (
        <ReliabilityMeter pct={rating.reliability} />
      )}
      {rating.isProvisional && (
        <span style={{ borderRadius: 999, padding: '2px 6px', fontSize: 10, fontWeight: 700, textTransform: 'uppercase', background: th.warning, color: inkOn(th.warning) }}>
          en calibrage
        </span>
      )}
    </span>
  );
}
