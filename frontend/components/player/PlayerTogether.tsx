'use client';
import { useTheme } from '@/lib/theme/ThemeProvider';
import type { TogetherSummary } from '@/lib/api';
import { scoreLine } from '@/lib/match/match';

// « Vous deux » — toujours visible, sans autorisation (spec 2026-08-09 §3.2) : ne contient que
// des matchs où le LECTEUR a lui-même joué, donc rien à consentir. `together === null` = aucun
// match commun ou blocage → rien à l'écran (le silence est un état à part entière).
export function PlayerTogether({ together }: { together: TogetherSummary | null }) {
  const { th } = useTheme();
  if (!together) return null;

  const { togetherPlayed, togetherWins, againstPlayed, viewerWinsAgainst, targetWinsAgainst, lastTogetherMatch } = together;
  const parts: string[] = [];
  if (togetherPlayed > 0) parts.push(`${togetherPlayed} match${togetherPlayed > 1 ? 's' : ''} ensemble, ${togetherWins} gagné${togetherWins > 1 ? 's' : ''}`);
  if (againstPlayed > 0) {
    let against = `${againstPlayed} fois adversaires`;
    if (viewerWinsAgainst !== targetWinsAgainst) {
      against += viewerWinsAgainst > targetWinsAgainst
        ? `, vous menez ${viewerWinsAgainst}-${targetWinsAgainst}`
        : `, il mène ${targetWinsAgainst}-${viewerWinsAgainst}`;
    }
    parts.push(against);
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
      <span style={{ fontFamily: th.fontUI, fontSize: 11.5, fontWeight: 700, letterSpacing: 0.4, textTransform: 'uppercase', color: th.textMute }}>
        Vous deux
      </span>
      <span style={{ fontFamily: th.fontUI, fontSize: 14, color: th.text }}>
        {parts.join(' · ')}
      </span>
      {lastTogetherMatch && (
        <span style={{ fontFamily: th.fontUI, fontSize: 12.5, color: th.textFaint }}>
          Dernier match ensemble le {new Date(lastTogetherMatch.playedAt).toLocaleDateString('fr-FR')}, {scoreLine(lastTogetherMatch.sets)}
        </span>
      )}
    </div>
  );
}
