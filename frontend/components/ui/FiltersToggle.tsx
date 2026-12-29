'use client';
import { useTheme } from '@/lib/theme/ThemeProvider';
import { Icon, IconName } from '@/components/ui/Icon';

// Bouton repliable partagé par les tiroirs de filtres (Parties, Events, Tournois, Clubs) — et,
// depuis le 2026-08-03, par le panneau d'alertes de /parties (label="Alertes" icon="bell"), qui
// n'a pas de lien « Effacer » (onClear omis). Défauts = comportement historique inchangé.
export function FiltersToggle({ count, open, onToggle, onClear, controlsId, label = 'Filtres', icon = 'settings' }: {
  count: number;
  open: boolean;
  onToggle: () => void;
  onClear?: () => void;
  controlsId: string;
  label?: string;
  icon?: IconName;
}) {
  const { th } = useTheme();
  return (
    <div style={{ padding: '4px 20px 4px 0', display: 'flex', alignItems: 'center', gap: 10 }}>
      <button
        type="button"
        onClick={onToggle}
        aria-expanded={open}
        aria-controls={controlsId}
        style={{
          display: 'inline-flex', alignItems: 'center', gap: 8, border: 'none', cursor: 'pointer',
          borderRadius: 999, padding: '8px 14px', background: th.bgElev,
          boxShadow: `inset 0 0 0 1px ${th.line}`, fontFamily: th.fontUI, fontSize: 13.5,
          fontWeight: 700, color: th.text, WebkitTapHighlightColor: 'transparent',
        }}
      >
        <Icon name={icon} size={15} color={th.textMute} />
        {label}
        {count > 0 && (
          <span aria-hidden="true" style={{
            minWidth: 18, height: 18, borderRadius: 999, padding: '0 5px', display: 'inline-flex',
            alignItems: 'center', justifyContent: 'center', background: th.accent, color: th.onAccent,
            fontSize: 11.5, fontWeight: 800, lineHeight: 1,
          }}>{count}</span>
        )}
        <span aria-hidden="true" style={{ display: 'inline-flex', transform: open ? 'rotate(-90deg)' : 'rotate(90deg)', transition: 'transform .15s' }}>
          <Icon name="chevR" size={13} color={th.textMute} />
        </span>
      </button>
      {onClear && count > 0 && (
        <button type="button" onClick={onClear} style={{
          border: 'none', background: 'transparent', cursor: 'pointer', fontFamily: th.fontUI,
          fontSize: 12.5, fontWeight: 600, color: th.textMute, padding: '4px 6px',
        }}>Effacer</button>
      )}
    </div>
  );
}
