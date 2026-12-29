'use client';
import { api } from '@/lib/api';
import type { MemberPackage, MyPayment, Subscription } from '@/lib/api';
import { WalletSection } from '@/components/profile/WalletSection';
import { PaymentMethodSection } from '@/components/profile/PaymentMethodSection';
import { PaymentsHistory } from '@/components/profile/PaymentsHistory';
import { CardKicker } from '@/components/profile/CardKicker';
import { MyPreRegistrations } from '@/components/profile/MyPreRegistrations';
import { useProfileStyles } from '@/components/profile/shared';

interface Props {
  slug: string;
  token: string;
  packages: MemberPackage[];
  subscriptions: Subscription[];
  payments: MyPayment[];
  /** Rechargement des abonnements après un arrêt, pour que la date programmée s'affiche. */
  onSubscriptionsChanged?: () => void;
}

export function ProfileWallet({ slug, token, packages, subscriptions, payments, onSubscriptionsChanged }: Props) {
  const { card } = useProfileStyles();
  return (
    <>
      <section style={card} aria-label="Portefeuille">
        <CardKicker>Portefeuille</CardKicker>
        <WalletSection
          packages={packages}
          subscriptions={subscriptions}
          onCancelSubscription={async (sub, cancelAtIso) => {
            await api.cancelMyClubSubscription(slug, sub.id, cancelAtIso, token);
            onSubscriptionsChanged?.();
          }}
        />
      </section>

      <MyPreRegistrations slug={slug} token={token} />

      <section style={card} aria-label="Méthodes de paiement">
        <CardKicker>Méthodes de paiement</CardKicker>
        <PaymentMethodSection slug={slug} token={token} />
      </section>

      <section style={card} aria-label="Mes paiements">
        <CardKicker>Mes paiements</CardKicker>
        <PaymentsHistory payments={payments} />
      </section>
    </>
  );
}
