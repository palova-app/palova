'use client';
import { useTheme } from '@/lib/theme/ThemeProvider';
import { blend } from '@/lib/theme/theme';
import { SelectionChip } from '@/components/ui/SelectionChip';

export type SportOption = { id: string; name: string; icon?: string | null };

// Tous les sports restent visibles. Au moins un sport reste sélectionné, dans l'ordre du club.
// La présentation « reservation » est réservée à la page joueur ; le filtre admin garde ses pastilles.
export function SportPicker({ sports, selectedIds, onChange, variant = 'default' }: {
  sports: SportOption[]; selectedIds: string[]; onChange: (ids: string[]) => void;
  variant?: 'default' | 'reservation';
}) {
  const { th } = useTheme();
  const reservation = variant === 'reservation';

  const toggle = (id: string) => {
    if (selectedIds.includes(id)) {
      if (selectedIds.length === 1) return;
      onChange(selectedIds.filter((x) => x !== id));
    } else {
      onChange(sports.filter((s) => selectedIds.includes(s.id) || s.id === id).map((s) => s.id));
    }
  };

  return (
    <div role="group" aria-label="Sports affichés"
      className={reservation ? 'reserve-sport-picker' : undefined}
      style={reservation ? undefined : { display: 'flex', flexWrap: 'wrap', gap: 8 }}>
      {sports.map((s) => {
        const on = selectedIds.includes(s.id);
        if (reservation) return <SelectionChip key={s.id} label={s.name} active={on} role="checkbox" onClick={() => toggle(s.id)} />;
        return (
          <button key={s.id} type="button" role="checkbox" aria-checked={on} aria-label={s.name}
            onClick={() => toggle(s.id)}
            style={{
              display: 'inline-flex', alignItems: 'center', gap: 7,
              border: 'none', cursor: 'pointer', borderRadius: 999, padding: '8px 15px',
              fontFamily: th.fontUI, fontSize: 14, fontWeight: on ? 700 : 600,
              background: on ? blend(th.accent, th.surface, 0.14) : th.surface,
              color: on ? th.accentInk : th.text,
              boxShadow: `inset 0 0 0 ${on ? 1.5 : 1}px ${on ? th.accent : th.line}`,
              transition: 'background .15s, color .15s', WebkitTapHighlightColor: 'transparent',
            }}>
            {s.icon && <span aria-hidden="true">{s.icon}</span>}{s.name}
          </button>
        );
      })}
    </div>
  );
}
