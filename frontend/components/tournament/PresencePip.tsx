'use client';
import { useTheme } from '@/lib/theme/ThemeProvider';
import { ACCENTS, Theme } from '@/lib/theme/theme';
import { Icon } from '@/components/ui/Icon';
import type { MarkTablePresence } from '@/lib/api';
import type { TeamState } from '@/lib/tournament/markTable';

/**
 * Couleur d'un état de présence. Une seule source pour la pastille, le liseré de tuile et la
 * jauge du bandeau : un même état a exactement la même teinte partout, sinon le J/A doit
 * réapprendre le code couleur à chaque zone de l'écran.
 */
export function presenceColor(p: MarkTablePresence, th: Theme): string {
  return p === 'PRESENT' ? ACCENTS.emerald : p === 'ABSENT' ? ACCENTS.coral : th.lineStrong;
}

/** Couleur d'un état de binôme (liseré de tuile) — même vocabulaire que `presenceColor`. */
export function teamColor(s: TeamState, th: Theme): string {
  if (s === 'READY') return ACCENTS.emerald;
  if (s === 'INCOMPLETE') return ACCENTS.coral;
  if (s === 'WAITING') return ACCENTS.violet;
  return th.lineStrong;
}

/**
 * Marque de pointage DESSINÉE (disque plein + coche/croix, ou anneau creux si pas encore vu).
 * Volontairement pas un emoji : ✅/✕ changent de dessin et de chasse d'un OS à l'autre, jurent
 * à côté du Geist, et ne se teintent pas — or c'est la couleur qui porte l'information ici.
 * `aria-hidden` : l'état est déjà dans le nom accessible de la ligne (cf. `presenceLabel`).
 */
export function PresencePip({ presence, size = 24 }: { presence: MarkTablePresence; size?: number }) {
  const { th } = useTheme();
  const filled = presence !== 'UNSEEN';
  return (
    <span aria-hidden="true" style={{
      width: size, height: size, borderRadius: '50%', flexShrink: 0,
      display: 'inline-flex', alignItems: 'center', justifyContent: 'center',
      background: filled ? presenceColor(presence, th) : 'transparent',
      boxShadow: filled ? 'none' : `inset 0 0 0 2px ${th.lineStrong}`,
      transition: 'background .18s ease, box-shadow .18s ease',
    }}>
      {filled && <Icon name={presence === 'PRESENT' ? 'check' : 'x'} size={Math.round(size * 0.58)} color="#fff" />}
    </span>
  );
}
