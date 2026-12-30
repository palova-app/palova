import { NotificationCategory, Prisma } from '@prisma/client';
import { prisma } from '../../db/prisma';
import { sendMail } from '../../email/mailer';
import { SSEService } from '../infra/sse.service';
import { resolveChannels } from './preferences';
import { deliverPush, resolvePushIcon, resolvePushBadge, PushSub } from './push';

export interface DispatchEmail {
  to: string;
  subject: string;
  html: string;
  text: string;
  /** En-têtes SMTP additionnels (ex. List-Unsubscribe sur les diffusions). */
  headers?: Record<string, string>;
}

export interface DispatchInput {
  userId: string;
  clubId?: string | null;
  category: NotificationCategory;
  type: string;
  title: string;
  body: string;
  url?: string | null;
  data?: Prisma.InputJsonValue;
  /** Payload email optionnel : si fourni ET canal EMAIL actif, on l'envoie. */
  email?: DispatchEmail | null;
  /**
   * Plafond de canaux imposé par l'appelant (ex. diffusion : le club choisit email/cloche/push).
   * Intersecté avec les préférences du destinataire. Absent = aucun plafond (comportement historique).
   */
  allowChannels?: { inapp?: boolean; email?: boolean; push?: boolean };
  /**
   * Si vrai ET que le push va réellement partir (abonnement actif + canal push
   * activé), l'email n'est pas envoyé pour ce dispatch — réservé aux rappels
   * non-critiques (nudge) où l'email ferait doublon avec le push.
   */
  preferPush?: boolean;
  /** Mail envoyé quel que soit le réglage du destinataire : réservé à ce qui demande d'agir vite. */
  forceEmail?: boolean;
}

/**
 * Aiguille une notification vers les canaux activés du destinataire (best-effort).
 * À appeler APRÈS commit. Ne lève jamais : chaque canal est isolé.
 * Lot 1 : push inactif (aucun abonnement) — le canal existe mais n'est jamais effectif.
 */
export async function dispatch(input: DispatchInput): Promise<void> {
  await dispatchWithResult(input);
}

export type DispatchResult = {
  inApp: 'CREATED' | 'SKIPPED' | 'FAILED';
  email: 'ATTEMPTED' | 'SKIPPED' | 'FAILED';
  push: 'ATTEMPTED' | 'SKIPPED' | 'FAILED';
};

/** ATTEMPTED ne promet ni livraison, ni lecture ; les transports sont best-effort. */
export async function dispatchWithResult(input: DispatchInput): Promise<DispatchResult> {
  const result: DispatchResult = { inApp: 'SKIPPED', email: 'SKIPPED', push: 'SKIPPED' };
  let channels;
  let subs: PushSub[] = [];
  try {
    const prefs = await prisma.notificationPreference.findMany({
      where: { userId: input.userId, category: input.category },
      select: { category: true, channel: true, enabled: true },
    });
    try {
      subs = await prisma.pushSubscription.findMany({
        where: { userId: input.userId },
        select: { endpoint: true, p256dh: true, auth: true },
      });
    } catch (e) {
      console.error('[notif:push:load]', (e as Error).message);
      if (input.allowChannels?.push !== false) result.push = 'FAILED';
      subs = [];
    }
    channels = resolveChannels(prefs, input.category, subs.length > 0);
  } catch (e) {
    console.error('[notif:prefs]', (e as Error).message);
    if (input.allowChannels?.inapp !== false) result.inApp = 'FAILED';
    if (input.email && input.allowChannels?.email !== false) result.email = 'FAILED';
    if (input.allowChannels?.push !== false) result.push = 'FAILED';
    return result;
  }

  if (input.forceEmail) channels = { ...channels, email: true };

  // Plafond appelant (ex. diffusion club) : un canal ne part que s'il est autorisé
  // À LA FOIS par les préférences du membre ET par l'appelant.
  if (input.allowChannels) {
    const a = input.allowChannels;
    channels = {
      inapp: channels.inapp && a.inapp !== false,
      email: channels.email && a.email !== false,
      push: channels.push && a.push !== false,
    };
  }

  if (input.preferPush && channels.push) {
    channels = { ...channels, email: false };
  }

  if (channels.inapp) {
    try {
      await prisma.notification.create({
        data: {
          userId: input.userId,
          clubId: input.clubId ?? null,
          category: input.category,
          type: input.type,
          title: input.title,
          body: input.body,
          url: input.url ?? null,
          data: input.data ?? undefined,
        },
      });
      result.inApp = 'CREATED';
      SSEService.getInstance().notifyUser(input.userId, { type: 'notification' });
    } catch (e) {
      console.error('[notif:inapp]', (e as Error).message);
      if (result.inApp !== 'CREATED') result.inApp = 'FAILED';
    }
  }

  if (channels.email && input.email) {
    try {
      await sendMail(input.email);
      result.email = 'ATTEMPTED';
    } catch (e) {
      console.error('[notif:email]', (e as Error).message);
      result.email = 'FAILED';
    }
  }

  if (channels.push && subs.length) {
    try {
      const [icon, badge] = await Promise.all([resolvePushIcon(input.clubId), resolvePushBadge(input.clubId)]);
      await deliverPush(subs, { title: input.title, body: input.body, url: input.url ?? null, icon, badge });
      result.push = 'ATTEMPTED';
    } catch (e) {
      console.error('[notif:push]', (e as Error).message);
      result.push = 'FAILED';
    }
  }
  return result;
}
