import { prisma } from '../../db/prisma';
import { dispatch } from '../../services/notification/dispatcher';
import { formatDateRangeFr } from '../links';
import { renderClubEmail, brandFromClub } from '../registry';
import { emailTemplates } from '../../services/club/emailTemplate.service';
import { capacityOf } from '../../utils/courtType';
import { inRange } from '../../services/rating/range';
import { EMAIL_CLUB_SELECT, MATCH_SPORT_SELECT, fullName, levelRangeLabel, placesPhrase, ratingService, reservationUrl, terrainLabel } from './shared';

// ------------------------------------------------------ Parties ouvertes

/** Prévient l'organisateur (propriétaire de la résa) qu'un joueur a rejoint sa partie ouverte. */
export async function notifyOpenMatchJoin(reservationId: string, joinerUserId: string): Promise<void> {
  const resa = await prisma.reservation.findUnique({
    where: { id: reservationId },
    include: {
      resource: {
        select: {
          name: true, attributes: true,
          ...MATCH_SPORT_SELECT,
          club: { select: EMAIL_CLUB_SELECT },
        },
      },
      participants: { include: { user: { select: { firstName: true, lastName: true, email: true } } } },
    },
  });
  if (!resa) return;

  const organizerP = resa.participants.find((p) => p.isOrganizer);
  const organizer = organizerP?.user;
  const joiner = resa.participants.find((p) => p.userId === joinerUserId)?.user;
  if (!organizerP || !organizer?.email || !joiner) return;

  const club = resa.resource.club;
  const maxPlayers = capacityOf(resa.resource.clubSport?.sport?.key, resa.resource.attributes, resa.playFormat);
  const dateLabel = formatDateRangeFr(resa.startTime, resa.endTime, club.timezone);
  const url = reservationUrl(club.slug, reservationId, {
    visibility: resa.visibility,
    sportKey: resa.resource.clubSport?.sport.key,
  });
  const spotsLeft = Math.max(0, maxPlayers - resa.participants.length);
  const override = await emailTemplates.getOverride(club.id, 'open_match.joined');
  const mail = renderClubEmail('open_match.joined', {
    prenom: organizer.firstName,
    joueur: fullName(joiner),
    terrain: resa.resource.name,
    terrain_label: terrainLabel(resa.resource),
    date: dateLabel,
    club: club.name,
    phrase_places: placesPhrase(spotsLeft),
    lien: url,
  }, brandFromClub(club), override);
  await dispatch({
    userId: organizerP.userId, clubId: club.id, category: 'MY_GAMES', type: 'open_match.joined',
    title: 'Nouveau joueur dans votre partie', body: `${fullName(joiner)} a rejoint votre partie du ${dateLabel}.`,
    url, email: { to: organizer.email, subject: mail.subject, html: mail.html, text: mail.text },
  });
}

/**
 * Propose une partie ouverte (PUBLIC, fourchette de niveau) aux membres ACTIVE du club
 * qui ont opté pour « les parties à mon niveau » et dont le niveau est dans la fourchette.
 * NOTIFICATION SEULEMENT — on n'inscrit JAMAIS personne (le join 1-tap existe déjà côté front).
 * Auto-gardée : si la résa n'est pas une partie ouverte rejoignable, on ne fait rien.
 * Peut lever (DB/SMTP) ; l'appelant (reservation.service) l'enveloppe en best-effort (safeNotify).
 */
export async function notifyOpenMatchProposed(reservationId: string, excludeUserIds: string[] = []): Promise<void> {
  if (await prisma.waitlistRequest.count({ where: { matchId: reservationId, status: 'OFFERED', offerExpiresAt: { gt: new Date() } } })) return;
  const resa = await prisma.reservation.findUnique({
    where: { id: reservationId },
    include: {
      resource: {
        select: {
          name: true, attributes: true,
          // `levelSystemEnabled` s'ajoute ici et PAS dans EMAIL_CLUB_SELECT : il ne sert qu'à
          // cette garde, aucun autre email n'en a besoin (et brandFromClub ne le lit pas).
          club: { select: { ...EMAIL_CLUB_SELECT, levelSystemEnabled: true } },
          ...MATCH_SPORT_SELECT,
        },
      },
      participants: { select: { userId: true } },
    },
  });
  if (!resa) return;

  // Self-guard : on ne notifie QUE pour une vraie partie ouverte avec fourchette de niveau.
  const row = resa as typeof resa & { visibility: string; targetLevelMin: number | null; targetLevelMax: number | null };
  if (row.visibility !== 'PUBLIC' || row.targetLevelMin == null || row.targetLevelMax == null) return;
  // Club sans classement : c'est le DERNIER chemin par lequel un niveau sortait du serveur —
  // un email titré « Une partie à votre niveau », fourchette en clair, hors de toute UI. Les
  // bornes survivent en base (leur écriture est gatée sur le sport), donc le self-guard
  // ci-dessus ne suffit pas. On sort AVANT de chercher les destinataires.
  if (!resa.resource.club.levelSystemEnabled) return;

  const club = resa.resource.club;
  const sportKey = resa.resource.clubSport.sport.key;
  const maxPlayers = capacityOf(resa.resource.clubSport?.sport?.key, resa.resource.attributes, resa.playFormat);
  const spotsLeft = maxPlayers - resa.participants.length;
  if (spotsLeft <= 0) return; // déjà complète → personne ne peut rejoindre, on ne notifie pas.

  // Membres ACTIVE du club ayant opté pour les propositions « à mon niveau ».
  const optedIn = await prisma.clubMembership.findMany({
    where: { clubId: club.id, status: 'ACTIVE', user: { autoMatchProposals: true } },
    select: { userId: true, user: { select: { firstName: true, lastName: true, email: true } } },
  });

  // Exclut l'organisateur et les participants déjà présents.
  const present = new Set(resa.participants.map((p) => p.userId));
  // …ainsi que ceux déjà prévenus par une alerte horaire (pas 2 emails pour la même partie).
  for (const id of excludeUserIds) present.add(id);
  const candidates = optedIn.filter((m) => !present.has(m.userId));
  if (candidates.length === 0) return;

  // Niveaux par sport (batch) ; on ne garde que les niveaux CONNUS et dans la fourchette
  // (un membre non calibré n'est pas démarché — parité avec frontend/lib/recommend.ts).
  const levels = await ratingService.getLevelsBySport(candidates.map((c) => ({ userId: c.userId, sportKey })));

  const brand = brandFromClub(club);
  const dateLabel = formatDateRangeFr(resa.startTime, resa.endTime, club.timezone);
  const levelLabel = levelRangeLabel(row.targetLevelMin, row.targetLevelMax);
  // On démarche pour CETTE partie : le lien l'ouvre, avec sa place libre à prendre. La liste
  // obligeait à la retrouver parmi toutes celles du club, sans dire laquelle était visée.
  const url = reservationUrl(club.slug, reservationId, { visibility: row.visibility, sportKey });
  const override = await emailTemplates.getOverride(club.id, 'open_match.proposed');

  for (const c of candidates) {
    if (!c.user.email) continue;
    const level = levels[`${c.userId}:${sportKey}`]?.level ?? null;
    // Parité avec frontend/lib/recommend.ts : un membre non calibré (niveau inconnu)
    // n'est pas démarché — on ne propose qu'à un niveau connu et dans la fourchette.
    if (level == null || !inRange(level, row.targetLevelMin, row.targetLevelMax)) continue;

    const mail = renderClubEmail('open_match.proposed', {
      prenom: c.user.firstName,
      terrain: resa.resource.name,
      terrain_label: terrainLabel(resa.resource),
      date: dateLabel,
      club: club.name,
      niveau: levelLabel,
      phrase_places: placesPhrase(spotsLeft),
      lien: url,
    }, brand, override);
    // Chaque destinataire est indépendant : un échec (SMTP/notif) ne doit pas couper les autres.
    try {
      await dispatch({
        userId: c.userId, clubId: club.id, category: 'MY_GAMES', type: 'open_match.proposed',
        title: 'Une partie à votre niveau',
        body: `Une partie ouverte du ${dateLabel} correspond à votre niveau.`,
        url, email: { to: c.user.email, subject: mail.subject, html: mail.html, text: mail.text },
      });
    } catch (err) {
      console.error('[notifyOpenMatchProposed] envoi destinataire échoué', { userId: c.userId, err });
    }
  }
}

/** Prévient chaque partenaire (non-organisateur) qu'il a été ajouté à une partie. */
export async function notifyMatchPartnersInvited(reservationId: string): Promise<void> {
  const resa = await prisma.reservation.findUnique({
    where: { id: reservationId },
    include: {
      resource: { select: { name: true, ...MATCH_SPORT_SELECT, club: { select: EMAIL_CLUB_SELECT } } },
      participants: { include: { user: { select: { firstName: true, lastName: true, email: true } } } },
    },
  });
  if (!resa) return;
  const organizer = resa.participants.find((p) => p.isOrganizer)?.user;
  const byName = organizer ? fullName(organizer) : null;
  const club = resa.resource.club;
  const brand = brandFromClub(club);
  const dateLabel = formatDateRangeFr(resa.startTime, resa.endTime, club.timezone);
  const url = reservationUrl(club.slug, reservationId, {
    visibility: resa.visibility,
    sportKey: resa.resource.clubSport?.sport.key,
  });
  const override = await emailTemplates.getOverride(club.id, 'open_match.added');

  for (const p of resa.participants) {
    if (p.isOrganizer || !p.user.email) continue;
    const mail = renderClubEmail('open_match.added', {
      prenom: p.user.firstName,
      phrase_par: byName
        ? `${byName} vous a ajouté·e à une partie de padel.`
        : 'Vous avez été ajouté·e à une partie de padel.',
      terrain: resa.resource.name,
      terrain_label: terrainLabel(resa.resource),
      date: dateLabel,
      club: club.name,
      lien: url,
    }, brand, override);
    await dispatch({
      userId: p.userId, clubId: club.id, category: 'MY_GAMES', type: 'match.partners_invited',
      title: 'Vous avez été ajouté à une partie',
      body: `${byName ? byName + " vous a ajouté à" : "Vous avez été ajouté à"} une partie le ${dateLabel}.`,
      url, email: { to: p.user.email, subject: mail.subject, html: mail.html, text: mail.text },
    });
  }
}

/** Prévient un joueur que l'organisateur l'a retiré d'une partie ouverte. */
export async function notifyOpenMatchRemoved(reservationId: string, removedUserId: string): Promise<void> {
  const resa = await prisma.reservation.findUnique({
    where: { id: reservationId },
    include: { resource: { select: { name: true, ...MATCH_SPORT_SELECT, club: { select: EMAIL_CLUB_SELECT } } } },
  });
  if (!resa) return;
  const member = await prisma.user.findUnique({ where: { id: removedUserId }, select: { firstName: true, email: true } });
  if (!member?.email) return;
  const club = resa.resource.club;
  const dateLabel = formatDateRangeFr(resa.startTime, resa.endTime, club.timezone);
  // La partie continue sans lui : le lien l'ouvre (une place vient de s'y libérer). Sur une
  // résa privée, `reservationUrl` renvoie l'agenda plutôt qu'un 404.
  const url = reservationUrl(club.slug, reservationId, {
    visibility: resa.visibility,
    sportKey: resa.resource.clubSport?.sport.key,
  });
  const override = await emailTemplates.getOverride(club.id, 'open_match.removed');
  const mail = renderClubEmail('open_match.removed', {
    prenom: member.firstName,
    terrain: resa.resource.name,
    terrain_label: terrainLabel(resa.resource),
    date: dateLabel,
    club: club.name,
    lien: url,
  }, brandFromClub(club), override);
  await dispatch({
    userId: removedUserId, clubId: club.id, category: 'MY_GAMES', type: 'open_match.removed',
    title: "Vous avez été retiré d'une partie", body: `Vous avez été retiré de la partie du ${dateLabel}.`,
    url, email: { to: member.email, subject: mail.subject, html: mail.html, text: mail.text },
  });
}

/** Prévient un joueur que l'organisateur l'a ajouté à une partie ouverte. */
export async function notifyOpenMatchAdded(reservationId: string, addedUserId: string): Promise<void> {
  const resa = await prisma.reservation.findUnique({
    where: { id: reservationId },
    include: {
      resource: { select: { name: true, ...MATCH_SPORT_SELECT, club: { select: EMAIL_CLUB_SELECT } } },
      participants: { include: { user: { select: { firstName: true, lastName: true, email: true } } } },
    },
  });
  if (!resa) return;
  const organizer = resa.participants.find((p) => p.isOrganizer)?.user;
  const added = resa.participants.find((p) => p.userId === addedUserId)?.user;
  if (!added?.email) return;
  const club = resa.resource.club;
  const dateLabel = formatDateRangeFr(resa.startTime, resa.endTime, club.timezone);
  const url = reservationUrl(club.slug, reservationId, {
    visibility: resa.visibility,
    sportKey: resa.resource.clubSport?.sport.key,
  });
  const override = await emailTemplates.getOverride(club.id, 'open_match.added');
  const mail = renderClubEmail('open_match.added', {
    prenom: added.firstName,
    phrase_par: organizer
      ? `${fullName(organizer)} vous a ajouté·e à une partie de padel.`
      : 'Vous avez été ajouté·e à une partie de padel.',
    terrain: resa.resource.name,
    terrain_label: terrainLabel(resa.resource),
    date: dateLabel,
    club: club.name,
    lien: url,
  }, brandFromClub(club), override);
  await dispatch({
    userId: addedUserId, clubId: club.id, category: 'MY_GAMES', type: 'open_match.added',
    title: 'Vous avez été ajouté à une partie', body: `Vous avez été ajouté à la partie du ${dateLabel}.`,
    url, email: { to: added.email, subject: mail.subject, html: mail.html, text: mail.text },
  });
}

/** Prévient l'organisateur qu'un joueur a quitté sa partie ouverte. */
export async function notifyOpenMatchLeft(reservationId: string, leaverUserId: string): Promise<void> {
  const resa = await prisma.reservation.findUnique({
    where: { id: reservationId },
    include: {
      resource: { select: { name: true, attributes: true, ...MATCH_SPORT_SELECT, club: { select: EMAIL_CLUB_SELECT } } },
      participants: { include: { user: { select: { firstName: true, lastName: true, email: true } } } },
    },
  });
  if (!resa) return;
  const organizerP = resa.participants.find((p) => p.isOrganizer);
  if (!organizerP?.user?.email) return;
  const leaver = await prisma.user.findUnique({ where: { id: leaverUserId }, select: { firstName: true, lastName: true } });
  if (!leaver) return;
  const club = resa.resource.club;
  const maxPlayers = capacityOf(resa.resource.clubSport?.sport?.key, resa.resource.attributes, resa.playFormat);
  const dateLabel = formatDateRangeFr(resa.startTime, resa.endTime, club.timezone);
  // ⚠️ Le départ couvre AUSSI l'invité d'une résa privée (cf. `leave`, Mon agenda) : le lien
  // doit donc passer par `reservationUrl`, pas par `/parties/:id` en dur.
  const url = reservationUrl(club.slug, reservationId, {
    visibility: resa.visibility,
    sportKey: resa.resource.clubSport?.sport.key,
  });
  const spotsLeft = Math.max(0, maxPlayers - resa.participants.length);
  const override = await emailTemplates.getOverride(club.id, 'open_match.left');
  const mail = renderClubEmail('open_match.left', {
    prenom: organizerP.user.firstName,
    joueur: fullName(leaver),
    terrain: resa.resource.name,
    terrain_label: terrainLabel(resa.resource),
    date: dateLabel,
    club: club.name,
    phrase_places: placesPhrase(spotsLeft),
    lien: url,
  }, brandFromClub(club), override);
  await dispatch({
    userId: organizerP.userId, clubId: club.id, category: 'MY_GAMES', type: 'open_match.left',
    title: 'Un joueur a quitté votre partie', body: `${fullName(leaver)} a quitté votre partie du ${dateLabel}.`,
    url, email: { to: organizerP.user.email, subject: mail.subject, html: mail.html, text: mail.text },
  });
}
