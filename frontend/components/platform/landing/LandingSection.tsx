'use client';
import { ReactNode } from 'react';
import { useTheme } from '@/lib/theme/ThemeProvider';

/**
 * En-tête éditorial des sections « de service » de /pour-les-clubs (tarifs, questions) : même
 * langage que les sections de la vitrine (`ShowcaseSection`) — point + libellé, titre display —
 * pour que la page ne change pas de voix en arrivant en bas. `id` sert aux ancres de l'en-tête.
 */
export function LandingSection({ id, kicker, title, subtitle, children }: {
  id?: string; kicker: string; title: string; subtitle?: string; children: ReactNode;
}) {
  const { th } = useTheme();
  return (
    <section id={id} style={{ padding: '64px 20px 0', scrollMarginTop: 80 }}>
      <div style={{ maxWidth: 820, margin: '0 auto' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
          <span aria-hidden="true" style={{ width: 8, height: 8, borderRadius: 4, background: th.accent }} />
          <span style={{ fontFamily: th.fontUI, fontSize: 13, fontWeight: 700, color: th.textMute }}>{kicker}</span>
        </div>
        <h2 style={{
          fontFamily: th.fontDisplay, fontWeight: 600, fontSize: 'clamp(28px, 3.6vw, 36px)', lineHeight: 1.08,
          letterSpacing: -0.9, color: th.text, margin: '12px 0 0',
        }}>
          {title}
        </h2>
        {subtitle && (
          <p style={{ fontFamily: th.fontUI, fontSize: 16, lineHeight: 1.55, color: th.textMute, margin: '12px 0 0', maxWidth: 560 }}>
            {subtitle}
          </p>
        )}
        <div style={{ marginTop: 24 }}>{children}</div>
      </div>
    </section>
  );
}
