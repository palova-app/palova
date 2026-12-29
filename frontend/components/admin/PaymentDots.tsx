'use client';
import { useTheme } from '@/lib/theme/ThemeProvider';
import { SETTLED_TINT } from '@/lib/theme/theme';
import type { PaymentDotsModel } from '@/lib/caisse/caisse';

/**
 * Rangée de pastilles de paiement d'un bloc du planning : 1 point plein par
 * paiement reçu, points vides jusqu'au nombre de joueurs ; tout vert + ✓ quand
 * la réservation est soldée, « +n » si plus de paiements que de places.
 */
export function PaymentDots({ dots, color }: { dots: PaymentDotsModel; color: string }) {
  const { th } = useTheme();
  // Un point de 6 px ne porte aucun texte : c'est un aplat décoratif, il garde la teinte vive.
  const fill = dots.settled ? SETTLED_TINT : color;
  return (
    <span style={{ display: 'flex', alignItems: 'center', gap: 3, height: 10 }}>
      {Array.from({ length: dots.slots }, (_, i) => {
        const on = dots.settled || i < dots.filled;
        return (
          <span key={i} style={{ width: 6, height: 6, borderRadius: '50%', boxSizing: 'border-box', background: on ? fill : 'transparent', border: on ? 'none' : `1px solid ${th.textFaint}` }} />
        );
      })}
      {dots.overflow > 0 && <span style={{ fontFamily: th.fontMono, fontSize: 9, color: th.textMute, lineHeight: 1 }}>+{dots.overflow}</span>}
      {dots.settled && <span style={{ fontSize: 9, fontWeight: 700, color: th.settled, lineHeight: 1 }}>✓</span>}
    </span>
  );
}
