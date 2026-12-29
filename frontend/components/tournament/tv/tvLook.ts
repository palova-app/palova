'use client';
import type { CSSProperties } from 'react';
import { useTheme } from '@/lib/theme/ThemeProvider';
import { inkOn } from '@/lib/theme/theme';
import { LIVE, signatureMark } from '@/lib/tournament/tournamentTheme';
import { useTournoiTints } from '@/components/tournament/TournoiPaletteProvider';

/**
 * **Le langage visuel de l'écran de salle : « verre et lumière ».**
 *
 * Retenu le 2026-09-22 parmi trois maquettes (verre et lumière / éditorial suisse / broadcast
 * oblique) après le verdict d'Emil sur la version précédente : « ça ne fait pas moderne ». Un
 * fond de LUMIÈRE (dégradé de maillage bleuté qui dérive lentement, grain léger), des panneaux
 * de VERRE dépoli, une typographie sans empattement très grasse et serrée, UNE couleur.
 *
 * ⚠️ **Tout ce qui se peint sur la télé sort d'ici** — fond, encres, verre, filets, accent. Les
 * deux modes changent ENSEMBLE ; une encre de jour posée sur le fond de nuit disparaît.
 * ⚠️ **Une seule couleur d'accent** : la signature du tournoi. À part elle, seulement le vert du
 * direct (`LIVE`, la couleur « en cours » de tout le produit) et l'or/argent/bronze du podium.
 * ⚠️ La nuit n'est pas un « mode sombre » générique : c'est la même lumière, plus profonde. Emil
 * préfère la brume bleue en journée — le jour reste donc le mode par défaut.
 */
export function useTvLook() {
  const { th } = useTheme();
  const tints = useTournoiTints();
  const night = th.mode === 'floodlit';
  const accent = signatureMark(th.mode, tints.signature);
  return {
    night,
    th,
    accent,
    /** L'encre posée SUR un aplat d'accent. */
    onAccent: inkOn(accent),
    live: LIVE,
    onLive: inkOn(LIVE),
    ink: night ? '#eef4fb' : '#0d1b2c',
    mute: night ? 'rgba(238,244,251,0.62)' : 'rgba(13,27,44,0.56)',
    faint: night ? 'rgba(238,244,251,0.36)' : 'rgba(13,27,44,0.34)',
    line: night ? 'rgba(238,244,251,0.10)' : 'rgba(13,27,44,0.09)',
    /** Le fond d'un pavé de score perdant, d'une puce neutre. */
    chip: night ? 'rgba(238,244,251,0.08)' : 'rgba(13,27,44,0.06)',
    base: night ? '#07121f' : '#e7eff9',
    glass: night ? 'rgba(255,255,255,0.055)' : 'rgba(255,255,255,0.6)',
    glassBorder: night ? 'rgba(255,255,255,0.11)' : 'rgba(255,255,255,0.92)',
    glassShadow: night
      ? '0 40px 90px -50px rgba(0,0,0,0.8)'
      : '0 34px 80px -46px rgba(12,48,96,0.38)',
    font: th.fontUI,
    mono: th.fontMono,
  };
}

export type TvLook = ReturnType<typeof useTvLook>;

/** Un panneau de verre dépoli. */
export function glass(l: TvLook, radius = 28): CSSProperties {
  return {
    background: l.glass,
    backdropFilter: 'blur(26px) saturate(140%)',
    WebkitBackdropFilter: 'blur(26px) saturate(140%)',
    border: `1px solid ${l.glassBorder}`,
    borderRadius: radius,
    boxShadow: l.glassShadow,
  };
}

/**
 * Un texte d'affiche : sans empattement, très gras, interlettrage SERRÉ — c'est ce serrage qui
 * fait « moderne » à cette taille, pas la graisse seule.
 */
export function display(l: TvLook, size: number, weight = 800): CSSProperties {
  return {
    fontFamily: l.font, fontSize: size, fontWeight: weight,
    letterSpacing: `${-Math.min(0.045, 0.012 + size / 4000) * size}px`,
    lineHeight: 1.02, color: l.ink,
  };
}

/** Un chiffre : chasse fixe par `tabular-nums`, sans la police mono (trop « code » à cette taille). */
export function digits(l: TvLook, size: number, weight = 700): CSSProperties {
  return { ...display(l, size, weight), fontVariantNumeric: 'tabular-nums' };
}

/** Un petit libellé courant. */
export function label(l: TvLook, size = 18, weight = 500): CSSProperties {
  return { fontFamily: l.font, fontSize: size, fontWeight: weight, color: l.mute, letterSpacing: 0 };
}
