'use client';
import { CSSProperties } from 'react';
import { useTheme } from '@/lib/theme/ThemeProvider';
import { DAYS, WeeklyHours } from '@/lib/booking/openingHours';

interface Props {
  value: WeeklyHours | null;
  onChange: (v: WeeklyHours | null) => void;
}

/**
 * Sept lignes d'horaires, une par jour. Calqué sur `OffPeakEditor` (même gabarit de ligne,
 * même libellé de 92 px, même filet pointillé).
 *
 * Monté à DEUX endroits — l'onglet Horaires des Réglages et le dialogue de détachement d'un
 * terrain — donc sans état propre : il reçoit une valeur, il en émet une.
 *
 * ⚠️ Un jour sans horaires est FERMÉ : l'absence est la SEULE représentation du fermé. Ne pas
 * introduire un jour présent mais vide — deux formes du même état finissent par diverger.
 */
export function WeekHoursEditor({ value, onChange }: Props) {
  const { th } = useTheme();
  const weekly: WeeklyHours = value ?? {};

  const setDay = (day: number, next: { open: string; close: string } | null) => {
    const w: WeeklyHours = { ...weekly };
    if (next) w[day] = next; else delete w[day];
    onChange(Object.keys(w).length ? w : null);
  };

  const input: CSSProperties = {
    padding: '7px 10px', borderRadius: 9, border: `1px solid ${th.line}`,
    background: th.surface, color: th.text, fontFamily: th.fontUI, fontSize: 14, width: 92,
  };
  const ghost: CSSProperties = {
    padding: '5px 11px', borderRadius: 999, background: 'transparent', color: th.textMute,
    border: `1px dashed ${th.line}`, cursor: 'pointer', fontFamily: th.fontUI, fontSize: 12.5, fontWeight: 600,
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
      {DAYS.map(({ day, label }) => {
        const range = weekly[day];
        return (
          <div
            key={day}
            style={{
              display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap',
              padding: '6px 0', borderBottom: `1px dashed ${th.line}`,
            }}
          >
            <span style={{ fontFamily: th.fontUI, fontSize: 14, fontWeight: 600, color: th.text, width: 92 }}>
              {label}
            </span>

            {range ? (
              <>
                <input
                  aria-label={`Ouverture ${label}`} type="time" value={range.open}
                  onChange={(e) => setDay(day, { ...range, open: e.target.value })} style={input}
                />
                <span style={{ color: th.textFaint }}>→</span>
                <input
                  aria-label={`Fermeture ${label}`} type="time" value={range.close}
                  onChange={(e) => setDay(day, { ...range, close: e.target.value })} style={input}
                />
                <button type="button" onClick={() => setDay(day, null)} style={ghost}>
                  Fermer ce jour
                </button>
              </>
            ) : (
              <>
                <span style={{ fontFamily: th.fontUI, fontSize: 13, color: th.textFaint }}>fermé</span>
                <button type="button" onClick={() => setDay(day, { open: '08:00', close: '22:00' })} style={ghost}>
                  Ouvrir ce jour
                </button>
              </>
            )}
          </div>
        );
      })}
    </div>
  );
}
