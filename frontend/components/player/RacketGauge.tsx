'use client';
import { useTheme } from '@/lib/theme/ThemeProvider';
import { Icon } from '@/components/ui/Icon';

export const RACKET_GAUGE_MAX = 8;

/** Jauge de 8 raquettes, *n* pleines — le seul emprunt visuel à l'affiche d'origine.
 *  Sert la grille `/niveaux`. Les mascottes de palier ont été retirées le 2026-09-30 (Emil :
 *  « je n'aime pas ces figurines ») — ne pas les ressortir. « Mon niveau » n'a plus
 *  aucun dessin : le chiffre suffit.
 *  ⚠️ Décorative à l'œil, mais elle PORTE l'intensité du palier : d'où `role="img"` et un nom
 *  accessible, sans quoi un lecteur d'écran n'entend que le numéro. */
export function RacketGauge({ level, size = 13, gap = 2 }: { level: number; size?: number; gap?: number }) {
  const { th } = useTheme();
  return (
    <div role="img" aria-label={`${level} raquettes sur ${RACKET_GAUGE_MAX}`} style={{ display: 'flex', gap }}>
      {Array.from({ length: RACKET_GAUGE_MAX }, (_, i) => (
        <Icon key={i} name="racket" size={size} color={i < level ? th.accentInk : th.lineStrong} />
      ))}
    </div>
  );
}
