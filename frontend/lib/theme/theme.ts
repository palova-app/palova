// theme.ts — Palova design system ported to the real app.
// Two directions: "floodlit" (dark, night-match) and "daylight" (light, paper).
// Fonts are loaded by next/font (see app/layout.tsx) and exposed as CSS vars.

import type { CSSProperties } from 'react';

export type ThemeMode = 'floodlit' | 'daylight';

// Geist sur tout le site : titres + UI en Geist Sans, données en Geist Mono.
// Righteous (--font-brand) en touche ponctuelle : libellé Club-house de la nav.
const FONT_DISPLAY = 'var(--font-ui), -apple-system, system-ui, sans-serif';
const FONT_UI = 'var(--font-ui), -apple-system, system-ui, sans-serif';
const FONT_MONO = 'var(--font-mono), ui-monospace, monospace';
const FONT_BRAND = 'var(--font-brand), var(--font-ui), sans-serif';

export type TitleFontKey = 'sport' | 'classique' | 'neon' | 'ronde';

/**
 * Couples de polices proposés aux clubs. PORTÉE VOLONTAIREMENT ÉTROITE : seuls `fontTitle`
 * et `fontBrand` changent. `fontUI`, `fontMono` et `fontDisplay` ne bougent JAMAIS — la
 * grille de réservation, les prix et les tableaux restent en Geist.
 *
 * `fontDisplay` en particulier n'est PAS réservé aux titres malgré son nom : il porte aussi
 * des montants en euros (app/admin/encaissement/page.tsx, app/admin/caisse/page.tsx). Le
 * détourner mettrait la caisse du club en police décorative — d'où ce jeton distinct,
 * appliqué explicitement à une liste fermée de surfaces publiques.
 *
 * Le back-office reste entièrement en Geist : la police du club s'adresse aux joueurs.
 */
export const TITLE_FONTS: Record<TitleFontKey, { title: string; brand: string; label: string }> = {
  sport:     { title: FONT_UI, brand: FONT_BRAND, label: 'Sport' },
  classique: { title: 'var(--font-fraunces), Georgia, serif', brand: 'var(--font-fraunces), Georgia, serif', label: 'Classique' },
  neon:      { title: 'var(--font-bebas), Impact, sans-serif', brand: 'var(--font-bebas), Impact, sans-serif', label: 'Néon' },
  ronde:     { title: 'var(--font-outfit), var(--font-ui), sans-serif', brand: 'var(--font-outfit), var(--font-ui), sans-serif', label: 'Ronde' },
};

// Curated accent options. `blue` = Palova brand primary, `apricot` = warm accent.
export const ACCENTS = {
  blue: '#096aca',
  lime: '#d6ff3f',
  cyan: '#46e6d0',
  coral: '#ff7a4d',
  violet: '#bda6ff',
  apricot: '#ef9f6a',
  emerald: '#34b27b',
} as const;

export type AccentKey = keyof typeof ACCENTS;

/**
 * La teinte des TOURNOIS (agenda, cartes, page du tournoi) : un bleu nuit.
 * ⚠️ Choisie par Emil le 2026-09-30 sur nuancier, après l'abricot (trop orange), un or et un
 * indigo refusés. Point de passage unique : ne plus écrire `ACCENTS.apricot` pour un tournoi.
 * ⚠️ Trop sombre pour le mode nuit (invisible sur fond sombre) : passer par `tournamentTint(mode)`
 * dès qu'on connaît le mode, qui rend le jumeau clair la nuit.
 */
export const TOURNAMENT_TINT = '#1e3a5f';
export const TOURNAMENT_TINT_NIGHT = '#7fa6d6';
export function tournamentTint(mode?: ThemeMode): string {
  return mode === 'floodlit' ? TOURNAMENT_TINT_NIGHT : TOURNAMENT_TINT;
}

/**
 * Teinte « soldé » — APLATS SEULEMENT : lavis de tuile réglée, bordure, remplissage de jauge,
 * pastille pleine. Le TEXTE, lui, prend `th.settled` (le vert vif ne fait que 2,7:1 sur blanc).
 * ⚠️ Vivait dans `components/admin/PaymentDots.tsx` sous le nom `SETTLED_COLOR` : un composant
 * ne doit pas être la source de vérité d'une couleur — six fichiers l'importaient de là.
 */
export const SETTLED_TINT = ACCENTS.emerald;

/**
 * Teinte « dû / impayé » — APLATS SEULEMENT, pendant exact de `SETTLED_TINT` : part de barre,
 * lavis, bordure, point. Le TEXTE prend `th.due` (le corail ne fait que 2,58:1 sur blanc).
 * ⚠️ Exister sous un NOM est ce qui la distingue d'une encre : `caisseTypography.test.ts`
 * interdit `color: ACCENTS.coral` dans les surfaces d'argent, et ne peut pas deviner qu'une
 * part de graphe porte une propriété nommée `color` tout en étant un aplat.
 */
export const DUE_TINT = ACCENTS.coral;

/**
 * Teintes de REPÉRAGE des groupes de navigation — distinctes des ACCENTS (jetons
 * sémantiques) et de l'accent choisi par le club : ce sont des couleurs sourdes, faites
 * pour être portées par un point de 8 px et un titre de rubrique en capitales, jamais
 * par un bouton. Servent la barre de gauche de l'admin (une teinte par section) et les
 * rubriques du centre d'aide (HELP_TINTS), pour que les deux listes de titres colorés
 * se lisent comme un même produit.
 * ⚠️ Toute teinte ajoutée doit passer `__tests__/helpTints.test.ts` (4,5:1 dans les 2 modes).
 */
export const NAV_TINTS = {
  quotidien: '#5e93da',
  jeu: '#e6a93c',
  communaute: '#2bb6a3',
  finances: '#5bbd6e',
  configuration: '#9b8cf0',
} as const;

/**
 * Assombrit (factor<1) ou éclaircit (>1) une couleur hex #rrggbb. Sert à rendre un
 * texte teinté lisible sur fond clair sans perdre la teinte (titres de section de la
 * sidebar admin, kickers des cartes de la fiche membre).
 */
export function shade(hex: string, factor: number): string {
  const n = parseInt(hex.replace('#', ''), 16);
  const ch = (shift: number) => Math.max(0, Math.min(255, Math.round(((n >> shift) & 255) * factor)));
  return `#${((1 << 24) | (ch(16) << 16) | (ch(8) << 8) | ch(0)).toString(16).slice(1)}`;
}

/**
 * Aplatit `fg` posé à `alpha` sur `bg`, en hex opaque. Sert à MESURER le contraste d'une encre
 * sur un lavis (`${SETTLED_TINT}14` = 8 % sur la surface), ce qu'aucune formule ne peut faire
 * sur une couleur en alpha. Les deux arguments doivent être des hex #rrggbb opaques.
 */
export function blend(fg: string, bg: string, alpha: number): string {
  const f = parseInt(fg.replace('#', ''), 16);
  const b = parseInt(bg.replace('#', ''), 16);
  const a = Math.max(0, Math.min(1, alpha));
  const ch = (shift: number) =>
    Math.round((((f >> shift) & 255) * a) + (((b >> shift) & 255) * (1 - a)));
  return `#${((1 << 24) | (ch(16) << 16) | (ch(8) << 8) | ch(0)).toString(16).slice(1)}`;
}

/**
 * Encre lisible d'une teinte de repérage (NAV_TINTS, HELP_TINTS) : assombrie en mode clair,
 * couleur d'origine en sombre. Point de passage UNIQUE — c'est ce facteur qui garantit les
 * 4,5:1 vérifiés par `__tests__/helpTints.test.ts`, le recopier le ferait dériver.
 */
export function tintInk(mode: ThemeMode, tint: string): string {
  return mode === 'daylight' ? shade(tint, 0.55) : tint;
}

/** Luminance relative WCAG d'un hex #rrggbb (0 = noir, 1 = blanc). */
export function relativeLuminance(hex: string): number {
  const h = hex.replace('#', '');
  const r = parseInt(h.slice(0, 2), 16) / 255;
  const g = parseInt(h.slice(2, 4), 16) / 255;
  const b = parseInt(h.slice(4, 6), 16) / 255;
  const lin = (c: number) => (c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4));
  return 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
}

/** Rapport de contraste WCAG entre deux hex (1 = identiques, 21 = noir sur blanc). */
export function contrastRatio(a: string, b: string): number {
  const [hi, lo] = [relativeLuminance(a), relativeLuminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}

export const INK_DARK = '#15140f';
export const INK_LIGHT = '#f7f6f0';

/**
 * Luminance où les deux encres se valent. Le seuil historique était 0,45, ce qui n'est PAS
 * le point d'égalité : entre 0,185 et 0,45, `inkOn` rendait l'encre la MOINS lisible
 * (apricot à 1,97:1, coral 2,38, emerald 2,49, bleu de marque 2,91 — minimum WCAG 4,5).
 * Au point de bascule exact, le meilleur contraste atteignable avec deux encres fixes est
 * 4,127:1 : c'est le plancher. Les seuils 4,5 ne sont donc atteignables que hors de la bande
 * de luminance 0,166–0,206, qui est pour cette raison exclue du catalogue de teintes proposé
 * aux clubs (cf. lib/theme/clubAccents.ts).
 */
export const INK_CROSSOVER = 0.185;

/** Encre lisible pour un texte/une icône posés sur un aplat d'accent. */
export function inkOn(hex: string): string {
  return relativeLuminance(hex) > INK_CROSSOVER ? INK_DARK : INK_LIGHT;
}

/**
 * L'accent du club rendu LISIBLE en texte (liens, montants, icônes) sur les fonds du thème.
 *
 * ⚠️ L'accent est choisi pour être un APLAT : le lime d'origine (#d6ff3f) fait 1,15:1 sur une
 * carte claire, donc tout lien écrit dans cette couleur était invisible (recette du 2026-12-27).
 * On garde la teinte et on ne fait que l'assombrir (jour) ou l'éclaircir (nuit), juste assez pour
 * tenir 4,5:1 sur le fond le plus défavorable. Un accent déjà lisible ressort INCHANGÉ.
 */
export function readableAccent(accent: string, mode: ThemeMode, backgrounds: string[]): string {
  if (!/^#[0-9a-f]{6}$/i.test(accent)) return accent;
  const toward = mode === 'daylight' ? '#000000' : '#ffffff';
  for (let step = 0; step <= 50; step++) {
    const candidate = step === 0 ? accent : blend(toward, accent, step / 50);
    if (backgrounds.every((bg) => contrastRatio(candidate, bg) >= 4.5)) return candidate;
  }
  return toward;
}

export interface Theme {
  mode: ThemeMode;
  accent: string;
  /**
   * L'accent en TEXTE ou en icône sur un fond neutre. `accent` reste la couleur des aplats,
   * bordures et jauges ; sur un aplat d'accent, le texte est `onAccent`.
   */
  accentInk: string;
  onAccent: string;
  accentWarm: string;
  neon: boolean;
  fontDisplay: string;
  fontUI: string;
  fontMono: string;
  fontBrand: string;
  /** Police des TITRES publics du club (choisie par le club). Jamais l'UI ni les données. */
  fontTitle: string;
  canvas: string;
  bg: string;
  bgElev: string;
  surface: string;
  surface2: string;
  surfaceHi: string;
  line: string;
  lineStrong: string;
  text: string;
  textMute: string;
  textFaint: string;
  takenBg: string;
  takenText: string;
  ink: string;
  statusDark: boolean;
  shadow: string;
  shadowSoft: string;
  glow: string;
  /** Rouge d'erreur/danger lisible dans les 2 thèmes (texte sur fond neutre). */
  danger: string;
  /** Vert de succès/confirmation. */
  success: string;
  /** Vert de succès LISIBLE en texte sur fond neutre (le vert vif success sert aux fonds/jauges). */
  successInk: string;
  /** Orange d'avertissement (ex. facturation à régulariser) — attention sans être bloquant. */
  warning: string;
  /**
   * Encre « soldé » de la caisse (montant réglé, ✓, statut). Les APLATS, lavis, bordures et
   * remplissages de jauge gardent `SETTLED_TINT` : ici c'est du TEXTE, et le vert vif y tombe
   * à 2,7:1 sur blanc — le seuil est 4,5:1.
   * ⚠️ Le sens ne repose JAMAIS sur cette couleur seule : il y a toujours le ✓ ou le mot
   * « Soldé » à côté. Un club peut choisir un accent vert (`clubAccents.ts`), et « sélectionné »
   * ressemblerait alors à « réglé ». Ne pas retirer le glyphe « puisque c'est déjà vert ».
   */
  settled: string;
  /**
   * Encre « reste dû » de la caisse. Même valeur que `danger` aujourd'hui, mais jeton DISTINCT :
   * devoir de l'argent n'est pas une erreur — le dépassement de plafond et « Facturer l'absence »
   * restent `danger`, et `grep th.due` doit dire où vit l'argent.
   * ⚠️ ENCRE seulement : les aplats « dû » gardent `ACCENTS.coral` (cf. `dangerBanner`, `FacetChip`).
   */
  due: string;
}

export type BackgroundTint = 'brume' | 'sable' | 'neige' | 'sauge' | 'lavande' | 'terre' | 'ardoise';

/**
 * **L'ambiance par défaut depuis le 2026-09-23 : « brume »**, le papier bleuté du tournoi étendu
 * à tout le site (décision d'Emil : « j'aime bien cette couleur, on peut la garder partout »).
 * ⚠️ Point de passage UNIQUE du défaut côté client — `makeTheme` sans ambiance, une ambiance
 * inconnue, la page « site fermé » et le bouton de réinitialisation de l'admin la lisent ici.
 * Le défaut serveur (colonne `Club.backgroundTint`) doit rester le même.
 */
export const DEFAULT_BACKGROUND_TINT: BackgroundTint = 'brume';

/** Les 10 neutres qu'une ambiance redéfinit. Le reste du thème (line, lineStrong, takenBg,
 *  ombres, danger/success/warning) est indépendant de l'ambiance et ne bouge pas : ce sont
 *  des couleurs en alpha ou des jetons sémantiques. */
interface TintNeutrals {
  canvas: string; bg: string; bgElev: string; surface: string; surface2: string; surfaceHi: string;
  text: string; textMute: string; textFaint: string; takenText: string;
}

/**
 * Une ambiance définit les neutres des DEUX modes — ce n'est pas un cinquième fond posé à
 * côté de clair/sombre, puisque le joueur bascule le thème quand il veut.
 *
 * Génération : l'échelle de luminance WCAG de « sable » (le thème historique) est conservée
 * EXACTEMENT ; seules la teinte et la chroma changent, en OKLCH. Les contrastes sont donc
 * préservés par construction — et __tests__/lib/theme/theme.test.ts le vérifie sur les 8 couples.
 */
export const BACKGROUND_TINTS: Record<BackgroundTint, Record<ThemeMode, TintNeutrals>> = {
  /**
   * ⚠️ **Le JOUR est tiré du papier du tournoi** (`TV_BAND_STOPS` de `tournamentTheme.ts`) :
   * fond = l'arrêt du milieu, surélevé = l'arrêt clair, encre ardoise `#1e2a38`.
   * ⚠️ **La NUIT est un bleu nuit plus profond que le papier de nuit du tournoi** : posé tel quel
   * (`#1d2937`), il était plus clair que les quatre autres ambiances et faisait tomber sous 4,5:1
   * les encres qui s'écrivent dessus sur TOUT le site — le vert « réglé » et le rouge « dû » de la
   * caisse, les couleurs de tournoi, les accents de club. Les gardes de `moneyTones`,
   * `tournamentPalette` et `clubAccents` l'ont attrapé. Elle ne suit pas la génération OKLCH
   * des quatre autres : ce sont ces gardes qui la tiennent.
   */
  brume: {
    daylight: { canvas: '#d3e0ee', bg: '#e5edf6', bgElev: '#eef3f9', surface: '#fbfdff', surface2: '#eaf1f8', surfaceHi: '#dfe8f2', text: '#1e2a38', textMute: '#56616e', textFaint: '#8f9aa7', takenText: '#a4b0bd' },
    floodlit: { canvas: '#050a11', bg: '#0d151e', bgElev: '#121b25', surface: '#141d27', surface2: '#1a2531', surfaceHi: '#222e3b', text: '#e9eff7', textMute: '#a3adba', textFaint: '#6b7684', takenText: '#5a6573' },
  },
  sable: {
    daylight: { canvas: '#e7e3d8', bg: '#f1eee5', bgElev: '#f7f5ee', surface: '#ffffff', surface2: '#f4f1e8', surfaceHi: '#ece9df', text: '#181510', textMute: '#6d6a5d', textFaint: '#a4a092', takenText: '#b4b0a2' },
    floodlit: { canvas: '#0a0a0a', bg: '#131312', bgElev: '#1a1a18', surface: '#1c1c1a', surface2: '#232321', surfaceHi: '#2b2b28', text: '#f4f3ec', textMute: '#a5a499', textFaint: '#6e6d63', takenText: '#5f5e55' },
  },
  neige: {
    daylight: { canvas: '#e0e4e7', bg: '#ebeff2', bgElev: '#f2f5f9', surface: '#fefefe', surface2: '#eef1f5', surfaceHi: '#e6e9ed', text: '#141517', textMute: '#696a6b', textFaint: '#9fa0a2', takenText: '#adb1b4' },
    floodlit: { canvas: '#080b0d', bg: '#111316', bgElev: '#181b1d', surface: '#1a1d1f', surface2: '#212326', surfaceHi: '#292b2e', text: '#f1f3f5', textMute: '#a2a4a5', textFaint: '#6b6d6e', takenText: '#5b5e61' },
  },
  /**
   * Sauge (vert doux) et Lavande (violet doux) — ajoutées le 2026-09-23 parce que Brume et Ardoise
   * se ressemblaient trop : le catalogue n'avait ni vert ni violet. Même échelle de clarté que les
   * autres (nuit calée sur Ardoise), tenue par les mêmes gardes de contraste.
   */
  sauge: {
    daylight: { canvas: '#d8e6dc', bg: '#e6f0e8', bgElev: '#eff6f1', surface: '#fdfefd', surface2: '#ebf3ed', surfaceHi: '#e0ebe3', text: '#131814', textMute: '#636b65', textFaint: '#9aa39c', takenText: '#a9b5ac' },
    floodlit: { canvas: '#050b07', bg: '#0c140f', bgElev: '#131b16', surface: '#151d18', surface2: '#1b241e', surfaceHi: '#232c26', text: '#eef5f0', textMute: '#9fa7a1', textFaint: '#69716b', takenText: '#56625a' },
  },
  lavande: {
    daylight: { canvas: '#e2def0', bg: '#edeaf8', bgElev: '#f4f2fc', surface: '#fefeff', surface2: '#f0eefa', surfaceHi: '#e7e4f3', text: '#16141b', textMute: '#6a6773', textFaint: '#a09da9', takenText: '#b1adbe' },
    floodlit: { canvas: '#09070f', bg: '#121019', bgElev: '#191720', surface: '#1b1923', surface2: '#22202a', surfaceHi: '#2a2832', text: '#f3f1f8', textMute: '#a4a2ab', textFaint: '#6d6b74', takenText: '#5e5a69' },
  },
  terre: {
    daylight: { canvas: '#f0dfda', bg: '#fbebe5', bgElev: '#fef2ee', surface: '#fefefe', surface2: '#feeee8', surfaceHi: '#f6e5e0', text: '#1a1413', textMute: '#706966', textFaint: '#a69e9c', takenText: '#bcaca7' },
    floodlit: { canvas: '#110805', bg: '#1b100d', bgElev: '#231814', surface: '#251916', surface2: '#2c211c', surfaceHi: '#352824', text: '#faf1ee', textMute: '#a9a29f', textFaint: '#726b69', takenText: '#695a56' },
  },
  ardoise: {
    daylight: { canvas: '#d9e5ee', bg: '#e4eff9', bgElev: '#eef6fe', surface: '#fefefe', surface2: '#e7f2fd', surfaceHi: '#dfebf4', text: '#121519', textMute: '#666a6f', textFaint: '#9ba0a5', takenText: '#a7b1bb' },
    floodlit: { canvas: '#040a11', bg: '#0c141a', bgElev: '#131b21', surface: '#151c23', surface2: '#1b242b', surfaceHi: '#232b33', text: '#eef4f9', textMute: '#9fa4a9', textFaint: '#696d72', takenText: '#555f67' },
  },
};

/** Libellés admin des ambiances, dans l'ordre d'affichage. */
export const BACKGROUND_TINT_DEFS: { key: BackgroundTint; label: string }[] = [
  { key: 'brume', label: 'Brume' },
  { key: 'sable', label: 'Sable' },
  { key: 'neige', label: 'Neige' },
  { key: 'sauge', label: 'Sauge' },
  { key: 'lavande', label: 'Lavande' },
  { key: 'terre', label: 'Terre' },
  { key: 'ardoise', label: 'Ardoise' },
];

interface MakeThemeOpts {
  accent?: string;
  neon?: boolean;
  tint?: BackgroundTint;
  titleFont?: TitleFontKey;
}

export function makeTheme(mode: ThemeMode, opts: MakeThemeOpts = {}): Theme {
  const accent = opts.accent || ACCENTS.blue;
  const onAccent = inkOn(accent);
  const neon = opts.neon !== false;
  const n = (BACKGROUND_TINTS[opts.tint as BackgroundTint] ?? BACKGROUND_TINTS[DEFAULT_BACKGROUND_TINT])[mode];
  const accentInk = readableAccent(accent, mode, [n.bg, n.bgElev, n.surface, n.surface2, n.surfaceHi]);
  const fonts = TITLE_FONTS[opts.titleFont as TitleFontKey] ?? TITLE_FONTS.sport;

  if (mode === 'daylight') {
    return {
      mode, accent, accentInk, onAccent, accentWarm: ACCENTS.apricot, neon: false,
      fontDisplay: FONT_DISPLAY, fontUI: FONT_UI, fontMono: FONT_MONO, fontTitle: fonts.title, fontBrand: fonts.brand,
      canvas: n.canvas,
      bg: n.bg,
      bgElev: n.bgElev,
      surface: n.surface,
      surface2: n.surface2,
      surfaceHi: n.surfaceHi,
      line: 'rgba(24,21,14,0.10)',
      lineStrong: 'rgba(24,21,14,0.20)',
      text: n.text,
      textMute: n.textMute,
      textFaint: n.textFaint,
      takenBg: 'rgba(24,21,14,0.045)',
      takenText: n.takenText,
      ink: n.text,
      statusDark: false,
      shadow: '0 1px 2px rgba(24,21,14,0.05), 0 8px 28px rgba(24,21,14,0.07)',
      shadowSoft: '0 1px 3px rgba(24,21,14,0.06)',
      glow: 'none',
      danger: '#b23c17',
      success: '#22c55e',
      successInk: '#1c7a4f',
      warning: '#e8804f',
      // ⚠️ `#1a7048` et non `#1c7a4f` (successInk) : ce dernier tombe à 4,36:1 sur `surfaceHi`
      // (#ece9df, l'ambiance Sable), sous le seuil. Celui-ci tient 4,98:1 sur les 16 fonds clairs.
      settled: '#1a7048',
      due: '#b23c17',
    };
  }

  // floodlit (dark)
  return {
    mode, accent, accentInk, onAccent, accentWarm: ACCENTS.apricot, neon,
    fontDisplay: FONT_DISPLAY, fontUI: FONT_UI, fontMono: FONT_MONO, fontTitle: fonts.title, fontBrand: fonts.brand,
    canvas: n.canvas,
    bg: n.bg,
    bgElev: n.bgElev,
    surface: n.surface,
    surface2: n.surface2,
    surfaceHi: n.surfaceHi,
    line: 'rgba(255,255,255,0.08)',
    lineStrong: 'rgba(255,255,255,0.15)',
    text: n.text,
    textMute: n.textMute,
    textFaint: n.textFaint,
    takenBg: 'rgba(255,255,255,0.035)',
    takenText: n.takenText,
    ink: n.bg,
    statusDark: true,
    shadow: '0 2px 6px rgba(0,0,0,0.4), 0 20px 50px rgba(0,0,0,0.45)',
    shadowSoft: '0 1px 3px rgba(0,0,0,0.4)',
    glow: '0 0 0 1px rgba(214,255,63,0.0)',
    danger: ACCENTS.coral,
    success: '#22c55e',
    successInk: ACCENTS.emerald,
    warning: '#e8804f',
    // En mode sombre les teintes vives SONT les bonnes encres (6,3:1 et 5,5:1 sur les fonds
    // nuit) — c'est en mode CLAIR qu'elles échouaient, et nulle part ailleurs.
    settled: ACCENTS.emerald,
    due: ACCENTS.coral,
  };
}

/**
 * Ombre des cartes posées DANS un rail défilant (`AgendaRail`, offres, agenda des amis).
 * Un scroller (`overflow-x:auto` ⇒ `overflow-y:auto`) clippe à ras de sa padding-box : une
 * ombre profonde (`th.shadow`, `cardStyle`) y est tranchée net et ne se lit plus comme une
 * ombre mais comme un APLAT GRIS à bord franc dans la gouttière — d'autant plus visible que
 * le rail vit dans une carte blanche (« Prochains events »). Élargir le padding du rail ne
 * sauve rien : le rail doit rester clippé au bord de son hôte pour que les cartes glissent
 * sous l'arrondi. La sortie est donc une ombre COURTE, qui tient dans le padding du rail.
 * Registre volontairement discret : une carte dans une carte n'a pas la profondeur d'une
 * carte de premier niveau.
 */
export function railCardShadow(th: Theme): string {
  return th.mode === 'floodlit'
    ? `0 1px 3px rgba(0,0,0,0.42), 0 3px 9px rgba(0,0,0,0.34), inset 0 0 0 1px ${th.line}`
    : '0 1px 2px rgba(24,21,14,0.05), 0 3px 9px rgba(24,21,14,0.07)';
}

/**
 * Ombre de carte qui s'efface devant celle du rail hôte. Toute carte susceptible d'atterrir
 * dans un rail passe son ombre normale ici : hors rail elle la garde, dans un rail la variable
 * `--pl-card-shadow` (posée par le rail) prend le dessus, sans que le rail ait à connaître ses
 * enfants ni les cartes à savoir où elles sont montées.
 */
export function cardShadow(fallback: string): string {
  return `var(--pl-card-shadow, ${fallback})`;
}

/**
 * Piste d'une jauge/barre de progression (niveau, remplissage, quota, timer…).
 * `th.surface2`/`th.surfaceHi`/`th.line` seuls sont quasi invisibles posés sur une
 * carte claire (daylight : les deux tons sont à quelques points de luminosité l'un
 * de l'autre) — on garde un fond léger mais on ajoute un liseré net (`lineStrong`)
 * qui définit le bord de la piste dans les deux thèmes. `radius` = 999 (pilule) par
 * défaut ; passer 0 pour une piste droite (ex. barre de timer pleine largeur).
 */
export function gaugeTrack(th: Theme, height: number, radius = 999, bg = th.surface2): CSSProperties {
  return {
    height,
    borderRadius: radius,
    background: bg,
    boxShadow: `inset 0 0 0 1px ${th.lineStrong}`,
    overflow: 'hidden',
  };
}

/**
 * ── Typographie de la caisse ────────────────────────────────────────────────────────────
 *
 * Une seule règle à retenir : **un montant s'écrit d'UNE façon**. Avant ces helpers, le même
 * objet — un montant en euros — prenait sept écritures selon l'endroit (19/600, 14/800,
 * 12/400, 11,5, 13/700, 30/800…), dont deux SANS `tabular-nums`, précisément là où deux
 * chiffres sont empilés pour être comparés.
 *
 * L'échelle de la caisse, en 6 crans + 1 micro :
 *   11    micro   intérieur de tuile (184 px), badges, pastilles
 *   11    kicker  libellés en capitales (voir `kicker`)
 *   12,5  sm      méta, actions discrètes, boutons secondaires
 *   14    md      corps UI, noms, moyens de paiement, montant de ligne
 *   17    lg      titre de carte, bandeau d'état
 *   22    xl      montant secondaire (KPI, modale)
 *   30    display LE montant à annoncer
 *   34    h1      titre de page (voir `adminH1`)
 *
 * ⚠️ Une graisse par RÔLE, pas par taille : à 14 px il faut 600 (libellé) et 700 (montant,
 * bouton). Ce qui a disparu, c'est le 800.
 * ⚠️ Deux valeurs de `letterSpacing` en tout : 0,5 pour les capitales, -0,5 pour les gros
 * nombres. Rien d'autre.
 */
export type MoneySize = 'display' | 'xl' | 'md' | 'inline';
export type MoneyTone = 'due' | 'settled' | 'neutral' | 'mute';

const MONEY_SIZES: Record<MoneySize, { fontSize: number; fontWeight: number; letterSpacing?: number }> = {
  display: { fontSize: 30, fontWeight: 700, letterSpacing: -0.5 },
  xl: { fontSize: 22, fontWeight: 700, letterSpacing: -0.5 },
  md: { fontSize: 14, fontWeight: 700 },
  // `inline` = un montant pris DANS une phrase (« Payé 9,50 € sur 38 € », « · 38 € ») : il ne
  // grossit pas et ne passe pas en 700, sinon il crève la phrase qui le porte. Il hérite même
  // sa taille du texte autour — seul `tabular-nums` lui est ajouté, pour que deux montants
  // empilés s'alignent.
  inline: { fontSize: 0, fontWeight: 0 },
};

/**
 * LE montant. Toujours tabulaire, toujours `fontDisplay`.
 * ⚠️ `fontDisplay` et non `fontUI` : les deux rendent la même police aujourd'hui (même chaîne
 * CSS), donc zéro pixel change — mais c'est le contrat documenté en tête de ce fichier
 * (« fontDisplay porte des montants en euros dans la caisse ») et gardé par `theme.test.ts`.
 */
export function moneyStyle(th: Theme, size: MoneySize, tone: MoneyTone = 'neutral'): CSSProperties {
  const color = tone === 'due' ? th.due : tone === 'settled' ? th.settled : tone === 'mute' ? th.textMute : th.text;
  const base: CSSProperties = { fontFamily: th.fontDisplay, fontVariantNumeric: 'tabular-nums', color };
  if (size === 'inline') return base;
  const { fontSize, fontWeight, letterSpacing } = MONEY_SIZES[size];
  return { ...base, fontSize, fontWeight, ...(letterSpacing != null ? { letterSpacing } : {}) };
}

/**
 * Libellé en capitales qui coiffe un bloc (« ENCAISSÉ », « À ENCAISSER D'ABORD »,
 * « ENCAISSEMENTS »). Point de passage UNIQUE : il en existait trois écritures, à 0,4 / 0,5 /
 * 0.08em d'interlettrage, pour exactement le même geste.
 * ⚠️ Ne pose ni `lineHeight` ni `padding` : `QUEUE_TOP_OFFSET` (QueueList.tsx) dérive à la main
 * de la hauteur des en-têtes de la file — les fixer ici désalignerait les deux colonnes.
 */
export function kicker(th: Theme): CSSProperties {
  return {
    fontFamily: th.fontUI,
    fontSize: 11,
    fontWeight: 700,
    letterSpacing: 0.5,
    textTransform: 'uppercase',
    color: th.textMute,
  };
}

/** Titre de page du back-office. Codifie l'existant (34/600/-0,5), déjà identique sur 9 pages. */
export function adminH1(th: Theme): CSSProperties {
  return { fontFamily: th.fontDisplay, fontWeight: 600, fontSize: 34, letterSpacing: -0.5, margin: 0, color: th.text };
}

/** Bandeau d'alerte/erreur : lavis coral + texte danger lisible dans les 2 thèmes. */
export function dangerBanner(th: Theme): CSSProperties {
  return {
    background: `${ACCENTS.coral}1f`,
    color: th.danger,
    boxShadow: `inset 0 0 0 1px ${ACCENTS.coral}55`,
    borderRadius: 10,
    padding: '10px 12px',
    fontFamily: th.fontUI,
    fontSize: 13.5,
    fontWeight: 600,
  };
}

/**
 * Échelle des calques flottants. Les valeurs divergeaient (50, 60, 65, 95, 120, 200) et la
 * confirmation d'abandon de saisie (DialogShell) s'ouvrait sous le dialogue qui l'appelait.
 * Le menu de MarkTable (65) garde sa valeur propre, il ne coexiste avec aucun de ces calques.
 *
 * ⚠️ `SheetShell` (120) N'EST PLUS isolé de cette échelle depuis que `DateField`/`TimeField`
 * rendent leur popup en portail (`useAnchoredPopup`) : `MatchAlertSheet` monte un `DateField`
 * À L'INTÉRIEUR d'un `SheetShell`. `popover` (130) existe pour ces deux popups précisément
 * parce que `menu` (110) tomberait SOUS `SheetShell` — le calendrier peindrait derrière le
 * voile de la feuille, et un tap dessus fermerait la feuille au lieu de choisir une date.
 */
export const Z = { dialog: 100, menu: 110, popover: 130, confirm: 150, gate: 200 } as const;
