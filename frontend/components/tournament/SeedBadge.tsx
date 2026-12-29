'use client';
import type { CSSProperties } from 'react';
import { useTheme } from '@/lib/theme/ThemeProvider';
import { inkOn } from '@/lib/theme/theme';
import { figure, notionInk, notionWash } from '@/lib/tournament/tournamentTheme';
import { useTournoiTints } from '@/components/tournament/TournoiPaletteProvider';

/**
 * **La pastille « TS n » — UN seul dessin, sur toutes les surfaces du tournoi** (2026-09-23,
 * décision d'Emil : « les mettre partout, et d'une autre couleur »). Elle remplace sept écritures
 * à la main (chiffre ambré nu, « TS 3 », « TS3 » en aplat, en lavis…).
 *
 * ⚠️ **Couleur = la SIGNATURE de l'épreuve**, plus la teinte `seed` (l'ambre, jugé laid). La
 * signature est la couleur de tête du tournoi : une tête de série en porte le nom.
 * ⚠️ **Deux intensités, et elles portent une information** : `strong` = tête de série PROTÉGÉE
 * (aplat plein, encre via `inkOn`) — c'est ce qu'un J/A vérifie avant de composer ; sinon un
 * lavis de la même teinte. Là où l'écran ne connaît pas `seedCount` (cartes de match), c'est le
 * lavis partout.
 */
export function SeedBadge({ seed, strong = false, size = 11, style }: {
  seed: number;
  strong?: boolean;
  size?: number;
  style?: CSSProperties;
}) {
  const { th } = useTheme();
  const { signature } = useTournoiTints();
  const bg = strong ? signature : notionWash(th.mode, signature, 0.16, th.surface);
  return (
    <span title={`Tête de série ${seed}`} style={{
      ...figure(th, size, 700),
      letterSpacing: 0, lineHeight: 1.35,
      background: bg, color: strong ? inkOn(bg) : notionInk(th.mode, signature),
      borderRadius: 4, padding: '1px 5px',
      display: 'inline-block', whiteSpace: 'nowrap', flexShrink: 0,
      ...style,
    }}>TS{seed}</span>
  );
}
