// Grille complète des 8 niveaux de padel (référentiel commun publié par Padel Magazine /
// French Padel Shop). Deux volets par niveau : critères de jeu (technique/tactique) +
// équivalence compétition.
//
// ⚠️ **Texte reformulé, jamais recopié.** L'affiche d'origine est une œuvre : la republier
// mot pour mot sur nos pages serait une reprise servile. Ce qui doit être FIDÈLE, en revanche,
// ce sont les faits — classements, catégories de tournoi, moyennes de points : ils sont alignés
// au chiffre près sur la grille source, et deux erreurs ont été corrigées le 2026-08-12
// (P25 et non P50 au palier 4 ; top 150 et non top 100 chez les femmes au palier 8).
// Le crédit à la source est affiché en pied de /niveaux.
//
// ⚠️ **Une LISTE de critères, pas un paragraphe** (2026-08-12) : chaque ligne est un critère
// autonome, et c'est ainsi qu'on se situe — on descend la liste en cochant ce qu'on sait faire.
// En un bloc de prose (la forme d'origine), les paliers 5 et 6 faisaient six lignes pleines
// qu'on ne relisait pas. Garder les lignes COURTES : elles sont rendues telles quelles, à
// raison d'une par puce, dans une colonne de ~300 px.

export interface LevelGridRow {
  level: number;
  name: string;
  /** Critères de jeu, un par ligne (technique, vitres, déplacements, tactique). */
  play: string[];
  /** Équivalence compétition, une ligne par critère — vide tant qu'il n'y en a aucune. */
  comp: string[];
}

export const LEVEL_GRID: LevelGridRow[] = [
  {
    level: 1, name: 'Débutant',
    play: [
      "Je commence à jouer, j'apprends les coups de base.",
      'Je frappe à plat, sans me servir des vitres.',
      'Trois frappes par échange, rarement plus.',
      'Le service reste incertain, on joue au fond du court.',
    ],
    comp: [],
  },
  {
    level: 2, name: 'Perfectionnement',
    play: [
      'Les coups fondamentaux viennent.',
      'Échanges lents et courts.',
      'Je commence à volleyer.',
      "Je me repère sur le court et je m'y déplace.",
    ],
    comp: [],
  },
  {
    level: 3, name: 'Élémentaire',
    play: [
      'Je joue en loisir.',
      'Je sais servir et je dispute de vrais échanges.',
      'Je cherche avant tout à garder la balle en jeu.',
      'La vitre de fond entre dans mon jeu.',
    ],
    comp: [],
  },
  {
    level: 4, name: 'Intermédiaire',
    play: [
      'Longs échanges, montées-descentes répétées au filet.',
      'Je monte après mon service comme après un lob.',
      "Je redescends défendre quand l'adversaire me lobe.",
      'Je rejoue la balle après son rebond sur la vitre.',
      "Je me place selon mon partenaire, que j'accompagne au filet ou au fond.",
    ],
    comp: [
      'Matchs gagnés en P25 et P100.',
      'Classement en fin de tableau de P100.',
      'De 5 à 25 points en moyenne par tournoi joué.',
    ],
  },
  {
    level: 5, name: 'Confirmé',
    play: [
      'Service-volée, repli sur les lobs, remontée en contre-attaque.',
      'Coups à effet, retours de service au filet ou dans les pieds.',
      'Je monte systématiquement au filet après un lob.',
      'Je conclus à la volée et au smash.',
      'En défense, je me sers des vitres.',
      'Je remets la balle en jeu sur 360° et sur les doubles vitres.',
      'Je me place en phase avec mon partenaire.',
    ],
    comp: [
      'Joueuse confirmée : top 1 500 française (jusqu’à la 900e).',
      'Joueur confirmé : top 10 000 français (jusqu’à la 6 000e).',
      'P100 : milieu de tableau, 50 % de victoires.',
      'P250 : fin de tableau.',
      'Moins de 12 tournois joués : 25 à 50 points par tournoi.',
    ],
  },
  {
    level: 6, name: 'Avancé',
    play: [
      "Jeu rapide et effets maîtrisés, au service comme dans l'échange.",
      'Je varie les zones et les vitesses de mes volées.',
      'Je défends les doubles vitres.',
      'Je maîtrise parfaitement le 360°.',
      'Je contre-attaque les smashs adverses.',
    ],
    comp: [
      'Joueuse avancée : top 900 française (jusqu’à la 450e).',
      'Joueur avancé : top 6 000 français (jusqu’à la 3 000e).',
      'P100 : tête de série, tournois remportés, top 4 régulier.',
      'P250 : milieu de tableau, 50 % de victoires.',
      'P500 : matchs gagnés, fin de tableau.',
      'Moins de 12 tournois joués : 50 points et plus par tournoi.',
    ],
  },
  {
    level: 7, name: 'Expert',
    play: [
      'Tous les aspects du jeu et de la tactique me sont acquis.',
      "J'appuie mes effets et je les maîtrise : bandeja, vibora.",
      'Je domine les doubles vitres.',
      'Je me sers des vitres pour contre-attaquer.',
    ],
    comp: [
      'Joueuse avancée + : top 450 française (jusqu’à la 150e).',
      'Joueur avancé + : top 3 000 français (jusqu’à la 1 000e).',
      'P250 : première partie de tableau, parfois tête de série.',
      'P500 : matchs gagnés, milieu ou fin de tableau.',
      'Moins de 12 tournois joués : 100 points et plus par tournoi.',
    ],
  },
  {
    level: 8, name: 'Élite',
    play: [
      'Expertise maximale dans tous les compartiments du jeu.',
    ],
    comp: [
      'Joueuse experte : top 150 française.',
      'Joueur expert : top 1 000 français.',
      'On y joue les P1000, P1500 et P2000.',
    ],
  },
];
