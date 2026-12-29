'use client';
import { useTheme } from '@/lib/theme/ThemeProvider';
import { computeMatchBalance, balanceMainSentence, balanceSideMention, BALANCE_HIGHEST_MENTION, BalancePlayer } from '@/lib/match/matchBalance';
import type { PlayingSide } from '@/lib/api';

// Phrase d'équilibre d'une partie ouverte, « avec moi dedans » (spec 2026-08-09 §4). Le
// silence (rien de rendu) est un état à part entière : ne JAMAIS le combler par une phrase
// prudente du type « équilibre inconnu ».
//
// `levelSystemEnabled` est un garde-fou du composant lui-même (pas seulement de l'appelant,
// cf. §4.3 cas 1) — un club sans classement ne doit jamais voir cette phrase, quel que soit
// le résultat du calcul pur.
export function MatchBalanceHint({ players, capacity, viewerLevel, viewerSide, levelSystemEnabled }: {
  players: BalancePlayer[];
  capacity: number;
  viewerLevel: number | null;
  viewerSide: PlayingSide | null;
  levelSystemEnabled: boolean;
}) {
  const { th } = useTheme();
  if (!levelSystemEnabled) return null;
  const result = computeMatchBalance(players, capacity, viewerLevel, viewerSide);
  if (!result) return null;
  return (
    <p style={{ margin: '8px 0 0', fontFamily: th.fontUI, fontSize: 12.5, color: th.textMute }}>
      {balanceMainSentence(result.verdict)}
      {result.sideMatch && ` ${balanceSideMention(result.targetSlot)}`}
      {result.highestOnCourt && ` ${BALANCE_HIGHEST_MENTION}`}
    </p>
  );
}
