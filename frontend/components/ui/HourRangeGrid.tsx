'use client';
import { CSSProperties } from 'react';
import { useTheme } from '@/lib/theme/ThemeProvider';
import { inkOn } from '@/lib/theme/theme';

const hourLabel = (hhmm: string) => `${hhmm.slice(0, 2)}h`;

export interface HourRangeGridProps {
  /** Repères de la grille (`alertMarks(bounds)`, lib/match/matchAlerts.ts), format 'HH:00'. */
  marks: string[];
  from: string;
  to: string;
  /** 1ʳᵉ borne tapée, en attente de la seconde — `null` = plage déjà posée (from/to font foi). */
  pending: string | null;
  onPick: (mark: string) => void;
  /** Un repère désactivé (grisé, non cliquable) — ex. une heure déjà passée aujourd'hui.
   *  Absent = aucun repère désactivé (cas du filtre /parties : chercher une partie de 9h à
   *  14h reste légitime, et une heure déjà passée a de toute façon disparu de la liste
   *  toute seule — `startTime > now` côté serveur). */
  isMarkDisabled?: (mark: string) => boolean;
}

/**
 * Grille de repères horaires à 4 colonnes fixes, sélection en deux taps (bornes en accent
 * plein, intérieur de la bande en lavis, dehors en contour fin — même gabarit que les
 * créneaux de Réserver). Présentationnel pur : la résolution du tap (`pickHourMark`,
 * lib/match/matchAlerts.ts) et l'état `pending` restent chez l'appelant.
 *
 * Extraite le 2026-09-01 de `MatchAlertSheet` et `SlotAlertSheet`, qui en portaient chacune
 * une copie identique — un 3ᵉ exemplaire allait naître avec le filtre « Quand » de /parties.
 */
export function HourRangeGrid({ marks, from, to, pending, onPick, isMarkDisabled }: HourRangeGridProps) {
  const { th } = useTheme();
  const disabled = isMarkDisabled ?? (() => false);

  const markStyle = (mark: string): CSSProperties => {
    const past = disabled(mark);
    const isEdge = pending != null ? mark === pending : mark === from || mark === to;
    const inside = pending == null && mark > from && mark < to;
    const base: CSSProperties = {
      border: 'none', borderRadius: 999, padding: '9px 4px', cursor: past ? 'not-allowed' : 'pointer',
      fontFamily: th.fontMono, fontSize: 13, fontWeight: 700, opacity: past ? 0.35 : 1,
      display: 'inline-flex', alignItems: 'center', justifyContent: 'center',
      transition: 'background .2s ease, box-shadow .2s ease, color .2s ease',
      WebkitTapHighlightColor: 'transparent',
    };
    if (isEdge) return { ...base, background: th.accent, color: inkOn(th.accent), boxShadow: `0 2px 6px ${th.accent}3d` };
    if (inside) return { ...base, background: `${th.accent}40`, boxShadow: `inset 0 0 0 1px ${th.accent}80`, color: th.text };
    return { ...base, background: 'transparent', boxShadow: `inset 0 0 0 1.5px ${th.line}`, color: th.textMute, fontWeight: 600 };
  };

  return (
    <div role="group" aria-label="Plage horaire"
      style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: 8 }}>
      {marks.map((mark) => (
        <button key={mark} type="button" onClick={() => onPick(mark)} disabled={disabled(mark)}
          aria-pressed={pending == null ? mark >= from && mark <= to : mark === pending}
          style={markStyle(mark)}>
          {hourLabel(mark)}
        </button>
      ))}
    </div>
  );
}
