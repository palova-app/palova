'use client';
import { useTheme } from '@/lib/theme/ThemeProvider';

/**
 * Code de validation affiché quand le backend l'a renvoyé dans sa réponse — ce qu'il ne fait
 * QUE sans SMTP configuré (dev). Aucun email n'est parti : l'écran qui monte ce bloc doit le
 * dire, pas prétendre un envoi. Partagé par VerifyCodeForm et ResetPasswordForm.
 */
export function DevCode({ code }: { code: string }) {
  const { th } = useTheme();
  return (
    <div style={{ background: th.surface2, borderRadius: 10, padding: '10px 14px', display: 'flex', alignItems: 'baseline', gap: 12 }}>
      <span style={{ fontFamily: th.fontUI, fontSize: 11.5, fontWeight: 700, letterSpacing: 0.5, textTransform: 'uppercase', color: th.textFaint }}>Code</span>
      <span style={{ fontFamily: th.fontMono, fontSize: 20, letterSpacing: 3, color: th.text }}>{code}</span>
    </div>
  );
}
