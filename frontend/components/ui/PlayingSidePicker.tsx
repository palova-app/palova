'use client';
import { useTheme } from '@/lib/theme/ThemeProvider';
import { SIDE_CHOICES } from '@/lib/playingSide';
import type { PlayingSide } from '@/lib/api';

// Les 3 pastilles « De quel côté jouez-vous ? ». UN SEUL rendu, partagé par l'inscription et les
// deux rattrapages (rejoindre une partie, réserver) — deux copies dériveraient, cf. le précédent
// `ParticipantsGrid`/`TeamsGrid`.
// ⚠️ La valeur choisie ne place personne au RENDU : elle est écrite au profil, et c'est le
// serveur qui s'en sert au moment où une place est attribuée (`sidePlacement`). Sans ça, changer
// son profil déplacerait des joueurs dans des parties déjà organisées.
export function PlayingSidePicker({
  value, onChange, label = 'De quel côté jouez-vous ?', hint,
}: {
  value: PlayingSide | null;
  onChange: (v: PlayingSide) => void;
  label?: string;
  /** Ligne d'explication sous les pastilles (le rattrapage en pose une, l'inscription non). */
  hint?: string;
}) {
  const { th } = useTheme();
  return (
    <div>
      <div style={{ fontFamily: th.fontUI, fontSize: 12.5, fontWeight: 700, color: th.textMute, marginBottom: 7 }}>
        {label}
      </div>
      <div style={{ display: 'flex', gap: 8 }} role="group" aria-label={label}>
        {SIDE_CHOICES.map((c) => {
          const on = value === c.value;
          return (
            <button
              key={c.value}
              type="button"
              aria-pressed={on}
              onClick={() => onChange(c.value)}
              style={{
                flex: 1,
                minWidth: 0,
                padding: '10px 8px',
                borderRadius: 11,
                border: `1px solid ${on ? th.accent : th.line}`,
                background: on ? `${th.accent}1A` : th.surface,
                fontFamily: th.fontUI,
                fontSize: 13.5,
                fontWeight: on ? 800 : 600,
                color: th.text,
                cursor: 'pointer',
              }}
            >
              {c.label}
            </button>
          );
        })}
      </div>
      {hint && (
        <div style={{ fontFamily: th.fontUI, fontSize: 12, color: th.textMute, marginTop: 6 }}>{hint}</div>
      )}
    </div>
  );
}
