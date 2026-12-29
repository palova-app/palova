import { monthlyCentsOf, countsInRecurringRevenue } from './subscriptionPeriod';

/**
 * Les trois chiffres d'abonnement d'un club — module PUR.
 *
 * ⚠️ **Point de passage UNIQUE.** L'écran des abonnements et le tableau de bord les lisent
 * tous les deux : un MRR recalculé d'un côté dériverait au premier changement de mode de
 * facturation, et le club lirait deux valeurs de ce que pèsent ses abonnés.
 *
 * ⚠️ **Ce module ne porte AUCUNE formule** : « qui compte » (`countsInRecurringRevenue`) et
 * « combien par mois » (`monthlyCentsOf`) vivent dans `subscriptionPeriod`, d'où la
 * Comptabilité les lit aussi. Les recopier ici ferait exactement les deux calculs jumeaux que
 * ce fichier est censé empêcher.
 *
 * ⚠️ `activeCount` compte des ABONNÉS distincts, pas des abonnements.
 * ⚠️ Le prix figé est celui d'une PÉRIODE (1 à 12 mois) : sans la division, une offre
 * annuelle gonflerait le tableau d'un facteur douze.
 */

export interface KpiSubscription {
  userId: string;
  status: string;
  expiresAt: Date;
  cancelAt?: Date | null;
  periodPriceSnapshot: unknown;
  periodMonths: number;
}

export interface SubscriptionKpis {
  activeCount: number;
  monthlyRevenueCents: number;
  expiringSoonCount: number;
}

export const EXPIRING_SOON_DAYS = 30;

export function subscriptionKpis(subs: readonly KpiSubscription[], now: Date): SubscriptionKpis {
  const t = now.getTime();
  const actifs = subs.filter((s) => countsInRecurringRevenue(s, now));
  return {
    activeCount: new Set(actifs.map((s) => s.userId)).size,
    monthlyRevenueCents: actifs.reduce((sum, s) => sum + monthlyCentsOf(s), 0),
    expiringSoonCount: actifs.filter((s) => s.expiresAt.getTime() <= t + EXPIRING_SOON_DAYS * 86_400_000).length,
  };
}
