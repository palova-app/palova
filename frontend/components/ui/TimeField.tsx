// components/ui/TimeField.tsx
'use client';

import { CSSProperties, KeyboardEvent, RefObject, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useTheme } from '@/lib/theme/ThemeProvider';
import { Icon } from './Icon';
import { Z } from '@/lib/theme/theme';
import { parseTimeInput } from '@/lib/admin/planningTime';
import { buildTimeOptions, timeCatalog, DEFAULT_TIME_MAX, DEFAULT_TIME_MIN, DEFAULT_TIME_STEP, TimeOption } from '@/lib/booking/timeCatalog';
import { useAnchoredPopup, AnchoredPosition } from '@/lib/hooks/useAnchoredPopup';

interface TimeFieldProps {
  /** Heure "HH:MM" (chaîne vide = non renseignée). */
  value: string;
  onChange: (hhmm: string) => void;
  /** Nom accessible du champ — OBLIGATOIRE (cf. invariant « tout déclencheur nomme son objet »). */
  ariaLabel: string;
  size?: 'sm' | 'md';
  width?: number | string;
  /** Ancre la liste quand value est vide. */
  defaultTime?: string;
  min?: string;
  max?: string;
  step?: number;
}

function ListPanel({
  pos, options, current, anchor, onPick, listRef, selectedRef,
}: {
  pos: AnchoredPosition;
  options: TimeOption[];
  /** Heure choisie : marque l'option en gras/pressée. Vide si value est vide. */
  current: string;
  /** Heure sur laquelle ancrer le défilement à l'ouverture — current, ou defaultTime si vide. */
  anchor: string;
  onPick: (t: string) => void;
  listRef: RefObject<HTMLDivElement | null>;
  selectedRef: RefObject<HTMLButtonElement | null>;
}) {
  const { th } = useTheme();
  if (typeof document === 'undefined') return null;
  return createPortal(
    <div
      ref={listRef}
      role="dialog"
      aria-label="Choisir une heure"
      onMouseDown={(e) => e.preventDefault()}
      style={{
        position: 'fixed', left: pos.left, zIndex: Z.popover,
        ...(pos.placement === 'below' ? { top: pos.top } : { bottom: pos.bottom }),
        width: 140, maxHeight: 280, overflowY: 'auto',
        background: th.surface, border: `1px solid ${th.line}`, borderRadius: 12,
        boxShadow: '0 16px 40px rgba(0,0,0,0.18)', padding: 6,
      }}
    >
      {options.map(({ time }) => {
        const selected = time === current;
        const isAnchor = time === anchor;
        return (
          <button
            key={time}
            ref={isAnchor ? selectedRef : undefined}
            type="button"
            aria-pressed={selected}
            onClick={() => onPick(time)}
            style={{
              display: 'block', width: '100%', textAlign: 'left',
              border: 'none', borderRadius: 8, padding: '7px 10px', cursor: 'pointer',
              background: selected ? th.surface2 : 'transparent',
              color: th.text, fontFamily: th.fontMono, fontSize: 14, fontWeight: selected ? 700 : 500,
            }}
          >
            {time}
          </button>
        );
      })}
    </div>,
    document.body,
  );
}

// Sélecteur d'heure « maison », jumeau de DateField : un champ TAPABLE (parseTimeInput accepte
// "9" / "930" / "17:30") + une liste de créneaux en portail, ancrée sur la valeur courante —
// remplace le compteur ± de TimePicker dans DateTimeField (tournois/events).
export function TimeField({
  value, onChange, ariaLabel, size = 'md', width, defaultTime = '18:00',
  min = DEFAULT_TIME_MIN, max = DEFAULT_TIME_MAX, step = DEFAULT_TIME_STEP,
}: TimeFieldProps) {
  const { th } = useTheme();
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState(value);
  const wrapRef = useRef<HTMLDivElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const selectedRef = useRef<HTMLButtonElement>(null);

  useEffect(() => { setDraft(value); }, [value]);

  const close = () => setOpen(false);
  // `listRef` passé comme panelRef : sans lui, faire défiler la liste elle-même (72 entrées,
  // overflowY:'auto') déclenche un scroll capté par useAnchoredPopup, qui la refermerait — y
  // compris via le scrollIntoView ci-dessous, qui scrolle CE conteneur au moment même où la
  // liste s'ouvre.
  const pos = useAnchoredPopup(wrapRef, open, close, undefined, listRef, 140);

  useEffect(() => {
    if (!open) return;
    const onDoc = (e: MouseEvent) => {
      const target = e.target as Node;
      if (wrapRef.current?.contains(target)) return;
      if (listRef.current?.contains(target)) return;
      close();
    };
    document.addEventListener('mousedown', onDoc);
    return () => document.removeEventListener('mousedown', onDoc);
  }, [open]);

  // Ancre le défilement sur la valeur courante à l'ouverture — jamais en tête de liste.
  // ⚠️ Dépend de [open, pos], PAS de [open] seul : `pos` n'arrive qu'au commit suivant celui où
  // `open` passe à vrai (cf. useAnchoredPopup) — le panneau n'est monté que quand pos est non
  // nul, donc un effet sur [open] seul tournerait un rendu trop tôt, contre selectedRef.current
  // encore nul, et scrollIntoView ne s'exécuterait jamais.
  useEffect(() => {
    if (!open || !pos) return;
    selectedRef.current?.scrollIntoView({ block: 'center' });
  }, [open, pos]);

  const catalog = timeCatalog(min, max, step);

  const commit = () => {
    const parsed = parseTimeInput(draft);
    if (parsed) { onChange(parsed); setDraft(parsed); } else { setDraft(value); }
  };

  const pick = (t: string) => { onChange(t); setDraft(t); close(); };

  const onKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Escape') {
      if (open) { e.stopPropagation(); close(); setDraft(value); }
      return;
    }
    if (e.key === 'Enter') { commit(); close(); (e.target as HTMLInputElement).blur(); return; }
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      const options = buildTimeOptions(catalog, value || defaultTime).map((o) => o.time);
      const idx = options.indexOf(value || defaultTime);
      const delta = e.key === 'ArrowDown' ? 1 : -1;
      const nextIdx = Math.min(options.length - 1, Math.max(0, (idx < 0 ? 0 : idx) + delta));
      const next = options[nextIdx];
      setOpen(true);
      onChange(next);
      setDraft(next);
    }
  };

  const sm = size === 'sm';
  const trigger: CSSProperties = {
    display: 'inline-flex', alignItems: 'center', gap: sm ? 6 : 9,
    width: width ?? (sm ? 110 : 140), boxSizing: 'border-box',
    background: th.surface2, border: `1px solid ${open ? th.accent : th.line}`,
    borderRadius: sm ? 9 : 12, padding: sm ? '7px 10px' : '12px 14px',
    boxShadow: open ? `0 0 0 3px ${th.accent}33` : 'none',
    transition: 'border-color 120ms, box-shadow 120ms',
  };

  const options = buildTimeOptions(catalog, value || defaultTime);

  return (
    <div ref={wrapRef} style={{ position: 'relative', display: 'inline-block' }}>
      <div style={trigger}>
        <Icon name="clock" size={sm ? 15 : 18} color={value ? th.textMute : th.textFaint} />
        <input
          aria-label={ariaLabel}
          aria-haspopup="dialog"
          aria-expanded={open}
          inputMode="numeric"
          placeholder="--:--"
          value={draft}
          onFocus={(e) => { setOpen(true); e.target.select(); }}
          onChange={(e) => setDraft(e.target.value)}
          onBlur={() => { commit(); close(); }}
          onKeyDown={onKeyDown}
          style={{
            flex: 1, minWidth: 0, border: 'none', background: 'transparent', outline: 'none',
            fontFamily: th.fontMono, fontSize: sm ? 13 : 16, fontWeight: 600,
            color: value ? th.text : th.textFaint, padding: 0,
          }}
        />
      </div>

      {open && pos && (
        <ListPanel pos={pos} options={options} current={value} anchor={value || defaultTime} onPick={pick} listRef={listRef} selectedRef={selectedRef} />
      )}
    </div>
  );
}
