// Palette proposée AUX CLUBS. Volontairement distincte d'`ACCENTS` (lib/theme/theme.ts), qui est
// le vocabulaire SÉMANTIQUE du produit : coral = erreur, emerald = succès, apricot = Gestion
// et « Classée », blue = « Niveau », violet = « Catégorie ». Verser les teintes club dans
// `ACCENTS` les injecterait aussi dans les confettis d'onboarding (StepLaunch.tsx) et
// brouillerait ce vocabulaire.
//
// Les 24 teintes sont générées en OKLCH à luminance WCAG imposée, chroma maximale tenue dans
// le gamut sRGB. Elles passent toutes 4,5:1 sur leur encre et 3:1 sur surface sombre — c'est
// __tests__/lib/theme/clubAccents.test.ts qui le garantit, sur la table entière.
//
// Le cran « profond » (luminance ~0,145) reçoit l'encre CLAIRE : c'est le rendu classique
// texte blanc sur couleur. Les trois autres reçoivent l'encre sombre.
// La bande de luminance 0,166-0,206 est absente par construction : c'est la seule où aucune
// des deux encres n'atteint 4,5:1 (cf. INK_CROSSOVER dans lib/theme/theme.ts).

import { ACCENTS, contrastRatio, inkOn, makeTheme } from '@/lib/theme/theme';

export interface ClubAccentShade { hex: string; name: string }
export interface ClubAccentFamily { key: string; label: string; shades: ClubAccentShade[] }

export const CLUB_ACCENT_FAMILIES: ClubAccentFamily[] = [
  { key: 'bleu', label: 'Bleu', shades: [
    { hex: '#096aca', name: 'Bleu profond' },
    { hex: '#3489ec', name: 'Bleu franc' },
    { hex: '#64a8ff', name: 'Bleu vif' },
    { hex: '#a1caff', name: 'Bleu clair' },
  ] },
  { key: 'vert', label: 'Vert', shades: [
    { hex: '#007a3d', name: 'Vert profond' },
    { hex: '#009c4f', name: 'Vert franc' },
    { hex: '#2fbd68', name: 'Vert vif' },
    { hex: '#5ae088', name: 'Vert clair' },
  ] },
  { key: 'or', label: 'Or', shades: [
    { hex: '#816800', name: 'Or profond' },
    { hex: '#a48400', name: 'Or franc' },
    { hex: '#c7a200', name: 'Or vif' },
    { hex: '#efc200', name: 'Or clair' },
  ] },
  { key: 'braise', label: 'Braise', shades: [
    { hex: '#be3e1e', name: 'Braise profond' },
    { hex: '#e15e3f', name: 'Braise franc' },
    { hex: '#ff8162', name: 'Braise vif' },
    { hex: '#ffb5a3', name: 'Braise clair' },
  ] },
  { key: 'prune', label: 'Prune', shades: [
    { hex: '#a2479c', name: 'Prune profond' },
    { hex: '#c265bc', name: 'Prune franc' },
    { hex: '#e384dc', name: 'Prune vif' },
    { hex: '#ffaaf7', name: 'Prune clair' },
  ] },
  { key: 'ardoise', label: 'Ardoise', shades: [
    { hex: '#5c6c7e', name: 'Ardoise profond' },
    { hex: '#78899c', name: 'Ardoise franc' },
    { hex: '#96a8bb', name: 'Ardoise vif' },
    { hex: '#b7c9dd', name: 'Ardoise clair' },
  ] },
];

/** Les 24 teintes à plat, dans l'ordre des familles. */
export const CLUB_ACCENT_HEXES: string[] = CLUB_ACCENT_FAMILIES.flatMap((f) => f.shades.map((s) => s.hex));

/** Nom lisible d'une teinte du catalogue ; null si la teinte est libre (hors catalogue). */
export function clubAccentName(hex: string): string | null {
  const target = hex.trim().toLowerCase();
  for (const f of CLUB_ACCENT_FAMILIES) {
    for (const s of f.shades) if (s.hex === target) return s.name;
  }
  return null;
}

export type AccentWarning = 'INVALID' | 'LOW_CONTRAST' | 'INVISIBLE_ON_SURFACE' | 'LOOKS_LIKE_ERROR';

export interface AccentAudit {
  ok: boolean;
  warnings: AccentWarning[];
  /** Teinte du catalogue la plus proche, toujours renseignée (repli en un clic). */
  nearest: string;
}

/** Libellés affichés sous le champ hex libre. */
export const ACCENT_WARNING_LABELS: Record<AccentWarning, string> = {
  INVALID: "Ce n’est pas une couleur valide (attendu : #rrggbb).",
  LOW_CONTRAST: 'Aucun texte ne sera vraiment lisible sur cette couleur.',
  INVISIBLE_ON_SURFACE: 'Cette couleur se confond avec le fond des cartes.',
  LOOKS_LIKE_ERROR: 'Cette couleur ressemble à la couleur des messages d’erreur.',
};

/** Normalise `#RGB` / `#RRGGBB` / casse libre en `#rrggbb` ; null si invalide. */
function normalizeHex(input: string): string | null {
  const raw = input.trim().toLowerCase();
  const short = /^#([0-9a-f])([0-9a-f])([0-9a-f])$/.exec(raw);
  if (short) return `#${short[1]}${short[1]}${short[2]}${short[2]}${short[3]}${short[3]}`;
  return /^#[0-9a-f]{6}$/.test(raw) ? raw : null;
}

/** Distance euclidienne RVB — suffisante pour « la plus proche du catalogue ». */
function rgbDistance(a: string, b: string): number {
  const parse = (h: string) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
  const [ar, ag, ab] = parse(a);
  const [br, bg, bb] = parse(b);
  return (ar - br) ** 2 + (ag - bg) ** 2 + (ab - bb) ** 2;
}

function nearestCatalogue(hex: string | null): string {
  if (!hex) return ACCENTS.blue;
  let best = CLUB_ACCENT_HEXES[0];
  let bestD = Infinity;
  for (const c of CLUB_ACCENT_HEXES) {
    const d = rgbDistance(hex, c);
    if (d < bestD) { bestD = d; best = c; }
  }
  return best;
}

/**
 * Audit NON BLOQUANT d'une couleur saisie librement. Le club garde le dernier mot : on
 * avertit, on propose la teinte validée la plus proche, on n'interdit pas.
 */
export function auditAccent(input: string): AccentAudit {
  const hex = normalizeHex(input);
  if (!hex) return { ok: false, warnings: ['INVALID'], nearest: nearestCatalogue(null) };

  const warnings: AccentWarning[] = [];

  // 1. La bande morte : ni l'encre claire ni l'encre sombre n'atteint 4,5:1.
  if (contrastRatio(hex, inkOn(hex)) < 4.5) warnings.push('LOW_CONTRAST');

  // 2. L'aplat doit se détacher du fond des cartes DANS LES DEUX THÈMES — sinon un blanc
  //    disparaît en thème clair, un quasi-noir en thème sombre. Seuil 1,35 : la teinte du
  //    catalogue la plus pâle (Vert clair) est à 1,69, le blanc à 1,00, le noir à 1,23.
  const visibility = Math.min(
    contrastRatio(hex, makeTheme('daylight').surface),
    contrastRatio(hex, makeTheme('floodlit').surface),
  );
  if (visibility < 1.35) warnings.push('INVISIBLE_ON_SURFACE');

  // 3. Quasi-copie du coral d'erreur. Seuil volontairement SERRÉ (250 ≈ 9 unités par canal) :
  //    la famille Braise est proposée exprès et doit passer — Braise vif, la plus proche du
  //    coral, est à 490. Au-delà d'un sosie, on n'avertit pas : les bandeaux d'erreur portent
  //    toujours une icône et un libellé, pas seulement une couleur.
  if (rgbDistance(hex, ACCENTS.coral) < 250) warnings.push('LOOKS_LIKE_ERROR');

  return { ok: warnings.length === 0, warnings, nearest: nearestCatalogue(hex) };
}
