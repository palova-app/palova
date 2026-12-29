'use client';

import { useState } from 'react';
import { useTheme } from '@/lib/theme/ThemeProvider';
import { tintInk } from '@/lib/theme/theme';
import { Icon } from '@/components/ui/Icon';
import { Markdown } from '@/components/ui/Markdown';

/**
 * Item d'accordéon question/réponse, partagé par la FAQ publique (FaqView) et le
 * centre d'aide (HelpCenter). Le markdown est rendu par <Markdown> : pas de HTML brut.
 *
 * `tint` = la teinte de la RUBRIQUE d'où vient la réponse (HELP_TINTS) : elle ne colore
 * que le chevron, et le filet de la carte une fois ouverte — c'est ce qui rattache une
 * réponse dépliée à son titre de rubrique, souvent poussé loin au-dessus. Jamais un aplat :
 * le corps de la réponse est du texte long, il se lit sur la surface neutre.
 */
export function AccordionItem({ id, question, answer, badge, defaultOpen = false, footer, tint }: {
  id?: string;
  question: string;
  answer: string;
  badge?: string;
  defaultOpen?: boolean;
  footer?: React.ReactNode;
  tint?: string;
}) {
  const { th } = useTheme();
  const [open, setOpen] = useState(defaultOpen);
  const border = open && tint ? `${tint}${th.mode === 'floodlit' ? '66' : '7a'}` : th.line;
  return (
    <div id={id} style={{ background: th.surface, border: `1px solid ${border}`, borderRadius: 14, overflow: 'hidden', scrollMarginTop: 90 }}>
      <button
        onClick={() => setOpen((o) => !o)}
        aria-expanded={open}
        style={{
          width: '100%', display: 'flex', alignItems: 'center', gap: 12, padding: '16px 18px',
          background: 'transparent', border: 'none', cursor: 'pointer', textAlign: 'left',
          fontFamily: th.fontUI, fontSize: 15.5, fontWeight: 600, color: th.text,
        }}
      >
        <span style={{ flex: 1 }}>{question}</span>
        {badge && (
          <span style={{
            flexShrink: 0, padding: '3px 9px', borderRadius: 999, background: th.surface2,
            fontFamily: th.fontUI, fontSize: 11.5, fontWeight: 700, color: th.textMute, whiteSpace: 'nowrap',
          }}>{badge}</span>
        )}
        <span style={{ flexShrink: 0, display: 'flex', transform: open ? 'rotate(90deg)' : 'none', transition: 'transform .15s' }}>
          <Icon name="chevR" size={18} color={tint ? tintInk(th.mode, tint) : th.textMute} />
        </span>
      </button>
      {open && (
        <div style={{ padding: '0 18px 16px' }}>
          <Markdown>{answer}</Markdown>
          {footer}
        </div>
      )}
    </div>
  );
}
