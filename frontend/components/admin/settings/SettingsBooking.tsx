'use client';
import type { ClubAdminDetail } from '@/lib/api';
import { Segmented } from '@/components/ui/atoms';
import { CANCEL_PRESETS } from '@/lib/admin/onboarding';
import { DAY_PRESETS_PUBLIC, DAY_PRESETS_MEMBER, BOOKING_RELEASE_MODE_HELP } from '@/lib/admin/adminSettings';
import { PresetChips } from './PresetChips';
import { SwitchRow } from '@/components/ui/SwitchRow';
import { SettingsTabProps, useSettingsStyles } from './shared';
import type { BookingQuotas } from '@/lib/api';

const CANCEL_HOURS = CANCEL_PRESETS.map((p) => p.hours);              // [0, 4, 24]
const cancelLabel = (n: number) => CANCEL_PRESETS.find((p) => p.hours === n)?.label ?? `${n} h avant`;

const EMPTY_QUOTAS: BookingQuotas = {
  model: 'UPCOMING',
  subscriber: { peak: null, offPeak: null },
  nonSubscriber: { peak: null, offPeak: null },
};

export function SettingsBooking({ club, set }: SettingsTabProps) {
  const { th, card, label, field, h2, hint } = useSettingsStyles();
  const rolling = club.bookingReleaseMode === 'ROLLING_SLOT';
  const quotas = club.bookingQuotas ?? null;

  const setQuotaLimit = (who: 'subscriber' | 'nonSubscriber', kind: 'peak' | 'offPeak', raw: string) => {
    if (!quotas) return;
    const v = raw === '' ? null : Math.max(0, Math.min(999, Math.trunc(Number(raw))));
    set('bookingQuotas', { ...quotas, [who]: { ...quotas[who], [kind]: v } });
  };

  return (
    <>
      <div style={card}>
        <h2 style={h2}>Réservation à l&apos;avance</h2>
        <p style={hint}>Jusqu&apos;à combien de jours à l&apos;avance vos joueurs peuvent réserver. Les abonnés profitent d&apos;une fenêtre élargie.</p>
        <span style={label}>Fenêtre publique (jours)</span>
        <PresetChips presets={DAY_PRESETS_PUBLIC} value={club.publicBookingDays} unit="jours" min={0} max={365}
          onChange={(v) => set('publicBookingDays', v)} />
        <span style={{ ...label, marginTop: 18 }}>Fenêtre abonnés (jours)</span>
        <PresetChips presets={DAY_PRESETS_MEMBER} value={club.memberBookingDays} unit="jours" min={0} max={365}
          onChange={(v) => set('memberBookingDays', v)} />

        <div style={{ marginTop: 18 }}>
          <span style={label}>Ouverture des nouvelles réservations</span>
          <Segmented
            options={[
              { value: 'DAY_AT_HOUR', label: 'Journée à heure fixe' },
              { value: 'ROLLING_SLOT', label: 'Au fil de l’eau' },
              { value: 'WINDOW_SHIFT', label: 'Fenêtre glissante' },
            ]}
            value={club.bookingReleaseMode}
            onChange={(v) => set('bookingReleaseMode', v as ClubAdminDetail['bookingReleaseMode'])}
          />
          <p style={{ fontFamily: th.fontUI, fontSize: 12.5, color: th.textMute, margin: '8px 0 0' }}>
            {BOOKING_RELEASE_MODE_HELP[club.bookingReleaseMode]}
          </p>
        </div>
        <div style={{ display: 'flex', gap: 12, marginTop: 12, opacity: rolling ? 0.4 : 1 }}>
          <div style={{ flex: 1 }}>
            <span style={label}>Heure publique (0-23)</span>
            <input type="number" min={0} max={23} disabled={rolling}
              value={club.publicReleaseHour} onChange={(e) => set('publicReleaseHour', Number(e.target.value))} style={field} />
          </div>
          <div style={{ flex: 1 }}>
            <span style={label}>Heure abonnés (0-23)</span>
            <input type="number" min={0} max={23} disabled={rolling}
              value={club.memberReleaseHour} onChange={(e) => set('memberReleaseHour', Number(e.target.value))} style={field} />
          </div>
        </div>
      </div>

      <div style={card}>
        <h2 style={h2}>Délais (annulation & changement de joueurs)</h2>
        <p style={hint}>Au-delà de ce délai avant le début, le joueur ne peut plus annuler / modifier les joueurs de sa partie.</p>
        <span style={label}>Annulation</span>
        <PresetChips presets={CANCEL_HOURS} value={club.cancellationCutoffHours} format={cancelLabel} min={0} max={365}
          onChange={(v) => set('cancellationCutoffHours', v)} />
        <span style={{ ...label, marginTop: 18 }}>Changement de joueurs</span>
        <PresetChips presets={CANCEL_HOURS} value={club.playerChangeCutoffHours} format={cancelLabel} min={0} max={365}
          onChange={(v) => set('playerChangeCutoffHours', v)} />
        <div style={{ marginTop: 16 }}>
          <SwitchRow
            checked={club.refundOnCancelWithinCutoff}
            onChange={(v) => set('refundOnCancelWithinCutoff', v)}
            title="Rembourser automatiquement en cas d’annulation dans les délais"
            description="Le joueur est remboursé (recrédit du carnet / porte-monnaie si prépayé) lorsqu’il annule avant le délai."
          />
        </div>
        <div style={{ marginTop: 16 }}>
          <SwitchRow
            title="Rembourser un joueur qui quitte une partie payée"
            description="Sa place redevient libre et un autre joueur va la payer. Décochez pour appliquer votre délai d’annulation."
            checked={club.matchLeaveRefund === 'ALWAYS'}
            onChange={(v) => set('matchLeaveRefund', v ? 'ALWAYS' : 'WITHIN_CUTOFF')}
          />
        </div>
      </div>

      <div style={card}>
        <h2 style={h2}>Quotas de réservation</h2>
        <p style={hint}>Limitez le nombre de réservations par joueur, en heures pleines et creuses, avec des limites différentes pour les abonnés. Vide = illimité, 0 = bloqué.</p>
        <SwitchRow
          checked={!!quotas}
          onChange={(on) => set('bookingQuotas', on ? EMPTY_QUOTAS : null)}
          title="Limiter les réservations par joueur"
        />
        {quotas && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 14, marginTop: 16 }}>
            <div>
              <span style={label}>Période de comptage</span>
              <Segmented
                options={[{ value: 'UPCOMING', label: 'À venir simultanées' }, { value: 'WEEKLY', label: 'Par semaine' }]}
                value={quotas.model}
                onChange={(v) => set('bookingQuotas', { ...quotas, model: v as BookingQuotas['model'] })}
              />
            </div>
            <div style={{ display: 'grid', gridTemplateColumns: '110px 1fr 1fr', gap: 10, alignItems: 'center', fontFamily: th.fontUI, fontSize: 14, color: th.text }}>
              <span />
              <span style={{ ...label, marginBottom: 0 }}>Heures pleines</span>
              <span style={{ ...label, marginBottom: 0 }}>Heures creuses</span>
              {(['nonSubscriber', 'subscriber'] as const).map((who) => (
                <span key={`${who}-row`} style={{ display: 'contents' }}>
                  <span>{who === 'subscriber' ? 'Abonnés' : 'Non-abonnés'}</span>
                  <input type="number" min={0} max={999} placeholder="illimité" value={quotas[who].peak ?? ''}
                    onChange={(e) => setQuotaLimit(who, 'peak', e.target.value)} style={field} />
                  <input type="number" min={0} max={999} placeholder="illimité" value={quotas[who].offPeak ?? ''}
                    onChange={(e) => setQuotaLimit(who, 'offPeak', e.target.value)} style={field} />
                </span>
              ))}
            </div>
          </div>
        )}
      </div>
    </>
  );
}
