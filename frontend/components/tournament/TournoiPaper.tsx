'use client';
import type { ReactNode } from 'react';
import { useTheme, ThemeOverride } from '@/lib/theme/ThemeProvider';
import { paperTheme, tournoiPaper } from '@/lib/tournament/tournamentTheme';

/**
 * **Le papier du tournoi, sous tout ce qu'il enveloppe** — page joueur ET cockpit du juge-arbitre.
 *
 * Deux gestes, toujours ensemble :
 * 1. le thème est réécrit par `paperTheme` : les composants partagés (arbre, liste, classement,
 *    carte de match…) se posent sur le papier au lieu du blanc, sans être modifiés ;
 * 2. la page elle-même est peinte, jusque sous la barre de défilement.
 *
 * ⚠️ Le papier est peint sur `html` par une feuille de style en `!important`, jamais par un
 * effet : le `ThemeProvider` racine réécrit `body.style.background` à chaque bascule jour/nuit,
 * et son effet passe APRÈS celui d'un enfant — il écraserait le papier. Une règle `!important`
 * l'emporte sur le style en ligne, et elle part d'elle-même quand la page se démonte.
 * ⚠️ Trois détails vus en capture, chacun laissait une bande sur les bords :
 * - `body` est TRANSPARENT : peint lui aussi, son dégradé démarre 15 px après celui de `html`
 *   (réserve de défilement `scrollbar-gutter: stable both-edges`) et ne raccorde pas ;
 * - `html` porte AUSSI une couleur unie : Chrome peint la réserve de défilement avec la seule
 *   couleur de fond, sans le dégradé ;
 * - le dégradé est FIXE (`background-attachment`) : une barre collante qui le reprend raccorde
 *   alors au pixel près en défilant.
 */
export function TournoiPaper({ children }: { children: ReactNode }) {
  const { th } = useTheme();
  const paper = tournoiPaper(th.mode);
  return (
    <>
      <style>{`html{background:${paper.background} !important;background-color:${paperTheme(th).bg} !important;background-attachment:fixed !important}body{background:transparent !important}`}</style>
      <ThemeOverride transform={paperTheme}>{children}</ThemeOverride>
    </>
  );
}
