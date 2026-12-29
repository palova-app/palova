'use client';
import type { CSSProperties } from 'react';
import { useTheme } from '@/lib/theme/ThemeProvider';
import { blend } from '@/lib/theme/theme';
import { Icon } from '@/components/ui/Icon';

/** Choix compact partagé : réservation, agenda, classement et profil. */
export function SelectionChip({ label, active, onClick, role }: {
  label: string;
  active: boolean;
  onClick: () => void;
  role?: 'radio' | 'checkbox';
}) {
  const { th } = useTheme();
  const night = th.mode === 'floodlit';
  const style = {
    '--sc-font': th.fontUI,
    '--sc-text': th.text,
    '--sc-muted': th.textMute,
    '--sc-surface': th.surface,
    '--sc-soft': th.surface2,
    '--sc-line': th.line,
    '--sc-hover-line': th.textMute + '80',
    '--sc-accent': th.accent,
    '--sc-check': th.accentInk,
    '--sc-fill': blend(th.accent, th.surface, night ? 0.18 : 0.12),
    '--sc-edge': blend(th.accent, th.surface, night ? 0.4 : 0.24),
    '--sc-hover-fill': blend(th.accent, th.surface, night ? 0.24 : 0.18),
    '--sc-hover-edge': blend(th.accent, th.surface, night ? 0.5 : 0.34),
  } as CSSProperties;

  return (
    <button type="button" className="pl-selection-chip" style={style}
      role={role} aria-checked={role ? active : undefined}
      aria-pressed={role ? undefined : active} data-active={active}
      onClick={onClick}>
      <span className="pl-selection-chip-check" aria-hidden="true">
        <Icon name="check" size={11} stroke={2.2} />
      </span>
      <span className="pl-selection-chip-label">{label}</span>
    </button>
  );
}
