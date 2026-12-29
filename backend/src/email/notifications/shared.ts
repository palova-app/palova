import { ClubRole } from '@prisma/client';
import { prisma } from '../../db/prisma';
import { dispatch } from '../../services/notification/dispatcher';
import { clubAppUrl } from '../links';
import { Brand } from '../templates/layout';
import { renderClubEmail } from '../registry';
import { emailTemplates } from '../../services/club/emailTemplate.service';
import { RatingService } from '../../services/rating/rating.service';
import { resourceWord } from '../../utils/resourceNoun';

export const ratingService = new RatingService();

/** Select club partagé par tous les emails (identité + coordonnées du pied de page). */
export const EMAIL_CLUB_SELECT = {
  id: true, name: true, slug: true, logoUrl: true, logoWideUrl: true, accentColor: true, timezone: true,
  address: true, city: true, contactPhone: true, contactEmail: true,
  // Repli d'identification quand le contact public est vide (cf. brandFromClub) : ces deux
  // champs-là font partie du socle légal bloquant, contrairement aux contacts publics.
  legalPhone: true, legalEmail: true,
} as const;

/** Libellé français d'une fourchette de niveau (0–8) pour l'email « partie à votre niveau ». */
export function levelRangeLabel(min: number | null, max: number | null): string {
  const fmt = (n: number) => (Number.isInteger(n) ? String(n) : n.toFixed(1).replace('.', ','));
  if (min != null && max != null) return `Niveau ${fmt(min)} à ${fmt(max)}`;
  if (min != null) return `Niveau ${fmt(min)} et +`;
  if (max != null) return `Niveau ${fmt(max)} et -`;
  return 'Tous niveaux';
}

// Couche d'orchestration : charge les données (hors transaction), construit les emails
// et les envoie aux bons destinataires. Ces fonctions PEUVENT lever (DB/SMTP) ; les
// appelants (services) les enveloppent en best-effort pour ne jamais casser l'inscription.

export type ActivityType = 'tournament' | 'event' | 'lesson';
export type PlayerAction = 'confirmed' | 'waitlisted' | 'cancelled' | 'promoted';
export type OrganizerKind = 'registration' | 'cancellation';

/** Référence de l'activité dans une phrase (« Voir le tournoi », « Gérer le cours »). */
export function refActivite(t: ActivityType): string {
  return t === 'tournament' ? 'le tournoi' : t === 'lesson' ? 'le cours' : "l'événement";
}
/** Nom simple du type d'activité. */
export function typeActivite(t: ActivityType): string {
  return t === 'tournament' ? 'tournoi' : t === 'lesson' ? 'cours' : 'événement';
}
/** Phrase « places restantes » pour une partie ouverte. */
export function placesPhrase(spotsLeft: number): string {
  return spotsLeft <= 0 ? 'La partie est désormais complète.' : `Il reste ${spotsLeft} place${spotsLeft > 1 ? 's' : ''}.`;
}

/** Select à poser sur `resource` partout où le lien passe par `reservationUrl`. */
export const MATCH_SPORT_SELECT = { clubSport: { select: { sport: { select: { key: true, resourceNoun: true } } } } } as const;

/**
 * Libellé de la ligne « Terrain : Court 2 » des emails, au mot du sport (« Simulateur : Simulateur 1 »).
 * ⚠️ `clubSport` est OBLIGATOIRE dans le type : un envoi qui oublierait de lire le sport ne
 * compile pas, au lieu d'écrire « Terrain » en silence sur un simulateur de golf. La variable
 * `terrain` (le nom) reste inchangée : des clubs l'ont peut-être citée dans leurs modèles.
 */
export function terrainLabel(resource: { clubSport: { sport: { resourceNoun?: string | null } } | null }): string {
  return resourceWord(resource.clubSport?.sport?.resourceNoun, { capital: true });
}

/**
 * Lien d'une notification qui parle d'UNE réservation vivante — LA source unique.
 *
 * ⚠️ Jamais la LISTE `/parties` : elle ne montre que les parties ouvertes À VENIR d'un club
 * (`listOpenMatches` : PUBLIC + CONFIRMED + padel + `startTime > now`). Une partie privée, une
 * partie déjà jouée, ou celle qu'on vient de quitter n'y figure pas — le lecteur atterrissait
 * sur « Aucune partie ouverte », ou sur le mur des parties des autres, sans jamais trouver la
 * sienne. Une notification parle d'un OBJET : elle doit ouvrir cet objet.
 *
 * ⚠️ Et jamais `/parties/:id` en aveugle : `getOpenMatch` refuse tout ce qui n'est pas
 * PUBLIC + padel (`RESERVATION_NOT_FOUND`). L'invitation, le départ et le chat couvrent aussi
 * les réservations PRIVÉES (cf. le commentaire de `leave` dans `app/me/reservations/page.tsx`),
 * qui y prendraient un 404. On retombe alors sur Mon agenda, où `?resa=` fait défiler jusqu'à
 * la bonne carte et la surligne.
 *
 * ⚠️ Réservé aux réservations VIVANTES : une annulée n'est ni sur `/parties/:id` (statut) ni
 * dans l'onglet « À venir » qu'ouvre `?resa=`. Ces notifications-là gardent `/me/reservations`.
 */
export function reservationUrl(
  slug: string,
  reservationId: string,
  match: { visibility?: string | null; sportKey?: string | null },
): string {
  return match.visibility === 'PUBLIC' && match.sportKey === 'padel'
    ? clubAppUrl(slug, `/parties/${reservationId}`)
    : clubAppUrl(slug, `/me/reservations?resa=${reservationId}`);
}

/** Staff destinataire des notifications « organisateur » : propriétaires + admins du club. */
export async function organizers(clubId: string): Promise<Array<{ id: string; email: string; firstName: string }>> {
  const members = await prisma.clubMember.findMany({
    where: { clubId, role: { in: [ClubRole.OWNER, ClubRole.ADMIN] } },
    select: { user: { select: { id: true, email: true, firstName: true } } },
  });
  return members
    .map((m) => m.user)
    .filter((u): u is { id: string; email: string; firstName: string } => !!u?.email);
}

export async function notifyOrganizers(opts: {
  clubId: string;
  brand: Brand;
  slug: string;
  activityType: ActivityType;
  activityName: string;
  kind: OrganizerKind;
  playerNames: string;
  statusLabel: string;
  confirmedCount: number | null;
}): Promise<void> {
  const staff = await organizers(opts.clubId);
  if (staff.length === 0) return;
  // ⚠️ `/admin/lessons` n'existe pas et n'a jamais existé : les cours se gèrent depuis le
  // planning. Le staff recevait un lien 404 à chaque inscription à un cours.
  const adminUrl = clubAppUrl(
    opts.slug,
    opts.activityType === 'tournament'
      ? '/admin/tournaments'
      : opts.activityType === 'lesson'
        ? '/admin/planning'
        : '/admin/events',
  );
  const emailType = opts.kind === 'registration' ? 'organizer.registration' : 'organizer.cancellation';
  const override = await emailTemplates.getOverride(opts.clubId, emailType);
  for (const s of staff) {
    const vars: Record<string, string> = {
      prenom: s.firstName,
      joueurs: opts.playerNames,
      statut: opts.statusLabel,
      nb_inscrits: opts.confirmedCount != null ? String(opts.confirmedCount) : '',
      activite: opts.activityName,
      ref_activite: refActivite(opts.activityType),
      lien: adminUrl,
    };
    const mail = renderClubEmail(emailType, vars, opts.brand, override);
    const notifType = opts.kind === 'registration' ? 'organizer.registration' : 'organizer.cancellation';
    const notifTitle = opts.kind === 'registration' ? 'Nouvelle inscription' : 'Désinscription';
    const notifBody =
      opts.kind === 'registration'
        ? `${opts.playerNames} — ${opts.activityName} (${opts.statusLabel}).`
        : `${opts.playerNames} s'est désinscrit de « ${opts.activityName} ».`;
    await dispatch({
      userId: s.id,
      clubId: opts.clubId,
      category: 'ORGANIZER',
      type: notifType,
      title: notifTitle,
      body: notifBody,
      url: adminUrl,
      email: { to: s.email, subject: mail.subject, html: mail.html, text: mail.text },
    });
  }
}

export const fullName = (u: { firstName: string; lastName: string }) => `${u.firstName} ${u.lastName}`.trim();

/** Retourne le titre et le corps de notif joueur selon l'action et le nom de l'activité. */
export function playerNotifContent(
  action: PlayerAction,
  activityName: string,
): { title: string; body: string } {
  switch (action) {
    case 'confirmed':
      return { title: 'Inscription confirmée', body: `Votre inscription à « ${activityName} » est confirmée.` };
    case 'waitlisted':
      return {
        title: "Inscription en liste d'attente",
        body: `Vous êtes en liste d'attente pour « ${activityName} ».`,
      };
    case 'promoted':
      return {
        title: "Une place s'est libérée",
        body: `Vous passez de la liste d'attente à confirmé pour « ${activityName} ».`,
      };
    case 'cancelled':
      return { title: 'Inscription annulée', body: `Votre inscription à « ${activityName} » a été annulée.` };
  }
}
