'use client';
import { ReactNode } from 'react';
import { useTheme } from '@/lib/theme/ThemeProvider';

interface Props {
  checked: boolean;
  onChange: (v: boolean) => void;
  title: ReactNode;
  description?: ReactNode;
  /**
   * Hors d'atteinte, mais toujours LISIBLE — le cas type est « régler en ligne » quand le club
   * n'a pas activé Stripe : l'interrupteur doit rester visible pour que la description puisse
   * dire pourquoi il ne bouge pas, et où aller l'activer.
   * ⚠️ `aria-disabled`, jamais `tabIndex={-1}` : un interrupteur qu'on ne peut plus atteindre au
   * clavier emmène son explication avec lui.
   */
  disabled?: boolean;
}

/** Interrupteur (switch) avec titre + description optionnelle. Remplace les cases à cocher brutes. */
export function SwitchRow({ checked, onChange, title, description, disabled }: Props) {
  const { th } = useTheme();
  const toggle = () => { if (!disabled) onChange(!checked); };
  return (
    <div
      role="switch"
      aria-checked={checked}
      aria-disabled={disabled || undefined}
      tabIndex={0}
      onClick={toggle}
      onKeyDown={(e) => { if (e.key === ' ' || e.key === 'Enter') { e.preventDefault(); toggle(); } }}
      style={{
        display: 'flex', alignItems: 'flex-start', gap: 12, padding: '4px 0',
        cursor: disabled ? 'default' : 'pointer', opacity: disabled ? 0.55 : 1,
      }}
    >
      <span
        aria-hidden
        style={{
          flexShrink: 0, marginTop: 1, width: 42, height: 24, borderRadius: 999,
          background: checked ? th.accent : th.line, position: 'relative', transition: 'background .15s',
        }}
      >
        <span style={{
          position: 'absolute', top: 3, left: checked ? 21 : 3, width: 18, height: 18, borderRadius: '50%',
          background: '#fff', transition: 'left .15s', boxShadow: '0 1px 3px rgba(0,0,0,.2)',
        }} />
      </span>
      <span style={{ display: 'flex', flexDirection: 'column', gap: 3, minWidth: 0 }}>
        <span style={{ fontFamily: th.fontUI, fontSize: 15, fontWeight: 600, color: th.text }}>{title}</span>
        {description && <span style={{ fontFamily: th.fontUI, fontSize: 13, color: th.textMute, lineHeight: 1.4 }}>{description}</span>}
      </span>
    </div>
  );
}
