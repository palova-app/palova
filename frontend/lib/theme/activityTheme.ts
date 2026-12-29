import type { CSSProperties } from 'react';
import { ACCENTS, blend, contrastRatio, inkOn, shade, type Theme, type ThemeMode } from '@/lib/theme/theme';
export type ActivityKind = 'tournament' | 'lesson' | 'event';

/** Palette des activités validée, indépendante de la couleur du club. */
export function activityTint(kind: ActivityKind, mode?: ThemeMode, text = '#eaf2fa'): string {
  if (kind === 'lesson') return ACCENTS.apricot;
  if (kind === 'tournament') return mode === 'floodlit' ? blend(ACCENTS.blue, text, .68) : ACCENTS.blue;
  return mode === 'floodlit' ? ACCENTS.cyan : shade(blend(ACCENTS.cyan, ACCENTS.blue, .60), .62);
}
export function activityVariables(th: Theme, accent: string): CSSProperties {
  const night = th.mode === 'floodlit';
  const dateBg = night ? blend(accent, th.surface, .27) : accent;
  // Pastille teintée : `--activity-ink` est souvent la couleur MÊME de l'activité, donc invisible
  // posée sur `--activity-tint`. Fond pâle + encre dont le contraste est garanti sur CE fond.
  const softBg = blend(accent, th.bgElev, night ? .18 : .10);
  const softInk = [accent, blend(accent, th.text, .50), th.text].find((c) => contrastRatio(c, softBg) >= 4.5) ?? th.text;
  return {
    '--ev-font': th.fontUI, '--ev-title': th.fontTitle, '--ev-text': th.text,
    '--ev-muted': th.textMute, '--ev-surface2': th.surface2, '--ev-line': th.line,
    '--ev-line-strong': th.lineStrong, '--ev-accent': th.accent, '--ev-on-accent': th.onAccent,
    '--activity-danger': th.danger, '--activity-tint': accent,
    '--activity-ink': contrastRatio(accent, th.bgElev) >= 4.5 ? accent : blend(accent, th.text, .50),
    '--activity-date-bg': dateBg, '--activity-date-ink': inkOn(dateBg),
    '--activity-soft-bg': softBg, '--activity-soft-ink': softInk,
    '--activity-footer-bg': th.surface2,
    '--activity-arrow-bg': blend(accent, th.surface, night ? .18 : .10),
  } as CSSProperties;
}
