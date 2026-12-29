import { prisma } from '../../db/prisma';
import { validateDefinition } from './definition';
import { populateDemoClub } from './populate';
import { stripDemoContent } from './strip';
import { DEMO_SLUG_PREFIX } from './markers';

export interface PreparedDemo {
  clubId: string;
  slug: string;
  ownerEmail: string;
  /** Compte JOUEUR de la démonstration — les surfaces de résultat sont par joueur. */
  playerEmail: string;
}

/**
 * Les trois gestes d'une démonstration préparée à l'enseigne d'un club prospect :
 * la monter, la supprimer, la convertir en vrai club le jour où il signe.
 */
export class ProspectDemoService {
  /**
   * Monte la démonstration d'un prospect.
   *
   * ⚠️ Le mot de passe des comptes fictifs vient de l'ENVIRONNEMENT du serveur, jamais du
   * formulaire : ces comptes vivent dans la base de production.
   */
  /**
   * ⚠️ `clubOverrides` (textes, services, typographie propres au club) passe par le MOTEUR et
   * non par un `club.update` après coup : le moteur l'enregistre avec la fiche, et la remise à
   * neuf de 3 h le rejoue. Écrit après coup, il était réécrit chaque nuit par le texte générique.
   * Réservé aux scripts : le formulaire super-admin ne l'envoie pas.
   */
  async prepare(
    prospectId: string, fiche: unknown, password: string,
    extras: { clubOverrides?: Record<string, unknown>; guestEmails?: string[] } = {},
  ): Promise<PreparedDemo> {
    const prospect = await prisma.prospectClub.findUnique({
      where: { id: prospectId },
      select: { id: true, demoClubId: true },
    });
    if (!prospect) throw new Error('PROSPECT_NOT_FOUND');
    // ⚠️ Une seule démonstration par prospect : deux clubs pour le même destinataire rendraient
    // le lien de sa campagne ambigu, et le second ne serait jamais visité.
    if (prospect.demoClubId) throw new Error('DEMO_ALREADY_PREPARED');

    const def = validateDefinition(fiche);
    if ((password || '').length < 12) throw new Error('VALIDATION_ERROR');

    const existing = await prisma.club.findUnique({ where: { slug: def.slug }, select: { id: true } });
    if (existing) throw new Error('SLUG_TAKEN');

    // ⚠️ 88 comme le club vitrine, JAMAIS le défaut 36 : ce service passe aussi les gabarits de
    // tournoi du club vitrine, et un « Open Messieurs » de 16 binômes consomme 32 hommes. Sous
    // le seuil, les inscriptions s'arrêtent sans un mot et le tournoi s'affiche « 9/16 ».
    // C'est aussi ce que promet la fonctionnalité : le décor du script d'écosystème, à
    // l'identique.
    const { clubId, ownerEmail, playerEmail } = await populateDemoClub(prisma, def, {
      password, members: 88,
      // ⚠️ Sans lui, les JOUEURS recevaient le mot de passe du gérant (commun à toutes les démos)
      // jusqu'à la remise à neuf de la nuit, qui, elle, le passe : le bandeau « se connecter en
      // joueur » échouait donc le jour même où la démo est préparée et envoyée.
      playerPassword: process.env.DEMO_PLAYER_PASSWORD,
      ...(extras.clubOverrides ? { clubOverrides: extras.clubOverrides } : {}),
      ...(extras.guestEmails?.length ? { guestEmails: extras.guestEmails } : {}),
    });
    await prisma.prospectClub.update({ where: { id: prospectId }, data: { demoClubId: clubId } });
    return { clubId, slug: def.slug, ownerEmail, playerEmail };
  }

  /**
   * Convertit la démonstration en vrai club : renommage, nettoyage du décor, rattachement du
   * vrai gérant, retour aux réglages d'un client.
   *
   * ⚠️ Le renommage laisse l'ancien slug en ALIAS permanent (308) — c'est ce qui fait que le
   * lien de démonstration déjà envoyé, et peut-être transféré à un associé, continue de
   * fonctionner et amène sur le vrai site.
   *
   * ⚠️ Le club sort du verrou par le seul fait de ne plus s'appeler `demo-*` : aucune variable
   * d'environnement à toucher, aucun redémarrage.
   *
   * ⚠️ Tout ce qui peut échouer est vérifié AVANT la transaction destructrice : un gérant
   * introuvable ne doit pas laisser une démonstration à moitié vidée, qu'on ne pourrait plus
   * ni montrer ni convertir.
   */
  async convert(prospectId: string, ownerEmail: string): Promise<{ slug: string }> {
    const prospect = await prisma.prospectClub.findUnique({
      where: { id: prospectId },
      select: { id: true, demoClubId: true },
    });
    if (!prospect?.demoClubId) throw new Error('NO_DEMO_PREPARED');

    const club = await prisma.club.findUnique({
      where: { id: prospect.demoClubId },
      select: { id: true, slug: true, name: true },
    });
    if (!club) throw new Error('CLUB_NOT_FOUND');

    const target = club.slug.startsWith(DEMO_SLUG_PREFIX)
      ? club.slug.slice(DEMO_SLUG_PREFIX.length)
      : club.slug;

    // ⚠️ Le slug cible doit être libre CHEZ LES CLUBS et CHEZ LES ALIAS : un slug est réservé
    // à vie, le rendre à un autre club romprait des liens permanents déjà distribués.
    const [taken, alias] = await Promise.all([
      target === club.slug
        ? Promise.resolve(null)
        : prisma.club.findUnique({ where: { slug: target }, select: { id: true } }),
      prisma.clubSlugAlias.findUnique({ where: { slug: target }, select: { slug: true } }),
    ]);
    if (taken || alias) throw new Error('SLUG_TAKEN');

    const owner = await prisma.user.findFirst({
      where: { email: ownerEmail.trim().toLowerCase(), deletedAt: null },
      select: { id: true },
    });
    // Un compte supprimé (anonymisé RGPD) est traité comme introuvable.
    if (!owner) throw new Error('OWNER_NOT_FOUND');

    await prisma.$transaction(async (tx) => {
      await stripDemoContent(tx, club.id);
      // ⚠️ Le club cesse d'être une démonstration : plus de bandeau, et surtout plus de remise
      // à neuf nocturne. `deleteMany` et non `delete` — la ligne peut ne pas exister sur une
      // démonstration montée avant l'introduction de la table.
      await tx.demoClub.deleteMany({ where: { clubId: club.id } });
      if (target !== club.slug) {
        await tx.clubSlugAlias.create({ data: { slug: club.slug, clubId: club.id } });
      }
      await tx.club.update({
        where: { id: club.id },
        // Il devient un club comme les autres : facturable, et référençable dans l'annuaire
        // dès que son socle légal sera complet.
        data: { slug: target, billingExempt: false, listedInDirectory: true },
      });
    }, { timeout: 120_000 });

    // ⚠️ Aucune écriture sur le compte rattaché hors ce rôle : ouvrir un club ne doit pas
    // changer le mot de passe ni l'identité d'un joueur qui existait déjà.
    await prisma.clubMember.upsert({
      where: { userId_clubId: { userId: owner.id, clubId: club.id } },
      update: { role: 'OWNER' },
      create: { userId: owner.id, clubId: club.id, role: 'OWNER' },
    });

    return { slug: target };
  }

  /** Supprime la démonstration et détache le prospect. */
  async remove(prospectId: string): Promise<void> {
    const prospect = await prisma.prospectClub.findUnique({
      where: { id: prospectId },
      select: { demoClubId: true },
    });
    if (!prospect?.demoClubId) throw new Error('NO_DEMO_PREPARED');
    const clubId = prospect.demoClubId;

    // ⚠️ TOUT en une transaction : une suppression à moitié faite laisserait un club sans ses
    // terrains, invisible et irréparable. Elle échoue en bloc ou elle réussit.
    await prisma.$transaction(async (tx) => {
      await stripDemoContent(tx, clubId);
      // Le décor parti, il reste les réservations d'éventuels VRAIS comptes : elles tiennent
      // leur terrain, qui part avec le club.
      const resources = await tx.resource.findMany({ where: { clubId }, select: { id: true } });
      await tx.reservation.deleteMany({ where: { resourceId: { in: resources.map((r) => r.id) } } });
      await tx.club.delete({ where: { id: clubId } });
    }, { timeout: 120_000 });

    await prisma.prospectClub.update({ where: { id: prospectId }, data: { demoClubId: null } });
  }
}
