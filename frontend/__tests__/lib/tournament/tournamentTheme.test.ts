import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import {
  TOURNOI_TINTS, PODIUM_TINTS, TOURNOI_PAPER, TOURNOI_TV_BAND, GOLD, LIVE, RADIUS_TAP,
  TV_BAND_STOPS, TV_BAND_STOPS_NIGHT, TV_DISPLAY,
  figure, liveInk, matchPaint, notionInk, notionWash, roundBadge, seatInk, signatureMark, tournoiPaper,
} from '@/lib/tournament/tournamentTheme';
import { HERO_INK } from '@/components/agenda/AgendaHero';
import { ACCENTS, BACKGROUND_TINTS, blend, contrastRatio, inkOn, relativeLuminance } from '@/lib/theme/theme';

/**
 * **Les gardes de l'identité de la section tournoi.**
 *
 * Ce fichier a gardé successivement trois états, et c'est l'information la plus utile qu'il
 * porte :
 * 1. neuf teintes de notion, trois dégradés, une pastille de tour qui fonce (jusqu'au 2026-09-21) ;
 * 2. la refonte « la feuille » — une seule couleur, « maintenant » (2026-09-21) ;
 * 3. le retour des teintes ET un vrai mode nuit sur toute la section (2026-09-22).
 *
 * ⚠️ **Ce qui n'a jamais bougé, et qui est le vrai sujet** : chaque teinte sert à DEUX choses —
 * écrire un nombre (encre) et remplir un aplat — et les deux doivent tenir dans les 4 ambiances
 * de club et les 2 modes. Les gardes de la refonte qui ne portaient PAS sur la couleur (pas de
 * capitales tracées, pas d'ombre de carte, `seatInk` qui distingue par le poids) sont toujours
 * là et toujours vertes : c'est l'empilement de cartes qui avait été rejeté, pas la couleur.
 */

/** Les deux modes, pour que chaque garde de couleur les balaie tous les deux sans les nommer. */
const MODES = ['daylight', 'floodlit'] as const;

const grounds = (mode: 'daylight' | 'floodlit') =>
  Object.values(BACKGROUND_TINTS).flatMap((amb) => [amb[mode].bg, amb[mode].surface]);

/** Teinte OKLCH-libre, en degrés — juste ce qu'il faut pour dire « c'est la même couleur ». */
const hue = (hex: string) => {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255);
  const max = Math.max(r, g, b); const min = Math.min(r, g, b); const c = max - min;
  if (c === 0) return 0;
  const h = max === r ? ((g - b) / c) % 6 : max === g ? (b - r) / c + 2 : (r - g) / c + 4;
  return ((h * 60) + 360) % 360;
};

const ALL = [...new Set([...Object.values(TOURNOI_TINTS), ...PODIUM_TINTS])];
const read = (f: string) => readFileSync(join(__dirname, '..', '..', '..', f), 'utf8');

describe('la palette du tournoi', () => {
  it('porte les huit notions nommées, et pas une de plus au hasard', () => {
    /**
     * ⚠️ **Cette garde a fait l'aller-retour, et la trace est là pour ne pas le refaire une
     * troisième fois.**
     *
     * La section a porté NEUF teintes. La refonte « la feuille » du 2026-09-21 les a réduites à
     * trois (`live`, `gold`, `danger`) au motif qu'à neuf plus rien ne ressortait sur un écran
     * que le juge-arbitre regarde huit heures — têtes de série, exempts, terrains et tours
     * étaient redevenus de la TYPOGRAPHIE. **Emil a demandé leur retour le 2026-09-22**, après
     * avoir vu le résultat.
     *
     * Ce n'est pas un revirement en aveugle, et c'est le point à retenir : ce qui rendait ces
     * écrans génériques n'était PAS la couleur des objets, c'était l'empilement de CARTES
     * blanches et le grand aplat vide. Une seule des cinq règles du 2026-09-21 est défaite
     * (la règle 3, « une seule couleur ») ; les quatre autres tiennent, et les gardes qui les
     * protègent — pas de capitales tracées, pas d'ombre de carte, `seatInk` par le poids —
     * sont toujours dans ce fichier, vertes.
     *
     * Autrement dit : on peut ajouter une teinte ici. On ne peut pas ramener une carte.
     */
    expect(Object.keys(TOURNOI_TINTS).sort())
      .toEqual(['bye', 'court', 'danger', 'gold', 'live', 'ready', 'seed', 'signature']);
  });

  it('« maintenant » réutilise le vert du reste du produit', () => {
    // Une notion qui change de couleur d'un écran à l'autre oblige à réapprendre à chaque fois.
    expect(LIVE).toBe(ACCENTS.emerald);
    expect(TOURNOI_TINTS.live).toBe(LIVE);
  });

  it('l’or du vainqueur est le MÊME sur les trois surfaces qui le portent', () => {
    // Le filet du 1ᵉʳ au classement, la colonne « Finale » du tableau, les points du vainqueur.
    expect(GOLD).toBe(PODIUM_TINTS[0]);
  });

  it('or, argent et bronze sont distincts', () => {
    expect(new Set(PODIUM_TINTS).size).toBe(3);
  });

  it.each(ALL)('%s écrit un nombre lisible en mode clair', (tint) => {
    const ink = notionInk('daylight', tint);
    for (const ground of grounds('daylight')) expect(contrastRatio(ink, ground)).toBeGreaterThanOrEqual(4.5);
  });

  it.each(ALL)('%s écrit un nombre lisible en mode nuit', (tint) => {
    const ink = notionInk('floodlit', tint);
    for (const ground of grounds('floodlit')) expect(contrastRatio(ink, ground)).toBeGreaterThanOrEqual(4.5);
  });

  it.each(ALL)('%s porte une pastille pleine lisible', (tint) => {
    // ⚠️ L'encre d'un aplat vient d'`inkOn`, jamais d'un `#fff` en dur : à mi-chemin des
    // luminances, le blanc retombe sous le seuil.
    expect(contrastRatio(inkOn(tint), tint)).toBeGreaterThanOrEqual(4.5);
  });

  it.each(MODES)('en %s, la signature se VOIT comme une couleur et porte une encre', (mode) => {
    /**
     * ⚠️ **La garde du piège du 2026-09-05** : des pastilles avaient passé toutes les mesures de
     * contraste en restant grises à l'écran, parce qu'un seuil mesure la lisibilité et jamais la
     * couleur perçue. `signatureMark` ne doit donc PAS être `notionInk` en mode clair — celle-ci
     * assombrit `#0a5ea0` en `#063a63`, soit 11,7:1 et quasiment noir.
     *
     * Ce qui est vérifié ici : elle tranche sur les fonds de page (c'est une marque, on doit la
     * voir), elle peut porter du texte (le pavé du score gagnant sur la télé), et elle reste
     * plus VIVE que l'encre de texte de la même teinte.
     */
    const mark = signatureMark(mode);
    for (const ground of grounds(mode)) expect(contrastRatio(mark, ground)).toBeGreaterThanOrEqual(3);
    expect(contrastRatio(inkOn(mark), mark)).toBeGreaterThanOrEqual(4.5);
    if (mode === 'daylight') {
      // Plus claire que l'encre de texte : c'est toute la différence entre « lisible » et « visible ».
      expect(relativeLuminance(mark)).toBeGreaterThan(relativeLuminance(notionInk(mode, TOURNOI_TINTS.signature)));
    }
  });

  it('`liveInk` est bien l’encre de `LIVE`, pas la teinte brute', () => {
    // ⚠️ `ACCENTS.emerald` ne fait que 2,7:1 sur blanc : écrit tel quel, le chrono du match en
    // cours serait le texte le moins lisible de l'écran. Même leçon que `th.settled` à la Caisse.
    expect(liveInk('daylight')).not.toBe(LIVE);
    expect(contrastRatio(LIVE, '#ffffff')).toBeLessThan(4.5);
    expect(contrastRatio(liveInk('daylight'), '#ffffff')).toBeGreaterThanOrEqual(4.5);
  });
});

describe('le papier de la section', () => {
  /**
   * ⚠️ Le hero de la page joueur et le bandeau de l'écran de salle partagent LE MÊME papier :
   * il a remplacé le dégradé bleu→cyan→vert des trois heros, qui balayait trois teintes à
   * saturation moyenne — la définition d'un dégradé daté, et l'élément le plus visible de
   * l'écran avant la refonte.
   */
  it('le bandeau de la télé et le hero joueur sont le MÊME dégradé', () => {
    expect(TOURNOI_TV_BAND).toBe(TOURNOI_PAPER);
  });

  it('existe en DEUX exemplaires, un par mode, et ils ne se ressemblent pas', () => {
    /**
     * ⚠️ **Le papier était clair dans les deux modes jusqu'au 2026-09-22**, parce que les
     * surfaces qui le portent écrivaient leur texte avec une encre sombre FIXE : un fond qui
     * aurait viré au sombre aurait fait disparaître tout le texte d'un coup. La règle de fond
     * n'a pas changé — **si le fond est fixe, l'encre doit l'être aussi, et les deux se
     * choisissent ensemble** —, on est passé d'une paire à deux.
     *
     * D'où la garde : ce qui compte n'est plus « c'est clair », c'est **« les deux existent et
     * diffèrent »**. Servir le même papier dans les deux modes serait le retour du défaut.
     */
    expect(tournoiPaper('daylight').background).toBe(TOURNOI_PAPER);
    expect(tournoiPaper('floodlit').background).not.toBe(tournoiPaper('daylight').background);
    expect(tournoiPaper('floodlit').ink).not.toBe(tournoiPaper('daylight').ink);
    // ⚠️ Aucun jeton de thème ici, et il ne doit jamais y en avoir : ce sont des valeurs FIXES,
    // choisies avec leur encre. Un `var(--…)` rendrait la paire imprévisible.
    for (const mode of MODES) expect(tournoiPaper(mode).background).not.toMatch(/var\(--/);
  });

  it('le hero de la page joueur reste lisible dans les deux modes', () => {
    /**
     * ⚠️ En mode CLAIR, le hero garde `HERO_INK` — c'est la valeur d'avant, et le jour ne devait
     * pas bouger d'un pixel. En mode NUIT il prend l'encre de la paire. Les deux sont mesurées
     * ici sur chaque arrêt, parce que c'est exactement le raccord qui casserait en silence.
     */
    for (const stop of TV_BAND_STOPS) {
      expect(contrastRatio(HERO_INK, stop)).toBeGreaterThanOrEqual(4.5);
    }
    for (const stop of TV_BAND_STOPS_NIGHT) {
      expect(contrastRatio(tournoiPaper('floodlit').ink, stop)).toBeGreaterThanOrEqual(4.5);
    }
  });

  it.each(MODES)('en %s, ses TROIS encres tiennent sur l’arrêt le plus défavorable', (mode) => {
    /**
     * ⚠️ **Cinq allers-retours sur ce seul bandeau — la trace est là pour ne pas les refaire.**
     * Clair saturé (« pas beau ») → sombre (« pas mal ») → moins sombre → ardoise bleutée →
     * « plus clair, plus pastel, plus joli, plus classe ».
     *
     * ⚠️ **Ce bloc ne dit ni « clair » ni « sombre »** — la direction a changé quatre fois, une
     * garde qui la fige rougirait à chaque essai au lieu de protéger quoi que ce soit. C'est ce
     * qui lui permet de couvrir le papier de NUIT sans une ligne de plus : elle se contente de
     * suivre le sens de l'encre.
     */
    const p = tournoiPaper(mode);
    const stops = mode === 'floodlit' ? TV_BAND_STOPS_NIGHT : TV_BAND_STOPS;
    const inkL = relativeLuminance(p.ink);
    const worst = stops.reduce((a, b) => {
      const pick = inkL < 0.5 ? relativeLuminance(a) < relativeLuminance(b) : relativeLuminance(a) > relativeLuminance(b);
      return pick ? a : b;
    });
    const alpha = (c: string) => Number(c.match(/[\d.]+\)$/)![0].slice(0, -1));
    const base = p.ink;

    expect(contrastRatio(p.ink, worst)).toBeGreaterThanOrEqual(4.5);
    expect(contrastRatio(blend(base, worst, alpha(p.inkMuted)), worst)).toBeGreaterThanOrEqual(4.5);
    // ⚠️ Le texte d'un segment inactif se lit à travers le lavis de son conteneur — mesuré sur
    // le fond NU, il paraissait bon et ne l'était pas.
    const veilA = alpha(p.veil);
    const veilC = p.veil.startsWith('rgba(255,255,255') ? '#ffffff' : p.ink;
    const segBg = blend(veilC, worst, veilA);
    expect(contrastRatio(blend(base, segBg, alpha(p.segmentOffInk)), segBg)).toBeGreaterThanOrEqual(4.5);
  });

  it.each(MODES)('en %s, une seule TEINTE, jamais un balayage de couleurs', (mode) => {
    // ⚠️ C'est la luminosité qui varie, pas la couleur : les trois arrêts restent dans la même
    // famille de teinte. C'est exactement ce que ratait l'ancien dégradé bleu → cyan → vert.
    const stops = mode === 'floodlit' ? TV_BAND_STOPS_NIGHT : TV_BAND_STOPS;
    const hues = stops.map(hue);
    expect(Math.max(...hues) - Math.min(...hues)).toBeLessThanOrEqual(25);
  });

  it('le papier de NUIT est le même BLEU que celui du jour, descendu', () => {
    /**
     * ⚠️ La garde qui empêche le jumeau de nuit de devenir « trois gris ». Une paire sombre
     * désaturée passerait toutes les mesures de contraste ci-dessus en n'ayant plus aucun
     * rapport avec le pastel — et la section aurait deux identités au lieu d'une.
     */
    const ecart = Math.abs(hue(TV_BAND_STOPS_NIGHT[0]) - hue(TV_BAND_STOPS[0]));
    expect(Math.min(ecart, 360 - ecart)).toBeLessThanOrEqual(15);
  });

  it.each(MODES)('en %s, sa luminosité va dans UN SEUL sens', (mode) => {
    const l = (mode === 'floodlit' ? TV_BAND_STOPS_NIGHT : TV_BAND_STOPS).map(relativeLuminance);
    const monte = l.every((v, i) => i === 0 || v > l[i - 1]);
    const descend = l.every((v, i) => i === 0 || v < l[i - 1]);
    expect(monte || descend).toBe(true);
  });
});

describe('la peinture d’un match', () => {
  it('peint une LIGNE, jamais le fond d’une carte', () => {
    /**
     * ⚠️ **La règle « le filet structure, pas la boîte » reste vraie après le retour des
     * couleurs du 2026-09-22.** Les lavis rendus ici peignent une ligne gagnante et le bandeau
     * d'une finale — jamais le cadre d'un match. La distinction n'est pas cosmétique : ce qui
     * avait fait ressembler le plateau à un tableau de bord générique, c'était l'empilement de
     * trente-deux dalles blanches à ombre, pas la couleur qu'elles portaient.
     *
     * La garde exécutable de cette règle-là est plus bas : `cardShadow` absent des deux dessins.
     */
    const paint = matchPaint('daylight', 'done', false);
    expect(Object.keys(paint).sort())
      .toEqual(['finalRule', 'finalWash', 'ink', 'rail', 'winnerBar']);
    // Un match ordinaire ne porte NI aplat de finale NI filet d'or.
    expect(paint.finalWash).toBeNull();
    expect(paint.finalRule).toBeNull();
  });

  it('le vainqueur reçoit un FILET coloré, jamais un fond', () => {
    /**
     * ⚠️ Le lavis sur la ligne gagnante a existé jusqu'au 2026-09-21 et il a été retiré pour une
     * raison OBSERVÉE : sur un tableau terminé, où les trois quarts des lignes sont gagnantes,
     * il faisait un damier. Le retour des couleurs du 2026-09-22 ne le ramène pas — il n'y a
     * donc aucune clé de fond de ligne ici, et il ne doit pas en réapparaître.
     */
    expect(matchPaint('daylight', 'done', false).winnerBar).toBe(TOURNOI_TINTS.signature);
    expect(Object.keys(matchPaint('daylight', 'done', false))).not.toContain('winnerWash');
  });

  it('le trait dans la marge distingue « en cours » de « prêt », et ignore le reste', () => {
    /**
     * ⚠️ **« Prêt » a perdu son liseré le 2026-09-21, puis l'a retrouvé le 2026-09-22.** Le
     * motif du retrait était juste : sur un tableau qui démarre, les trois quarts des matchs
     * sont prêts, donc les trois quarts du plateau portaient la même marque — qui n'apprenait
     * plus rien.
     *
     * C'est exactement pourquoi les deux teintes doivent rester DIFFÉRENTES : ce qui domine un
     * plateau (prêt) ne doit pas se confondre avec ce qui doit sauter aux yeux (en cours). Leur
     * donner la même couleur « pour simplifier » ramènerait le défaut qu'on vient de réparer.
     */
    expect(matchPaint('daylight', 'live', false).rail).toBe(LIVE);
    expect(matchPaint('daylight', 'ready', false).rail).toBe(TOURNOI_TINTS.ready);
    expect(TOURNOI_TINTS.ready).not.toBe(LIVE);
    expect(matchPaint('daylight', 'done', false).rail).toBeNull();
    expect(matchPaint('daylight', 'pending', false).rail).toBeNull();
  });

  it('seule la FINALE du tournoi porte l’or', () => {
    expect(matchPaint('daylight', 'done', true).finalRule).toBe(GOLD);
    expect(matchPaint('daylight', 'done', false).finalRule).toBeNull();
  });

  it('les lavis se calculent sur le fond RÉEL quand on le leur donne', () => {
    /**
     * ⚠️ Sans `surface`, `notionWash` retombe sur `#1b1b20` — une valeur qui n'est le `surface`
     * d'AUCUNE des quatre ambiances. Tant qu'un lavis n'était qu'un fond, l'écart ne se voyait
     * pas ; `roundBadge` en tire son encre via `inkOn`, donc elle se calculerait sur une couleur
     * qui n'existe pas.
     */
    const surTerre = matchPaint('floodlit', 'done', true, BACKGROUND_TINTS.terre.floodlit.surface);
    expect(surTerre.finalWash).not.toBe(matchPaint('floodlit', 'done', true).finalWash);
  });

  it('`seatInk` distingue les quatre états par le POIDS, jamais par une couleur', () => {
    const th = { text: '#181510', textMute: '#6d6a5d', textFaint: '#a4a092' } as never;
    const inconnu = seatInk(th, { known: false, decided: false, winner: false });
    const ouvert = seatInk(th, { known: true, decided: false, winner: false });
    const gagnant = seatInk(th, { known: true, decided: true, winner: true });
    const perdant = seatInk(th, { known: true, decided: true, winner: false });
    // Un gagnant est PLUS GRAS, pas d'une autre couleur que l'encre du thème.
    expect(gagnant.fontWeight).toBeGreaterThan(Number(perdant.fontWeight));
    expect(gagnant.color).toBe('#181510');
    expect(perdant.color).toBe('#6d6a5d');
    expect(ouvert.fontWeight).toBe(perdant.fontWeight);
    // Une place pas encore connue est une PROMESSE : pâle et en italique.
    expect(inconnu.fontStyle).toBe('italic');
    for (const s of [inconnu, ouvert, gagnant, perdant]) {
      expect(String(s.color)).not.toBe(LIVE);
      expect(String(s.color)).not.toBe(GOLD);
    }
  });
});

describe('la pastille d’un tour', () => {
  /** Un tableau de 16 joue 4 tours ; on balaie large pour couvrir tous les effectifs servis. */
  const ROUNDS = [2, 3, 4, 5, 6];

  it.each(MODES)('en %s, elle reste lisible à TOUS les tours', (mode) => {
    /**
     * ⚠️ **C'est la garde qui a une histoire chiffrée.** `roundBadge` se sature du premier tour
     * au dernier ; mesurée avec l'encre de NOTION, elle tombait à **4,15:1** au dernier tour en
     * mode nuit — illisible exactement là où le tableau se décide. Son encre vient donc
     * d'`inkOn(bg)`, qui lit le fond réel et bascule.
     *
     * On balaie les quatre ambiances de club : le lavis se calcule SUR le fond, donc une seule
     * ambiance ne prouverait rien.
     */
    for (const rounds of ROUNDS) {
      for (let r = 1; r <= rounds; r += 1) {
        for (const ground of grounds(mode)) {
          const { bg, ink } = roundBadge(mode, r, rounds, false, ground);
          expect({ mode, rounds, r, ok: contrastRatio(ink, bg) >= 4.5 })
            .toEqual({ mode, rounds, r, ok: true });
        }
      }
    }
  });

  it('la garde ci-dessus n’est pas vide : l’encre de notion, elle, échoue', () => {
    /**
     * Vérification de non-vacuité — sans elle, on ne saurait pas si la garde protège quoi que ce
     * soit. C'est littéralement le défaut d'origine rejoué : `notionInk` au lieu d'`inkOn`.
     */
    const ground = BACKGROUND_TINTS.sable.floodlit.surface;
    const pires = [4, 5, 6].map((rounds) => {
      const { bg } = roundBadge('floodlit', rounds, rounds, false, ground);
      return contrastRatio(notionInk('floodlit', TOURNOI_TINTS.signature), bg);
    });
    expect(Math.min(...pires)).toBeLessThan(4.5);
  });

  it('la FINALE sort de l’échelle et passe à l’or', () => {
    // Le même or que le podium et que les points du vainqueur : une seule couleur pour « c'est
    // là que ça se gagne ».
    expect(roundBadge('daylight', 4, 4, true).bg).toBe(GOLD);
  });
});

describe('la section ne porte QUE son papier', () => {
  /**
   * ⚠️ **Garde née d'un écart réel.** L'écran de tirage devant la salle (`DrawCeremony`) et la
   * gestion des binômes (`MarkTable`) portaient `HERO_GRADIENT`, la brume de l'AGENDA — pas le
   * papier de la section. Résultat : la couleur changeait entre la fiche du tournoi, l'écran de
   * salle et les deux écrans que le juge-arbitre a sous les yeux toute la journée, et ces deux
   * derniers n'ont pas suivi le papier quand il a gagné sa version de nuit.
   *
   * ⚠️ Elle ne porte QUE sur ces chemins : les constantes de l'agenda restent parfaitement
   * légitimes pour la quarantaine d'autres surfaces du produit qui les importent.
   */
  const ROUTES = [
    'app/me/refereeing/[id]/page.tsx',
    'app/me/refereeing/[id]/tableaux/page.tsx',
    'app/admin/tournaments/[id]/table/page.tsx',
    'app/admin/tournaments/[id]/tableaux/page.tsx',
  ];
  const dir = join(__dirname, '..', '..', '..', 'components/tournament');
  const section = readdirSync(dir, { recursive: true, encoding: 'utf8' })
    .filter((f) => f.endsWith('.tsx'))
    .map((f) => `components/tournament/${f.replace(/\\/g, '/')}`);

  it('trouve bien les fichiers (garde non vacante)', () => {
    expect(section.length).toBeGreaterThan(20);
  });

  /**
   * ⚠️ On lit l'IMPORT, pas le fichier entier : les commentaires de ces fichiers racontent
   * précisément l'écart qu'on vient de réparer, et une recherche de texte brut se déclencherait
   * dessus. `HERO_PAPER` reste permis — c'est le jeu d'encres par défaut, pas la brume.
   */
  const importeLaBrume = (src: string) => /import\s*\{[^}]*HERO_(GRADIENT|INK)[^}]*\}\s*from/.test(src);

  it.each([...section, ...ROUTES])('%s n’emprunte pas la brume de l’agenda', (file) => {
    expect(importeLaBrume(read(file))).toBe(false);
  });

  it('la garde ci-dessus n’est pas vide', () => {
    // C'est exactement la ligne qu'avaient `MarkTable` et `DrawCeremony` avant le 2026-09-22.
    expect(importeLaBrume("import { HERO_GRADIENT, HERO_INK } from '@/components/agenda/AgendaHero';")).toBe(true);
    expect(importeLaBrume("import { HERO_PAPER } from '@/components/agenda/AgendaHero';")).toBe(false);
  });
});

describe('les DEUX dessins de match partagent leur peinture', () => {
  /**
   * Il existe deux dessins, et c'est justifié : celui de l'arbre a une hauteur FIXE (toute la
   * géométrie du plateau en dépend), celui de la liste respire. Ce qui ne l'est pas, c'est
   * qu'ils aient chacun leurs couleurs — c'est déjà arrivé une fois.
   */
  const CARDS = ['components/tournament/MatchCard.tsx', 'components/tournament/DrawMatchCard.tsx'];

  it.each(CARDS)('%s lit `matchPaint` et ne refabrique pas son état', (file) => {
    const src = read(file);
    expect(src).toContain('matchPaint(');
    expect(src).not.toMatch(/function matchState/);
  });

  it.each(CARDS)('%s ne peint pas un vainqueur avec l’accent du CLUB', (file) => {
    // Un match appartient à l'ÉPREUVE ; `th.accent` reste la couleur des GESTES.
    expect(read(file)).not.toMatch(/(background|winnerBg|fill)\s*[:=][^;\n]*th\.accent/);
  });

  it.each(CARDS)('%s n’est plus une carte — ni ombre de carte, ni anneau', (file) => {
    /**
     * ⚠️ Garde de la règle « une seule surface par écran ». `cardShadow` était importé par les
     * deux dessins ; empilés par trente-deux, ils faisaient du plateau une grille de dalles.
     */
    expect(read(file)).not.toContain('cardShadow');
  });
});

describe('les règles typographiques de la section', () => {
  const dir = join(__dirname, '..', '..', '..', 'components/tournament');
  const files = readdirSync(dir, { recursive: true, encoding: 'utf8' })
    .filter((f) => f.endsWith('.tsx'))
    .map((f) => `components/tournament/${f.replace(/\\/g, '/')}`);

  it('trouve bien les fichiers de la section (garde non vacante)', () => {
    expect(files.length).toBeGreaterThan(20);
  });

  it('n’écrit AUCUNE étiquette en capitales tracées', () => {
    /**
     * ⚠️ `kicker()` et les `textTransform: 'uppercase'` posés à la main étaient le marqueur
     * « interface générée » le plus visible de ces écrans — une suréminence au-dessus de presque
     * chaque bloc. Un titre est un titre : il se règle en taille et en poids.
     *
     * L'écran de salle est EXCLU : Bebas n'a pas de bas de casse, c'est sa nature.
     */
    const offenders = files
      .filter((f) => !f.includes('DrawTv'))
      .filter((f) => /textTransform:\s*'uppercase'|\bkicker\(/.test(read(f)));
    expect(offenders).toEqual([]);
  });

  it('Bebas ne vit QUE sur l’écran de salle', () => {
    /**
     * ⚠️ « L'audace en un seul endroit. » La capitale condensée est l'idiome natif d'un tableau
     * d'affichage sportif — à cinq mètres elle tient un nom de paire entier sur une ligne. Sur
     * la console du J/A ou la page joueur, elle ne serait que de la décoration, et une capitale
     * forcée abîme la lecture d'un texte qu'on lit de près.
     *
     * ⚠️ `DrawMatchCard` est dans la liste parce que son mode `big` EST l'écran de salle — c'est
     * le même dessin de match, servi à cinq mètres. Sa branche normale, elle, écrit en
     * `th.fontUI` : le test qui suit le vérifie, sinon cette exception ouvrirait la porte à
     * Bebas sur toute la page joueur.
     * ⚠️ Depuis la refonte « verre et lumière » du 2026-09-22, l'écran de salle ne parle plus Bebas
     * (Geist très gras et serré) : seule la branche `big` de `DrawMatchCard` la garde encore.
     */
    const users = files.filter((f) => /tvDisplay\(|TV_DISPLAY/.test(read(f)));
    expect(users.sort()).toEqual([
      'components/tournament/DrawMatchCard.tsx',
    ]);
    expect(TV_DISPLAY).toContain('--font-bebas');
  });

  it('dans la ligne de match, Bebas est toujours sous la condition `big`', () => {
    /**
     * La règle exacte, et elle est vérifiable : dans `DrawMatchCard`, chaque emploi de
     * `tvDisplay` vit soit dans la branche `if (big)`, soit dans une ternaire `big ? … : …`.
     * Autrement dit, la feuille ne peut pas hériter de la police de la télé par distraction.
     */
    const src = read('components/tournament/DrawMatchCard.tsx');
    const lines = src.split('\n');
    const bigBranch = lines.findIndex((l) => l.includes('if (big)'));
    const sheetBranch = lines.findIndex((l) => l.includes('// ── Sur la feuille.'));
    expect(bigBranch).toBeGreaterThan(-1);
    expect(sheetBranch).toBeGreaterThan(bigBranch);

    const uses = lines
      .map((l, i) => ({ l, i }))
      .filter(({ l }) => l.includes('tvDisplay('));
    expect(uses.length).toBeGreaterThan(0);
    for (const { l, i } of uses) {
      const dansLaBrancheTele = i > bigBranch && i < sheetBranch;
      expect({ ligne: i + 1, ok: dansLaBrancheTele || l.includes('big ?') })
        .toEqual({ ligne: i + 1, ok: true });
    }
  });

  it('n’emploie AUCUNE graisse 800', () => {
    /**
     * Une graisse par RÔLE, pas une par taille — même règle qu'à la Caisse. Le 800 servait
     * exclusivement aux étiquettes en capitales, qui n'existent plus ici. L'écran de salle est
     * exclu : Bebas n'a qu'une graisse, et ses tailles sont un autre registre.
     */
    // ⚠️ L'écran de salle (`DrawTv`, `tv/`) a son propre registre d'affiche, lu à huit mètres.
    const offenders = files.filter((f) => !f.includes('DrawTv') && !f.includes('tournament/tv/') && read(f).includes('fontWeight: 800'));
    expect(offenders).toEqual([]);
  });

  it('le rayon ne dit qu’une chose : « ceci se touche »', () => {
    // Zéro rayon partout ferait glisser « papier réglé » vers le pastiche de journal ; un rayon
    // partout redeviendrait de la décoration. Une seule valeur, et elle porte une information.
    expect(RADIUS_TAP).toBeLessThanOrEqual(8);
  });
});

describe('les chiffres', () => {
  it('`figure` est toujours en chasse fixe et tabulaire', () => {
    // Un score, un chrono ou un rang se comparent en colonne : sans `tabular-nums`, le bloc
    // tremble à chaque rafraîchissement. Même règle que `moneyStyle` à la Caisse.
    const th = { fontMono: 'mono' } as never;
    const s = figure(th, 14);
    expect(s.fontFamily).toBe('mono');
    expect(s.fontVariantNumeric).toBe('tabular-nums');
  });
});

describe('notionWash', () => {
  it('ne produit jamais de `color-mix`', () => {
    /**
     * ⚠️ jsdom ne sait pas parser `color-mix` et **jette en silence** tout raccourci
     * `background` qui en contient : une assertion de test sur ce style serait vide de sens.
     */
    expect(notionWash('daylight', LIVE)).not.toContain('color-mix');
    expect(notionWash('floodlit', LIVE)).not.toContain('color-mix');
  });
});
