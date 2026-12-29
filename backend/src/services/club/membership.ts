import { prisma } from '../../db/prisma';
import { isClosedFor } from '../../middleware/closedSite';

/**
 * Résout un club ACTIVE par slug et refuse une adhésion BLOCKED. NE CRÉE RIEN.
 *
 * ⚠️ C'est le point d'entrée de tous les chemins de LECTURE des chats. Lire un message n'est
 * pas un acte d'adhésion : l'invariant « Quitter un club » ne reconnaît que l'inscription, la
 * réservation et le join de partie (cf. décision du 2026-08-12, « se connecter n'est pas un
 * acte d'adhésion »). Sans lui, ouvrir un fil archivé d'un club quitté y ré-inscrit.
 */
export async function resolveActiveClub(slug: string, userId: string): Promise<{ id: string }> {
  const club = await prisma.club.findUnique({ where: { slug }, select: { id: true, status: true } });
  if (!club || club.status !== 'ACTIVE') throw new Error('CLUB_NOT_FOUND');
  const member = await prisma.clubMembership.findUnique({
    where: { userId_clubId: { userId, clubId: club.id } },
    select: { status: true },
  });
  if (member?.status === 'BLOCKED') throw new Error('MEMBERSHIP_BLOCKED');
  return { id: club.id };
}

/**
 * Comme `resolveActiveClub`, mais GARANTIT l'adhésion ACTIVE : créée si absente (comme à la 1re
 * réservation). Réservé aux actes de participation : le join de partie et l'ENVOI d'un message
 * (texte ou photo) dans un chat.
 */
export async function ensureActiveMembership(slug: string, userId: string): Promise<{ id: string }> {
  const club = await resolveActiveClub(slug, userId);
  const member = await prisma.clubMembership.findUnique({
    where: { userId_clubId: { userId, clubId: club.id } },
    select: { status: true },
  });
  if (!member) {
    // Site pas encore publié : personne n'y adhère de lui-même, hors équipe. Sinon un simple compte
    // deviendrait adhérent, et pourrait chercher les autres par leur nom.
    if (await isClosedFor('slug', slug, userId)) throw new Error('CLUB_NOT_FOUND');
    await prisma.clubMembership.create({ data: { userId, clubId: club.id } });
  }
  return club;
}
