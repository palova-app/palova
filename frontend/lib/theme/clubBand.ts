import type { Theme } from './theme';

// Mélange deux couleurs #rrggbb (t = part de la seconde).
function mixHex(a: string, b: string, t: number): string {
  const p = (h: string) => { const x = h.replace('#', '').slice(0, 6); return [0, 2, 4].map((i) => parseInt(x.slice(i, i + 2), 16) || 0); };
  const [ca, cb] = [p(a), p(b)];
  return '#' + ca.map((v, i) => Math.round(v * (1 - t) + cb[i] * t).toString(16).padStart(2, '0')).join('');
}

// Couleur du bandeau : l'accent du club à peine assombri (part `min` de nuit), et davantage
// seulement si le texte blanc n'y serait plus lisible (contraste < 4,5:1 — un accent citron
// ou cyan descend donc plus bas qu'un bleu).
function bandColor(accent: string, min: number): string {
  const lum = (h: string) => {
    const c = [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16) / 255)
      .map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
    return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
  };
  for (let t = min; t < 0.9; t += 0.04) {
    const c = mixHex(accent, '#0c1824', t);
    if (1.05 / (lum(c) + 0.05) >= 4.5) return c;
  }
  return mixHex(accent, '#0c1824', 0.9);
}

export interface ClubBand {
  /** Bas et haut du dégradé. */
  band: string;
  bandTop: string;
  /** Encres posées sur le bandeau. */
  ink: string;
  inkMuted: string;
  /** Voile discret (survol, pastille, filet) : clair la nuit, encre le jour. */
  veil: (alpha: number) => string;
}

/**
 * Le bandeau à la couleur du club : la barre du club (`ClubNav`, hors téléphone) et le bandeau
 * d'accueil de palova.fr (`HomeHero`). Point de passage UNIQUE, pour que les deux gardent la même
 * couleur. Depuis le 2026-12-30 : le JOUR, un pâle teinté de l'accent, texte à l'encre ; la NUIT,
 * l'accent profond, texte blanc (un pâle collé en haut de page éblouirait sur fond sombre).
 */
export function clubBand(th: Pick<Theme, 'mode' | 'accent' | 'text'>): ClubBand {
  if (th.mode === 'floodlit') {
    const band = bandColor(th.accent, 0.3);
    return {
      band, bandTop: mixHex(band, '#ffffff', 0.07),
      ink: '#ffffff', inkMuted: 'rgba(255,255,255,0.86)',
      veil: (a) => `rgba(255,255,255,${a})`,
    };
  }
  return {
    band: mixHex(th.accent, '#ffffff', 0.76), bandTop: mixHex(th.accent, '#ffffff', 0.87),
    ink: th.text, inkMuted: `${th.text}cc`,
    veil: (a) => `rgba(12,24,36,${(a * 0.6).toFixed(3)})`,
  };
}
