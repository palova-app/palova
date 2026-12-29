'use client';
import { useCallback, useEffect, useState } from 'react';
import dynamic from 'next/dynamic';
import { useTheme } from '@/lib/theme/ThemeProvider';
import { api, MyPaymentMethod } from '@/lib/api';
import { cardLabel, cardExpired } from '@/lib/caisse/payments';
import { ACCENTS } from '@/lib/theme/theme';
import { ConfirmDialog } from '@/components/ui/ConfirmDialog';
import { SheetShell } from '@/components/ui/SheetShell';
import { Icon } from '@/components/ui/Icon';
import { AccountEmpty } from './AccountEmpty';

// Même motif que BookingModal/OffersShowcase : Stripe Elements ne doit jamais partir au SSR.
const StripePaymentStep = dynamic(() => import('@/components/booking/StripePaymentStep'), { ssr: false });

interface Props { slug: string; token: string; }

/**
 * Ce que le retrait casserait, en toutes lettres. ⚠️ Prévient, ne bloque JAMAIS : c'est sa
 * carte. Le défaut qu'on ferme, c'est le retrait qui casse un prélèvement en silence — pas
 * le droit de retirer.
 */
function consequencesDuRetrait(b: MyPaymentMethod['blocking']): string[] {
  const lignes: string[] = [];
  if (b.recurringSubscriptions === 1) {
    lignes.push('Votre abonnement reconduit sera en échec de paiement à la prochaine échéance.');
  } else if (b.recurringSubscriptions > 1) {
    lignes.push(`Vos ${b.recurringSubscriptions} abonnements reconduits seront en échec de paiement à la prochaine échéance.`);
  }
  if (b.fingerprintRequired) {
    lignes.push('Ce club demande une empreinte bancaire : vous devrez enregistrer une carte pour votre prochaine réservation.');
  }
  return lignes;
}

/** Carte enregistrée du club courant : afficher, ajouter, remplacer, retirer. */
export function PaymentMethodSection({ slug, token }: Props) {
  const { th } = useTheme();
  const [card, setCard] = useState<MyPaymentMethod | null>(null);
  const [loaded, setLoaded] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const [editing, setEditing] = useState(false);

  const reload = useCallback(
    () => api.getMyPaymentMethod(slug, token).then((c) => { setCard(c); setLoaded(true); }).catch(() => setLoaded(true)),
    [slug, token],
  );

  useEffect(() => { reload(); }, [reload]);

  const remove = async () => {
    setBusy(true);
    try {
      await api.removeMyPaymentMethod(slug, token);
      setCard(null);
      setConfirming(false);
    } finally { setBusy(false); }
  };

  const faint: React.CSSProperties = { fontFamily: th.fontUI, fontSize: 12.5, lineHeight: 1.4, color: th.textFaint };
  const btn: React.CSSProperties = {
    cursor: 'pointer', background: 'transparent', border: `1px solid ${th.line}`, borderRadius: 9,
    padding: '6px 12px', fontFamily: th.fontUI, fontSize: 13, fontWeight: 600, color: th.textMute, flexShrink: 0,
  };

  // ⚠️ La feuille reste montée sur `editing` seul : c'est `onSuccess` qui la démonte, APRÈS
  // le rafraîchissement — sinon l'écran clignote sur l'ancienne valeur.
  const sheet = editing && (
    <SheetShell onClose={() => setEditing(false)} label={card ? 'Remplacer ma carte' : 'Ajouter une carte'}>
      <StripePaymentStep
        type="setup"
        amountLabel=""
        createIntent={async () => {
          const r = await api.createMyPaymentMethodSetup(slug, token);
          return {
            clientSecret: r.clientSecret,
            stripeAccountId: r.stripeAccountId ?? null,
            customerSessionClientSecret: r.customerSessionClientSecret ?? null,
          };
        }}
        confirm={async (ids) => {
          if (ids.stripeSetupIntentId) await api.confirmMyPaymentMethod(slug, ids.stripeSetupIntentId, token);
        }}
        onSuccess={async () => { await reload(); setEditing(false); }}
        onCancel={() => setEditing(false)}
      />
    </SheetShell>
  );

  if (!loaded) return <span style={faint}>Chargement…</span>;

  if (!card) {
    return (
      <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
        <AccountEmpty icon="card" title="Aucune carte enregistrée"
          hint="Enregistrez une carte pour payer en un clic et servir d’empreinte au club." />
        <button onClick={() => setEditing(true)} style={{ ...btn, alignSelf: 'flex-start' }}>
          Ajouter une carte
        </button>
        {sheet}
      </div>
    );
  }

  const expiree = cardExpired(card);

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 12, background: th.surface2, borderRadius: 13, padding: '11px 13px', flexWrap: 'wrap' }}>
        <span aria-hidden="true" style={{
          width: 42, height: 30, flexShrink: 0, borderRadius: 7, background: th.surface,
          boxShadow: `inset 0 0 0 1px ${th.line}`, display: 'flex', alignItems: 'center', justifyContent: 'center',
        }}>
          <Icon name="card" size={18} color={th.textMute} />
        </span>
        <span style={{ fontFamily: th.fontUI, fontSize: 14, fontWeight: 600, color: th.text, flex: 1, minWidth: 0 }}>{cardLabel(card)}</span>
        {expiree && (
          <span style={{
            fontFamily: th.fontUI, fontSize: 11.5, fontWeight: 800, letterSpacing: 0.3,
            textTransform: 'uppercase', color: th.danger, background: `${ACCENTS.coral}1f`,
            boxShadow: `inset 0 0 0 1px ${ACCENTS.coral}55`, borderRadius: 999,
            padding: '3px 9px', flexShrink: 0,
          }}>
            Expirée
          </span>
        )}
        <button onClick={() => setEditing(true)} style={btn}>Remplacer</button>
        <button onClick={() => setConfirming(true)} style={btn}>Retirer</button>
      </div>
      <span style={faint}>
        {expiree
          ? 'Cette carte est expirée : remplacez-la pour que vos paiements et prélèvements continuent de fonctionner.'
          : 'Cette carte sert d’empreinte (anti no-show) et aux débits liste d’attente.'}
      </span>

      {confirming && (() => {
        const consequences = consequencesDuRetrait(card.blocking);
        return (
          <ConfirmDialog
            title="Retirer ma carte ?"
            message={
              <span style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                <span>Votre carte enregistrée sera supprimée. Vous pourrez en enregistrer une nouvelle à tout moment.</span>
                {consequences.map((c) => (
                  <span key={c} style={{ fontWeight: 600, color: th.danger }}>{c}</span>
                ))}
              </span>
            }
            confirmLabel="Retirer ma carte"
            busy={busy}
            onConfirm={remove}
            onCancel={() => setConfirming(false)}
          />
        );
      })()}
      {sheet}
    </div>
  );
}
