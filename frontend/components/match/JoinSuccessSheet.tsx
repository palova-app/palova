'use client';
import { useTheme } from '@/lib/theme/ThemeProvider';
import { ACCENTS } from '@/lib/theme/theme';
import { Btn } from '@/components/ui/atoms';
import { SheetShell } from '@/components/ui/SheetShell';
import { SlotHeaderCard } from '@/components/booking/SlotHeaderCard';
import { PushNudge } from '@/components/notifications/PushNudge';

/**
 * « Vous êtes dans la partie » — le moment de réussite d'un join, pendant de `BookingSuccess`
 * côté réservation. Monté par les DEUX points d'entrée (`OpenMatchModals`, `RailJoinModals`)
 * une fois la place prise ET réglée (après la carte si le joueur paie en ligne).
 *
 * ⚠️ C'est ICI, et plus dans `JoinMatchSheet`, que vit l'invitation aux notifications
 * (déplacée le 2026-09-30) : posée avant le paiement, elle détournait le joueur juste avant
 * de payer ; après la place prise, sa promesse (« si la partie bouge ») a enfin un objet.
 */
export function JoinSuccessSheet({ match, clubName, timezone, href, onClose }: {
  match: { resourceName: string; startTime: string; endTime: string };
  clubName: string;
  timezone?: string;
  /** Page de la partie — absent quand on y est déjà. */
  href?: string;
  onClose: () => void;
}) {
  const { th } = useTheme();
  return (
    <SheetShell onClose={onClose} label="Vous êtes dans la partie">
      <div style={{ padding: '22px 20px 20px', fontFamily: th.fontUI }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
          <span aria-hidden style={{
            width: 38, height: 38, borderRadius: 999, flexShrink: 0,
            display: 'flex', alignItems: 'center', justifyContent: 'center',
            background: `${ACCENTS.emerald}22`, color: th.settled, fontSize: 20, fontWeight: 800,
          }}>✓</span>
          <div style={{ fontSize: 22, fontWeight: 700, color: th.text, letterSpacing: -0.3 }}>
            Vous êtes dans la partie
          </div>
        </div>
        <SlotHeaderCard
          title={match.resourceName} chip={clubName} amount=""
          startTime={match.startTime} endTime={match.endTime} timezone={timezone} />
        <PushNudge reason="Être prévenu si la partie bouge." style={{ marginTop: 14 }} />
        <div style={{ display: 'flex', flexDirection: 'column', gap: 10, marginTop: 20 }}>
          <Btn onClick={onClose} style={{ width: '100%' }}>C&apos;est noté</Btn>
          {href && (
            <a href={href} style={{
              textAlign: 'center', fontSize: 14, fontWeight: 600, color: th.accentInk,
              textDecoration: 'none', padding: '6px 0',
            }}>Voir la partie</a>
          )}
        </div>
      </div>
    </SheetShell>
  );
}
