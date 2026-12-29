import { prisma } from '../../db/prisma';
import { generateProspectCode, normalizeProspectCode } from './prospectCode';
import { isUnreadableEmail } from './emailShape';
import { drawLetterVariant } from './letterVariant';
import { looksLikeRealVisit } from './realVisit';
import { inboundSource } from './inboundSource';
import { sendMail } from '../../email/mailer';
import { PALOVA_BRAND } from '../../email/templates/layout';
import { formatDateFr, platformAsset } from '../../email/links';
import { buildProspectSeenEmail } from '../../email/templates/prospectAlert';

export interface ProspectImportRow {
  name: string; email: string; city?: string; region?: string;
  /** Colonnes facultatives du carnet — un fichier à trois colonnes s'importe à l'identique. */
  contactName?: string; contactPhone?: string;
}
export interface ImportResult { created: number; excluded: number; duplicates: number }

/** Le carnet : ce qu'on apprend au téléphone. Tous les champs sont facultatifs. */
export interface ProspectCardInput {
  contactName?: string | null;
  contactPhone?: string | null;
  callbackAt?: string | null;
  note?: string | null;
}

export class ProspectService {
  /**
   * Import d'un lot.
   *
   * ⚠️ **Une adresse grand public (gmail, orange…) entre en file comme les autres** depuis le
   * 2026-09-05 — cf. `emailShape.ts` pour le pourquoi. Seule l'adresse ILLISIBLE est écartée,
   * et elle est créée en `EXCLUDED` (visible, réintégrable à la main) plutôt que jetée en
   * silence : Emil doit pouvoir la corriger et la remettre en file.
   */
  async importRows(rows: ProspectImportRow[], source: string): Promise<ImportResult> {
    const existing = new Set(
      (await prisma.prospectClub.findMany({ select: { email: true } })).map((p) => p.email.toLowerCase()),
    );
    const seen = new Set<string>();
    const data: Array<Record<string, unknown>> = [];
    let excluded = 0, duplicates = 0;

    for (const row of rows) {
      const email = (row.email || '').trim().toLowerCase();
      if (!email || existing.has(email) || seen.has(email)) { duplicates++; continue; }
      seen.add(email);
      const unreadable = isUnreadableEmail(email);
      if (unreadable) excluded++;
      data.push({
        name: (row.name || '').trim(),
        email,
        city: row.city?.trim() || null,
        region: row.region?.trim() || null,
        source,
        code: generateProspectCode(),
        status: unreadable ? 'EXCLUDED' : 'TO_SEND',
        // ⚠️ Tiré ICI plutôt qu'à l'envoi, pour que l'aperçu d'une ligne jamais écrite montre la
        // lettre qu'elle recevra vraiment. `deliver` garde son propre repli : une ligne créée
        // autrement (SQL à la main, import antérieur) ne doit pas bloquer la campagne.
        letterVariant: drawLetterVariant(),
        contactName: row.contactName?.trim() || null,
        contactPhone: row.contactPhone?.trim() || null,
      });
    }

    if (data.length) await prisma.prospectClub.createMany({ data: data as never });
    return { created: data.length, excluded, duplicates };
  }

  /**
   * Un visiteur de la page vitrine demande la démo (« Voir la démo », email SANS vérification).
   *
   * ⚠️ Statut `INBOUND` : la campagne ne lit que TO_SEND et SENT, donc un visiteur venu de
   * lui-même n'est JAMAIS démarché. Un prospect déjà en file (TO_SEND, SENT) en sort pour la même
   * raison. Un refus déjà exprimé (UNSUBSCRIBED) ou une adresse morte (BOUNCED) ne sont pas
   * réécrits : on laisse entrer, on ne fait pas mentir l'historique.
   */
  async registerInbound(input: { email: string; club?: string | null; via?: string | null }): Promise<string> {
    const email = (input.email || '').trim().toLowerCase();
    if (!email || isUnreadableEmail(email)) throw new Error('INVALID_EMAIL');
    const club = (input.club || '').trim().slice(0, 120);

    const existing = await prisma.prospectClub.findUnique({ where: { email }, select: { id: true, status: true } });
    if (existing) {
      if (existing.status === 'TO_SEND' || existing.status === 'SENT') {
        await prisma.prospectClub.update({ where: { id: existing.id }, data: { status: 'INBOUND' } });
      }
      return existing.id;
    }

    const created = await prisma.prospectClub.create({
      data: {
        name: club || email,
        email,
        source: inboundSource(input.via),
        code: generateProspectCode(),
        status: 'INBOUND',
      },
      select: { id: true },
    });
    return created.id;
  }

  /**
   * La liste, enrichie du slug de la démonstration préparée pour chaque prospect — c'est lui
   * qui compose le lien à envoyer.
   *
   * ⚠️ UNE requête pour toute la liste : un `findUnique` par ligne ferait un N+1 sur plusieurs
   * centaines de prospects, sur un écran qu'on ouvre en permanence.
   */
  async list() {
    const items = await prisma.prospectClub.findMany({ orderBy: [{ status: 'asc' }, { name: 'asc' }] });
    const ids = items.map((p) => p.demoClubId).filter((v): v is string => !!v);
    const clubs = ids.length
      ? await prisma.club.findMany({ where: { id: { in: ids } }, select: { id: true, slug: true } })
      : [];
    const slugById = new Map(clubs.map((c) => [c.id, c.slug]));
    // Un club supprimé hors de ce service laisse `demoClubId` pointer dans le vide : on rend
    // `null`, l'écran propose alors de préparer une démonstration. Jamais une erreur.
    //
    // ⚠️ `realVisit` est SERVI, jamais miroité côté client : le même juge décide de ce que
    // l'écran compte ET de l'alerte envoyée aux super-admins (cf. `realVisit.ts`). Deux copies
    // divergeraient, et on serait prévenu d'une visite que la page ne compte pas.
    return items.map((p) => ({
      ...p,
      demoSlug: p.demoClubId ? slugById.get(p.demoClubId) ?? null : null,
      realVisit: looksLikeRealVisit(p),
    }));
  }

  /**
   * Enregistre la visite portée par un code. Rend l'id du prospect et le slug de SA démo (le
   * frontend limite l'invitation à celle-là), ou null si le code
   * n'existe pas. ⚠️ `firstVisitAt` n'est posé qu'une fois : c'est la date qui dit « il a
   * mordu », la réécrire effacerait l'information.
   *
   * ⚠️ Ce compteur ne prouve AUCUNE présence humaine : les antivirus de messagerie
   * pré-cliquent tous les liens d'un mail entrant (cf. le commentaire de `visitCount` au
   * schéma). Le user-agent est gardé pour les reconnaître, et `recordHumanVisit` est le seul
   * signal qui atteste d'un vrai navigateur.
   */
  async recordVisit(rawCode: string, userAgent?: string | null): Promise<{ prospectId: string; demoSlug: string | null } | null> {
    const code = normalizeProspectCode(rawCode);
    if (!code) return null;
    const found = await prisma.prospectClub.findUnique({
      where: { code },
      select: { id: true, firstVisitAt: true, demoClubId: true },
    });
    if (!found) return null;
    const now = new Date();
    const ua = (userAgent || '').trim();
    await prisma.prospectClub.update({
      where: { id: found.id },
      data: {
        visitCount: { increment: 1 },
        lastVisitAt: now,
        ...(found.firstVisitAt ? {} : { firstVisitAt: now }),
        // ⚠️ Tronqué, jamais refusé : un user-agent aberrant est une curiosité à garder, pas
        // une raison de perdre la visite. Et absent, on n'écrase pas celui d'avant — un
        // client qui n'en envoie pas ne doit pas effacer ce que le précédent a appris.
        ...(ua ? { lastUserAgent: ua.slice(0, 300) } : {}),
      },
    });
    const demo = found.demoClubId
      ? await prisma.club.findUnique({ where: { id: found.demoClubId }, select: { slug: true } })
      : null;
    return { prospectId: found.id, demoSlug: demo?.slug ?? null };
  }

  /**
   * Battement de présence d'un VRAI navigateur : le client l'émet en JavaScript quelques
   * secondes après l'affichage, ce qu'aucun scanner de messagerie ne fait.
   *
   * ⚠️ `firstHumanVisitAt` n'est posé qu'une fois, même règle que `firstVisitAt`.
   * ⚠️ Écart assumé : la route est publique et l'id n'est pas signé, donc un curieux peut
   * gonfler ce compteur. Il n'ouvre aucune donnée — le signer demanderait un HMAC de plus
   * entre les deux conteneurs, pour rien.
   *
   * ⚠️ Le battement seul n'autorise PAS à dire « ce club a regardé » : c'est
   * `looksLikeRealVisit` qui tranche (cf. `realVisit.ts`). L'alerte part sur la BASCULE de ce
   * verdict, jamais sur le premier battement — sur les données du 01/09/2026, elle serait
   * sinon partie trois fois, dans la minute, pour trois scanners.
   */
  async recordHumanVisit(prospectId: string): Promise<boolean> {
    const id = (prospectId || '').trim();
    if (!id) return false;
    const found = await prisma.prospectClub.findUnique({
      where: { id },
      select: {
        id: true, name: true, city: true,
        humanVisitCount: true, firstHumanVisitAt: true, lastHumanVisitAt: true,
        sentAt: true, followUpAt: true,
        contactName: true, contactPhone: true,
      },
    });
    if (!found) return false;
    const now = new Date();

    const before = looksLikeRealVisit(found);
    const after = looksLikeRealVisit({
      ...found,
      humanVisitCount: found.humanVisitCount + 1,
      firstHumanVisitAt: found.firstHumanVisitAt ?? now,
      lastHumanVisitAt: now,
    });

    await prisma.prospectClub.update({
      where: { id: found.id },
      data: {
        humanVisitCount: { increment: 1 },
        lastHumanVisitAt: now,
        ...(found.firstHumanVisitAt ? {} : { firstHumanVisitAt: now }),
      },
    });

    // ⚠️ UNE SEULE FOIS par prospect, par construction : le verdict est monotone (ses trois
    // critères ne font que croître), il ne peut basculer qu'une fois — aucune colonne de
    // marquage à ajouter. Course théorique de deux battements simultanés : au pire deux emails
    // identiques, on ne monte pas d'anti-rejeu pour ça.
    // ⚠️ Tir-et-oublie : `POST /api/invite/seen` doit continuer de répondre 204 quoi qu'il
    // arrive — un battement de fond ne rougit pas la console d'un visiteur, et il ne le fera
    // pas davantage parce qu'on a ajouté un email.
    if (!before && after) {
      this.alertSuperAdmins({
        name: found.name,
        city: found.city,
        pages: found.humanVisitCount + 1,
        sentAt: found.followUpAt ?? found.sentAt,
        contactName: found.contactName,
        contactPhone: found.contactPhone,
      }).catch((e) => console.error('[prospect] alerte de vue humaine échouée', e));
    }
    return true;
  }

  /**
   * Prévient les super-admins qu'un club regarde vraiment. Email SEUL, pas de `dispatch` :
   * `NotificationCategory` n'a pas de valeur prospection, et en ajouter une serait une
   * migration d'enum pour une audience d'une personne.
   */
  private async alertSuperAdmins(p: {
    name: string; city: string | null; pages: number; sentAt: Date | null;
    contactName: string | null; contactPhone: string | null;
  }): Promise<void> {
    const admins = await prisma.user.findMany({
      where: { isSuperAdmin: true, deletedAt: null },
      select: { email: true },
    });
    if (!admins.length) return;

    const days = p.sentAt
      ? Math.floor((Date.now() - p.sentAt.getTime()) / 86_400_000)
      : null;
    const mail = buildProspectSeenEmail({
      clubName: p.name,
      city: p.city,
      sentLabel: p.sentAt ? formatDateFr(p.sentAt) : null,
      daysSinceSent: days,
      pages: p.pages,
      contactName: p.contactName,
      contactPhone: p.contactPhone,
      url: platformAsset('/superadmin/prospection'),
      brand: PALOVA_BRAND,
    });

    for (const admin of admins) {
      if (!admin.email) continue;
      await sendMail({ to: admin.email, subject: mail.subject, html: mail.html, text: mail.text });
    }
  }

  async unsubscribe(prospectId: string): Promise<void> {
    // updateMany : idempotent, et un id inconnu ne lève pas (le lien vit dans un email pour
    // toujours, il doit répondre la même chose au 2e clic qu'au 1er).
    await prisma.prospectClub.updateMany({ where: { id: prospectId }, data: { status: 'UNSUBSCRIBED' } });
  }

  /**
   * Choisit la lettre d'un club : `OPENING` (« ouverture prochaine », avec le bouton gérant) ou
   * `LONG` (la lettre habituelle).
   * ⚠️ Seulement tant que rien n'est parti (TO_SEND) : après l'envoi, la colonne dit ce qui EST
   * parti, et la réécrire fausserait l'historique.
   */
  async setLetter(id: string, letter: 'OPENING' | 'LONG') {
    const done = await prisma.prospectClub.updateMany({ where: { id, status: 'TO_SEND' }, data: { letterVariant: letter } });
    if (done.count === 0) throw new Error('PROSPECT_NOT_ELIGIBLE');
    return prisma.prospectClub.findUnique({ where: { id } });
  }

  async setStatus(id: string, status: 'TO_SEND' | 'REPLIED' | 'EXCLUDED') {
    return prisma.prospectClub.update({ where: { id }, data: { status } });
  }

  /**
   * Le carnet, écrit d'un bloc depuis la fiche.
   *
   * ⚠️ Un champ ABSENT n'est pas touché ; un champ à `''` ou `null` EFFACE. Sans cette
   * distinction, ouvrir la fiche pour corriger un numéro effacerait la note.
   * ⚠️ Une date illisible est refusée (`VALIDATION_ERROR`), jamais silencieusement ignorée :
   * un rappel qu'on croit posé et qui n'existe pas est pire que pas de rappel.
   */
  async setCard(id: string, input: ProspectCardInput) {
    const data: Record<string, unknown> = {};
    const text = (v: string | null | undefined, max: number) =>
      typeof v === 'string' ? (v.trim().slice(0, max) || null) : null;

    if (input.contactName !== undefined) data.contactName = text(input.contactName, 120);
    if (input.contactPhone !== undefined) data.contactPhone = text(input.contactPhone, 40);
    if (input.note !== undefined) data.note = text(input.note, 500);
    if (input.callbackAt !== undefined) {
      if (input.callbackAt === null || input.callbackAt === '') data.callbackAt = null;
      else {
        const d = new Date(input.callbackAt);
        if (Number.isNaN(d.getTime())) throw new Error('VALIDATION_ERROR');
        data.callbackAt = d;
      }
    }
    return prisma.prospectClub.update({ where: { id }, data });
  }
}
