'use client';
import { useState, useEffect } from 'react';
// Imports statiques volontaires : ce composant est déjà 'use client' et il est
// monté via dynamic({ ssr:false }) dans BookingModal, donc rien ne s'exécute côté
// serveur. Charger Elements et PaymentElement via deux dynamic() séparés crée deux
// frontières de chargement indépendantes : le PaymentElement peut ne jamais se
// monter dans le groupe d'Elements alors que useElements() renvoie déjà une
// instance → confirmPayment() échoue avec « no mounted Payment Element ».
import { Elements, PaymentElement, useStripe, useElements } from '@stripe/react-stripe-js';
import { getStripe } from '@/lib/caisse/stripe';
import { Btn } from '@/components/ui/atoms';
import { formatCentsEur } from '@/lib/booking/platformFee';

type ConfirmIds = { stripePaymentIntentId?: string; stripeSetupIntentId?: string };

interface Props {
  type: 'payment' | 'setup';
  amountLabel: string;
  /** Acceptation des CGV (paiement/empreinte) — transmise au backend via confirm, qui l'exige. */
  cgvAccepted?: boolean;
  /** Étape à exécuter juste avant la confirmation Stripe (ex. persister les joueurs/visibilité). */
  beforeSubmit?: () => Promise<void>;
  /** Crée un PaymentIntent ou SetupIntent et renvoie son client_secret + le compte Connect. */
  createIntent: () => Promise<{
    clientSecret: string; stripeAccountId: string | null; customerSessionClientSecret?: string | null;
    /** Frais de réservation en ligne Palova inclus dans ce paiement (0 / absent = aucun). */
    platformFeeCents?: number; totalCents?: number;
  }>;
  /** Confirme le paiement/setup côté backend après validation Stripe. */
  confirm: (ids: { stripePaymentIntentId?: string; stripeSetupIntentId?: string }) => Promise<void>;
  onSuccess: () => void;
  onCancel: () => void;
  /** Règle de remboursement du frais en ligne affichée sous le total (défaut : non remboursé si annulation). */
  feeNote?: string;
}

/**
 * Montant affiché : le TOTAL réellement débité quand le serveur a ajouté le frais de
 * réservation en ligne (prix total dès l'affichage, règle DGCCRF), avec sa mention. Le front
 * n'en calcule rien : il reprend `totalCents` / `platformFeeCents` renvoyés par l'intent.
 */
export function paymentAmountDisplay(amountLabel: string, fee?: { platformFeeCents?: number; totalCents?: number } | null) {
  const f = fee?.platformFeeCents ?? 0;
  if (f > 0 && fee?.totalCents) {
    return {
      label: formatCentsEur(fee.totalCents),
      // Détail ligne à ligne : le prix du club, le frais, le total — l'addition doit se LIRE.
      breakdown: { club: formatCentsEur(fee.totalCents - f), fee: formatCentsEur(f), total: formatCentsEur(fee.totalCents) },
    };
  }
  return { label: amountLabel, breakdown: null as null | { club: string; fee: string; total: string } };
}

function StripeForm({ type, amountLabel: rawAmountLabel, fee, feeNote, cgvAccepted, beforeSubmit, confirm, onSuccess, onCancel }: Props & { fee?: { platformFeeCents?: number; totalCents?: number } | null }) {
  const { label: amountLabel, breakdown } = paymentAmountDisplay(rawAmountLabel, fee);
  const stripe = useStripe();
  const elements = useElements();
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // ⚠️ Carte ACCEPTÉE par Stripe mais pas encore enregistrée chez nous (coupure pendant
  // `confirm`) : on garde les identifiants, et le nouvel appui ne fait que REPRENDRE `confirm`.
  // Sans ça, il rejouait `beforeSubmit` (réécrit les joueurs d'une réservation peut-être déjà
  // confirmée) puis `confirmPayment` sur un PaymentIntent déjà payé.
  const [pendingIds, setPendingIds] = useState<ConfirmIds | null>(null);

  const handleSubmit = async () => {
    if (!stripe || !elements) return;
    setLoading(true);
    setError(null);

    try {
      let ids = pendingIds;
      if (!ids) {
        // Persiste joueurs/visibilité/niveau sur la PENDING AVANT la confirmation Stripe
        // (donc avant le webhook), quel que soit le confirmeur.
        if (beforeSubmit) await beforeSubmit();

        let result: { error?: { message?: string } | null; paymentIntent?: { id?: string }; setupIntent?: { id?: string } };
        if (type === 'payment') {
          result = await stripe.confirmPayment({ elements, redirect: 'if_required' } as any);
        } else {
          result = await stripe.confirmSetup({ elements, redirect: 'if_required' } as any);
        }

        if (result.error) {
          setError(result.error.message ?? 'Paiement échoué.');
          return;
        }

        ids = {
          stripePaymentIntentId: type === 'payment' ? result.paymentIntent?.id : undefined,
          stripeSetupIntentId: type === 'setup' ? result.setupIntent?.id : undefined,
        };
        setPendingIds(ids);
      }

      await confirm(ids);
      setPendingIds(null);
      onSuccess();
    } catch (e: any) {
      setError(e?.message ?? 'Une erreur est survenue.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
      {type === 'payment' && breakdown ? (
        <div data-testid="fee-breakdown" style={{ display: 'flex', flexDirection: 'column', gap: 4, fontSize: 14 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between' }}>
            <span>Prix du club</span><span>{breakdown.club}</span>
          </div>
          <div style={{ display: 'flex', justifyContent: 'space-between' }}>
            <span>Frais de réservation en ligne</span><span>+ {breakdown.fee}</span>
          </div>
          <div style={{ display: 'flex', justifyContent: 'space-between', fontWeight: 700, borderTop: '1px solid rgba(127,127,127,0.3)', paddingTop: 6, marginTop: 2 }}>
            <span>Total à payer</span><span>{breakdown.total}</span>
          </div>
          <span style={{ fontSize: 12, opacity: 0.65 }}>{feeNote ?? 'Les frais de réservation en ligne ne sont pas remboursés si vous annulez.'}</span>
        </div>
      ) : (
        <p style={{ fontWeight: 600 }}>
          {type === 'payment' ? `Montant : ${amountLabel}` : 'Enregistrement de votre carte'}
        </p>
      )}
      <PaymentElement />
      {error && <p style={{ color: 'red', fontSize: 14 }}>{error}</p>}
      {/* « Annuler » en lien discret SOUS le paiement, jamais un bouton de même poids. */}
      <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 4 }}>
        <Btn onClick={handleSubmit} disabled={loading || !stripe} style={{ width: '100%' }}>
          {loading ? 'Traitement…' : pendingIds ? 'Réessayer' : type === 'payment' ? `Payer ${amountLabel}` : 'Enregistrer ma carte'}
        </Btn>
        <button type="button" onClick={onCancel} disabled={loading}
          style={{ background: 'none', border: 'none', padding: '8px 12px', fontSize: 13.5, fontWeight: 500, color: 'inherit', opacity: 0.6, cursor: 'pointer' }}>
          Annuler
        </button>
      </div>
    </div>
  );
}

export default function StripePaymentStep(props: Props) {
  const [clientSecret, setClientSecret] = useState<string | null>(null);
  const [stripeAccountId, setStripeAccountId] = useState<string | null>(null);
  const [customerSessionClientSecret, setCustomerSessionClientSecret] = useState<string | null>(null);
  const [fetchError, setFetchError] = useState<string | null>(null);
  const [fee, setFee] = useState<{ platformFeeCents?: number; totalCents?: number } | null>(null);

  useEffect(() => {
    // Recrée l'intent quand le TYPE change (setup ↔ payment). Le clientSecret d'un
    // groupe Elements est immuable par montage : basculer « Régler au club » (empreinte,
    // SetupIntent) ↔ « Payer en ligne » (PaymentIntent) sans recréer l'intent ferait
    // appeler confirmPayment() sur un SetupIntent (ou l'inverse) → erreur Stripe.
    let alive = true;
    setClientSecret(null);
    setFetchError(null);
    props.createIntent()
      .then((r) => {
        if (!alive) return;
        setStripeAccountId(r.stripeAccountId ?? null);
        setCustomerSessionClientSecret(r.customerSessionClientSecret ?? null);
        setFee({ platformFeeCents: r.platformFeeCents, totalCents: r.totalCents });
        setClientSecret(r.clientSecret);
      })
      .catch(() => { if (alive) setFetchError('Impossible d\'initialiser le paiement.'); });
    return () => { alive = false; };
  }, [props.type]); // eslint-disable-line react-hooks/exhaustive-deps

  if (fetchError) {
    return (
      <div>
        <p style={{ color: 'red' }}>{fetchError}</p>
        <Btn variant="ghost" onClick={props.onCancel}>Annuler</Btn>
      </div>
    );
  }

  if (!clientSecret) {
    return (
      <div>
        <p>Chargement…</p>
        <Btn variant="ghost" onClick={props.onCancel}>Annuler</Btn>
      </div>
    );
  }

  return (
    <Elements
      stripe={getStripe(stripeAccountId)}
      options={{ clientSecret, ...(customerSessionClientSecret ? { customerSessionClientSecret } : {}), locale: 'fr' }}
    >
      <StripeForm {...props} fee={fee} />
    </Elements>
  );
}
