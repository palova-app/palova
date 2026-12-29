'use client';
import { useState } from 'react';
import { useTheme } from '@/lib/theme/ThemeProvider';
import { DateField } from '@/components/ui/DateField';
import { Btn } from '@/components/ui/atoms';
import type { ExclusionPeriod } from '@/lib/api';

function frDate(iso: string): string {
  const [y, m, d] = iso.split('-');
  return `${d}/${m}/${y}`;
}

/** Libellé d'une période — "20/12/2026 → 05/01/2027", ou juste "25/12/2026" pour une date isolée. */
export function periodLabel(p: ExclusionPeriod): string {
  return p.start === p.end ? frDate(p.start) : `${frDate(p.start)} → ${frDate(p.end)}`;
}

/** Résout une saisie Du/au en période valide, ou null si end < start (no-op silencieux voulu). */
export function resolveExclusionPeriod(start: string, end: string): ExclusionPeriod | null {
  if (!start) return null;
  const resolvedEnd = end || start;
  if (resolvedEnd < start) return null;
  return { start, end: resolvedEnd };
}

interface ExclusionPeriodsFieldProps {
  periods: ExclusionPeriod[];
  onChange: (next: ExclusionPeriod[]) => void;
}

/** Liste éditable de périodes d'exclusion (vacances, fermetures) pour une série récurrente —
 * une date isolée s'ajoute en laissant "au" vide. */
export function ExclusionPeriodsField({ periods, onChange }: ExclusionPeriodsFieldProps) {
  const { th } = useTheme();
  const [start, setStart] = useState('');
  const [end, setEnd] = useState('');

  const addPeriod = () => {
    const period = resolveExclusionPeriod(start, end);
    if (!period) return;
    onChange([...periods, period]);
    setStart(''); setEnd('');
  };

  const removePeriod = (index: number) => {
    onChange(periods.filter((_, i) => i !== index));
  };

  return (
    <div>
      <div style={{ fontSize: 12, color: th.textMute, marginBottom: 6 }}>Périodes d&apos;exclusion (optionnel)</div>
      {periods.length > 0 && (
        <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginBottom: 8 }}>
          {periods.map((p, i) => (
            <span key={`${p.start}-${p.end}-${i}`}
              style={{ display: 'flex', alignItems: 'center', gap: 6, border: `1px solid ${th.line}`, borderRadius: 999, padding: '4px 6px 4px 10px', fontFamily: th.fontUI, fontSize: 12.5, color: th.text, background: th.surface2 }}>
              {periodLabel(p)}
              <button type="button" aria-label={`Retirer ${periodLabel(p)}`} onClick={() => removePeriod(i)}
                style={{ border: 'none', background: 'transparent', cursor: 'pointer', color: th.textMute, fontSize: 13, lineHeight: 1, padding: 2 }}>✕</button>
            </span>
          ))}
        </div>
      )}
      <div style={{ display: 'flex', alignItems: 'flex-end', gap: 8, flexWrap: 'wrap' }}>
        <label style={{ fontSize: 11.5, color: th.textMute, display: 'flex', flexDirection: 'column', gap: 4 }}>
          Du
          <DateField value={start} onChange={setStart} size="sm" ariaLabel="Début de la période exclue" />
        </label>
        <label style={{ fontSize: 11.5, color: th.textMute, display: 'flex', flexDirection: 'column', gap: 4 }}>
          au (optionnel)
          <DateField value={end} onChange={setEnd} size="sm" ariaLabel="Fin de la période exclue" />
        </label>
        <Btn type="button" variant="surface" onClick={addPeriod} disabled={!start}
          style={{ height: 38, padding: '0 12px', fontSize: 12.5 }}>
          Exclure cette période
        </Btn>
      </div>
    </div>
  );
}
