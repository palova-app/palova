'use client';
import { useTheme } from '@/lib/theme/ThemeProvider';
import { inkOn } from '@/lib/theme/theme';
import {
  ACCENT_WARNING_LABELS, CLUB_ACCENT_FAMILIES, auditAccent, clubAccentName,
} from '@/lib/theme/clubAccents';

interface Props {
  value: string;
  onChange: (hex: string) => void;
}

/** Sélecteur de couleur d'accent, partagé par /admin/settings et le wizard d'onboarding. */
export function AccentPicker({ value, onChange }: Props) {
  const { th } = useTheme();
  const current = value.trim().toLowerCase();
  const audit = auditAccent(value);

  return (
    <div>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
        {CLUB_ACCENT_FAMILIES.map((family) => (
          <div key={family.key} style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <span style={{ fontFamily: th.fontUI, fontSize: 12, color: th.textMute, width: 62, flexShrink: 0 }}>
              {family.label}
            </span>
            {family.shades.map((shade) => {
              const selected = current === shade.hex;
              return (
                <button
                  key={shade.hex}
                  type="button"
                  aria-label={shade.name}
                  aria-pressed={selected}
                  title={shade.name}
                  onClick={() => onChange(shade.hex)}
                  style={{
                    width: 34, height: 34, borderRadius: 10, background: shade.hex, cursor: 'pointer',
                    border: selected ? `2px solid ${th.text}` : '2px solid transparent',
                    boxShadow: `inset 0 0 0 1px ${th.line}`,
                    color: inkOn(shade.hex), fontSize: 15, lineHeight: 1, fontWeight: 700,
                  }}
                >
                  {selected ? '✓' : ''}
                </button>
              );
            })}
          </div>
        ))}
      </div>

      <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginTop: 14, flexWrap: 'wrap' }}>
        <input
          aria-label="Couleur personnalisée"
          value={value}
          onChange={(e) => onChange(e.target.value)}
          style={{
            width: 130, height: 34, padding: '0 10px', borderRadius: 10,
            background: th.bg, color: th.text, border: `1px solid ${th.line}`,
            fontFamily: th.fontMono, fontSize: 14,
          }}
        />
        <span style={{ fontFamily: th.fontUI, fontSize: 12.5, color: th.textMute }}>
          {clubAccentName(current) ?? 'Couleur personnalisée'}
        </span>
      </div>

      {audit.warnings.length > 0 && (
        <div style={{ marginTop: 10 }}>
          {audit.warnings.map((w) => (
            <p key={w} style={{ fontFamily: th.fontUI, fontSize: 12.5, color: th.textMute, margin: '0 0 6px' }}>
              {ACCENT_WARNING_LABELS[w]}
            </p>
          ))}
          <button
            type="button"
            onClick={() => onChange(audit.nearest)}
            style={{
              display: 'inline-flex', alignItems: 'center', gap: 8, cursor: 'pointer',
              padding: '6px 12px', borderRadius: 999, border: `1px solid ${th.line}`,
              background: th.surface2, color: th.text, fontFamily: th.fontUI, fontSize: 12.5, fontWeight: 600,
            }}
          >
            <span style={{ width: 14, height: 14, borderRadius: 4, background: audit.nearest }} />
            Utiliser {clubAccentName(audit.nearest)}
          </button>
        </div>
      )}
    </div>
  );
}
