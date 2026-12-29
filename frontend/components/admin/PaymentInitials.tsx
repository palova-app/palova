'use client';
import { useTheme } from '@/lib/theme/ThemeProvider';
import { inkOn } from '@/lib/theme/theme';
import type { PastillesModel } from '@/lib/caisse/caisseRegister';

/**
 * Pastilles-initiales de paiement d'un bloc du planning : verte + initiales
 * quand la place est réglée, contour clair sinon, pointillés si la place est
 * vide. `compact` (petits créneaux) plafonne l'aperçu aux 2 premières places.
 */
export function PaymentInitials({ model, compact }: { model: PastillesModel; compact?: boolean }) {
  const { th } = useTheme();
  const seats = compact ? model.seats.slice(0, 2) : model.seats;
  const size = compact ? 12 : 15;
  const fontSize = compact ? 6.5 : 7.5;
  return (
    <span style={{ display: 'flex', alignItems: 'center', gap: 3, height: size }}>
      {seats.map((seat, i) => seat ? (
        <span key={i} style={{
          width: size, height: size, borderRadius: '50%', boxSizing: 'border-box',
          display: 'flex', alignItems: 'center', justifyContent: 'center',
          fontFamily: th.fontUI, fontWeight: 700, fontSize, lineHeight: 1,
          // ⚠️ L'ENCRE en fond, pas la teinte vive : cette pastille PORTE des initiales à
          // 7,5 px. Sur le vert vif elles faisaient 2,69:1. Et l'encre POSÉE DESSUS vient
          // d'`inkOn`, jamais d'un `#fff` en dur : en mode nuit `settled` redevient le vert
          // vif, où le blanc retomberait exactement au même 2,69:1.
          background: seat.paid ? th.settled : th.surface,
          color: seat.paid ? inkOn(th.settled) : th.textMute,
          border: seat.paid ? 'none' : `1px solid ${th.line}`,
        }}>{seat.initials}</span>
      ) : (
        <span key={i} style={{ width: size, height: size, borderRadius: '50%', boxSizing: 'border-box', border: `1px dashed ${th.textFaint}` }} />
      ))}
      {!compact && model.settled && <span style={{ fontSize: 9, fontWeight: 700, color: th.settled, lineHeight: 1 }}>✓</span>}
    </span>
  );
}
