'use client';
import { useTheme } from '@/lib/theme/ThemeProvider';
import type { OpenMatchGender } from '@/lib/api';

const OPTIONS: Array<{ value: OpenMatchGender | null; label: string; sub: string }> = [
  { value: null,    label: 'Ouverte à tous', sub: 'Tout le monde peut rejoindre' },
  { value: 'WOMEN', label: 'Féminine',       sub: 'Réservée aux femmes' },
  { value: 'MIXED', label: 'Mixte',          sub: 'Un homme et une femme par équipe' },
];

// Sélecteur de genre d'une partie ouverte padel — 3 chips segmentées, partagé par
// des réglages d'une partie ouverte (OpenMatchSettings). Contrôlé (value/onChange), pur.
//
// `viewerSex` : sexe de l'organisateur. Un homme ne peut pas ouvrir une partie féminine
// (le serveur le refuse via GENDER_ORGANIZER_NOT_FEMALE) — plutôt que de le laisser
// cliquer pour se prendre une erreur, on grise l'option et on dit pourquoi. Sexe inconnu
// (profil pas encore chargé, ou non renseigné) → on n'invente rien : l'option reste
// ouverte et c'est le serveur qui tranche.
export function GenderPicker({ value, onChange, disabled, viewerSex }: {
  value: OpenMatchGender | null;
  onChange: (v: OpenMatchGender | null) => void;
  disabled?: boolean;
  viewerSex?: 'MALE' | 'FEMALE' | null;
}) {
  const { th } = useTheme();
  return (
    <div style={{ display: 'flex', gap: 8, alignItems: 'stretch' }}>
      {OPTIONS.map((o) => {
        const active = o.value === value;
        const blocked = o.value === 'WOMEN' && viewerSex === 'MALE';
        const off = disabled || blocked;
        return (
          <button key={o.label} type="button" aria-pressed={active} aria-label={o.label} disabled={off}
            title={blocked ? 'Les parties féminines sont réservées aux joueuses.' : undefined}
            onClick={() => onChange(o.value)}
            style={{ flex: '1 1 0', minWidth: 0, display: 'flex', flexDirection: 'column', gap: 3, textAlign: 'left',
              cursor: off ? 'not-allowed' : 'pointer', borderRadius: 12,
              padding: '9px 12px', border: `1.5px solid ${active ? th.accent : th.line}`,
              background: active ? `${th.accent}14` : 'transparent', opacity: off ? 0.6 : 1 }}>
            <div style={{ fontFamily: th.fontUI, fontSize: 13, fontWeight: 700, lineHeight: 1.25, color: active ? th.accentInk : th.text }}>{o.label}</div>
            {/* 2 lignes réservées (minHeight 2.6em = 2 × lineHeight) : les 3 chips gardent la même
                hauteur de sous-texte quel que soit le nombre de lignes réel → contenu aligné. */}
            <div style={{ fontFamily: th.fontUI, fontSize: 10.5, color: th.textFaint, lineHeight: 1.3, minHeight: '2.6em' }}>
              {blocked ? 'Réservée aux joueuses' : o.sub}
            </div>
          </button>
        );
      })}
    </div>
  );
}
