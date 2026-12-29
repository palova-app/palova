'use client';
import { useEffect, useRef, useState } from 'react';
import { useTheme } from '@/lib/theme/ThemeProvider';
import { inkOn } from '@/lib/theme/theme';
import { Icon } from '@/components/ui/Icon';
import { HourRangeGrid } from '@/components/ui/HourRangeGrid';
import { alertMarks, pickHourMark, hmLabel, type AlertHourBounds } from '@/lib/match/matchAlerts';

/**
 * Chip « Heures » du groupe « Quand » de /parties : ouvre la même grille de repères que les
 * feuilles d'alerte (`HourRangeGrid`, marks bornés aux horaires réels du club), sélection en
 * deux taps qui referme le popover — même geste que `DateRangeChip` pour l'axe calendrier.
 */
export function HourRangeFacetChip({ bounds, from, to, onChange, tint }: {
  bounds: AlertHourBounds;
  from: string | null; // 'HH:mm'
  to: string | null;
  onChange: (from: string | null, to: string | null) => void;
  tint: string;
}) {
  const { th } = useTheme();
  const [open, setOpen] = useState(false);
  const [pending, setPending] = useState<string | null>(null);
  const wrapRef = useRef<HTMLDivElement>(null);
  const marks = alertMarks(bounds);

  useEffect(() => {
    if (!open) return;
    const onDoc = (e: MouseEvent) => { if (wrapRef.current && !wrapRef.current.contains(e.target as Node)) setOpen(false); };
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false); };
    document.addEventListener('mousedown', onDoc);
    document.addEventListener('keydown', onKey);
    return () => { document.removeEventListener('mousedown', onDoc); document.removeEventListener('keydown', onKey); };
  }, [open]);

  const openPicker = () => { setPending(null); setOpen((o) => !o); };

  const pick = (mark: string) => {
    const next = pickHourMark(mark, pending, from ?? marks[0], to ?? marks[0], bounds);
    setPending(next.pending);
    if (next.pending === null) { onChange(next.from, next.to); setOpen(false); }
  };

  const clear = () => { onChange(null, null); setPending(null); setOpen(false); };

  const active = from != null && to != null;
  const label = active ? `${hmLabel(from!)} → ${hmLabel(to!)}` : 'Heures';
  const pillInk = inkOn(tint);

  return (
    <div ref={wrapRef} style={{ position: 'relative', display: 'inline-block' }}>
      <span style={{
        display: 'inline-flex', alignItems: 'center', borderRadius: 999,
        background: active ? tint : 'transparent',
        boxShadow: active ? 'none' : `inset 0 0 0 1px ${th.line}`,
      }}>
        <button type="button" onClick={openPicker} aria-haspopup="dialog" aria-expanded={open}
          style={{
            display: 'inline-flex', alignItems: 'center', gap: 6, border: 'none', cursor: 'pointer',
            background: 'transparent', borderRadius: 999, padding: active ? '5px 4px 5px 11px' : '5px 11px',
            fontFamily: th.fontUI, fontSize: 13, fontWeight: active ? 700 : 600,
            color: active ? pillInk : th.text,
          }}>
          <Icon name="clock" size={13} color={active ? pillInk : th.textMute} />
          {label}
        </button>
        {active && (
          <button type="button" onClick={clear} aria-label="Effacer les heures"
            style={{ border: 'none', cursor: 'pointer', background: 'transparent', color: pillInk,
              fontFamily: th.fontUI, fontSize: 13, fontWeight: 800, padding: '5px 9px 5px 4px' }}>
            ✕
          </button>
        )}
      </span>

      {open && (
        <div role="dialog" aria-label="Choisir une plage horaire"
          style={{
            position: 'absolute', top: 'calc(100% + 8px)', left: 0, zIndex: 50, width: 240,
            background: th.surface, border: `1px solid ${th.line}`, borderRadius: 16,
            boxShadow: '0 16px 40px rgba(0,0,0,0.18)', padding: 14,
          }}>
          <HourRangeGrid marks={marks} from={from ?? marks[0]} to={to ?? marks[0]} pending={pending} onPick={pick} />
          <div style={{ display: 'flex', justifyContent: 'flex-end', marginTop: 10 }}>
            <button type="button" onClick={clear}
              style={{ border: 'none', background: 'transparent', color: th.accentInk, cursor: 'pointer', fontFamily: th.fontUI, fontSize: 13, fontWeight: 600, padding: '4px 2px' }}>
              Effacer
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
