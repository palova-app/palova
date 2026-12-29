'use client';
import Link from 'next/link';
import { useTheme } from '@/lib/theme/ThemeProvider';
import { LEVEL_SOURCE_PLAIN } from '@/lib/level/levelSource';

export { LEVEL_SOURCE_PLAIN };

// Mention de source du référentiel de niveaux, CLIQUABLE : mène à la grille complète des 8
// paliers, sur /niveaux. Réservée aux écrans dont l'échelle est le SUJET (profil,
// auto-évaluation) — pas aux réglages de réservation, cf. LevelRangeSlider.
//
// ⚠️ C'était une feuille modale (`LevelGridSheet`, supprimée le 2026-08-12) : la grille n'avait
// donc aucune URL, rien à envoyer à un joueur qui demande « ça veut dire quoi, 4,3 ? », et les
// deux FAQ n'avaient rien vers quoi pointer.
export function LevelSourceNote({ style }: { style?: React.CSSProperties }) {
  const { th } = useTheme();

  const lead = 'Échelle de niveaux d’après la ';
  const link = 'grille Padel Magazine';
  const tail = '.';

  return (
    <Link href="/niveaux"
      style={{ display: 'block', textDecoration: 'none', fontFamily: th.fontUI, fontSize: 11.5, color: th.textFaint, lineHeight: 1.4, ...style }}>
      {lead}<span style={{ color: th.accentInk, textDecoration: 'underline' }}>{link}</span>{tail}
    </Link>
  );
}
