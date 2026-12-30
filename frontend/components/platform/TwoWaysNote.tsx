'use client';
import { useTheme } from '@/lib/theme/ThemeProvider';
import { PlatformLink } from '@/components/ui/PlatformLink';
import { TWO_WAYS_PATH, TWO_WAYS_REMINDER } from '@/lib/club/twoWays';

/**
 * Le rappel « avec nous, ou chez vous », le même partout. `PlatformLink` : /tarifs et l'accueil
 * archivé s'affichent aussi sur un hôte club. `color`/`muted` : encres fixes sur un fond fixe.
 */
export function TwoWaysNote({ color, muted, style }: { color?: string; muted?: string; style?: React.CSSProperties }) {
  const { th } = useTheme();
  const ink = color ?? th.text;
  return (
    <p data-testid="deux-facons" style={{ fontFamily: th.fontUI, fontSize: 14.5, lineHeight: 1.55, color: muted ?? th.textMute, margin: 0, maxWidth: 620, ...style }}>
      <strong style={{ color: ink }}>{TWO_WAYS_REMINDER.title}</strong>{' '}
      {TWO_WAYS_REMINDER.text}{' '}
      <PlatformLink path={TWO_WAYS_PATH} style={{ color: ink, fontWeight: 700, textDecoration: 'underline', textUnderlineOffset: 3 }}>{TWO_WAYS_REMINDER.link}</PlatformLink>
    </p>
  );
}
