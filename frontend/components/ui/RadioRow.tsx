'use client';
import { ReactNode } from 'react';
import { useTheme } from '@/lib/theme/ThemeProvider';

interface Props {
  selected: boolean;
  onSelect: () => void;
  title: ReactNode;
  description?: ReactNode;
}

/** Ligne de choix unique (radio) avec titre + description optionnelle. Sœur de SwitchRow, pour
 *  les réglages à plusieurs options mutuellement exclusives (pas un simple on/off). */
export function RadioRow({ selected, onSelect, title, description }: Props) {
  const { th } = useTheme();
  return (
    <div
      role="radio"
      aria-checked={selected}
      tabIndex={0}
      onClick={onSelect}
      onKeyDown={(e) => { if (e.key === ' ' || e.key === 'Enter') { e.preventDefault(); onSelect(); } }}
      style={{ display: 'flex', alignItems: 'flex-start', gap: 12, cursor: 'pointer', padding: '4px 0' }}
    >
      <span aria-hidden style={{
        flexShrink: 0, marginTop: 3, width: 20, height: 20, borderRadius: '50%',
        boxShadow: `inset 0 0 0 2px ${selected ? th.accent : th.line}`,
        display: 'flex', alignItems: 'center', justifyContent: 'center',
      }}>
        {selected && <span style={{ width: 10, height: 10, borderRadius: '50%', background: th.accent }} />}
      </span>
      <span style={{ display: 'flex', flexDirection: 'column', gap: 3, minWidth: 0 }}>
        <span style={{ fontFamily: th.fontUI, fontSize: 15, fontWeight: 600, color: th.text }}>{title}</span>
        {description && <span style={{ fontFamily: th.fontUI, fontSize: 13, color: th.textMute, lineHeight: 1.4 }}>{description}</span>}
      </span>
    </div>
  );
}
