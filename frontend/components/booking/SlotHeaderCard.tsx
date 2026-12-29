'use client';
import { ReactNode } from 'react';
import { useTheme } from '@/lib/theme/ThemeProvider';
import { Icon, IconName } from '@/components/ui/Icon';

/** « 08h00 » dans le fuseau du club. */
function formatHour(iso: string, tz = 'Europe/Paris'): string {
  return new Intl.DateTimeFormat('fr-FR', { hour: '2-digit', minute: '2-digit', timeZone: tz })
    .format(new Date(iso)).replace(':', 'h');
}

/**
 * Carte « hero » d'un créneau : glyphe + nom du terrain + chip, date/horaire/durée en pleine
 * largeur, montant focal à droite.
 *
 * ⚠️ UN SEUL exemplaire pour les deux engagements qui portent sur un créneau — réserver
 * (`BookingModal`) et rejoindre une partie (`JoinMatchSheet`) : deux copies dériveraient au
 * premier ajustement (cf. `ParticipantsGrid`/`TeamsGrid`, réalignés à la main). Ce qui change
 * d'une surface à l'autre passe par `amount`/`amountNote`, jamais par une seconde carte.
 */
export function SlotHeaderCard({
  icon = 'ball', title, chip, amount, amountNote, startTime, endTime, timezone,
  durationLabel, offPeak = false, marginTop = 14,
}: {
  icon?: IconName;
  title: string;
  /** Pastille à droite du titre (format du terrain, nom du club…). */
  chip?: ReactNode;
  /** Montant focal (déjà formaté, ex. « 25€ »). */
  amount: string;
  /** Ligne sous le montant (ex. « ≈ 6,25 € / pers · 4 j. »). */
  amountNote?: ReactNode;
  startTime: string;
  endTime: string;
  timezone?: string;
  durationLabel?: string;
  offPeak?: boolean;
  marginTop?: number;
}) {
  const { th } = useTheme();
  const dateLabel = new Intl.DateTimeFormat('fr-FR', { weekday: 'long', day: 'numeric', month: 'long', timeZone: timezone }).format(new Date(startTime));
  return (
    <div style={{ position: 'relative', overflow: 'hidden', marginTop, background: th.surface2, border: `1px solid ${th.line}`, borderRadius: 20, padding: '16px 18px' }}>
      {/* Lavis diagonal à l'accent du club (purement décoratif). */}
      <div aria-hidden style={{ position: 'absolute', inset: 0, background: `linear-gradient(135deg, ${th.accent}24 0%, transparent 58%)`, pointerEvents: 'none' }} />
      <div style={{ position: 'relative', display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 14 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 12, minWidth: 0 }}>
          <span style={{ width: 44, height: 44, flex: '0 0 auto', borderRadius: 13, background: `${th.accent}1f`, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
            <Icon name={icon} size={24} color={th.accentInk} />
          </span>
          <div style={{ minWidth: 0 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
              <span style={{ fontFamily: th.fontDisplay, fontSize: 21, fontWeight: 700, letterSpacing: -0.4, color: th.text }}>{title}</span>
              {chip && (
                <span style={{ fontFamily: th.fontUI, fontSize: 10.5, fontWeight: 700, color: th.textMute, border: `1px solid ${th.lineStrong}`, background: th.bgElev, borderRadius: 999, padding: '2px 9px' }}>{chip}</span>
              )}
            </div>
          </div>
        </div>
        <div style={{ textAlign: 'right', whiteSpace: 'nowrap' }}>
          <div style={{ fontFamily: th.fontDisplay, fontSize: 34, fontWeight: 800, letterSpacing: -1.3, color: th.text, lineHeight: 0.95 }}>{amount}</div>
          {amountNote && <div style={{ fontFamily: th.fontUI, fontSize: 12, color: th.textMute, marginTop: 5 }}>{amountNote}</div>}
        </div>
      </div>
      {/* Date + horaire en pleine largeur (ré-indentées sous le nom) : hors de la colonne
          écrasée par la colonne prix, donc « Samedi 11 Juillet » et « 08h00 → 09h30 · 1 h 30 »
          ne se coupent jamais, quelle que soit la largeur de l'écran. */}
      <div style={{ position: 'relative', paddingLeft: 56, marginTop: 8 }}>
        <div style={{ fontFamily: th.fontUI, fontSize: 14.5, fontWeight: 600, color: th.text, textTransform: 'capitalize' }}>{dateLabel}</div>
        <div style={{ marginTop: 4, fontFamily: th.fontUI, fontSize: 13.5, color: th.textMute, display: 'flex', alignItems: 'center', gap: 7, flexWrap: 'wrap' }}>
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: 7, whiteSpace: 'nowrap' }}>
            <Icon name="clock" size={13} color={th.textFaint} />
            {formatHour(startTime, timezone)} → {formatHour(endTime, timezone)}
          </span>
          {durationLabel && <span style={{ whiteSpace: 'nowrap' }}>· {durationLabel}</span>}
          {offPeak && (
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4, fontFamily: th.fontUI, fontSize: 10.5, fontWeight: 700, color: th.warning, background: `${th.warning}22`, borderRadius: 6, padding: '2px 7px' }}>
              <Icon name="moon" size={10} color={th.warning} />heures creuses
            </span>
          )}
        </div>
      </div>
    </div>
  );
}
