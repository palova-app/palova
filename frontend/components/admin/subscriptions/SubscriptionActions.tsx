'use client';
import { useState } from 'react';
import { api, SubscriberRow, SubscriptionPlanSummary, PaymentMethod } from '@/lib/api';
import { useTheme } from '@/lib/theme/ThemeProvider';
import { Theme, dangerBanner } from '@/lib/theme/theme';
import { eurosTrim as eur } from '@/lib/caisse/payments';
import { planPriceSuffix } from '@/lib/admin/offerPeriod';
import { Btn } from '@/components/ui/atoms';
import { ConfirmDialog } from '@/components/ui/ConfirmDialog';
import { DateField } from '@/components/ui/DateField';

type Action = 'renew' | 'change' | 'cancel' | 'schedule-cancel' | null;

const day = (iso: string) => iso.slice(0, 10);
const readable = (iso: string) =>
  new Date(iso).toLocaleDateString('fr-FR', { day: 'numeric', month: 'long', year: 'numeric' });
const SALE_METHODS: { m: PaymentMethod; label: string }[] = [
  { m: 'CARD', label: 'Carte' }, { m: 'CASH', label: 'Espèces' }, { m: 'TRANSFER', label: 'Virement' },
  { m: 'VOUCHER', label: 'Ticket CE' }, { m: 'OTHER', label: 'Autre' },
];

export function SubscriptionActions({ action, sub, plans, clubId, token, role, onClose, onDone }: {
  action: Action;
  sub: Pick<SubscriberRow,
    'id' | 'planId' | 'planName' | 'expiresAt' | 'periodPriceSnapshot' | 'periodMonths'
    | 'commitmentEndsAt' | 'cancelAt' | 'freeExitSince' | 'cancelFloor'> | null;
  plans: SubscriptionPlanSummary[]; clubId: string; token: string;
  /** Seul un OWNER/ADMIN peut franchir la borne d'engagement. Le serveur retranche de
   *  toute façon (409) : ce drapeau évite juste de proposer un geste voué à l'échec. */
  role?: string;
  onClose: () => void; onDone: () => void;
}) {
  const { th } = useTheme();
  const [method, setMethod] = useState<PaymentMethod>('CARD');
  const [voucherRef, setVoucherRef] = useState('');
  const [planId, setPlanId] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [cancelDay, setCancelDay] = useState('');
  const [forcing, setForcing] = useState(false);
  if (!action || !sub) return null;

  const run = async (fn: () => Promise<unknown>) => {
    setBusy(true); setErr(null);
    try { await fn(); onDone(); }
    catch (e) { setErr((e as Error).message); }
    finally { setBusy(false); }
  };
  const payBody = () => ({ method, voucherRef: method === 'VOUCHER' ? voucherRef : undefined });
  const canPay = method !== 'VOUCHER' || voucherRef.trim().length > 0;

  if (action === 'schedule-cancel') {
    const canForce = role === 'OWNER' || role === 'ADMIN';
    const engaged = !!sub.commitmentEndsAt && new Date(sub.commitmentEndsAt) > new Date();
    // La borne vient du SERVEUR. La sortie libre (art. L215-1) l'a déjà effacée si l'avis
    // de reconduction n'est pas parti : on ne rejoue pas cette règle ici.
    const floorDay = day(sub.cancelFloor);
    const minDay = forcing ? undefined : floorDay;
    return (
      <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
        {err && <div style={dangerBanner(th)}>{err}</div>}
        <div style={{ fontFamily: th.fontUI, fontWeight: 700, fontSize: 15, color: th.text }}>
          Programmer l’arrêt — {sub.planName}
        </div>

        {sub.cancelAt ? (
          <div style={{ fontFamily: th.fontUI, fontSize: 13, color: th.text }}>
            Arrêt déjà programmé le {readable(sub.cancelAt)}. Choisir une autre date le remplace.
          </div>
        ) : null}

        {sub.freeExitSince ? (
          <div style={{ fontFamily: th.fontUI, fontSize: 12.5, color: th.textMute, lineHeight: 1.5 }}>
            L’avis de reconduction n’a pas été envoyé dans les délais légaux : cet abonné peut
            arrêter quand il le souhaite, sans engagement opposable.
          </div>
        ) : engaged ? (
          <div style={{ fontFamily: th.fontUI, fontSize: 12.5, color: th.textMute, lineHeight: 1.5 }}>
            Engagé jusqu’au {readable(sub.commitmentEndsAt!)}.
          </div>
        ) : null}

        <div>
          <div style={label(th)}>Date d’arrêt</div>
          <DateField value={cancelDay} onChange={setCancelDay} min={minDay} ariaLabel="Date d’arrêt" width="100%" />
        </div>
        <div style={{ fontFamily: th.fontUI, fontSize: 12, color: th.textMute }}>
          Les droits restent ouverts jusqu’à cette date.
        </div>

        <div style={{ display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap' }}>
          <Btn disabled={busy || !cancelDay} onClick={() => run(() =>
            api.adminScheduleCancelSubscription(clubId, sub.id, new Date(`${cancelDay}T00:00:00.000Z`).toISOString(), token),
          )}>Programmer l’arrêt</Btn>
          <Btn variant="ghost" onClick={onClose}>Annuler</Btn>
          {canForce && engaged && !sub.freeExitSince && !forcing && (
            <button type="button" onClick={() => setForcing(true)}
              style={{ border: 'none', background: 'transparent', color: th.accentInk, cursor: 'pointer', fontFamily: th.fontUI, fontSize: 12.5, fontWeight: 700 }}>
              Résiliation exceptionnelle
            </button>
          )}
        </div>
        {forcing && (
          <div style={{ fontFamily: th.fontUI, fontSize: 12, color: th.textMute }}>
            Vous franchissez l’engagement de ce membre. Le geste sera tracé à votre nom.
          </div>
        )}
      </div>
    );
  }

  if (action === 'cancel') {
    return (
      <ConfirmDialog
        title="Résilier l’abonnement ?"
        detail={sub.planName}
        message={`L’abonnement sera résilié immédiatement (échéance perdue : ${new Date(sub.expiresAt).toLocaleDateString('fr-FR')}). Aucun remboursement automatique.`}
        confirmLabel="Résilier l’abonnement"
        busy={busy}
        onConfirm={() => run(() => api.adminCancelSubscription(clubId, sub.id, token))}
        onCancel={onClose}
      />
    );
  }

  const methodRow = (
    <div>
      <div style={label(th)}>Moyen de paiement</div>
      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
        {SALE_METHODS.map(({ m, label: l }) => (
          <button key={m} type="button" onClick={() => setMethod(m)} aria-pressed={method === m}
            style={chip(th, method === m)}>{l}</button>
        ))}
      </div>
      {method === 'VOUCHER' && (
        <input value={voucherRef} onChange={(e) => setVoucherRef(e.target.value)} placeholder="Référence du ticket"
          aria-label="Référence du ticket" style={input(th)} />
      )}
    </div>
  );

  return (
    <Modal th={th} onClose={onClose}>
      {action === 'renew' ? (
        <>
          <h3 style={title(th)}>Renouveler l’abonnement</h3>
          <p style={sub_(th)}>{sub.planName} · {eur(sub.periodPriceSnapshot)} € {planPriceSuffix(sub)} (tarif du membre). Prolonge la période sans perte de jours.</p>
          {methodRow}
          {err && <div style={errBox(th)}>{err}</div>}
          <div style={{ display: 'flex', gap: 10, marginTop: 16 }}>
            <Btn variant="surface" onClick={onClose} disabled={busy}>Annuler</Btn>
            <Btn onClick={() => run(() => api.adminRenewSubscription(clubId, sub.id, payBody(), token))} disabled={busy || !canPay}>
              Renouveler · {eur(sub.periodPriceSnapshot)} €
            </Btn>
          </div>
        </>
      ) : (
        <>
          <h3 style={title(th)}>Changer de forfait</h3>
          <p style={sub_(th)}>L’abonnement actuel est résilié ; le nouveau démarre aujourd’hui au plein tarif (pas de prorata).</p>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
            {plans.filter((p) => p.isActive && p.id !== sub.planId).map((p) => (
              <button key={p.id} type="button" onClick={() => setPlanId(p.id)} aria-pressed={planId === p.id}
                style={planCard(th, planId === p.id)}>
                <b>{p.name}</b><span>{eur(p.periodPrice)} € {planPriceSuffix(p)}</span>
              </button>
            ))}
          </div>
          <div style={{ marginTop: 12 }}>{methodRow}</div>
          {err && <div style={errBox(th)}>{err}</div>}
          <div style={{ display: 'flex', gap: 10, marginTop: 16 }}>
            <Btn variant="surface" onClick={onClose} disabled={busy}>Annuler</Btn>
            <Btn onClick={() => planId && run(() => api.adminChangeSubscription(clubId, sub.id, { planId, ...payBody() }, token))}
              disabled={busy || !planId || !canPay}>Confirmer le changement</Btn>
          </div>
        </>
      )}
    </Modal>
  );
}

function Modal({ th, onClose, children }: { th: Theme; onClose: () => void; children: React.ReactNode }) {
  return (
    <div style={{ position: 'fixed', inset: 0, zIndex: 80, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
      <div onClick={onClose} style={{ position: 'absolute', inset: 0, background: 'rgba(0,0,0,.45)' }} />
      <div style={{ position: 'relative', width: '100%', maxWidth: 440, margin: 16, background: th.bgElev, borderRadius: 20, padding: 20, boxShadow: '0 14px 50px rgba(0,0,0,.34)' }}>{children}</div>
    </div>
  );
}
const title = (th: Theme): React.CSSProperties => ({ fontFamily: th.fontDisplay, fontSize: 20, fontWeight: 800, color: th.text, margin: 0 });
const sub_ = (th: Theme): React.CSSProperties => ({ fontFamily: th.fontUI, fontSize: 13, color: th.textMute, margin: '6px 0 14px' });
const label = (th: Theme): React.CSSProperties => ({ fontFamily: th.fontUI, fontSize: 11, fontWeight: 700, textTransform: 'uppercase', letterSpacing: .5, color: th.textMute, marginBottom: 8 });
const chip = (th: Theme, on: boolean): React.CSSProperties => ({ border: `1.5px solid ${on ? th.accent : th.lineStrong}`, background: on ? `${th.accent}14` : th.surface, color: th.text, borderRadius: 10, padding: '8px 12px', cursor: 'pointer', fontFamily: th.fontUI, fontSize: 12.5, fontWeight: 700 });
const planCard = (th: Theme, on: boolean): React.CSSProperties => ({ display: 'flex', justifyContent: 'space-between', alignItems: 'center', border: `1.5px solid ${on ? th.accent : th.lineStrong}`, background: on ? `${th.accent}14` : th.surface, color: th.text, borderRadius: 12, padding: '11px 13px', cursor: 'pointer', fontFamily: th.fontUI, fontSize: 13 });
const input = (th: Theme): React.CSSProperties => ({ marginTop: 8, width: '100%', border: `1px solid ${th.lineStrong}`, borderRadius: 10, padding: '9px 12px', fontFamily: th.fontUI, fontSize: 13, background: th.surface, color: th.text });
const errBox = (th: Theme): React.CSSProperties => ({ ...dangerBanner(th), marginTop: 12 });
