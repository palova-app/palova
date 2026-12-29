import { NotificationCategory, NotificationChannel } from '@prisma/client';

export interface PrefRow {
  category: NotificationCategory;
  channel: NotificationChannel;
  enabled: boolean;
}

/** Catégories dont l'email reste opt-out (ON par défaut) : le reste est opt-in (OFF par défaut). */
const EMAIL_DEFAULT_ON: ReadonlyArray<NotificationCategory> = ['MY_GAMES', 'MY_REGISTRATIONS', 'PAYMENTS'];

/** Canal activé par défaut. CLUB_MESSAGES+INAPP est toujours forcé ON. Email : opt-out
 *  seulement pour MY_GAMES/MY_REGISTRATIONS/PAYMENTS, opt-in (OFF par défaut) ailleurs. */
export function channelEnabled(
  prefs: PrefRow[],
  category: NotificationCategory,
  channel: NotificationChannel,
): boolean {
  if (category === 'CLUB_MESSAGES' && channel === 'INAPP') return true;
  const row = prefs.find((p) => p.category === category && p.channel === channel);
  if (row) return row.enabled;
  if (channel === 'EMAIL') return EMAIL_DEFAULT_ON.includes(category);
  return true;
}

export interface ResolvedChannels { inapp: boolean; email: boolean; push: boolean; }

/** Push effectif seulement si le destinataire a au moins un abonnement (hasPushSub). */
export function resolveChannels(
  prefs: PrefRow[],
  category: NotificationCategory,
  hasPushSub: boolean,
): ResolvedChannels {
  return {
    inapp: channelEnabled(prefs, category, 'INAPP'),
    email: channelEnabled(prefs, category, 'EMAIL'),
    push: channelEnabled(prefs, category, 'PUSH') && hasPushSub,
  };
}
