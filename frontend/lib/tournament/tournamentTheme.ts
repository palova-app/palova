import { ACCENTS, blend, inkOn, shade, type Theme, type ThemeMode } from '@/lib/theme/theme';
import { DEFAULT_PALETTE, TOURNOI_PALETTES, type TournoiPalette } from '@/lib/tournament/tournamentPalette';
import type { CSSProperties } from 'react';
import type { MatchState } from '@/lib/tournament/tournamentDraw';

/**
 * ⚠️ **Les hex de ce module viennent TOUS de `tournamentPalette.ts`**, jamais écrits ici : depuis
 * le 2026-09-22 le juge-arbitre choisit la palette de son épreuve, et deux listes de couleurs
 * finiraient par ne plus dire la même chose. Ce qui suit n'est que l'expansion du DÉFAUT — les
 * fonctions ci-dessous acceptent toutes une palette en dernier argument.
 */
const DEFAUT = TOURNOI_PALETTES[DEFAULT_PALETTE];

/**
 * **L'identité visuelle du tournoi — « la feuille ».**
 *
 * Refonte du 2026-09-21, décidée par Emil après avoir vu l'écran du jour J sur un tournoi de
 * quatre paires : la console du juge-arbitre était habillée en page vitrine, et sur un petit
 * tableau affiché en grand elle n'était plus qu'un grand aplat coloré vide.
 *
 * Le module s'habille désormais en **paperasse du tournoi**. Deux objets réels existent dans un
 * club le jour J : la **planche de tableau punaisée au mur** et **l'ordre des matchs sur le
 * bureau**. Les deux sont du papier réglé — des noms posés sur des lignes, des chiffres dans la
 * marge, une seule couleur de stylo pour ce qui se joue maintenant. Aucun des deux n'est une
 * carte arrondie avec une ombre.
 *
 * Les cinq règles, dans l'ordre où elles priment :
 *
 * 1. ⚠️ **UNE SEULE SURFACE PAR ÉCRAN.** La page EST la feuille. Plus de cartes blanches
 *    empilées sur un fond gris : c'est cet empilement qui faisait ressembler la console à un
 *    tableau de bord générique, et qui, sur un tournoi de quatre paires, laissait les trois
 *    quarts de l'écran en aplat coloré. L'ombre est réservée à ce qui FLOTTE vraiment (modale,
 *    barre collante) — elle redevient donc une information : « ceci est au-dessus du reste ».
 *
 * 2. ⚠️ **LE FILET STRUCTURE, PAS LA BOÎTE.** Un match est une LIGNE avec un filet dessous, pas
 *    un encadré. C'est l'alignement qui groupe. Un encadré de plus est presque toujours une
 *    hiérarchie qu'on n'a pas su exprimer autrement.
 *
 * 3. ⚠️ **UNE SEULE COULEUR, ET ELLE VEUT DIRE « MAINTENANT ».** Seul un match EN COURS est
 *    coloré. Prêt à lancer = encre pleine. Joué = encre atténuée, vainqueur en gras. La palette
 *    est passée de NEUF teintes de notion à trois (`live`, `gold`, `danger`) : à neuf, plus rien
 *    ne ressortait, et l'œil du J/A n'avait aucun point d'ancrage sur un écran qu'il regarde
 *    huit heures. Têtes de série, exempts, terrains et tours sont redevenus de la TYPOGRAPHIE.
 *    Rajouter une teinte ici, c'est reprendre à l'ensemble ce que cette règle lui donne.
 *
 * 4. ⚠️ **LES CHIFFRES PORTENT.** Score, terrain, rang, numéro de match sont ce qu'il y a de
 *    plus lourd après les noms, et toujours en chasse fixe (`figure`) — c'est la hiérarchie d'un
 *    tableau d'affichage, pas celle d'un formulaire.
 *
 * 5. ⚠️ **PAS D'ÉTIQUETTE EN CAPITALES.** `kicker()` est proscrit dans la section : un titre est
 *    un titre. Les suréminences en capitales tracées, les pastilles à tout faire et les méta
 *    collées par des points médians étaient le principal marqueur « interface générée » de ces
 *    écrans.
 *
 * ⚠️ **Le club garde ses boutons.** `th.accent` reste la couleur du GESTE (« S'inscrire », le
 * focus clavier) : on ne repeint pas un bouton parce qu'on est sur un tournoi. Ce module colore
 * des OBJETS, et il n'en colore plus qu'un.
 *
 * ⚠️ **Le rayon est réservé à ce qui se touche.** Zéro rayon partout ferait glisser « papier
 * réglé » vers le pastiche de journal — le cliché voisin. Ici un coin arrondi veut dire « ceci
 * est actionnable » : c'est une information, pas une décoration. D'où `RADIUS_TAP` seul, petit,
 * et aucun rayon sur ce qui ne se clique pas.
 */

/** Rayon unique, et il n'est posé que sur ce qui se touche. Voir la règle du rayon ci-dessus. */
export const RADIUS_TAP = 6;

/**
 * **La seule couleur du module : « ça se joue en ce moment ».**
 *
 * ⚠️ C'est `ACCENTS.emerald`, déjà le vert « en cours » du reste du produit (la pastille `LiveDot`,
 * le « soldé » de la Caisse). Une notion qui change de couleur d'un écran à l'autre oblige à
 * réapprendre ; en reprendre une qui existe coûte zéro et se comprend tout de suite.
 *
 * ⚠️ **Écrite, elle passe par `liveInk`, jamais brute** : le vert vif ne fait que 2,7:1 sur blanc.
 * Brut, il ne sert qu'en APLAT et en pastille. Même leçon que `th.settled` à la Caisse.
 */
export const LIVE = ACCENTS.emerald;

/**
 * Le podium. ⚠️ **Or, argent et bronze, pas trois teintes de la palette** : ce sont les seules
 * couleurs que tout le monde lit sans légende, et un podium est fait pour être lu de loin. C'est
 * la seule entorse à la règle « une seule couleur », et elle se paie d'elle-même.
 */
export const PODIUM_TINTS = ['#c8951a', '#8c9bb0', '#a15528'] as const;

/** L'or du vainqueur — le même sur le podium, sur la finale et sur les points. Une couleur pour « c'est là que ça se gagne ». */
export const GOLD = PODIUM_TINTS[0];

/**
 * **La couleur de la section.** Elle colore le CADRE — la jauge d'avancement, l'étape en cours,
 * le lavis d'une ligne gagnante, la pastille d'un tour.
 *
 * ⚠️ **Elle est MESURÉE, pas choisie à l'œil.** Un premier `#0b4f9e` était superbe et
 * **illisible la nuit** : `notionInk` éclaircit d'un facteur fixe, et partir de trop bas ne
 * remonte qu'à 4,17:1. `#0a5ea0` garde 10:1 de jour et 5,2:1 de nuit sur les huit fonds.
 * **L'assombrir « pour faire plus premium » casse la garde.**
 *
 * ⚠️ **Deux alternatives ont été rendues en capture et écartées par Emil le 2026-09-22** — ne
 * pas refaire l'exploration : un **violet** (`#6b3fc0`, avec `ready` en bleu `#1264a3`) et une
 * **framboise** (`#a8305f`, `ready` bleu, `seed` violet `#7a4bc8`). Les deux passaient toutes
 * les mesures ; c'est un choix de goût, et il est fait.
 *
 * ⚠️ **La marge de manœuvre est étroite, et c'est structurel** : `live` (vert), `gold` (ambre) et
 * `danger` (corail) sont des couleurs du PRODUIT ENTIER et ne bougent pas. Il ne reste donc que
 * le bleu, le violet, le sarcelle et le magenta pour `signature`, `ready` et `court`. Mesuré au
 * passage : un **marine profond** (`#1b3f77`) tombe à 2,85:1 comme marque de nuit, et un
 * **sarcelle** vient se coller au vert « en cours » d'un côté et au bleu de l'autre. Les deux
 * sont des impasses, pas des oublis.
 */
export const TOURNOI_SIGNATURE = DEFAUT.signature;

/**
 * Les teintes nommées du module.
 *
 * ⚠️ **Histoire à connaître avant d'y toucher, parce qu'elle a fait l'aller-retour.** Elles
 * étaient neuf ; la refonte « la feuille » du 2026-09-21 les a réduites à trois (`live`, `gold`,
 * `danger`), au motif qu'à neuf plus rien ne ressortait. Emil a demandé leur retour le
 * 2026-09-22, après avoir vu le résultat : il ne défait **que** la règle « une seule couleur »
 * (règle 3), les quatre autres tiennent. Autrement dit : ce qui rendait ces écrans génériques,
 * c'était l'empilement de **cartes** et le grand aplat vide — pas la couleur des objets.
 *
 * ⚠️ Corollaire opérationnel : on peut ajouter une teinte ici, on ne peut pas ramener un fond de
 * carte, une ombre de carte ni une étiquette en capitales. Voir les cinq règles en en-tête.
 */
export function tintsFor(p: TournoiPalette) {
  return {
    /** Le cadre de la section : jauge, étape en cours, ligne gagnante, tours. */
    signature: p.signature,
    /**
     * Un match sur le court, chrono qui tourne. La seule couleur d'ÉTAT.
     * ⚠️ **Elle ne dépend PAS de la palette** : c'est le vert « en cours » de tout Palova (la
     * pastille `LiveDot`, le « soldé » de la Caisse). Une notion qui change de couleur d'un
     * écran à l'autre oblige à réapprendre à chaque fois.
     */
    live: LIVE,
    /** Un match qui peut partir — il attend un terrain, pas un résultat. */
    ready: p.ready,
    /** Un terrain. C'est le repère de celui qui en tient six à la fois. */
    court: p.court,
    /** Une tête de série, une paire protégée. */
    seed: p.seed,
    /** Un exempt : il passe le tour sans jouer. Une absence, donc une teinte qui ne réclame rien. */
    bye: p.bye,
    /** Le premier. ⚠️ Fixe lui aussi : l'or se lit sans légende, c'est tout son intérêt. */
    gold: GOLD,
    /** Un forfait, une erreur. ⚠️ Fixe : le corail du danger dans tout le produit. */
    danger: ACCENTS.coral,
  };
}

/** L'expansion du DÉFAUT — ce que rend le module quand aucune palette n'est fournie. */
export const TOURNOI_TINTS = tintsFor(DEFAUT);

export type TournoiTints = ReturnType<typeof tintsFor>;
export type TournoiNotion = keyof TournoiTints;

/**
 * L'encre d'un grand nombre coloré (un score en cours, des points, un rang).
 *
 * ⚠️ Assombrie en mode clair, ÉCLAIRCIE en mode nuit : ces teintes sont faites pour des APLATS et
 * sont sombres par construction. Posées telles quelles sur un fond de nuit elles tombent à 3:1.
 */
export function notionInk(mode: ThemeMode, tint: string): string {
  return shade(tint, mode === 'floodlit' ? 1.55 : 0.62);
}

/** L'encre du « maintenant ». Raccourci nommé — c'est de loin l'appel le plus fréquent. */
export function liveInk(mode: ThemeMode): string {
  return notionInk(mode, LIVE);
}

/**
 * **La signature posée comme une MARQUE** — un trait de jauge, un souligné d'onglet.
 *
 * ⚠️ **Ce n'est pas `notionInk`, et la différence est tout le sujet.** `notionInk` assombrit en
 * mode clair : `#0a5ea0` y devient `#063a63`, qui monte à 11,7:1 — excellent pour du TEXTE, et
 * quasiment noir à l'œil. Or une jauge n'a pas à être lisible, elle a à **se voir comme une
 * couleur**. C'est exactement le piège du 2026-09-05 : des pastilles ont passé toutes les gardes
 * de contraste en restant grises à l'écran, parce qu'un seuil mesure la lisibilité et jamais la
 * couleur perçue.
 *
 * ⚠️ Mesuré : brute, la signature tient **5,80:1** sur le pire fond clair — elle n'a donc aucun
 * besoin d'être assombrie le jour. La nuit, en revanche, elle tombe à 2,5:1 et doit être
 * éclaircie (5,24:1). D'où les deux sens, et pas un seul.
 */
export function signatureMark(mode: ThemeMode, sig: string = TOURNOI_SIGNATURE): string {
  return mode === 'floodlit' ? notionInk(mode, sig) : sig;
}

/**
 * Le lavis discret d'une teinte — fond de pastille, de cellule.
 *
 * ⚠️ Passe par `blend` et non `color-mix` : jsdom ne sait pas parser `color-mix` et **jette en
 * silence** tout raccourci `background` qui en contient, ce qui rendrait vide toute assertion de
 * test sur ce style.
 *
 * ⚠️ **`base` est le fond RÉEL sur lequel le lavis sera posé, et il faut le passer dès que
 * quelque chose sera écrit DESSUS.** Sans lui, le repli mélange vers `#1b1b20` en nuit — une
 * valeur qui n'est le `surface` d'aucune des quatre ambiances (`#1c1c1a`, `#1a1d1f`, `#251916`,
 * `#151c23`). Tant que le lavis n'était qu'un fond, l'écart ne se voyait pas ; dès que son encre
 * vient d'`inkOn(lavis)` — c'est le cas de `roundBadge` — elle se calculerait sur un fond qui
 * n'existe pas.
 */
export function notionWash(mode: ThemeMode, tint: string, strength = 0.14, base?: string): string {
  return blend(tint, base ?? (mode === 'floodlit' ? '#1b1b20' : '#ffffff'), strength);
}

// ───────────────────────────────────────────────────────────────────────────
//  LA FEUILLE
// ───────────────────────────────────────────────────────────────────────────

/**
 * **La surface unique d'un écran de tournoi.** Pas d'ombre, pas de bordure : c'est le papier,
 * il n'a pas à se détacher de quoi que ce soit puisqu'il n'y a rien derrière.
 *
 * ⚠️ `th.surface` et non `th.bg` : la feuille est le blanc du thème, y compris en mode nuit où
 * elle devient l'anthracite de surface. C'est ce qui garde les quatre ambiances de club et les
 * deux modes sans qu'aucune couleur ne soit écrite en dur ici.
 */
export function sheet(th: Theme): CSSProperties {
  return { background: th.surface, color: th.text };
}

/**
 * Le filet sous une ligne de la feuille — un match, un binôme, un rang.
 *
 * ⚠️ **En bas, jamais en haut**, et jamais sur la dernière ligne (`last`) : un filet sous le
 * dernier élément ferme la liste comme un tableau et rappelle la boîte qu'on vient d'enlever.
 */
export function rowRule(th: Theme, last = false): CSSProperties {
  return last ? {} : { borderBottom: `1px solid ${th.line}` };
}

/**
 * Le trait de séparation d'une section. Plus marqué que `rowRule` : il sépare des SUJETS, pas
 * des lignes d'un même sujet.
 */
export function sectionRule(th: Theme): CSSProperties {
  return { borderTop: `1px solid ${th.lineStrong}` };
}

/**
 * **Les titres. Trois niveaux, aucune capitale.**
 *
 * ⚠️ `kicker()` (capitales tracées) est interdit dans cette section — c'est le marqueur
 * « interface générée » le plus visible des anciens écrans, et il apparaissait au-dessus de
 * presque chaque bloc. Un titre de section EST un titre : on le règle en taille et en poids.
 *
 * - `sheet` : le nom du tournoi, une fois par écran ;
 * - `section` : « Sur le court », « Tableau principal » ;
 * - `sub` : le titre d'une colonne de tour, la plus petite unité qui mérite un nom.
 */
export function heading(th: Theme, level: 'sheet' | 'section' | 'sub'): CSSProperties {
  const base = { fontFamily: th.fontUI, color: th.text, margin: 0 } as const;
  if (level === 'sheet') {
    return { ...base, fontSize: 27, fontWeight: 600, letterSpacing: -0.6, lineHeight: 1.15 };
  }
  if (level === 'section') {
    return { ...base, fontSize: 16.5, fontWeight: 650, letterSpacing: -0.2 };
  }
  return { ...base, fontSize: 12.5, fontWeight: 600, color: th.textMute, letterSpacing: 0 };
}

/**
 * **Un chiffre.** Toujours en chasse fixe et en `tabular-nums` — un score, un chrono ou un rang
 * se comparent en colonne, et sans ça le bloc tremble à chaque rafraîchissement.
 *
 * ⚠️ Même règle que `moneyStyle` à la Caisse, et pour la même raison : il y avait sept façons
 * d'écrire un nombre dans ce module.
 */
export function figure(th: Theme, size: number, weight = 600): CSSProperties {
  return {
    fontFamily: th.fontMono,
    fontVariantNumeric: 'tabular-nums',
    fontSize: size,
    fontWeight: weight,
    letterSpacing: size >= 20 ? -0.5 : 0,
  };
}

/** Le texte secondaire d'une ligne : terrain, tour, heure. */
export function meta(th: Theme, size = 12.5): CSSProperties {
  return { fontFamily: th.fontUI, fontSize: size, fontWeight: 500, color: th.textMute };
}

/**
 * **L'encre d'un nom de paire sur la feuille.** C'est ici que se joue la règle 3 : l'état d'un
 * match ne passe pas par une couleur de fond mais par le POIDS de l'encre de ses deux lignes.
 *
 * - vainqueur : encre pleine, gras ;
 * - perdant d'un match joué : encre atténuée, normal — il a joué, il ne continue pas de ce côté ;
 * - match pas encore joué : encre pleine, normal, les deux à égalité ;
 * - place pas encore connue (« Vainqueur M1 ») : encre pâle et italique, c'est une promesse.
 */
export function seatInk(th: Theme, state: { known: boolean; decided: boolean; winner: boolean }): CSSProperties {
  if (!state.known) return { color: th.textFaint, fontStyle: 'italic', fontWeight: 500 };
  if (!state.decided) return { color: th.text, fontWeight: 500 };
  return state.winner ? { color: th.text, fontWeight: 700 } : { color: th.textMute, fontWeight: 500 };
}

/**
 * **La peinture d'un match — écrite UNE fois pour les deux dessins.**
 *
 * Il existe deux dessins de match, et c'est justifié : celui de l'arbre a une hauteur FIXE (toute
 * la géométrie du plateau en dépend, cf. `matchMetrics`), celui de la liste respire. Ce qui ne
 * l'est pas, c'est qu'ils aient chacun leurs couleurs — c'est déjà arrivé une fois, l'arbre
 * peignait ses vainqueurs à l'accent du CLUB et la liste à la palette du tournoi. Même famille de
 * piège que les « grilles jumelles » : la disposition peut diverger, la peinture non.
 *
 * ⚠️ **Ce qu'elle ne rend toujours PAS : un fond de CARTE.** La couleur est revenue le
 * 2026-09-22, les cartes non — un match reste une LIGNE avec un filet, pas un encadré. Les
 * lavis ci-dessous peignent une ligne et une pastille, jamais le cadre d'un match.
 *
 * ⚠️ `surface` est le fond réel sur lequel la ligne sera posée ; le passer est ce qui rend les
 * lavis justes dans les quatre ambiances de club. Voir `notionWash`.
 */
export function matchPaint(
  mode: ThemeMode, state: MatchState, isFinal: boolean, surface?: string,
  /** ⚠️ Les teintes de l'ÉPREUVE. Omises = celles du défaut, pour tout ce qui n'a pas de tournoi sous la main. */
  tints: Pick<TournoiTints, 'signature' | 'ready'> = TOURNOI_TINTS,
) {
  const sig = tints.signature;
  return {
    /**
     * Le trait dans la marge, à gauche : la ligne de front du tableau.
     *
     * ⚠️ **« Prêt » l'a perdu puis retrouvé.** Il avait été retiré le 2026-09-21 parce que sur
     * un tableau qui démarre les trois quarts des matchs sont prêts — donc les trois quarts du
     * plateau portaient la même marque, qui n'apprenait plus rien. C'est vrai, et c'est
     * précisément pourquoi les deux teintes sont DIFFÉRENTES : « en cours » (vert) et « prêt »
     * (indigo) ne se confondent pas, et ce qui domine un plateau qui démarre n'est pas ce qui
     * doit sauter aux yeux. Ne pas leur donner la même couleur « pour simplifier ».
     */
    rail: state === 'live' ? LIVE : state === 'ready' ? tints.ready : null,
    /**
     * L'encre des chiffres du match : le chrono qui tourne pendant qu'il se joue, le score
     * gagnant une fois qu'il est fini. Deux moments, deux teintes — c'est la même règle que le
     * liseré.
     */
    ink: state === 'live' ? notionInk(mode, LIVE) : notionInk(mode, sig),
    /**
     * La finale du tournoi, et elle seule, porte un filet d'or. ⚠️ Pas un aplat PLEIN : un aplat
     * par tour terminal transformait chaque bloc de classement en pavé — essayé, rejeté, deux
     * fois. Le lavis ci-dessous est très léger, et il ne vaut que pour la finale.
     */
    finalRule: isFinal ? GOLD : null,
    /** Le lavis de la finale — le seul match qui décide un titre se perdait dans le blanc. */
    finalWash: isFinal ? notionWash(mode, GOLD, 0.11, surface) : null,
    /**
     * **Le filet sous la ligne du vainqueur.** C'est ici que la couleur revient sur le plateau :
     * il était en encre pure (`th.text`) depuis le 2026-09-21.
     *
     * ⚠️ **Un FILET, et pas un fond.** Le lavis sur la ligne gagnante a existé jusqu'au
     * 2026-09-21 et il a été retiré pour une raison observée : sur un tableau terminé, où les
     * trois quarts des lignes sont gagnantes, il faisait un DAMIER. Le retour des couleurs du
     * 2026-09-22 ne le ramène pas — Emil a nommé les têtes de série, les exempts et les tours,
     * pas le fond des lignes. Le filet donne la même couleur sans l'effet de damier.
     */
    winnerBar: sig,
  };
}

/**
 * Le numéro d'un match écrit NU — en chasse fixe, en encre pâle. Un repère, pas un objet.
 * Sert là où le tour est déjà nommé à côté (une file, une liste d'un seul tour).
 */
export function matchTag(th: Theme, compact?: boolean): CSSProperties {
  return { ...figure(th, compact ? 10 : 11, 600), color: th.textFaint };
}

/**
 * La pastille du numéro de match sur le PLATEAU : elle FONCE au fil des tours.
 *
 * L'idée vient des feuilles FFT, qui distinguent les tours par des couleurs franches. Ici c'est
 * une seule teinte qui se sature du premier tour au dernier — la progression se lit d'un coup
 * d'œil sans importer trois couleurs étrangères à la palette.
 *
 * ⚠️ **La finale sort de l'échelle et passe à l'OR** : c'est le seul match qui décide un titre,
 * et c'est le même or que le podium et que les points du vainqueur — trois surfaces, une seule
 * couleur pour « c'est là que ça se gagne ».
 *
 * ⚠️ **L'encre vient d'`inkOn(bg)`, PAS de `notionInk`.** Mesuré : au dernier tour en mode nuit,
 * l'encre de notion sur ce lavis tombe à **4,15:1** — la teinte monte, l'encre ne suit pas, et
 * la pastille devient illisible exactement là où le tableau se décide. `inkOn` lit le fond réel
 * et bascule, donc la garde tient à toutes les intensités et dans les deux modes.
 *
 * ⚠️ D'où l'importance de `surface` : c'est ce fond réel. Sans lui, `inkOn` tranche sur un lavis
 * calculé contre une couleur qui n'est le fond d'aucune ambiance.
 */
export function roundBadge(
  mode: ThemeMode, round: number, rounds: number, isFinal: boolean, surface?: string,
  sig: string = TOURNOI_SIGNATURE,
) {
  if (isFinal) return { bg: GOLD, ink: inkOn(GOLD) };
  const span = Math.max(1, rounds - 1);
  const strength = 0.12 + 0.2 * (Math.min(round, rounds) / span);
  const bg = notionWash(mode, sig, strength, surface);
  return { bg, ink: inkOn(bg) };
}

/**
 * **Le tableau d'affichage de la salle.** La seule surface sombre du produit, et la seule qui
 * porte une autre police.
 *
 * ⚠️ **Elle n'a PAS été refondue le 2026-09-21, et c'est une décision, pas un oubli.** L'écran de
 * salle est déjà ce que la refonte cherche à obtenir ailleurs : un tableau d'affichage, lu à cinq
 * mètres, sans utilisateur. Son bandeau pastel est l'aboutissement de cinq allers-retours avec
 * Emil (clair saturé → sombre → moins sombre → ardoise → pastel) et le refaire aurait été du
 * changement pour du changement. Seule sa TYPOGRAPHIE change, cf. `TV_DISPLAY`.
 *
 * ⚠️ **Une seule teinte, du plus clair au plus soutenu** — jamais un balayage de teintes. C'est la
 * saturation et la luminosité qui varient, pas la couleur : c'est ce qui sépare un dégradé moderne
 * d'un dégradé de 2012.
 */
export const TV_BAND_STOPS = ['#eef3f9', '#e5edf6', '#dce8f4'] as const;

/**
 * **Les arrêts du papier de NUIT** — le jumeau sombre des trois ci-dessus, ajouté le 2026-09-22
 * quand Emil a demandé un vrai mode nuit sur toute la section.
 *
 * ⚠️ **Mesurés, jamais choisis à l'œil**, et c'est la garde qui le revérifie : même famille de
 * teinte que le jour (211-213°, écart de 1,8° contre 2,7° le jour), luminosité monotone, encre
 * pleine à 11,46:1 sur l'arrêt le plus défavorable — soit le miroir exact du jour, qui est à
 * 11,70:1. Ce ne sont pas « trois gris bleutés », c'est le même bleu que le pastel, descendu.
 *
 * ⚠️ **Le jour, lui, ne bouge pas d'un pixel** : il est l'aboutissement de cinq allers-retours
 * (clair saturé → sombre → moins sombre → ardoise → pastel). Ce lot lui ajoute un jumeau, il ne
 * le rejuge pas.
 */
export const TV_BAND_STOPS_NIGHT = ['#18222e', '#1d2937', '#223141'] as const;

/**
 * **Le papier de la section tournoi** — le bandeau de l'écran de salle ET le hero de la page
 * joueur, et c'est le MÊME, délibérément.
 *
 * ⚠️ **Il remplace le dégradé bleu→cyan→vert des trois heros** (refonte du 2026-09-21). Celui-ci
 * balayait trois teintes à saturation moyenne : c'est la définition d'un dégradé daté, et c'était
 * l'élément le plus visible de l'écran. Ce pastel est ce qu'Emil avait déjà choisi pour la télé
 * au terme de cinq allers-retours — une seule teinte, très peu saturée, très lumineuse. Il n'y
 * avait aucune raison d'en tenir deux.
 *
 * ⚠️ **IL EXISTE EN DEUX EXEMPLAIRES, UN PAR MODE — et c'est une PAIRE, jamais un fond seul.**
 * Le papier était clair dans les deux modes jusqu'au 2026-09-22, parce que `AgendaHero` écrivait
 * son texte en `HERO_INK`, une encre sombre FIXE : un fond qui aurait viré au sombre aurait fait
 * disparaître tout le texte du hero d'un coup. La règle de fond n'a pas changé — **si le fond est
 * fixe, l'encre doit être fixe aussi, et les deux se choisissent ENSEMBLE** —, on est simplement
 * passé d'une paire à deux. Ne jamais prendre l'un sans l'autre : c'est `tournoiPaper(mode)` qui
 * les tient liés, et c'est par lui qu'il faut passer.
 *
 * ⚠️ **Une seule teinte, du plus clair au plus soutenu** — jamais un balayage de teintes. C'est
 * la saturation et la luminosité qui varient, pas la couleur.
 */
export const TOURNOI_PAPER =
  `linear-gradient(112deg, ${TV_BAND_STOPS[0]}, ${TV_BAND_STOPS[1]} 55%, ${TV_BAND_STOPS[2]})`;

/** Le papier de nuit. ⚠️ Ne s'emploie pas seul — voir `tournoiPaper`. */
export const TOURNOI_PAPER_NIGHT =
  `linear-gradient(112deg, ${TV_BAND_STOPS_NIGHT[0]}, ${TV_BAND_STOPS_NIGHT[1]} 55%, ${TV_BAND_STOPS_NIGHT[2]})`;

/** Le bandeau de la télé. ⚠️ C'est le même papier que le hero joueur — voir `TOURNOI_PAPER`. */
export const TOURNOI_TV_BAND = TOURNOI_PAPER;
/**
 * ⚠️ **Une encre ARDOISE, jamais du noir.** Sur un pastel bleuté, le noir pur fait un trou :
 * l'encre porte la même teinte que le fond, très assombrie.
 */
export const TV_BAND_INK = '#1e2a38';
/** ⚠️ Mesuré sur l'arrêt le plus SOMBRE du bandeau, jamais estimé : à 0,62 il tombait à 4,05:1. */
export const TV_BAND_INK_MUTED = 'rgba(30,42,56,0.7)';
/** Le texte d'un segment INACTIF — il se lit à travers le lavis blanc de son conteneur. */
export const TV_SEGMENT_OFF_INK = 'rgba(30,42,56,0.7)';

/** L'encre de nuit : la même idée renversée — claire, bleutée, jamais du blanc pur. */
export const TV_BAND_INK_NIGHT = '#e9eff7';
export const TV_BAND_INK_MUTED_NIGHT = 'rgba(233,239,247,0.72)';

/**
 * **Le papier de la section, pris comme un tout.** Point de passage UNIQUE : fond, encres et
 * lavis de contrôle sortent ensemble, donc on ne peut pas poser l'un sans l'autre.
 *
 * Ses six champs, et pourquoi ils sont là plutôt que chez l'appelant :
 * - `background` / `ink` / `inkMuted` : la paire proprement dite ;
 * - `segmentOffInk` : le texte d'un segment inactif. ⚠️ Il se lit **à travers** le lavis de son
 *   conteneur, pas sur le bandeau nu — mesuré sur le fond nu, il paraissait bon et ne l'était pas ;
 * - `veil` : ce lavis de conteneur, justement (un blanc le jour, un blanc très dilué la nuit) ;
 * - `solid` : un contrôle PLEIN posé sur le bandeau (le bouton plein écran de la télé) ;
 * - `track` : la piste creuse d'une jauge. ⚠️ Le jour elle est un noir transparent — posée telle
 *   quelle sur le papier de nuit, elle **disparaît**. C'est exactement le défaut qu'avaient les
 *   jauges de la gestion des binômes.
 */
export function tournoiPaper(mode: ThemeMode) {
  const nuit = mode === 'floodlit';
  return {
    background: nuit ? TOURNOI_PAPER_NIGHT : TOURNOI_PAPER,
    ink: nuit ? TV_BAND_INK_NIGHT : TV_BAND_INK,
    inkMuted: nuit ? TV_BAND_INK_MUTED_NIGHT : TV_BAND_INK_MUTED,
    segmentOffInk: nuit ? TV_BAND_INK_MUTED_NIGHT : TV_SEGMENT_OFF_INK,
    veil: nuit ? 'rgba(233,239,247,0.10)' : 'rgba(255,255,255,0.7)',
    solid: nuit ? 'rgba(233,239,247,0.16)' : '#ffffff',
    track: nuit ? 'rgba(233,239,247,0.18)' : 'rgba(30,42,56,0.14)',
    /** Un filet posé SUR le papier (le bord bas d'un bandeau collant, un séparateur interne). */
    rule: nuit ? 'rgba(233,239,247,0.20)' : 'rgba(30,42,56,0.16)',
  };
}

/**
 * **La capitale condensée de l'écran de salle — et de LUI SEUL.**
 *
 * Bebas Neue est déjà chargée par le layout racine (elle sert les couples typographiques offerts
 * aux clubs), donc zéro dépendance et zéro téléchargement de plus.
 *
 * ⚠️ **Elle ne sort jamais de la télé.** C'est la seule surface où la capitale condensée est
 * l'idiome natif — un tableau d'affichage sportif — et où elle rend un vrai service : à cinq
 * mètres, elle tient un nom de paire entier sur une ligne là où Geist le tronque. Posée sur la
 * console du J/A ou sur la page joueur, elle ne serait que de la décoration, et une capitale
 * forcée abîme la lecture d'un texte qu'on lit de près.
 *
 * ⚠️ **Jamais pour un texte long ni un libellé de bouton** : elle n'a qu'une graisse, pas de bas
 * de casse, et un chiffre plus étroit que large.
 */
export const TV_DISPLAY = 'var(--font-bebas), Impact, "Haettenschweiler", sans-serif';

/** Un titre de l'écran de salle : Bebas, très grand, interlettrage rouvert (la fonte est serrée). */
export function tvDisplay(size: number, weight = 400): CSSProperties {
  return { fontFamily: TV_DISPLAY, fontSize: size, fontWeight: weight, letterSpacing: 0.5, lineHeight: 1 };
}

/**
 * L'encre à poser SUR un aplat de teinte (pastille pleine, pavé de score du vainqueur).
 * ⚠️ Passe par `inkOn`, qui lit le fond réel et bascule — un `#fff` en dur retombe à 2,7:1 en
 * mode nuit, où `LIVE` redevient le vert vif.
 */
export function onTint(tint: string): string {
  return inkOn(tint);
}

/**
 * **Le thème réécrit aux couleurs du papier** — ce que porte la page JOUEUR d'un tournoi.
 *
 * ⚠️ Les composants partagés avec le cockpit (`DrawMatchList`, `DrawRounds`, `DrawRanking`,
 * `MyMatchCard`, `DrawJourneyCard`) lisent `th.surface`, `th.text`,
 * `th.line`. Réécrire le thème sous la page les pose sur le papier SANS les modifier, et le
 * cockpit, qui ne passe pas par ici, reste tel quel.
 *
 * ⚠️ `surface === bg` : une carte dessinée en `th.surface` se fond dans le papier. C'est ce
 * qui enlève les cartes blanches sans toucher aux composants qui les dessinent.
 *
 * ⚠️ Les encres sont des HEX opaques (et non les `rgba` du bandeau) : `blend`, `inkOn` et
 * `contrastRatio` n'acceptent que des hex, et plusieurs composants partagés les appellent sur
 * `th.textMute`.
 */
export function paperTheme(th: Theme): Theme {
  const nuit = th.mode === 'floodlit';
  const bg = nuit ? TV_BAND_STOPS_NIGHT[1] : TV_BAND_STOPS[1];
  const surface2 = nuit ? TV_BAND_STOPS_NIGHT[2] : TV_BAND_STOPS[2];
  const ink = nuit ? TV_BAND_INK_NIGHT : TV_BAND_INK;
  return {
    ...th,
    bg, bgElev: bg, surface: bg, surfaceHi: bg, surface2,
    text: ink,
    textMute: blend(ink, bg, 0.76),
    textFaint: blend(ink, bg, 0.5),
    line: nuit ? 'rgba(233,239,247,0.12)' : 'rgba(30,42,56,0.10)',
    lineStrong: nuit ? 'rgba(233,239,247,0.24)' : 'rgba(30,42,56,0.20)',
  };
}
