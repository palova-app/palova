'use client';
import { CSSProperties, ReactNode } from 'react';
import { useTheme } from '@/lib/theme/ThemeProvider';
import { shade, tintInk, Theme } from '@/lib/theme/theme';

/**
 * Langage commun des cartes du cockpit fiche membre : une teinte par carte (vocabulaire
 * des sections de la sidebar admin), kicker « tiret + petites capitales » à la place des
 * gros titres, surface à ombre douce. Chaque carte du cockpit importe d'ici pour rester
 * visuellement alignée avec ses sœurs.
 */
export const MEMBER_CARD_TINTS = {
  blue: '#5e93da',
  amber: '#e6a93c',
  teal: '#2bb6a3',
  green: '#5bbd6e',
  violet: '#9b8cf0',
  coral: '#e05252',
} as const;

/** Surface commune des cartes (miroir de la recette éditoriale du site : surface + ombre douce). */
export function memberCardStyle(th: Theme): CSSProperties {
  return { background: th.surface, borderRadius: 18, padding: 18, boxShadow: th.shadow };
}

/**
 * Kicker de carte : tiret teinté + libellé en petites capitales, texte assombri en mode
 * clair pour rester lisible (même astuce que les titres de section de la sidebar).
 * `right` pose une action alignée à droite (« Tout l'historique → »…).
 */
export function Kicker({ color, children, right }: { color: string; children: ReactNode; right?: ReactNode }) {
  const { th } = useTheme();
  const ink = th.mode === 'daylight' ? shade(color, 0.62) : color;
  return (
    <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 10 }}>
      <span aria-hidden style={{ width: 14, height: 4, borderRadius: 3, background: color, flexShrink: 0 }} />
      <span style={{ fontFamily: th.fontUI, fontSize: 11.5, fontWeight: 800, letterSpacing: 0.7, textTransform: 'uppercase', color: ink }}>
        {children}
      </span>
      {right != null && <span style={{ marginLeft: 'auto' }}>{right}</span>}
    </div>
  );
}

/**
 * Carte de section des onglets de détail (Activité / Finances / Fidélité). Même recette que
 * les cartes du cockpit — surface, ombre, liseré, kicker teinté — pour que le bas de page ne
 * se lise pas comme une autre application que le haut : les sections y portaient jusqu'ici un
 * `<h2>` gris de 17 px, seul titre de ce genre sur la fiche.
 *
 * ⚠️ Le titre passe par `tintInk` : une teinte de repérage posée telle quelle en TEXTE tombe
 * sous 4,5:1 en mode clair.
 */
export function DetailPanel({
  title, tint, action, children,
}: { title: string; tint: string; action?: ReactNode; children: ReactNode }) {
  const { th } = useTheme();
  return (
    <section aria-label={title} style={{
      background: th.surface, borderRadius: 18, padding: 18,
      boxShadow: `${th.shadow}, inset 0 0 0 1px ${th.line}`,
    }}>
      {/* ⚠️ L'en-tête se REPLIE : sur un téléphone, un titre long et son action (« record :
          juil. 69 € ») se chevauchaient — une rangée `nowrap` n'a pas d'issue à 360 px. */}
      <div style={{ display: 'flex', alignItems: 'center', gap: 8, rowGap: 4, flexWrap: 'wrap', marginBottom: 14 }}>
        <span aria-hidden style={{ width: 14, height: 4, borderRadius: 3, background: tint, flexShrink: 0 }} />
        <h2 style={{
          margin: 0, fontFamily: th.fontUI, fontSize: 11.5, fontWeight: 800, letterSpacing: 0.7,
          textTransform: 'uppercase', color: tintInk(th.mode, tint),
        }}>{title}</h2>
        {action != null && <span style={{ marginLeft: 'auto' }}>{action}</span>}
      </div>
      {children}
    </section>
  );
}
