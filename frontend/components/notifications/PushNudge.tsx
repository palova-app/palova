'use client';
import { CSSProperties, useEffect, useState } from 'react';
import { useTheme } from '@/lib/theme/ThemeProvider';
import { useAuth } from '@/lib/hooks/useAuth';
import { usePush } from '@/lib/hooks/usePush';
import { useInstallPrompt } from '@/lib/hooks/useInstallPrompt';
import { pushNudgeState } from '@/lib/notifications/pushNudge';
import { InstallHelpDialog } from '@/components/install/InstallHelpDialog';
import { Icon } from '@/components/ui/Icon';

/** Une instance qui obtient la permission l'annonce ; les autres s'éteignent sans re-sonder. */
export const PUSH_GRANTED_EVENT = 'palova:push-granted';

/**
 * L'invitation à activer les notifications — RENDU UNIQUE, posé aux cinq points de montage
 * décrits par docs/superpowers/specs/2026-09-13-demande-activation-push-design.md.
 *
 * ⚠️ Une ligne dans le FLUX, jamais un calque : elle n'interrompt rien, elle n'a pas de « non »
 * à offrir, et elle disparaît d'elle-même dès que le push est activé. C'est ce qui rend le
 * nagging structurellement impossible — il n'y a ni compteur ni refus à mémoriser.
 * ⚠️ Ne jamais recopier ce rendu sur une sixième surface : passer par ce composant
 * (`__tests__/pushNudgeUsage.test.ts` garde l'unicité).
 */
export function PushNudge({ reason, style }: { reason: string; style?: CSSProperties }) {
  const { th } = useTheme();
  const { token } = useAuth();
  const { status, subscribe } = usePush();
  const { state: install, promptInstall } = useInstallPrompt();
  const [help, setHelp] = useState(false);
  const [grantedElsewhere, setGrantedElsewhere] = useState(false);

  useEffect(() => {
    if (status === 'granted') window.dispatchEvent(new Event(PUSH_GRANTED_EVENT));
  }, [status]);

  useEffect(() => {
    const off = () => setGrantedElsewhere(true);
    window.addEventListener(PUSH_GRANTED_EVENT, off);
    return () => window.removeEventListener(PUSH_GRANTED_EVENT, off);
  }, []);

  const state = grantedElsewhere ? 'hidden' : pushNudgeState({ signedIn: !!token, push: status });
  if (state === 'hidden') return null;
  const ask = state === 'ask';

  return (
    <>
      <div style={{
        display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap',
        borderRadius: 12, padding: '9px 12px',
        background: th.surface2, boxShadow: `inset 0 0 0 1px ${th.line}`,
        ...style,
      }}>
        <Icon name="bell" size={14} color={th.accentWarm} style={{ flexShrink: 0 }} />
        <span style={{ flex: 1, minWidth: 140, fontFamily: th.fontUI, fontSize: 12.5, color: th.textMute }}>
          {reason}
        </span>
        <button type="button"
          onClick={() => {
            if (ask) { void subscribe(); return; }
            if (install === 'native') promptInstall(); else setHelp(true);
          }}
          style={{
            border: 'none', cursor: 'pointer', borderRadius: 999, padding: '6px 14px',
            background: th.accent, color: th.onAccent,
            fontFamily: th.fontUI, fontSize: 13, fontWeight: 700,
            WebkitTapHighlightColor: 'transparent',
          }}>
          {ask ? 'Activer' : 'Installer'}
        </button>
      </div>
      {help && <InstallHelpDialog state={install} onClose={() => setHelp(false)} />}
    </>
  );
}
