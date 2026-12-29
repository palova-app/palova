'use client';
import { ReactNode } from 'react';
import { useTheme } from '@/lib/theme/ThemeProvider';
import { inkOn } from '@/lib/theme/theme';
import { HERO_GRADIENT, HERO_INK, HERO_INK_MUTED } from '@/components/agenda/AgendaHero';

/**
 * Palette du wizard — brume bleue, comme toute surface « moment » du produit.
 *
 * ⚠️ Elle reste FIXE (indépendante du thème clair/sombre), comme la précédente : `HERO_GRADIENT`,
 * `HERO_INK` et `HERO_INK_MUTED` le sont aussi, la propriété d'origine est préservée.
 * ⚠️ `faint`, `line` et `card` sont de NOUVELLES valeurs, pas les anciennes repointées : les
 * précédentes étaient des blancs translucides, calibrés pour du texte blanc sur fond sombre,
 * et donc invisibles sur un lavis clair.
 */
export const WIZ = {
  bg: HERO_GRADIENT,
  bg2: HERO_GRADIENT,
  text: HERO_INK,
  mute: HERO_INK_MUTED,
  faint: 'rgba(24,21,14,.45)',
  line: 'rgba(24,21,14,.16)',
  card: 'rgba(255,255,255,.55)',
  // ⚠️ Encre d'erreur du thème CLAIR (`#b23c17`), pas `ACCENTS.coral` : le wizard est une
  // surface claire fixe. L'ancienne valeur était une pêche pâle (`#ffb59d`) lisible sur noir
  // et invisible ici — un message d'erreur illisible est pire que pas de message.
  danger: '#b23c17',
} as const;

/** Surtitre accent + titre display + sous-titre rassurant d'une étape. */
export function WizHeader({ surtitle, title, sub, accent }: { surtitle: string; title: ReactNode; sub?: string; accent: string }) {
  const { th } = useTheme();
  return (
    <div style={{ marginBottom: 20 }}>
      <div style={{ color: accent, fontFamily: th.fontUI, fontSize: 11, letterSpacing: 2.5, textTransform: 'uppercase', fontWeight: 700, marginBottom: 10 }}>{surtitle}</div>
      <div style={{ color: WIZ.text, fontFamily: th.fontDisplay, fontSize: 32, lineHeight: 1.08, fontWeight: 600 }}>{title}</div>
      {sub && <div style={{ color: WIZ.mute, fontFamily: th.fontUI, fontSize: 13.5, lineHeight: 1.5, marginTop: 8 }}>{sub}</div>}
    </div>
  );
}

export function WizLabel({ children }: { children: ReactNode }) {
  const { th } = useTheme();
  return <div style={{ color: WIZ.mute, fontFamily: th.fontUI, fontSize: 11, letterSpacing: 1.5, textTransform: 'uppercase', fontWeight: 700, marginBottom: 8 }}>{children}</div>;
}

export function WizError({ children }: { children: ReactNode }) {
  const { th } = useTheme();
  return (
    <div role="alert" style={{ background: 'rgba(255,122,77,.16)', color: WIZ.danger, boxShadow: 'inset 0 0 0 1px rgba(255,122,77,.45)', borderRadius: 10, padding: '10px 13px', fontFamily: th.fontUI, fontSize: 13, fontWeight: 600, marginBottom: 14 }}>
      {children}
    </div>
  );
}

/** CTA « Continuer → » (garde busy) + « Passer cette étape » discret. */
export function WizActions({ accent, busy, disabled = false, onNext, onSkip, nextLabel = 'Continuer →' }: {
  accent: string; busy: boolean; disabled?: boolean; onNext: () => void; onSkip?: () => void; nextLabel?: string;
}) {
  const { th } = useTheme();
  const locked = busy || disabled; // disabled = verrou externe (ex. upload en vol) sans changer le libellé
  return (
    <div style={{ display: 'flex', gap: 14, alignItems: 'center', marginTop: 22, flexWrap: 'wrap' }}>
      <button type="button" onClick={onNext} disabled={locked} style={{
        background: accent, color: inkOn(accent), border: 'none', borderRadius: 12,
        padding: '12px 26px', fontFamily: th.fontUI, fontSize: 14, fontWeight: 800,
        cursor: locked ? 'default' : 'pointer', opacity: locked ? 0.6 : 1,
      }}>
        {busy ? 'Enregistrement…' : nextLabel}
      </button>
      {onSkip && (
        <button type="button" onClick={onSkip} disabled={locked}
          style={{ background: 'transparent', border: 'none', color: WIZ.mute, fontFamily: th.fontUI, fontSize: 13, cursor: 'pointer' }}>
          Passer cette étape
        </button>
      )}
    </div>
  );
}
