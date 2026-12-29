'use client';
import { ReactNode } from 'react';
import { useTheme } from '@/lib/theme/ThemeProvider';
import { inkOn } from '@/lib/theme/theme';
import { Icon } from '@/components/ui/Icon';

/**
 * Puce de filtre à panneau : au repos elle dit le NOM de sa facette, réglée elle porte sa
 * VALEUR (aplat de la teinte du groupe) avec un ✕ qui défait cette facette seule. Taper la
 * puce déplie son panneau **EN PLACE**, sur toute la largeur de la rangée de filtres.
 *
 * ⚠️ **Jamais un menu flottant** — forme écartée par Emil le 2026-08-31 puis le 2026-09-01
 * (« ce qui reste proscrit est le menu FLOTTANT, pas le calque »). Le panneau POUSSE la liste
 * au lieu de la recouvrir, ce qui laisse voir le compteur de résultats bouger pendant qu'on
 * règle. Même mécanique que le curseur de `LevelFacetGroup` : `flexBasis: 100 %` dans la
 * rangée, renvoyé en fin de rangée au-dessus de 700 px par un `order`.
 *
 * ⚠️ **`open` est CONTRÔLÉ par le parent** : c'est lui qui garantit qu'une seule puce est
 * ouverte à la fois. Deux panneaux empilés reproduiraient le mur qu'on démonte.
 *
 * Générique : ne connaît aucune facette. Prête pour /events, le calendrier national et
 * « Où jouer », qui gardent `FacetChip`/`FacetGroup` jusqu'à leur lot de migration.
 */
export function FacetMenuChip({ label, value, tint, open, onToggle, onClear, children }: {
  /** Nom de la facette, affiché au repos (« Quand »). */
  label: string;
  /** Valeur lisible quand la facette est réglée (« Demain · Soir ») ; `null` = au repos. */
  value: string | null;
  tint: string;
  open: boolean;
  onToggle: () => void;
  onClear: () => void;
  children: ReactNode;
}) {
  const { th } = useTheme();
  const active = value != null;
  const ink = active ? inkOn(tint) : th.text;
  const slug = label.toLowerCase().normalize('NFD').replace(/[^a-z]/g, '');

  return (
    <>
      <span style={{
        display: 'inline-flex', alignItems: 'center', borderRadius: 999,
        background: active ? tint : 'transparent',
        boxShadow: active ? 'none' : `inset 0 0 0 1px ${th.line}`,
      }}>
        <button type="button" onClick={onToggle} aria-expanded={open}
          style={{
            display: 'inline-flex', alignItems: 'center', gap: 6, border: 'none', cursor: 'pointer',
            background: 'transparent', borderRadius: 999,
            padding: active ? '5px 4px 5px 11px' : '5px 11px',
            fontFamily: th.fontUI, fontSize: 13, fontWeight: active ? 700 : 600, color: ink,
            WebkitTapHighlightColor: 'transparent',
          }}>
          {value ?? label}
          <span aria-hidden style={{ display: 'inline-flex', transform: open ? 'rotate(-90deg)' : 'rotate(90deg)' }}>
            <Icon name="chevR" size={12} color={active ? ink : th.textMute} />
          </span>
        </button>
        {active && (
          <button type="button" onClick={onClear} aria-label={`Effacer ${label}`}
            style={{
              border: 'none', cursor: 'pointer', background: 'transparent', color: ink,
              fontFamily: th.fontUI, fontSize: 13, fontWeight: 800, padding: '5px 9px 5px 4px',
            }}>
            ✕
          </button>
        )}
      </span>
      {open && (
        <div data-testid={`facet-panel-${slug}`} className="facet-panel"
          style={{ flexBasis: '100%', width: '100%' }}>
          {/* Au-dessus de 700 px, `order` renvoie le panneau en fin de rangée : sinon il coupe
              la rangée de puces en deux. En dessous, l'ordre DOM le pose juste sous la puce
              qu'on vient de taper — renvoyé en fin de rangée il atterrirait sous le pli (même
              correctif que le curseur de niveau, 2026-08-04). */}
          <style>{'@media (min-width:700px){.facet-panel{order:1}}'}</style>
          <div style={{
            marginTop: 10, padding: '12px 14px', borderRadius: 14,
            background: th.surface2, boxShadow: `inset 0 0 0 1px ${th.line}`,
          }}>
            {children}
          </div>
        </div>
      )}
    </>
  );
}
