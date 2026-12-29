'use client';
import { useState } from 'react';
import { useTheme } from '@/lib/theme/ThemeProvider';
import { Icon } from '@/components/ui/Icon';
import { LandingSection } from './LandingSection';
import { FAQ_ITEMS } from '@/lib/club/landingContent';

export function LandingFaq() {
  const { th } = useTheme();
  const [openId, setOpenId] = useState<string | null>(null);

  return (
    <LandingSection id="faq" kicker="Questions" title="Les questions qui reviennent">
      <div style={{ display: 'grid', gap: 8 }}>
        {FAQ_ITEMS.map((item) => {
          const open = openId === item.id;
          return (
            <div key={item.id} style={{ background: th.bgElev, border: `1px solid ${th.line}`, borderRadius: 14, overflow: 'hidden' }}>
              <button
                type="button"
                onClick={() => setOpenId(open ? null : item.id)}
                aria-expanded={open}
                style={{
                  width: '100%', display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12,
                  background: 'none', border: 'none', cursor: 'pointer', textAlign: 'left',
                  padding: '14px 16px', fontFamily: th.fontUI, fontSize: 14.5, fontWeight: 700, color: th.text,
                }}
              >
                {item.question}
                <Icon name="chevR" size={16} color={th.textMute}
                  style={{ transform: open ? 'rotate(90deg)' : 'rotate(0deg)', transition: 'transform 0.15s', flexShrink: 0 }} />
              </button>
              {open && (
                <p style={{ margin: 0, padding: '0 16px 16px', fontFamily: th.fontUI, fontSize: 13.5, lineHeight: 1.55, color: th.textMute }}>
                  {item.answer}
                </p>
              )}
            </div>
          );
        })}
      </div>
    </LandingSection>
  );
}
