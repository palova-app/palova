import { prisma } from '../../db/prisma';
import { dispatchWithResult, DispatchResult } from '../notification/dispatcher';
import { BROADCAST_EMAIL_ENABLED, broadcastEmailCapacity, broadcastTarget, broadcastUrl } from './broadcastPolicy';
import { isUndeliverable } from '../../email/mailer';
import { buildBroadcastEmail } from '../../email/templates/emails';
import { clubAppUrl } from '../../email/links';
import { Brand } from '../../email/templates/layout';
import { sanitizeBodyHtml, htmlToText, substituteText, substituteHtml, brandFromClub } from '../../email/registry';
import { channelEnabled } from '../notification/preferences';

export interface BroadcastChannels {
  email: boolean;
  inApp: boolean;
  push: boolean;
}

/**
 * Normalise les canaux d'un envoi : défaut = notifications seules, et **push impossible
 * sans la cloche** (couplage — un push sans notif in-app serait incohérent pour le membre).
 */
export function normalizeBroadcastChannels(c?: Partial<BroadcastChannels> | null): BroadcastChannels {
  if (c != null && (typeof c !== 'object' || Array.isArray(c) || ['email', 'inApp', 'push'].some((key) => key in c && typeof c[key as keyof BroadcastChannels] !== 'boolean'))) throw new Error('VALIDATION_ERROR');
  const email = c?.email === true;
  const inApp = c?.inApp !== false;
  const push = c?.push !== false && inApp;
  return { email, inApp, push };
}

interface SendInput {
  title: string;
  /** Corps HTML riche saisi dans l'éditeur (assaini côté serveur). */
  bodyHtml: string;
  url?: string | null;
  /** Canaux choisis par le club. Absent = cloche et push, jamais email. */
  channels?: Partial<BroadcastChannels> | null;
  /** Ciblage : null/absent = tous les membres actifs (comportement historique). */
  recipientUserIds?: string[] | null;
  /** COMMERCIAL = catégorie de consentement CLUB_OFFERS (offres) ; défaut INFO. */
  kind?: 'INFO' | 'COMMERCIAL';
}

interface PreviewInput {
  sampleUserId?: string | null;
  title: string;
  bodyHtml: string;
  url?: string | null;
}

export class BroadcastService {
  async countActiveMembers(clubId: string): Promise<number> {
    return prisma.clubMembership.count({ where: { clubId, status: 'ACTIVE' } });
  }

  /** Brand email du club (logo/couleur, coordonnées, mentions) + slug, partagé par send() et preview().
   *  Passe par `brandFromClub` comme tous les autres emails : une diffusion est de la
   *  prospection, c'est l'envoi où l'identification de l'expéditeur est le plus exigée. */
  private async loadBrand(clubId: string): Promise<{ brand: Brand; slug: string }> {
    const club = await prisma.club.findUniqueOrThrow({
      where: { id: clubId },
      select: {
        name: true, slug: true, logoUrl: true, accentColor: true,
        address: true, city: true, contactPhone: true, contactEmail: true,
        legalPhone: true, legalEmail: true,
      },
    });
    return { slug: club.slug, brand: brandFromClub(club) };
  }

  async send(
    clubId: string,
    sentByUserId: string,
    input: SendInput,
  ) {
    const ch = normalizeBroadcastChannels(input.channels);
    if (ch.email && !BROADCAST_EMAIL_ENABLED) throw new Error('BROADCAST_EMAIL_DISABLED');
    const url = broadcastUrl(input.url);
    const title = typeof input.title === 'string' ? input.title.trim() : '';
    // Corps HTML riche → on assainit UNE fois (source de l'email) et on dérive un
    // texte brut pour la notif in-app / push, l'historique et la ligne d'audit.
    const safeHtml = sanitizeBodyHtml(typeof input.bodyHtml === 'string' ? input.bodyHtml : '');
    const plainBody = htmlToText(safeHtml).trim();
    if (!title || title.length > 200 || !plainBody) throw new Error('VALIDATION_ERROR');

    // Canaux : au moins un doit être actif (push implique la cloche → couvert par email||inApp).
    if (!ch.email && !ch.inApp) throw new Error('VALIDATION_ERROR');

    // Type de diffusion : COMMERCIAL route vers la catégorie de consentement CLUB_OFFERS
    // (opt-out séparé des messages ordinaires) ; INFO (défaut) garde CLUB_MESSAGES.
    const kind: 'INFO' | 'COMMERCIAL' = input.kind === 'COMMERCIAL' ? 'COMMERCIAL' : 'INFO';
    const category = kind === 'COMMERCIAL' ? ('CLUB_OFFERS' as const) : ('CLUB_MESSAGES' as const);
    // Seul null/absent signifie tout le club ; [] signifie personne.
    const targeted = broadcastTarget(input.recipientUserIds);

    const [{ slug }, members] = await Promise.all([
      this.loadBrand(clubId),
      prisma.clubMembership.findMany({
        where: { clubId, status: 'ACTIVE', ...(targeted !== null ? { userId: { in: targeted } } : {}) },
        select: { user: { select: { id: true, email: true, firstName: true, lastName: true } } },
      }),
    ]);
    // Un ciblage qui ne résout aucun membre actif du club = erreur (jamais d'envoi hors club).
    if (members.length === 0) throw new Error('VALIDATION_ERROR');

    // Ligne d'audit : body = texte brut (historique/in-app), bodyHtml = corps riche assaini.
    const delivery = { state: 'PROCESSING', channels: { ...ch }, total: members.length, processed: 0,
      inAppCreated: 0, pushAttempted: 0, emailAttempted: 0, failed: 0, skipped: 0 };
    const broadcast = await prisma.clubBroadcast.create({
      data: {
        clubId,
        sentByUserId,
        title,
        body: plainBody,
        bodyHtml: safeHtml,
        kind,
        url,
        recipientCount: members.length,
        delivery,
        recipients: { create: members.map((m) => ({ userId: m.user.id })) },
      },
    });
    const targetUrl = url ?? clubAppUrl(slug, '/');

    const allowChannels = { inapp: ch.inApp, email: false, push: ch.push };
    try {
    for (const m of members) {
      // Substitution par destinataire — le gabarit stocké (audit) garde les {{placeholders}}.
      const vars = { prenom: m.user.firstName, nom: m.user.lastName };
      const perTitle = substituteText(title, vars);
      const perPlain = substituteText(plainBody, vars);
      const result: DispatchResult = await dispatchWithResult({
        userId: m.user.id,
        clubId,
        category,
        type: 'club.broadcast',
        title: perTitle,
        // La notif in-app / push ne rend pas de HTML → texte brut dérivé du corps riche.
        body: perPlain,
        url: targetUrl,
        email: null,
        data: { broadcastId: broadcast.id },
        allowChannels,
      });
      await prisma.clubBroadcastRecipient.update({
        where: { broadcastId_userId: { broadcastId: broadcast.id, userId: m.user.id } }, data: { delivery: result },
      });
      delivery.processed++;
      if (result.inApp === 'CREATED') delivery.inAppCreated++;
      if (result.push === 'ATTEMPTED') delivery.pushAttempted++;
      if (Object.values(result).includes('FAILED')) delivery.failed++;
      if (Object.values(result).every((status) => status === 'SKIPPED')) delivery.skipped++;
      await prisma.clubBroadcast.update({ where: { id: broadcast.id }, data: { delivery } });
    }
    delivery.state = delivery.failed ? 'PARTIAL' : 'COMPLETED';
    await prisma.clubBroadcast.update({ where: { id: broadcast.id }, data: { delivery } });
    } catch {
      // Ne pas inviter à renvoyer tout un lot dont une partie a déjà été traitée.
      delivery.state = 'INCOMPLETE';
      await prisma.clubBroadcast.update({ where: { id: broadcast.id }, data: { delivery } }).catch(() => {});
    }
    return { recipientCount: members.length, broadcastId: broadcast.id, delivery };
  }

  /** Rend l'email tel qu'il sera reçu (aperçu admin, sans envoi ni persistance). */
  async preview(clubId: string, input: PreviewInput) {
    const { brand, slug } = await this.loadBrand(clubId);
    let vars = { prenom: 'Camille', nom: 'Durand' };
    if (input.sampleUserId != null) {
      const ids = broadcastTarget([input.sampleUserId])!;
      const member = await prisma.clubMembership.findFirst({
        where: { clubId, status: 'ACTIVE', userId: { in: ids } },
        select: { user: { select: { firstName: true, lastName: true } } },
      });
      if (!member) throw new Error('VALIDATION_ERROR');
      vars = { prenom: member.user.firstName, nom: member.user.lastName };
    }
    const title = substituteText(input.title.trim() || 'Aperçu du message', vars);
    const bodyHtml = substituteHtml(sanitizeBodyHtml(input.bodyHtml || ''), vars);
    const { html } = buildBroadcastEmail({
      title, bodyHtml, url: broadcastUrl(input.url) ?? clubAppUrl(slug, '/'),
      brand: { ...brand, unsubscribeUrl: '#apercu-desinscription' },
    });
    return { html, subject: title, sampleName: vars.prenom + ' ' + vars.nom, sampleIsFictional: !input.sampleUserId };
  }

  async history(clubId: string) {
    return prisma.clubBroadcast.findMany({
      where: { clubId },
      orderBy: { createdAt: 'desc' },
      take: 50,
    });
  }

  /** Audience éligible ; le nombre push décrit les appareils enregistrés, pas une livraison. */
  async audience(clubId: string, input: { recipientUserIds?: string[] | null; kind?: 'INFO' | 'COMMERCIAL'; channels?: Partial<BroadcastChannels> | null }) {
    const category = input.kind === 'COMMERCIAL' ? 'CLUB_OFFERS' : 'CLUB_MESSAGES';
    const ch = normalizeBroadcastChannels(input.channels);
    const targeted = broadcastTarget(input.recipientUserIds);
    const members = await prisma.clubMembership.findMany({
      where: { clubId, status: 'ACTIVE', ...(targeted !== null ? { userId: { in: targeted } } : {}) },
      select: { userId: true, user: { select: { email: true } } },
    });
    const ids = members.map((m) => m.userId);
    // ⚠️ On charge TOUTES les préférences, pas seulement les refus. L'email de diffusion est
    // opt-in (OFF par défaut hors MY_GAMES/MY_REGISTRATIONS/PAYMENTS, cf. preferences.ts) :
    // compter « tout le monde sauf ceux qui ont refusé » annonçait au club une audience email
    // qu'il n'avait pas. Mesuré en préprod le 2026-08-08 — l'aperçu promettait l'email à
    // 89 membres, l'envoi n'en a atteint aucun, et rien ne le disait.
    const prefRows = ids.length ? await prisma.notificationPreference.findMany({
      where: { userId: { in: ids }, category },
      select: { userId: true, category: true, channel: true, enabled: true },
    }) : [];
    const byUser = new Map<string, typeof prefRows>();
    for (const row of prefRows) {
      const list = byUser.get(row.userId);
      if (list) list.push(row); else byUser.set(row.userId, [row]);
    }
    // Même juge que l'envoi lui-même (`resolveChannels` appelle `channelEnabled`) : l'aperçu
    // et le fan-out ne peuvent plus diverger.
    const devices = ids.length ? await prisma.pushSubscription.findMany({
      where: { userId: { in: ids } }, select: { userId: true }, distinct: ['userId'],
    }) : [];
    const withDevice = new Set(devices.map((d) => d.userId));
    const emails = new Map(members.map((m) => [m.userId, m.user.email]));
    let email = 0, inApp = 0, push = 0, excluded = 0, emailUnavailable = 0, emailConsentMissing = 0;
    for (const id of ids) {
      const prefs = byUser.get(id) ?? [];
      const address = emails.get(id);
      const usable = !!address && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(address) && !isUndeliverable(address);
      const consent = channelEnabled(prefs, category, 'EMAIL');
      const e = usable && consent;
      if (!usable) emailUnavailable++;
      else if (!consent) emailConsentMissing++;
      const i = ch.inApp && channelEnabled(prefs, category, 'INAPP');
      const p = ch.push && withDevice.has(id) && channelEnabled(prefs, category, 'PUSH');
      if (p) push++;
      if (e) email++;
      if (i) inApp++;
      if (!i && !p) excluded++;
    }
    return { total: ids.length, email, inApp, push, excluded, emailUnavailable, emailConsentMissing,
      ignored: targeted === null ? 0 : targeted.length - ids.length, emailCapacity: broadcastEmailCapacity() };
  }

  /** Les derniers envois adressés à un membre du club (historique fiche 360). */
  async receivedBy(clubId: string, userId: string, take = 10) {
    const rows = await prisma.clubBroadcastRecipient.findMany({
      where: { userId, broadcast: { clubId } },
      orderBy: { broadcast: { createdAt: 'desc' } },
      take,
      select: { broadcast: { select: { id: true, title: true, kind: true, createdAt: true } } },
    });
    return rows.map((r) => r.broadcast);
  }
}
