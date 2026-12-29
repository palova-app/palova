'use client';
import { CSSProperties } from 'react';
import { useTheme } from '@/lib/theme/ThemeProvider';
import { ACCENTS } from '@/lib/theme/theme';
import { DateField } from '@/components/ui/DateField';
import { Icon } from '@/components/ui/Icon';
import { FacetChip } from '@/components/ui/FacetChip';
import { SportPicker } from '@/components/booking/SportPicker';
import { PeriodMode } from '@/lib/caisse/collect';

export interface SportFacet { key: string; name: string }

const PERIODS: [PeriodMode, string][] = [
  ['next', 'Prochain créneau'], ['upcoming', 'À venir'], ['all', 'Tout le jour'],
];

export interface ReservationFiltersProps {
  query: string; onQuery: (q: string) => void;
  date: string; onDate: (d: string) => void; onClearDate: () => void;
  /** Sports présents le jour donné ; le sélecteur n'est rendu que si length > 1. */
  sports: SportFacet[];
  selectedSports: Set<string>; onSports: (keys: string[]) => void;
  period: PeriodMode; onPeriod: (p: PeriodMode) => void;
  dueOnly: boolean; onDueOnly: (v: boolean) => void;
  /** Nombre de résas encore à encaisser — porté par la chip « À encaisser ». */
  dueCount: number;
  /** Nombre de filtres non par défaut (pour « Effacer »). */
  activeCount: number; onReset: () => void;
}

/**
 * Barre de filtres de la Caisse : UN bandeau (même traitement que le bandeau KPI de la page,
 * dont il est l'écho) contenant, dans l'ordre de lecture du comptoir : quel jour · quelle
 * fenêtre · ce qui reste à encaisser · quel sport · recherche.
 *
 * Refaite le 2026-08-04 : les contrôles vivaient à nu sur le fond de page, en deux rangées et
 * cinq langages (case à cocher native, segment plein-accent, mots nus, liens bleus, emoji 🔍).
 * Tout est ramené aux primitives maison — segment doux de « Ventes & journée », `FacetChip`
 * des barres de filtres joueur, `Icon` plutôt qu'emoji.
 *
 * Présentationnel : tout l'état vit dans la page.
 */
export function ReservationFilters(p: ReservationFiltersProps) {
  const { th } = useTheme();

  // Segment doux (fond creux, pastille active en relief) — même motif que le journal de
  // « Ventes & journée », l'autre surface de caisse.
  const segBtn = (on: boolean): CSSProperties => ({
    border: 'none', borderRadius: 999, padding: '5px 11px', cursor: 'pointer',
    fontFamily: th.fontUI, fontSize: 12.5, fontWeight: 600, whiteSpace: 'nowrap',
    background: on ? th.surface : 'transparent', color: on ? th.text : th.textMute,
    boxShadow: on ? th.shadow : 'none',
  });

  // Masqué sous 620px : chaque groupe y occupe déjà sa propre rangée, et un séparateur
  // pris dans un `flex-wrap` finit orphelin en bout de ligne.
  const sep = <span aria-hidden className="cx-sep" style={{ width: 1, height: 22, background: th.line, flexShrink: 0 }} />;

  return (
    <div className="cx-filters" style={{
      display: 'flex', alignItems: 'center', gap: 9, flexWrap: 'wrap', marginBottom: 18,
      background: th.surface, borderRadius: 14, boxShadow: `inset 0 0 0 1px ${th.line}`,
      padding: '9px 12px',
    }}>
      {/* ── Quel jour ─────────────────────────────────────────────────────── */}
      <DateField value={p.date} onChange={p.onDate} size="sm" width={140} ariaLabel="Jour" />
      {p.date && (
        <button type="button" onClick={p.onClearDate} style={{
          border: 'none', background: 'transparent', cursor: 'pointer', padding: '4px 2px',
          fontFamily: th.fontUI, fontSize: 12.5, fontWeight: 600, color: th.textMute, whiteSpace: 'nowrap',
        }}>Tous les jours</button>
      )}

      {sep}

      {/* ── Quelle fenêtre dans le jour ──────────────────────────────────────
          ⚠️ Le trio est le plus large du bandeau : sur un écran de 360-390px il touche le
          bord. Il est donc resserré par media query (cf. `.cx-period` plus bas) plutôt que
          posé dans un `overflow-x` — un scroller trancherait l'ombre de la pastille active. */}
      <div role="radiogroup" aria-label="Période" className="cx-period" style={{
        display: 'inline-flex', gap: 3, background: th.surface2, borderRadius: 999, padding: 3,
      }}>
        {PERIODS.map(([mode, label]) => (
          <button key={mode} type="button" role="radio" aria-checked={p.period === mode}
            onClick={() => p.onPeriod(mode)} style={segBtn(p.period === mode)}>
            {label}
          </button>
        ))}
      </div>

      {/* ── Ce qui reste à encaisser (coral = la couleur du KPI « Reste ») ──── */}
      <FacetChip label="À encaisser" count={p.dueCount} active={p.dueOnly}
        onClick={() => p.onDueOnly(!p.dueOnly)} tint={ACCENTS.coral} />

      {/* Libellé nu, comme `FiltersToggle` : ici les filtres posés sont tous visibles à
          l'écran (aucun tiroir replié), un compteur ferait doublon. */}
      {p.activeCount > 0 && (
        <button type="button" onClick={p.onReset} style={{
          border: 'none', background: 'transparent', cursor: 'pointer', padding: '4px 6px',
          fontFamily: th.fontUI, fontSize: 12.5, fontWeight: 600, color: th.textMute, whiteSpace: 'nowrap',
        }}>Effacer</button>
      )}

      {sep}

      {/* ── Qui ─────────────────────────────────────────────────────────────
          ⚠️ Ordre voulu : recherche AVANT le sport, et pas de `margin-left: auto`. Le
          bandeau déborde dès qu'un filtre est posé (« Effacer » apparaît) — l'objet qui
          passe alors à la ligne est le DERNIER du DOM. Ce doit être le sport, réglé une
          fois pour toutes et mémorisé, jamais la recherche ni « Effacer ». */}
      <div className="cx-filters-search" style={{ position: 'relative', flex: '0 1 210px', minWidth: 150 }}>
        <span aria-hidden style={{ position: 'absolute', left: 11, top: '50%', transform: 'translateY(-50%)', display: 'flex', pointerEvents: 'none' }}>
          <Icon name="search" size={15} color={th.textFaint} />
        </span>
        <input value={p.query} onChange={(e) => p.onQuery(e.target.value)} placeholder="Rechercher un client…"
          style={{
            width: '100%', boxSizing: 'border-box', border: 'none', boxShadow: `inset 0 0 0 1px ${th.line}`,
            background: th.bg, color: th.text, borderRadius: 999, padding: '7px 12px 7px 33px',
            fontFamily: th.fontUI, fontSize: 13, outline: 'none',
          }} />
      </div>

      {/* ── Quel sport (seulement si le club en a plusieurs) ───────────────── */}
      {p.sports.length > 1 && (
        <SportPicker
          sports={p.sports.map((s) => ({ id: s.key, name: s.name }))}
          selectedIds={[...p.selectedSports]}
          onChange={p.onSports}
        />
      )}

      <style>{`@media (max-width: 620px) {
        .cx-filters { padding: 9px 10px !important; }
        .cx-filters-search { flex: 1 1 100% !important; }
        .cx-sep { display: none !important; }
        .cx-period button { font-size: 11.5px !important; padding: 5px 9px !important; }
      }`}</style>
    </div>
  );
}
