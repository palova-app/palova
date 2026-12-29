'use client';
import type { CSSProperties, ReactNode } from 'react';
import { useTheme } from '@/lib/theme/ThemeProvider';
import { tournoiPaper } from '@/lib/tournament/tournamentTheme';

/**
 * **Le seul objet levé d'un écran de la page joueur** : mon match, ma paire, ma place.
 *
 * ⚠️ UN par écran, jamais plus. S'il y en a deux, on est revenu aux cartes empilées que la
 * section a quittées : le verre ne vaut que parce que tout le reste est feuille.
 * ⚠️ Le lavis vient de `tournoiPaper(mode).veil` (un blanc translucide le jour, très dilué la
 * nuit), jamais d'un blanc opaque : la nuit, ce serait un trou dans la page.
 * ⚠️ Rayon de 14 : la seule exception à `RADIUS_TAP`, comme le verre de l'écran de salle
 * (un panneau, pas une commande).
 */
export function Glass({ children, rule, style, label }: {
  children: ReactNode;
  /** Couleur du filet haut : l'état de l'objet (vert en direct…). */
  rule?: string;
  style?: CSSProperties;
  /** Nom accessible de la région. */
  label?: string;
}) {
  const { th } = useTheme();
  const paper = tournoiPaper(th.mode);
  const nuit = th.mode === 'floodlit';
  return (
    <section aria-label={label} style={{
      background: paper.veil,
      backdropFilter: 'blur(20px) saturate(140%)',
      WebkitBackdropFilter: 'blur(20px) saturate(140%)',
      borderRadius: 14,
      boxShadow: `inset 0 0 0 1px ${paper.rule}${rule ? `, inset 0 3px 0 ${rule}` : ''}, ${nuit
        ? '0 24px 60px -40px rgba(0,0,0,0.7)' : '0 24px 60px -40px rgba(12,48,96,0.35)'}`,
      padding: '18px 20px',
      ...style,
    }}>
      {children}
    </section>
  );
}
