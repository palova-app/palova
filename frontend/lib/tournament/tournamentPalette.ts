/**
 * **Les palettes de tournoi — miroir client du registre backend.**
 *
 * Le juge-arbitre choisit la couleur de SON épreuve (décision d'Emil du 2026-09-22). C'est une
 * propriété du TOURNOI, pas une préférence de personne : la page joueur et l'écran de salle la
 * portent aussi, donc deux J/A sur la même épreuve ne peuvent pas se contredire, et le public
 * voit la couleur de l'épreuve — pas le goût de celui qui arbitre.
 *
 * ⚠️ **Gardé aligné sur `backend/src/services/tournamentDraw/tournamentPalette.ts` par un test
 * qui LIT le fichier backend** (`__tests__/lib/tournament/tournamentPalette.test.ts`, modèle `scoreFormat`).
 * Une palette ajoutée d'un seul côté fait échouer la suite : le serveur refuserait une clé que
 * l'écran propose, ou l'écran retomberait au défaut sans le dire.
 *
 * ⚠️ **IL N'Y EN A QUE TROIS, ET C'EST STRUCTUREL.** La section porte huit notions, dont trois
 * appartiennent à tout Palova et ne bougent JAMAIS : le vert « en cours » (`ACCENTS.emerald`,
 * déjà la pastille `LiveDot` et le « soldé » de la Caisse), l'or du podium et le corail des
 * forfaits. La couleur de tête doit donc rester loin du vert (155°), de l'ambre (35°) et du
 * corail (15°), et loin des deux notions qu'elle côtoie sur le même écran — l'indigo « prêt » et
 * le vert-bleu « terrain ». Il ne reste que le bleu (~207°) et le magenta (~337°) ; le violet
 * n'entre qu'en déplaçant « prêt » sur le bleu. Mesuré et écarté au passage : un **sarcelle**
 * vient se coller au vert d'un côté et au bleu de l'autre, un **marine profond** (`#1b3f77`)
 * tombe à 2,85:1 comme marque de nuit, un **cuivre** se cogne à l'ambre et au corail.
 *
 * ⚠️ **Une palette réassigne les notions, elle ne colore pas QUE la tête.** C'est ce qui permet
 * aux huit de coexister sans se cogner : dans « Violet », « prêt » passe au bleu franc parce que
 * l'indigo serait à 10° de la tête. Le prix est assumé : d'un tournoi à l'autre, « prêt » peut
 * changer de couleur. À l'intérieur d'une épreuve, tout est cohérent — et c'est l'épreuve que
 * le juge-arbitre regarde huit heures.
 */

export interface TournoiPalette {
  /** Ce que le J/A lit dans le sélecteur. */
  label: string;
  /** La couleur de tête : jauge, étape en cours, filets de vainqueur, pastilles de tour. */
  signature: string;
  /** Un match qui peut partir — il attend un terrain, pas un résultat. */
  ready: string;
  /** Un terrain. Le repère de celui qui en tient six à la fois. */
  court: string;
  /** Une tête de série, une paire protégée. */
  seed: string;
  /** Un exempt : il passe le tour sans jouer. Une absence, donc une teinte qui ne réclame rien. */
  bye: string;
}

/**
 * ⚠️ **Les valeurs sont MESURÉES, jamais choisies à l'œil**, et la garde les revérifie sur les
 * 4 ambiances de club × 2 modes : chacune doit écrire un nombre lisible (`notionInk`) ET porter
 * une pastille pleine (`inkOn`). La tête doit en plus se VOIR comme une couleur (`signatureMark`,
 * qui ne l'assombrit pas le jour) — c'est le piège du 2026-09-05, où des pastilles ont passé
 * tous les seuils en restant grises à l'écran.
 */
export const TOURNOI_PALETTES = {
  /** Le défaut. Celui de la section depuis le 2026-09-20, choisi par Emil contre deux autres. */
  BLEU: {
    label: 'Bleu',
    signature: '#0a5ea0',
    ready: '#5b4bd6',
    court: '#0d7a76',
    seed: '#c2751f',
    bye: '#6b6b78',
  },
  /** ⚠️ « Prêt » y passe au BLEU : l'indigo du défaut serait à 10° de la tête violette. */
  VIOLET: {
    label: 'Violet',
    signature: '#6b3fc0',
    ready: '#1264a3',
    court: '#0d7a76',
    seed: '#c2751f',
    bye: '#6b6b78',
  },
  /** ⚠️ Les têtes de série y passent au VIOLET : l'ambre du défaut tirerait vers la framboise. */
  FRAMBOISE: {
    label: 'Framboise',
    signature: '#a8305f',
    ready: '#1264a3',
    court: '#0d7a76',
    seed: '#7a4bc8',
    bye: '#6b6b78',
  },
} as const satisfies Record<string, TournoiPalette>;

export type TournoiPaletteKey = keyof typeof TOURNOI_PALETTES;

/** ⚠️ L'ordre du sélecteur, et il est stable : le défaut d'abord. */
export const PALETTE_KEYS = Object.keys(TOURNOI_PALETTES) as TournoiPaletteKey[];

export const DEFAULT_PALETTE: TournoiPaletteKey = 'BLEU';

/**
 * ⚠️ **Toute lecture passe par ici.** Un tournoi créé avant le 2026-09-22 n'a pas de palette
 * (`null`), et une valeur inconnue peut arriver d'une base plus récente que le déploiement :
 * les deux retombent sur le défaut, jamais sur `undefined`. C'est ce qui permet à la colonne
 * d'être nullable et à la migration de n'avoir rien à remplir.
 */
export function resolvePalette(key: string | null | undefined): TournoiPalette {
  return TOURNOI_PALETTES[(key ?? '') as TournoiPaletteKey] ?? TOURNOI_PALETTES[DEFAULT_PALETTE];
}

/** La clé normalisée — pour cocher la bonne pastille dans le sélecteur. */
export function resolvePaletteKey(key: string | null | undefined): TournoiPaletteKey {
  return key != null && key in TOURNOI_PALETTES ? (key as TournoiPaletteKey) : DEFAULT_PALETTE;
}
