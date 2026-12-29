'use client';
import { Children, ReactNode } from 'react';
import { useTheme } from '@/lib/theme/ThemeProvider';
import { railCardShadow } from '@/lib/theme/theme';
import { useScrollRail } from '@/lib/hooks/useScrollRail';
import { RailArrows } from '@/components/ui/RailArrows';

// Rail d'agenda partagé — LA règle responsive unique des régions d'events (spec 2026-07-24) :
// mobile < 700px = une carte pleinement visible + liseré ~14px de la suivante (jamais de
// contenu coupé à moitié), snap obligatoire, points de pagination cliquables ; desktop =
// étagère (colonnes réglables par surface, 1 rangée ≤ 4 enfants sinon 2 en 'auto'), flèches.
// Possède le scroller, PAS l'en-tête de section (chaque surface garde son kicker/titre).
// Points masqués au-delà de 12 cartes (annuaire clubs non plafonné).
// Depuis le 2026-09-13, le rail sait se DÉPLIER en grille (`expanded` + `onToggleExpanded`,
// bouton « Tout voir · N » / « Réduire » sous les cartes) : sur les trois sections de
// l'accueil palova.fr, l'étagère montrait 3 ou 4 cartes sur un écran large et coupait le
// reste EN SILENCE (9 parties / 8 tournois au plus, défilement horizontal pour le reste).
// Le bouton vit ICI, pas dans chaque section : même geste ⇒ même affichage partout.
// Les media queries
// vivent dans un <style> de composant (pattern des rails historiques) — display des points
// et flèches PAR CSS uniquement, jamais en inline (l'inline gagnerait sur la media query).
const RAIL_CSS = `
.ag-rail{display:grid;grid-auto-flow:column;gap:12px;align-items:stretch;grid-auto-columns:var(--ag-cols);grid-template-rows:var(--ag-rows);scroll-snap-type:x proximity;scroll-padding-left:20px}
.ag-rail>*{scroll-snap-align:start}
.ag-dots{display:flex;gap:6px;justify-content:center;padding-top:10px}
@media (max-width:699.98px){.ag-rail{grid-auto-columns:var(--ag-mobile-cols);grid-template-rows:auto;scroll-snap-type:x mandatory}.ag-arrows{display:none}}
@media (min-width:700px){.ag-dots{display:none}}
.ag-grid{display:grid;grid-auto-flow:row;grid-template-columns:repeat(auto-fill,minmax(var(--ag-min),1fr));gap:12px;align-items:stretch}
@media (max-width:699.98px){.ag-grid{grid-template-columns:1fr}}
`;

export function AgendaRail({ countLabel, desktopColumns = 'calc(50% - 6px)', desktopRows = 'auto', mobileColumns = 'calc(100% - 6px)', prevLabel, nextLabel, fadeFrom, expanded = false, onToggleExpanded, expandedMin = '300px', total, children }: {
  /** « 8 tournois » — rangée discrète alignée à droite au-dessus du rail. */
  countLabel?: string | null;
  /** grid-auto-columns ≥ 700px — '270px' (parties), 'calc((100% - 24px) / 3)' (clubs)… */
  desktopColumns?: string;
  /** 'auto' = 1 rangée si ≤ 4 enfants, sinon 2 (règle des étagères tournois/events). */
  desktopRows?: 1 | 2 | 'auto';
  /** grid-auto-columns < 700px — défaut plein cadre (une carte + liseré ~14px). Les rails de
   *  parties passent '272px' : cartes compactes conçues pour cette largeur (spec 2026-07-24
   *  carte-partie-unifiée). */
  mobileColumns?: string;
  prevLabel: string;
  nextLabel: string;
  /** Couleur de départ du fondu de bord — le DÉFAUT (`undefined`) est le fond de page `th.bg`.
   *  À passer dès que le rail ne repose PAS sur le fond de page : sur une carte blanche, un
   *  fondu beige se lit comme une bavure grise le long du bord dès que le rail est défilé.
   *  `null` supprime le fondu. */
  fadeFrom?: string | null;
  /** Rail DÉPLIÉ : la même étagère devient une grille qui enroule — toutes les cartes visibles
   *  d'un coup, plus de défilement horizontal (ni flèches, ni points). L'appelant tient l'état
   *  et lève son propre plafond d'affichage en même temps. */
  expanded?: boolean;
  /** Fourni ⇒ le rail porte son bouton « Tout voir / Réduire » sous les cartes. Absent = rail
   *  d'avant, à l'identique. Le bouton ne s'affiche qu'au-delà de 4 cartes : en-deçà, l'étagère
   *  les montre déjà toutes sur un écran large, et déplier ne révélerait rien. */
  onToggleExpanded?: () => void;
  /** Largeur MINIMALE d'une colonne en grille dépliée (`minmax`) — jamais `desktopColumns`,
   *  qui est souvent un `calc(%)` de rail, inutilisable comme plancher. Mobile : 1 colonne. */
  expandedMin?: string;
  /** Nombre total disponible quand l'appelant plafonne son affichage — porté par le bouton
   *  (« Tout voir · 32 ») pour que la coupe cesse d'être silencieuse. Absent = le nombre de
   *  cartes rendues. */
  total?: number;
  children: ReactNode;
}) {
  const { th } = useTheme();
  const items = Children.toArray(children);
  const rows = desktopRows === 'auto' ? (items.length <= 4 ? 1 : 2) : desktopRows;
  const { railRef, edges, scrollByPage, activeIndex, scrollToIndex } = useScrollRail([items.length]);
  // 2026-09-28 (Emil : « il n'y a pas de Tout voir ») : le bouton vivait SOUS les cartes et ne
  // s'affichait qu'au-delà de 4 — invisible sur un accueil peu fourni, et hors du regard sinon.
  // Il est désormais EN HAUT à droite, à côté du compteur, dès qu'il y a une carte : déplier
  // reste utile même à 3 cartes (plus de défilement horizontal). Déplié, « Réduire » vit SOUS
  // la grille (là où l'on arrive après l'avoir parcourue), jamais en double avec le haut.
  const canExpand = !!onToggleExpanded && items.length > 0;
  const toggleStyle: React.CSSProperties = {
    border: 'none', cursor: 'pointer', background: 'transparent', padding: 0,
    fontFamily: th.fontUI, fontSize: 13, fontWeight: 700, color: th.accentInk, whiteSpace: 'nowrap',
  };

  return (
    <div>
      <style>{RAIL_CSS}</style>
      {(countLabel || canExpand) && (
        <div style={{ display: 'flex', justifyContent: 'flex-end', alignItems: 'baseline', gap: 12, fontFamily: th.fontUI, fontSize: 13, fontWeight: 700, color: th.text, marginBottom: 4 }}>
          {countLabel && <span>{countLabel}</span>}
          {canExpand && !expanded && (
            <button type="button" onClick={onToggleExpanded} aria-expanded={false} style={toggleStyle}>
              {`Tout voir${total != null && total > items.length ? ` · ${total}` : ''}`}
            </button>
          )}
        </div>
      )}
      <div style={{ position: 'relative', margin: '0 -20px' }}>
        {/* scrollPaddingLeft (dans RAIL_CSS) = padding-left : sans lui le snap mandatory mange le padding au montage.
            `--pl-card-shadow` : ombre courte héritée par les cartes du rail. Le padding est son
            gabarit — il DOIT rester ≥ l'étendue de `railCardShadow` (6px haut / 12px bas / 9px
            latéral), sinon le scroller retranche l'ombre en aplat gris à bord franc. */}
        <div ref={railRef} className={expanded ? 'ag-grid' : 'sp-scroll-x ag-rail'} style={{
          ...({ '--ag-cols': desktopColumns, '--ag-rows': `repeat(${rows}, auto)`, '--ag-mobile-cols': mobileColumns,
            '--ag-min': expandedMin,
            // L'ombre courte reste posée déplié : la grille n'a plus de scroller qui tranche,
            // mais deux ombres différentes pour les mêmes cartes feraient « sauter » le bloc
            // au dépliage.
            '--pl-card-shadow': railCardShadow(th) } as React.CSSProperties),
          padding: '6px 20px 12px',
        }}>
          {children}
        </div>
        {!expanded && (
          <span className="ag-arrows">
            <RailArrows edges={edges} onPrev={() => scrollByPage(-1)} onNext={() => scrollByPage(1)} prevLabel={prevLabel} nextLabel={nextLabel} fadeBottom={12} fadeFrom={fadeFrom} />
          </span>
        )}
      </div>
      {!expanded && items.length > 1 && items.length <= 12 && (
        <div className="ag-dots">
          {items.map((_, i) => (
            <button key={i} type="button" aria-label={`Aller à la carte ${i + 1}`}
              aria-current={i === activeIndex ? 'true' : undefined}
              onClick={() => scrollToIndex(i)}
              style={{
                border: 'none', cursor: 'pointer', padding: 0, height: 6, borderRadius: 999,
                width: i === activeIndex ? 18 : 6, transition: 'width .2s ease',
                background: i === activeIndex ? th.accent : th.lineStrong,
              }} />
          ))}
        </div>
      )}
      {canExpand && expanded && (
        <div style={{ display: 'flex', justifyContent: 'center', paddingTop: 10 }}>
          <button type="button" onClick={onToggleExpanded} aria-expanded={expanded} style={{
            border: 'none', cursor: 'pointer', borderRadius: 999, padding: '9px 18px',
            background: 'transparent', boxShadow: `inset 0 0 0 1.5px ${th.lineStrong}`,
            fontFamily: th.fontUI, fontSize: 13, fontWeight: 700, color: th.text, whiteSpace: 'nowrap',
          }}>
            Réduire
          </button>
        </div>
      )}
    </div>
  );
}
