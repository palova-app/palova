import { prisma } from '../../db/prisma';
import { dispatch } from '../../services/notification/dispatcher';
import { clubAppUrl } from '../links';
import { renderClubEmail, brandFromClub } from '../registry';
import { emailTemplates } from '../../services/club/emailTemplate.service';
import { EMAIL_CLUB_SELECT, fullName } from './shared';

// ---------------------------------------------------------- Discussion d'un match

/**
 * Prévient les 3 autres joueurs qu'un message a été posté dans la discussion du match.
 * ⚠️ Le staff n'est plus destinataire (2026-09-22) : les joueurs règlent un désaccord entre eux,
 * le club n'arbitre plus. Peut lever ; l'appelant enveloppe en best-effort.
 */
export async function notifyNewMatchComment(
  matchId: string, authorUserId: string,
): Promise<void> {
  const match = await prisma.match.findUnique({
    where: { id: matchId },
    include: {
      club: { select: EMAIL_CLUB_SELECT },
      players: { include: { user: { select: { id: true, email: true, firstName: true } } } },
    },
  });
  if (!match) return;

  const last = await prisma.matchComment.findFirst({
    where: { matchId, userId: authorUserId },
    orderBy: { createdAt: 'desc' },
    select: { body: true, user: { select: { firstName: true, lastName: true } } },
  });
  if (!last) return;

  const authorName = fullName(last.user);
  const excerpt = last.body.length > 280 ? last.body.slice(0, 277) + '…' : last.body;
  const scoreLine = setsToScoreLine(match.sets);
  const brand = brandFromClub(match.club);
  const matchUrl = clubAppUrl(match.club.slug, '/me/reservations?vue=matchs');
  const emailType = 'match.comment';
  const override = await emailTemplates.getOverride(match.club.id, emailType);

  // Destinataires dédupliqués par email, l'auteur exclu.
  const recipients = new Map<string, { userId: string; email: string; firstName: string }>();
  for (const mp of match.players) {
    const u = mp.user;
    if (u.id !== authorUserId && u.email) recipients.set(u.email, { userId: u.id, email: u.email, firstName: u.firstName });
  }

  for (const r of recipients.values()) {
    const mail = renderClubEmail(emailType, {
      prenom: r.firstName,
      auteur: authorName,
      score: scoreLine,
      extrait: excerpt,
      lien: matchUrl,
    }, brand, override);
    await dispatch({
      userId: r.userId,
      clubId: match.club.id,
      category: 'MY_MATCHES',
      type: 'match.comment',
      title: "Nouveau message sur votre match",
      body: `${authorName} a écrit à propos du score (${scoreLine}).`,
      url: matchUrl,
      email: { to: r.email, subject: mail.subject, html: mail.html, text: mail.text },
    });
  }
}

// ---------------------------------------------------------- Confirmation match

/** Transforme [[6,4],[6,3]] → "6-4 / 6-3". */
export function setsToScoreLine(sets: unknown): string {
  if (!Array.isArray(sets)) return '';
  return (sets as [number, number][])
    .map(([a, b]) => `${a}-${b}`)
    .join(' / ');
}

/**
 * Envoie aux 3 joueurs NON-auteurs un email leur demandant de confirmer le résultat (ou en proposer un autre).
 * Peut lever (DB/SMTP) ; l'appelant (match.service) enveloppe en best-effort.
 */
export async function notifyMatchPendingConfirmation(matchId: string): Promise<void> {
  const match = await prisma.match.findUnique({
    where: { id: matchId },
    include: {
      club: { select: EMAIL_CLUB_SELECT },
      creator: { select: { firstName: true, lastName: true } },
      players: { select: { userId: true, user: { select: { email: true, firstName: true } } } },
    },
  });
  if (!match) return;

  const scoreLine = setsToScoreLine(match.sets);
  const brand = brandFromClub(match.club);
  const matchUrl = clubAppUrl(match.club.slug, '/me/reservations?vue=matchs');
  const authorName = fullName(match.creator);
  const override = await emailTemplates.getOverride(match.club.id, 'match.pending_confirmation');

  for (const mp of match.players) {
    if (mp.userId === match.createdByUserId) continue;
    if (!mp.user.email) continue;
    const mail = renderClubEmail('match.pending_confirmation', {
      prenom: mp.user.firstName,
      auteur: authorName,
      score: scoreLine,
      lien: matchUrl,
    }, brand, override);
    await dispatch({
      userId: mp.userId,
      clubId: match.club.id,
      category: 'MY_MATCHES',
      type: 'match.pending_confirmation',
      title: "Confirme le résultat",
      body: `${authorName} a saisi un score (${scoreLine}) — confirme-le ou propose un autre score.`,
      url: matchUrl,
      email: { to: mp.user.email, subject: mail.subject, html: mail.html, text: mail.text },
    });
  }
}

/**
 * Relance MANUELLE : renvoie aux destinataires fournis (joueurs encore en attente, hors
 * l'émetteur) la demande de confirmation du résultat. Réutilise l'email `match.pending_confirmation`
 * (pas de nouveau type). PAS de coalescing : une relance doit toujours repartir.
 * Peut lever (DB/SMTP) ; l'appelant (match.service) enveloppe en best-effort.
 */
export async function notifyMatchReminder(matchId: string, recipientUserIds: string[]): Promise<void> {
  if (recipientUserIds.length === 0) return;
  const match = await prisma.match.findUnique({
    where: { id: matchId },
    include: {
      club: { select: EMAIL_CLUB_SELECT },
      creator: { select: { firstName: true, lastName: true } },
      players: { select: { userId: true, user: { select: { email: true, firstName: true } } } },
    },
  });
  if (!match) return;

  const targets = new Set(recipientUserIds);
  const scoreLine = setsToScoreLine(match.sets);
  const brand = brandFromClub(match.club);
  const matchUrl = clubAppUrl(match.club.slug, '/me/reservations?vue=matchs');
  const authorName = fullName(match.creator);
  const override = await emailTemplates.getOverride(match.club.id, 'match.pending_confirmation');

  for (const mp of match.players) {
    if (!targets.has(mp.userId)) continue;
    if (!mp.user.email) continue;
    const mail = renderClubEmail('match.pending_confirmation', {
      prenom: mp.user.firstName, auteur: authorName, score: scoreLine, lien: matchUrl,
    }, brand, override);
    await dispatch({
      userId: mp.userId,
      clubId: match.club.id,
      category: 'MY_MATCHES',
      type: 'match.pending_confirmation',
      title: 'Rappel : confirme le résultat',
      body: `Rappel — ${authorName} attend ta validation du score (${scoreLine}).`,
      url: matchUrl,
      email: { to: mp.user.email, subject: mail.subject, html: mail.html, text: mail.text },
    });
  }
}

/**
 * Invite chacun des 4 joueurs à saisir le résultat après un match padel joué.
 * Cloche + push seulement (pas d'email → pas de type dans le registre).
 * Re-vérifie les gardes ; ne fait rien si un Match non annulé existe déjà pour la résa
 * (déjà saisi, en attente de confirmation, ou contesté).
 */
export async function notifyMatchResultPrompt(reservationId: string): Promise<void> {
  const resa = await prisma.reservation.findUnique({
    where: { id: reservationId },
    include: {
      resource: {
        select: {
          name: true,
          clubSport: { select: { sport: { select: { key: true } } } },
          club: { select: { id: true, slug: true, levelSystemEnabled: true } },
        },
      },
      participants: { select: { userId: true } },
      matches: { select: { status: true } },
    },
  });
  if (!resa) return;
  if (resa.participants.length !== 4) return;
  // Mock-fidelity : le mock Prisma ne filtre pas les `where` imbriqués sur relation, on
  // sélectionne donc tous les statuts et on filtre en JS (bloque aussi sur DISPUTED).
  if (resa.matches.some((m) => m.status !== 'CANCELLED')) return;
  // Le cron (Task 4) balaie large (résas COURT) et délègue le gating ici : n'invite qu'au
  // padel, et seulement si le club a activé le système de niveau.
  if (!resa.resource.club.levelSystemEnabled) return;
  if (resa.resource.clubSport.sport.key !== 'padel') return;

  const club = resa.resource.club;
  const url = clubAppUrl(club.slug, '/me/reservations?vue=matchs');
  for (const p of resa.participants) {
    await dispatch({
      userId: p.userId,
      clubId: club.id,
      category: 'MY_MATCHES',
      type: 'match.to_record',
      title: "Comment s'est passé votre match ?",
      body: `Saisissez le résultat de votre partie sur ${resa.resource.name}.`,
      url,
    });
  }
}

/**
 * Un joueur a corrigé le score : les trois autres doivent le revalider.
 *
 * ⚠️ AUCUN nouveau type de notification : on réutilise `match.pending_confirmation`, déjà
 * réutilisé par la relance manuelle. Un type neuf demanderait une entrée dans `EMAIL_DEFS`
 * ET dans `GROUP_META`/`GROUP_ORDER` — un oubli rendrait l'email invisible au club.
 * ⚠️ L'auteur de la correction n'est pas notifié : il vient de la faire.
 */
export async function notifyMatchCorrected(matchId: string, byUserId: string): Promise<void> {
  const match = await prisma.match.findUnique({
    where: { id: matchId },
    select: {
      id: true,
      club: { select: { id: true, slug: true } },
      players: { select: { userId: true } },
    },
  });
  if (!match) return;
  const url = clubAppUrl(match.club.slug, '/me/reservations?vue=matchs');
  for (const p of match.players) {
    if (p.userId === byUserId) continue;
    await dispatch({
      userId: p.userId,
      clubId: match.club.id,
      category: 'MY_MATCHES',
      type: 'match.pending_confirmation',
      title: 'Le score de votre match a été corrigé',
      body: 'Un joueur propose un autre score. Confirmez-le ou proposez le vôtre.',
      url,
    });
  }
}

/**
 * Les deux équipes ne se sont pas mises d'accord avant l'échéance : le match est annulé.
 * ⚠️ Cloche seulement (même plafond que `notifyLevelChanged`) : aucun type d'email de plus à
 * faire personnaliser par chaque club.
 */
export async function notifyMatchNoAgreement(matchId: string): Promise<void> {
  const match = await prisma.match.findUnique({
    where: { id: matchId },
    select: { id: true, sets: true, club: { select: { id: true, slug: true } }, players: { select: { userId: true } } },
  });
  if (!match) return;
  const url = clubAppUrl(match.club.slug, '/me/reservations?vue=matchs');
  for (const p of match.players) {
    await dispatch({
      userId: p.userId,
      clubId: match.club.id,
      category: 'MY_MATCHES',
      type: 'match.no_agreement',
      title: 'Match annulé faute d\'accord',
      body: 'Les deux équipes ne se sont pas mises d\'accord sur le score : ce match ne comptera pour personne.',
      url,
      data: { matchId },
      allowChannels: { email: false, push: false },
    });
  }
}

/**
 * Le niveau a bougé → une notification à la CLOCHE, pour chaque joueur concerné.
 *
 * ⚠️ Le niveau changeait jusqu'ici en SILENCE : le joueur confirmait un score et sa note se
 * déplaçait à un endroit qu'il fallait penser à aller regarder. C'est pourtant la seule chose
 * que le système de niveau produit.
 * ⚠️ Version minimale ASSUMÉE (décision d'Emil du 2026-08-16) : cloche seulement, après un match
 * confirmé. Pas d'email (ce serait un type de plus à faire personnaliser par chaque club), pas
 * de push, pas de nouveau réglage — d'où le plafond `allowChannels` et la réutilisation de la
 * catégorie `MY_MATCHES`, que le joueur peut déjà couper.
 * ⚠️ Lue APRÈS coup en base : si `finalize` a dû rejouer l'historique, les valeurs portées ici
 * sont bien les définitives, pas celles du calcul incrémental.
 * ⚠️ Une amicale ne pose aucun niveau (`ratingBefore/After` nuls) : rien à annoncer.
 */
export async function notifyLevelChanged(matchId: string): Promise<void> {
  const match = await prisma.match.findUnique({
    where: { id: matchId },
    select: {
      id: true,
      club: { select: { id: true, slug: true } },
      players: { select: { userId: true, ratingBefore: true, ratingAfter: true } },
    },
  });
  if (!match) return;
  const url = clubAppUrl(match.club.slug, '/me/profile?tab=niveau');
  const niveau = (n: number) => n.toFixed(1).replace('.', ',');
  for (const p of match.players) {
    if (p.ratingBefore == null || p.ratingAfter == null || p.ratingBefore === p.ratingAfter) continue;
    const monte = p.ratingAfter > p.ratingBefore;
    await dispatch({
      userId: p.userId,
      clubId: match.club.id,
      category: 'MY_MATCHES',
      type: 'match.level_changed',
      title: monte ? 'Votre niveau monte' : 'Votre niveau a bougé',
      body: `${niveau(p.ratingBefore)} → ${niveau(p.ratingAfter)} après ce match.`,
      url,
      allowChannels: { email: false, push: false },
    });
  }
}
