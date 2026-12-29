'use client';
import { createContext, useContext, useMemo, type ReactNode } from 'react';
import { resolvePalette } from '@/lib/tournament/tournamentPalette';
import { TOURNOI_TINTS, tintsFor, type TournoiTints } from '@/lib/tournament/tournamentTheme';

/**
 * **La palette de l'épreuve, descendue par contexte.**
 *
 * Depuis le 2026-09-22 la couleur de la section appartient au TOURNOI : le juge-arbitre la
 * choisit dans « Réglages », et la page joueur comme l'écran de salle la portent aussi.
 *
 * ⚠️ **Un contexte plutôt qu'une prop.** Les teintes sont lues par une douzaine de composants à
 * cinq niveaux de profondeur (`DrawBoard` → `DrawRunPanel` → `DrawRounds` → `BracketTree` →
 * `MatchCard`) ; les traverser à la main ferait passer la palette dans des composants qui n'en
 * ont que faire, et le premier oubli rendrait une carte au défaut sans que rien ne le dise.
 *
 * ⚠️ **Le défaut du contexte EST la palette par défaut**, donc tout ce qui n'est pas monté sous
 * un fournisseur rend exactement ce qu'il rendait avant — c'est ce qui permet de ne câbler que
 * les quatre surfaces qui connaissent leur tournoi.
 *
 * ⚠️ **Il ne porte PAS le mode jour/nuit** : celui-ci vit dans `ThemeProvider` et se combine ici
 * (`notionInk(th.mode, tints.seed)`). Deux sources, deux questions — la palette dit QUELLE
 * couleur, le mode dit comment la poser.
 */
const Ctx = createContext<TournoiTints>(TOURNOI_TINTS);

export function TournoiPaletteProvider({ palette, children }: {
  /** La clé stockée sur le tournoi. `null`/inconnue ⇒ le défaut, jamais un écran sans couleur. */
  palette: string | null | undefined;
  children: ReactNode;
}) {
  const tints = useMemo(() => tintsFor(resolvePalette(palette)), [palette]);
  return <Ctx.Provider value={tints}>{children}</Ctx.Provider>;
}

/**
 * **L'écran de salle parle d'UNE couleur** (décision d'Emil du 2026-09-22 : « pas fan des
 * couleurs »). Sous ce fournisseur, les teintes d'OBJET — tête de série, prêt, terrain, exempt —
 * prennent toutes la signature ; restent à part le vert du direct, l'or de la victoire et le
 * corail d'une erreur, qui sont des notions de tout le produit. Les cartes de match partagées
 * avec le site se plient ainsi à la télé sans une ligne de code en plus.
 * ⚠️ Réservé à la télé : sur la page joueur et le cockpit, ces teintes servent à distinguer.
 */
export function TournoiMonochrome({ children }: { children: ReactNode }) {
  const tints = useContext(Ctx);
  const mono = useMemo(() => ({
    ...tints, ready: tints.signature, court: tints.signature, seed: tints.signature, bye: tints.signature,
  }), [tints]);
  return <Ctx.Provider value={mono}>{children}</Ctx.Provider>;
}

/** Les huit teintes de l'épreuve courante. Hors fournisseur : celles du défaut. */
export function useTournoiTints(): TournoiTints {
  return useContext(Ctx);
}
