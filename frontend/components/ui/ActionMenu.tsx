'use client';
import { useEffect } from 'react';
import { useTheme } from '@/lib/theme/ThemeProvider';
import { Z } from '@/lib/theme/theme';
import { Icon, IconName } from './Icon';

export type ActionMenuItem =
  | { separator: true }
  | { label: string; icon?: IconName; tone?: 'default' | 'danger'; onClick: () => void };

/**
 * Menu d'actions secondaires d'un objet (⋮). Feuille qui monte du bas, comme le menu joueur de
 * MarkTable — un objet, ses gestes rares, jamais une action directe.
 *
 * ⚠️ `label` doit nommer l'OBJET (« Actions — Open de printemps ») : une liste de 12 cartes
 * offrirait sinon 12 déclencheurs homonymes.
 */
export function ActionMenu({ label, items, onClose }: {
  label: string;
  items: ActionMenuItem[];
  onClose: () => void;
}) {
  const { th } = useTheme();

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  return (
    <div style={{ position: 'fixed', inset: 0, zIndex: Z.menu, display: 'flex', alignItems: 'flex-end', justifyContent: 'center' }}>
      <div data-testid="menu-overlay" onClick={onClose}
        style={{ position: 'absolute', inset: 0, background: 'rgba(0,0,0,.35)', animation: 'sp-fade .2s ease' }} />
      <div role="dialog" aria-modal="true" aria-label={label}
        style={{
          position: 'relative', width: '100%', maxWidth: 420, background: th.bg,
          borderRadius: '18px 18px 0 0', padding: '14px 14px calc(16px + env(safe-area-inset-bottom))',
          display: 'flex', flexDirection: 'column', gap: 8,
          animation: 'sp-sheet-in .3s cubic-bezier(.2,.8,.2,1)',
        }}>
        {items.map((it, i) =>
          'separator' in it ? (
            <span key={`sep-${i}`} aria-hidden style={{ height: 1, background: th.line, margin: '4px 6px' }} />
          ) : (
            <button key={it.label} type="button"
              onClick={() => { it.onClick(); onClose(); }}
              style={{
                display: 'flex', alignItems: 'center', gap: 10, width: '100%', textAlign: 'left',
                border: 'none', cursor: 'pointer', borderRadius: 12, padding: '13px 14px',
                background: th.surface, color: it.tone === 'danger' ? th.danger : th.text,
                fontFamily: th.fontUI, fontSize: 14.5, fontWeight: 600,
              }}>
              {it.icon && <Icon name={it.icon} size={17} color={it.tone === 'danger' ? th.danger : th.textMute} />}
              {it.label}
            </button>
          ),
        )}
      </div>
    </div>
  );
}

/** Style du déclencheur ⋮, à poser dans une rangée d'actions de carte. */
export const kebabStyle = (line: string, text: string) => ({
  border: `1px solid ${line}`, background: 'transparent', cursor: 'pointer', color: text,
  borderRadius: 9, padding: '7px 11px', fontFamily: 'inherit', fontSize: 15, lineHeight: 1, fontWeight: 700,
});
