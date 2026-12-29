'use client';
import { useTheme } from '@/lib/theme/ThemeProvider';
import type { FftBadge } from '@/lib/api';
import { fftFreshnessLabel, fftEvolutionLabel, fftRankSentence } from '@/lib/tournament/fftRanking';

/**
 * Le SEUL rendu d'un rang FFT (profil, fiche membre, fiche publique).
 * ⚠️ Aucun point affiché : la colonne du fichier ne suit pas le rang (mesuré sur août 2026).
 */
export function FftRankingBadge({ badge, now = new Date() }: { badge: FftBadge; now?: Date }) {
  const { th } = useTheme();
  const facts = [badge.league, `${badge.tournaments} tournoi${badge.tournaments > 1 ? 's' : ''}`, fftEvolutionLabel(badge.evolution)]
    .filter(Boolean).join(' · ');
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
      <span style={{ fontFamily: th.fontUI, fontSize: 17, fontWeight: 700, color: th.text, fontVariantNumeric: 'tabular-nums' }}>
        {fftRankSentence(badge.rank)}
      </span>
      <span style={{ fontFamily: th.fontUI, fontSize: 13.5, color: th.textMute }}>{facts}</span>
      <span style={{ fontFamily: th.fontUI, fontSize: 12.5, color: th.textFaint }}>{fftFreshnessLabel(badge, now)}</span>
    </div>
  );
}
