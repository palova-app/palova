import { Prisma } from '@prisma/client';
import { DEMO_EMAIL_DOMAIN, DEMO_PHOTO_PREFIX, DEMO_SEED_MARKER } from './markers';

/**
 * Vide le décor de démonstration d'un club **sans supprimer le club**.
 *
 * Appelée à la conversion (« il signe ») : le club garde son identité, ses terrains, ses
 * horaires et ses tarifs — tout ce qui a été saisi pour lui ressembler — et perd les faux
 * adhérents, les fausses réservations, les tournois et les animations inventés.
 *
 * ⚠️ Ne s'accroche QU'aux marqueurs (contenu marqué, comptes du domaine de démonstration),
 * jamais à une date : « tout ce qui est antérieur à aujourd'hui » emporterait ce que le club
 * aurait déjà saisi de sa main pendant son essai.
 *
 * ⚠️ Le critère de compte est DOUBLE — appartenir à CE club ET porter le domaine de
 * démonstration. Un vrai joueur venu s'inscrire pendant l'essai, ou un compte de démo
 * rattaché à un autre club, doivent survivre.
 *
 * ⚠️ Rejouable : deux appels successifs donnent le même résultat.
 */
export async function stripDemoContent(
  tx: Prisma.TransactionClient,
  clubId: string,
): Promise<void> {
  const resources = await tx.resource.findMany({ where: { clubId }, select: { id: true } });
  const resourceIds = resources.map((r) => r.id);

  const domainFilter = { user: { email: { endsWith: `@${DEMO_EMAIL_DOMAIN}` } } };
  const [memberships, staff] = await Promise.all([
    tx.clubMembership.findMany({ where: { clubId, ...domainFilter }, select: { userId: true } }),
    tx.clubMember.findMany({ where: { clubId, ...domainFilter }, select: { userId: true } }),
  ]);
  const userIds = [...new Set([...memberships, ...staff].map((m) => m.userId))];

  // ⚠️ Ordre imposé par les contraintes : séries → réservations, et participations avant
  // réservations n'est PAS nécessaire (cascade), mais les réservations doivent partir avant
  // les comptes, qu'elles tiennent en Restrict.
  // ⚠️ AVANT les réservations et les comptes : `Match.createdByUserId` est en `Restrict` (le
  // `user.deleteMany` final échouerait, donc la conversion entière), et `Match.reservationId`
  // en `SetNull` (les matchs survivraient à la purge des réservations, orphelins, rattachés à
  // un club devenu réel). Par `clubId` : un match n'a pas de marqueur.
  await tx.match.deleteMany({ where: { clubId } });
  await tx.reservationSeries.deleteMany({ where: { resourceId: { in: resourceIds } } });
  // ⚠️ Deux critères, pas un : le marqueur couvre ce que le moteur a semé ; `userId` couvre ce
  // que le prospect a réservé lui-même avec un compte fictif pendant son essai. Sans le second,
  // ces lignes retiendraient leur utilisateur et la suppression des comptes échouerait.
  // Une réservation faite par un VRAI joueur survit — c'est le seul cas qu'on protège.
  await tx.reservation.deleteMany({
    where: {
      resourceId: { in: resourceIds },
      OR: [{ notes: DEMO_SEED_MARKER }, { userId: { in: userIds } }],
    },
  });
  await tx.tournament.deleteMany({ where: { clubId } });
  await tx.clubEvent.deleteMany({ where: { clubId } });
  await tx.announcement.deleteMany({ where: { clubId } });
  await tx.sponsor.deleteMany({ where: { clubId } });

  // ⚠️ Les images du DÉCOR partent — le cliché de terrain et la couverture montrent un terrain
  // qui n'est PAS celui du club. Le club garde ce qui a été saisi pour lui ressembler (nom,
  // logo, couleur, horaires, tarifs) ; une photo, elle, ne ressemble pas : elle AFFIRME. La
  // laisser publierait les installations d'un autre sous l'enseigne d'un vrai club.
  // ⚠️ Reconnues au seul préfixe de nom de fichier : celle que le prospect aurait téléversée
  // pendant son essai ne le porte pas, et survit — c'est son travail, pas notre décor.
  // ⚠️ Les fichiers eux-mêmes restent sur le volume (best-effort, comme partout ailleurs) : une
  // transaction ne peut pas défaire un `unlink` si elle échoue après.
  await tx.resource.updateMany({
    where: { clubId, photoUrl: { startsWith: `/uploads/courts/${DEMO_PHOTO_PREFIX}` } },
    data: { photoUrl: null },
  });
  await tx.club.updateMany({
    where: { id: clubId, coverImageUrl: { startsWith: `/uploads/covers/${DEMO_PHOTO_PREFIX}` } },
    data: { coverImageUrl: null },
  });

  // Les adhésions et les rôles staff tiennent leur utilisateur : ils partent d'abord.
  await tx.clubMembership.deleteMany({ where: { clubId, userId: { in: userIds } } });
  await tx.clubMember.deleteMany({ where: { clubId, userId: { in: userIds } } });

  // ⚠️ La réservation d'un VRAI joueur survit (plus haut), mais les joueurs FICTIFS qu'il y a
  // ajoutés la tiennent en `Restrict` : sans ce retrait, le `user.deleteMany` ci-dessous échoue
  // et la suppression ou la conversion entière avec lui (constaté le 2026-09-28 sur la démo
  // Club Exemple, après une réservation d'essai faite avec un vrai compte).
  await tx.reservationParticipant.deleteMany({ where: { userId: { in: userIds } } });

  // ⚠️ `isSuperAdmin: false` est la dernière barrière avant l'irréparable — elle doit tenir
  // même si les identifiants venaient un jour d'ailleurs.
  await tx.user.deleteMany({ where: { id: { in: userIds }, isSuperAdmin: false } });
}
