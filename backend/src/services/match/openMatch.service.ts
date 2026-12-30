import { assertMatchWaitlistAccess, completeMatchWaitlist } from '../waitlist/waitlistAccess';
import { Prisma } from '@prisma/client';
import { reportError } from '../../observability/reportError';
import { accessControl } from '../access/accessControl.service';
import { prisma } from '../../db/prisma';
import { capacityOf } from '../../utils/courtType';
import { notifyOpenMatchJoin, notifyOpenMatchLeft, notifyOpenMatchRemoved, notifyOpenMatchAdded } from '../../email/notifications';
import { RatingService, UserLevel } from '../rating/rating.service';
import { openMatchClubSportWhere, sportHasOpenMatches } from '../rating/level';
import { effectiveTeams, applyTeams, admitToGenderedMatch, assertMixedTeams } from './matchTeams';
import { placeBySide } from '../reservation/sidePlacement';
import { ensureActiveMembership } from '../club/membership';
import { matchCardStateHash } from '../cards/matchCardState';
import { MatchAlertService } from '../alert/matchAlert.service';
import { serializableTx } from '../../db/serializable';
import { LEGAL_SOCLE_WHERE } from '../club/legalSocle';
import { splitSharesCents, payableCents, nominalShareCents } from './matchShares';
import { pickCoveringSubscription, loadCoveringSubscriptions, pickFromSubs } from '../subscription/subscriptionCoverage';
import { classifySlot, OffPeakHours } from '../caisse/pricing';
import { holdDeadline } from '../tournament/registrationPayment';
import { PackageService } from '../caisse/package.service';
import { RefundService } from '../caisse/refund.service';
import { StripeService } from '../caisse/stripe.service';
import { clubAmountOfIntent, feeOfIntent } from '../caisse/platformFee';

/**
 * Levée par `confirmParticipantPayment` quand la ligne `ReservationParticipant` visée par le
 * PaymentIntent n'existe plus : le joueur a QUITTÉ la partie (`removeOpenMatchPlayer`) entre la
 * création de l'intent et la confirmation — cette ligne ne reviendra jamais. Type dédié plutôt
 * qu'un message : le webhook Stripe (`stripe-webhooks.ts`) doit pouvoir reconnaître ce cas
 * précis par `instanceof`, pas par une regex sur une phrase FR que rephraser romprait en
 * silence.
 */
export class ParticipantPaymentGoneError extends Error {
  constructor(participantId: string) {
    super(`participant introuvable pour le paiement ${participantId}`);
    this.name = 'ParticipantPaymentGoneError';
  }
}

// Include commun à la liste et à la lecture unitaire d'une partie ouverte.
const MATCH_INCLUDE = {
  waitlistCandidates: { where: { status: 'OFFERED' }, select: { userId: true, offerExpiresAt: true } },
  resource: { select: { id: true, name: true, attributes: true, clubId: true, clubSport: { select: { sport: { select: { key: true, name: true } } } } } },
  participants: {
    orderBy: { joinedAt: 'asc' },
    // `playingSide` fait partie du socle PUBLIC d'un joueur (comme la main), déjà servi par sa
    // fiche : il se lit dans la feuille du joueur pour arbitrer un échange de places. ⚠️ Il ne
    // place jamais personne au rendu — la préférence s'applique à l'ÉCRITURE (`sidePlacement`).
    select: { userId: true, isOrganizer: true, team: true, slot: true, user: { select: { firstName: true, lastName: true, avatarUrl: true, pseudo: true, playingSide: true } } },
  },
  openMatchMessages: { where: { deletedAt: null }, orderBy: { createdAt: 'desc' }, take: 1, select: { createdAt: true } },
  _count: { select: { openMatchMessages: { where: { deletedAt: null } } } },
  // Reste dû du terrain : sert à ne jamais réclamer à un arrivant plus que ce qui reste.
  // ⚠️ `select` étroit VOLONTAIRE : deux colonnes numériques, jamais `method`, `payerName` ni
  // `stripePaymentIntentId`. Cet include alimente aussi la LISTE publique des parties — un
  // `payments: true` y ferait fuiter le moyen de paiement et le nom du payeur de chaque joueur.
  payments: { select: { amount: true, refundedAmount: true } },
} satisfies Prisma.ReservationInclude;

type MatchRow = Prisma.ReservationGetPayload<{ include: typeof MATCH_INCLUDE }>;

/** Ce que `toDTO` a besoin de savoir du club — identité visuelle, classement, et l'assiette
 *  creux/plein qui décide si l'abonnement du viewer couvre sa place. */
interface ClubForDTO {
  id: string;
  accentColor: string;
  logoUrl: string | null;
  levelSystemEnabled: boolean;
  offPeakHours: Prisma.JsonValue | null;
  timezone: string;
}

// Include de l'agrégat national (vitrine palova.fr) : identité du club en plus,
// pas de chat ni de données viewer — le DTO est mappé à part, plus léger que toDTO.
const NATIONAL_INCLUDE = {
  resource: {
    select: {
      id: true, name: true, attributes: true, clubId: true,
      clubSport: { select: { sport: { select: { key: true, name: true } } } },
      // `levelSystemEnabled` sert à masquer le niveau des parties d'un club qui l'a coupé —
      // il est retiré du DTO plus bas, il ne SORT jamais dans la projection `club`.
      club: { select: { slug: true, name: true, city: true, timezone: true, accentColor: true, logoUrl: true, latitude: true, longitude: true, department: true, departmentCode: true, levelSystemEnabled: true } },
    },
  },
  participants: {
    orderBy: { joinedAt: 'asc' },
    select: { userId: true, isOrganizer: true, team: true, slot: true, user: { select: { firstName: true, lastName: true, avatarUrl: true, playingSide: true } } },
  },
  // Même raison que MATCH_INCLUDE : plafonner ce que l'arrivant devra sur la vitrine nationale.
  payments: { select: { amount: true, refundedAmount: true } },
} satisfies Prisma.ReservationInclude;

// « Parties ouvertes » : les réservations PUBLIC qu'un membre du club peut découvrir
// et rejoindre jusqu'à complet. Repose sur les participants (ReservationParticipant).
export class OpenMatchService {
  private ratingService = new RatingService();
  private matchAlerts = new MatchAlertService();
  private refundService = new RefundService();
  /** Résout un club ACTIVE par slug et vérifie que l'appelant en est membre ACTIVE. */
  private async resolveActiveMember(
    slug: string,
    userId: string,
  ): Promise<{ id: string; matchLeaveRefund: 'ALWAYS' | 'WITHIN_CUTOFF'; cancellationCutoffHours: number }> {
    const club = await prisma.club.findUnique({
      where: { slug },
      select: { id: true, status: true, matchLeaveRefund: true, cancellationCutoffHours: true },
    });
    if (!club || club.status !== 'ACTIVE') throw new Error('CLUB_NOT_FOUND');
    const member = await prisma.clubMembership.findUnique({
      where: { userId_clubId: { userId, clubId: club.id } },
      select: { status: true },
    });
    if (!member) throw new Error('MEMBERSHIP_REQUIRED');
    if (member.status === 'BLOCKED') throw new Error('MEMBERSHIP_BLOCKED');
    return { id: club.id, matchLeaveRefund: club.matchLeaveRefund, cancellationCutoffHours: club.cancellationCutoffHours };
  }

  /** Résout un club ACTIVE par slug, SANS exiger d'adhésion (lecture publique des parties). */
  private async resolveActiveClub(slug: string): Promise<ClubForDTO> {
    const club = await prisma.club.findUnique({
      where: { slug },
      // `offPeakHours`/`timezone` : assiette de la couverture par abonnement du VIEWER — sans
      // eux, la feuille « rejoindre » annoncerait une part que le serveur ne réclamera pas.
      select: { id: true, status: true, accentColor: true, logoUrl: true, levelSystemEnabled: true, offPeakHours: true, timezone: true },
    });
    if (!club || club.status !== 'ACTIVE') throw new Error('CLUB_NOT_FOUND');
    return {
      id: club.id, accentColor: club.accentColor, logoUrl: club.logoUrl, levelSystemEnabled: club.levelSystemEnabled,
      offPeakHours: club.offPeakHours ?? null, timezone: club.timezone ?? 'Europe/Paris',
    };
  }

  /**
   * Ce que l'abonnement du viewer absorberait sur UNE place de chacune de ces parties.
   *
   * ⚠️ Une seule lecture d'abonnements pour toute la liste ; la décision par partie ne retouche
   * la base QUE si l'abonnement porte un plafond jour/semaine (le cas rare). Sans ce champ, la
   * feuille annonçait « Payer ma part · 9,50 € » à un abonné illimité, qui n'a rien à régler.
   */
  private async coverageByMatch(
    matches: Array<{ id: string; startTime: Date; endTime: Date; nominalShareCents: number; sportKey: string }>,
    club: Pick<ClubForDTO, 'id' | 'offPeakHours' | 'timezone'>,
    viewerUserId: string | null,
  ): Promise<Record<string, number>> {
    if (!viewerUserId || matches.length === 0) return {};
    const subs = await loadCoveringSubscriptions(prisma, { clubId: club.id, userId: viewerUserId });
    if (subs.length === 0) return {};
    const out: Record<string, number> = {};
    for (const m of matches) {
      const isOffPeak = classifySlot(club.offPeakHours as OffPeakHours | null, m.startTime, m.endTime, club.timezone) === 'OFF_PEAK';
      const cover = await pickFromSubs(prisma, subs, {
        sportKey: m.sportKey, isOffPeak, nominalShareCents: m.nominalShareCents,
        startTime: m.startTime, timezone: club.timezone, reservationId: m.id,
      });
      if (cover) out[m.id] = cover.coverCents;
    }
    return out;
  }

  /**
   * Écrit les parts d'une partie OUVERTE : modèle GELÉ (cf. `matchShares.ts`) — chaque joueur
   * paie le prix du terrain divisé par le nombre de PLACES, l'organisateur absorbe les places
   * vides et l'arrondi.
   *
   * ⚠️ `capacity` est la capacité de LA PARTIE (`capacityOf(sportKey, attributes)`, le
   * `maxPlayers` du DTO), pas une constante : c'est le nombre de places réellement en vente.
   * ⚠️ Depuis l'ouverture des parties au TENNIS (2026-08-22), ce fichier passe par `capacityOf`
   * (donc `capacityFor`) et non plus par `playerCount` : ce dernier est de sémantique padel
   * (défaut 4) et vendait **4 places sur un court de tennis**, avec un prix divisé en 4 — sans
   * recours possible pour le club, `Resource.attributes.format` n'étant réglable depuis aucun
   * écran. Les deux fonctions coïncident sur le padel : le changement y est un no-op.
   */
  private async applyShares(
    tx: Prisma.TransactionClient,
    parts: Array<{ id: string; isOrganizer: boolean }>,
    priceCents: number,
    capacity: number,
  ): Promise<void> {
    // Pas de `whole` ici : une partie ouverte est impossible sur un sport loué en entier
    // (`sportHasOpenMatches` le refuse), la part gelée n'a donc jamais à gérer ce cas.
    const shares = splitSharesCents(parts, priceCents, { frozen: true, capacity });
    for (let i = 0; i < parts.length; i++) {
      await tx.reservationParticipant.update({
        where: { id: parts[i].id },
        data: { share: new Prisma.Decimal(shares[i]).div(100) },
      });
    }
  }

  /** Envoi d'email best-effort : un échec est avalé, jamais propagé (ne casse pas le join). */
  private async safeNotify(fn: () => Promise<void>): Promise<void> {
    try { await fn(); }
    catch (err) { reportError(err, { source: 'safeNotify:openMatch' }); }
  }

  /** Sérialise une réservation-partie en DTO. Partagé par listOpenMatches et getOpenMatch. */
  private toDTO(
    m: MatchRow,
    levels: Record<string, UserLevel>,
    unreadCount: number,
    viewerUserId: string | null,
    club: Pick<ClubForDTO, 'accentColor' | 'logoUrl' | 'levelSystemEnabled'>,
    /** Ce que l'abonnement du viewer absorbe sur une place de CETTE partie (0 = aucun). */
    subscriptionCoversCents = 0,
  ) {
    const maxPlayers = capacityOf(m.resource.clubSport.sport.key, m.resource.attributes, m.playFormat);
    const teamed = effectiveTeams(m.participants, maxPlayers);
    const sportKey = m.resource.clubSport.sport.key;
    const priorityHolds = (m.waitlistCandidates ?? []).filter(w => w.userId !== viewerUserId && w.offerExpiresAt && w.offerExpiresAt.getTime() > Date.now()).length;
    const spotsLeft = Math.max(0, maxPlayers - m.participants.length - priorityHolds);
    // Club sans classement : le niveau ne sort PAS du serveur. Ce DTO alimente aussi la carte
    // OG (`matchCard.service`), un PNG servi sans auth où aucun gate client n'existe — et les
    // bornes `targetLevelMin/Max` survivent en base à la désactivation (l'écriture est gatée
    // sur le sport, pas sur le réglage).
    const lvl = club.levelSystemEnabled;
    const players = teamed.map((p) => ({
      userId: p.userId, firstName: p.user.firstName, lastName: p.user.lastName, avatarUrl: p.user.avatarUrl, isOrganizer: p.isOrganizer,
      pseudo: p.user.pseudo,
      level: lvl ? (levels[`${p.userId}:${sportKey}`] ?? null) : null,
      team: p.team,
      slot: p.slot,
      playingSide: p.user.playingSide ?? null,
    }));
    const targetLevelMin = lvl ? (m.targetLevelMin ?? null) : null;
    const targetLevelMax = lvl ? (m.targetLevelMax ?? null) : null;
    // Prix d'UNE place, servi tel quel au client : le front ne divise jamais lui-même
    // (deux diviseurs finiraient par diverger sur un arrondi, comme cancelFloor côté
    // abonnements). `maxPlayers` est le nombre de places en vente, donc le bon diviseur.
    const pricePerPlayer = (nominalShareCents(Math.round(Number(m.totalPrice) * 100), maxPlayers) / 100).toFixed(2);
    // Reste dû du TERRAIN, tous payeurs et tous moyens confondus.
    const paidCents = (m.payments ?? []).reduce(
      (s: number, p: { amount: unknown; refundedAmount: unknown }) =>
        s + Math.round(Number(p.amount) * 100) - Math.round(Number(p.refundedAmount ?? 0) * 100),
      0,
    );
    const remainingDueCents = Math.max(0, Math.round(Number(m.totalPrice) * 100) - paidCents);
    // ⚠️ Ce que le PROCHAIN arrivant devra réellement — servi par le serveur, jamais recalculé
    // par le client (qui ne divise ni ne plafonne : deux formules divergeraient sur un arrondi).
    // `pricePerPlayer` reste le prix AFFICHÉ de la place : la part gelée promet que le prix ne
    // monte pas derrière le joueur, pas qu'il paiera forcément.
    // ⚠️ `remainingDueCents` NE SORT PAS du serveur (variable locale uniquement) : ce DTO est lu
    // par des anonymes (fiche publique, rails, vitrine multi-clubs) — publier le reste à
    // encaisser d'une réservation, c'est publier les livres du club et l'état de paiement d'un
    // joueur nommé.
    const payableDueCents = payableCents(Math.round(Number(pricePerPlayer) * 100), remainingDueCents);
    // ⚠️ L'abonnement du viewer se retranche ICI, sinon la feuille annonce un montant que le
    // serveur ne réclamera pas (le join applique la couverture, cf. `joinOpenMatch`) — et le
    // joueur passait par le formulaire de carte pour une place déjà couverte.
    const coverCents = Math.min(subscriptionCoversCents, payableDueCents);
    const amountDueCents = Math.max(0, payableDueCents - coverCents);
    return {
      id: m.id,
      resourceName: m.resource.name,
      sport: { key: m.resource.clubSport.sport.key, name: m.resource.clubSport.sport.name },
      startTime: m.startTime.toISOString(),
      endTime: m.endTime.toISOString(),
      maxPlayers,
      pricePerPlayer,
      amountDueCents,
      /** Part de `pricePerPlayer` absorbée par l'abonnement du viewer (0 = aucun abonnement
       *  applicable, ou lecteur anonyme). Toujours nul hors du club concerné. */
      subscriptionCoversCents: coverCents,
      spotsLeft,
      full: spotsLeft === 0,
      viewerIsParticipant: viewerUserId != null && m.participants.some((p) => p.userId === viewerUserId),
      viewerIsOrganizer: viewerUserId != null && m.participants.some((p) => p.userId === viewerUserId && p.isOrganizer),
      targetLevelMin,
      targetLevelMax,
      competitive: m.competitive,
      playFormat: m.playFormat ?? null,
      gender: m.matchGender ?? null,
      levelSystemEnabled: lvl,
      players,
      lastMessageAt: m.openMatchMessages[0]?.createdAt.toISOString() ?? null,
      messageCount: m._count.openMatchMessages,
      unreadCount,
      // Hash d'état de la carte OG : versionne l'og:image et l'URL de partage (?s=).
      cardVersion: matchCardStateHash({
        players: players.map((p) => ({ userId: p.userId, team: p.team, slot: p.slot, level: p.level })),
        spotsLeft,
        targetLevelMin,
        targetLevelMax,
        startTime: m.startTime.toISOString(),
        endTime: m.endTime.toISOString(),
        resourceName: m.resource.name,
        pricePerPlayer,
        accentColor: club.accentColor,
        logoUrl: club.logoUrl,
        competitive: m.competitive,
        gender: m.matchGender ?? null,
        levelSystemEnabled: lvl,
      }),
    };
  }

  /** Parties ouvertes à venir d'un club, visibles de tous (membre, non-membre ou anonyme). */
  async listOpenMatches(slug: string, viewerUserId: string | null) {
    const club = await this.resolveActiveClub(slug);
    const matches = await prisma.reservation.findMany({
      where: {
        visibility: 'PUBLIC',
        status: 'CONFIRMED',
        startTime: { gt: new Date() },
        resource: { clubId: club.id, clubSport: openMatchClubSportWhere() },
      },
      orderBy: { startTime: 'asc' },
      include: MATCH_INCLUDE,
    });

    // Collect (userId, sportKey) pairs — one per participant per match — for a single batched lookup.
    const pairs = matches.flatMap((m) =>
      m.participants.map((p) => ({ userId: p.userId, sportKey: m.resource.clubSport.sport.key })),
    );
    const levels = pairs.length > 0
      ? await this.ratingService.getLevelsBySport(pairs)
      : {};

    // Compteur de messages de chat non lus par partie (notifications serveur) — vide pour un visiteur anonyme.
    const unreadNotifs = viewerUserId != null
      ? await prisma.notification.findMany({
          where: { userId: viewerUserId, type: 'open_match.message', readAt: null, clubId: club.id },
          select: { data: true },
        })
      : [];
    const unreadByMatch = new Map<string, number>();
    for (const n of unreadNotifs) {
      const mid = (n.data as { matchId?: string } | null)?.matchId;
      if (mid) unreadByMatch.set(mid, (unreadByMatch.get(mid) ?? 0) + 1);
    }

    const covers = await this.coverageByMatch(
      matches.map((m) => ({
        id: m.id, startTime: m.startTime, endTime: m.endTime,
        sportKey: m.resource.clubSport.sport.key,
        nominalShareCents: nominalShareCents(Math.round(Number(m.totalPrice) * 100), capacityOf(m.resource.clubSport.sport.key, m.resource.attributes, m.playFormat)),
      })),
      club, viewerUserId,
    );

    return matches.map((m) => this.toDTO(m, levels, unreadByMatch.get(m.id) ?? 0, viewerUserId, club, covers[m.id] ?? 0));
  }

  /**
   * Agrégat public de la vitrine palova.fr : parties ouvertes padel à venir (14 jours)
   * des clubs ACTIVE ayant opté pour la publication nationale de leurs parties
   * (`listOpenMatchesNationally`), jamais pleines (la vitrine vend des places
   * à prendre). Miroir du calendrier national des tournois — la projection `club`
   * (slug/timezone/couleur/lat/lng) permet le lien cross-sous-domaine, la date au bon
   * fuseau et le tri/filtre par distance côté page /decouvrir.
   */
  async listNationalOpenMatches() {
    const now = new Date();
    const horizon = new Date(now.getTime() + 14 * 24 * 3_600_000);
    const matches = await prisma.reservation.findMany({
      where: {
        visibility: 'PUBLIC',
        status: 'CONFIRMED',
        startTime: { gt: now, lte: horizon },
        resource: { club: { status: 'ACTIVE', sitePublished: true, listOpenMatchesNationally: true, ...LEGAL_SOCLE_WHERE }, clubSport: openMatchClubSportWhere() },
      },
      orderBy: { startTime: 'asc' },
      take: 120,
      include: NATIONAL_INCLUDE,
    });

    const pairs = matches.flatMap((m) =>
      m.participants.map((p) => ({ userId: p.userId, sportKey: m.resource.clubSport.sport.key })),
    );
    const levels = pairs.length > 0 ? await this.ratingService.getLevelsBySport(pairs) : {};

    return matches
      .map((m) => {
        const maxPlayers = capacityOf(m.resource.clubSport.sport.key, m.resource.attributes, m.playFormat);
        const sportKey = m.resource.clubSport.sport.key;
        // Vitrine multi-clubs : le réglage se lit club PAR club, pas globalement. Une partie
        // d'un club sans classement n'expose ni fourchette ni niveaux, même ici.
        const { levelSystemEnabled: lvl, ...club } = m.resource.club;
        // Même formule que toDTO (parties d'un seul club) : le front n'y touche jamais, il
        // affiche ce que le serveur calcule — sans ce champ, la vitrine multi-clubs propose de
        // rejoindre sans jamais annoncer le prix, ce que cette fonctionnalité existe à éviter.
        const pricePerPlayer = (nominalShareCents(Math.round(Number(m.totalPrice) * 100), maxPlayers) / 100).toFixed(2);
        // ⚠️ Même plafond que toDTO, même raison de confidentialité : seul `amountDueCents`
        // sort, jamais le reste dû brut.
        const paidCents = ((m as { payments?: Array<{ amount: unknown; refundedAmount: unknown }> }).payments ?? []).reduce(
          (s, p) => s + Math.round(Number(p.amount) * 100) - Math.round(Number(p.refundedAmount ?? 0) * 100),
          0,
        );
        const remainingDueCents = Math.max(0, Math.round(Number(m.totalPrice) * 100) - paidCents);
        const amountDueCents = payableCents(Math.round(Number(pricePerPlayer) * 100), remainingDueCents);
        return {
          id: m.id,
          resourceName: m.resource.name,
          sport: { key: sportKey, name: m.resource.clubSport.sport.name },
          startTime: m.startTime.toISOString(),
          endTime: m.endTime.toISOString(),
          maxPlayers,
          pricePerPlayer,
          amountDueCents,
          spotsLeft: Math.max(0, maxPlayers - m.participants.length),
          full: m.participants.length >= maxPlayers,
          targetLevelMin: lvl ? (m.targetLevelMin ?? null) : null,
          targetLevelMax: lvl ? (m.targetLevelMax ?? null) : null,
          competitive: m.competitive,
          playFormat: m.playFormat ?? null,
          gender: m.matchGender ?? null,
          levelSystemEnabled: lvl,
          players: effectiveTeams(m.participants, maxPlayers).map((p) => ({
            userId: p.userId, firstName: p.user.firstName, lastName: p.user.lastName, avatarUrl: p.user.avatarUrl,
            isOrganizer: p.isOrganizer, level: lvl ? (levels[`${p.userId}:${sportKey}`] ?? null) : null, team: p.team, slot: p.slot,
            playingSide: p.user.playingSide ?? null,
          })),
          club,
        };
      })
      .filter((m) => m.spotsLeft > 0)
      .slice(0, 60);
  }

  /** Lecture d'UNE partie ouverte (page /parties/[id]) — publique, autorise les parties passées. */
  async getOpenMatch(slug: string, id: string, viewerUserId: string | null) {
    const club = await this.resolveActiveClub(slug);
    const m = await prisma.reservation.findUnique({ where: { id }, include: MATCH_INCLUDE });
    if (
      !m ||
      m.visibility !== 'PUBLIC' ||
      m.status !== 'CONFIRMED' ||
      m.resource.clubId !== club.id ||
      !sportHasOpenMatches(m.resource.clubSport.sport.key)
    ) throw new Error('RESERVATION_NOT_FOUND');

    const sportKey = m.resource.clubSport.sport.key;
    const pairs = m.participants.map((p) => ({ userId: p.userId, sportKey }));
    const levels = pairs.length > 0 ? await this.ratingService.getLevelsBySport(pairs) : {};

    const unreadNotifs = viewerUserId != null
      ? await prisma.notification.findMany({
          where: { userId: viewerUserId, type: 'open_match.message', readAt: null, clubId: club.id },
          select: { data: true },
        })
      : [];
    const unreadCount = unreadNotifs.filter((n) => (n.data as { matchId?: string } | null)?.matchId === id).length;

    const covers = await this.coverageByMatch([{
      id: m.id, startTime: m.startTime, endTime: m.endTime, sportKey,
      nominalShareCents: nominalShareCents(Math.round(Number(m.totalPrice) * 100), capacityOf(m.resource.clubSport.sport.key, m.resource.attributes, m.playFormat)),
    }], club, viewerUserId);

    // Hors de `toDTO`, qui sert aussi les listes publiques : le code n'y a pas sa place.
    const access = await accessControl.viewsFor([m.id], viewerUserId);
    return { ...this.toDTO(m, levels, unreadCount, viewerUserId, club, covers[m.id] ?? 0), access: access[m.id] ?? null };
  }

  /**
   * Rejoindre une partie ouverte : transaction Serializable + FOR UPDATE (anti sur-réservation).
   * `target` (tap sur une place libre) = place précise demandée, validée contre le layout
   * effectif — celui que le front affiche : TEAM_INVALID / TEAM_SIDE_FULL / TEAM_SLOT_TAKEN.
   * Sans `target`, comportement historique (team/slot null, dérivés à la lecture).
   */
  async joinOpenMatch(
    slug: string,
    reservationId: string,
    userId: string,
    target?: { team: number; slot?: number },
    /**
     * Comment le joueur règle sa part. `CLUB` (défaut) = comportement historique, rien à tenir.
     * `ONLINE` = tenue de place : la ligne est créée DUE avec une échéance, et le job de
     * nettoyage la libère si le paiement n'aboutit pas. `PACKAGE` = régler sa part sur-le-champ
     * avec un carnet ou un porte-monnaie du club — consommation immédiate, aucune tenue de
     * place : il n'y a pas de tunnel bancaire à traverser, contrairement à `ONLINE`.
     *
     * ⚠️ La place est prise TOUT DE SUITE dans les trois cas — la course reste tenue par la
     * transaction Serializable + FOR UPDATE déjà en place, on n'invente pas un second
     * mécanisme de réservation de place.
     */
    settlement?: { settle: 'CLUB' | 'ONLINE' } | { settle: 'PACKAGE'; packageId: string },
  ) {
    const club = await ensureActiveMembership(slug, userId);

    const result = await serializableTx(async (tx) => {
      // `end_time` : sert à classer le créneau creux/plein, donc à savoir si l'abonnement du
      // joueur couvre sa place (cf. plus bas).
      const locked = await tx.$queryRaw<Array<{ status: string; visibility: string; start_time: Date; end_time: Date; resource_id: string; total_price: string; play_format: string | null }>>`
        SELECT status, visibility, start_time, end_time, resource_id, total_price, play_format FROM reservations WHERE id = ${reservationId} FOR UPDATE
      `;
      const r = locked[0];
      if (!r) throw new Error('RESERVATION_NOT_FOUND');

      const resource = await tx.resource.findUnique({
        where: { id: r.resource_id },
        // `clubSport.sport.key` : le placement par côté de jeu déclaré ne vaut qu'en padel.
        // `club.offPeakHours`/`timezone` : assiette de la couverture par abonnement.
        select: {
          clubId: true, attributes: true,
          clubSport: { select: { sport: { select: { key: true } } } },
          club: { select: { offPeakHours: true, timezone: true } },
        },
      });
      if (!resource || resource.clubId !== club.id) throw new Error('CLUB_MISMATCH');
      if (r.visibility !== 'PUBLIC' || r.status !== 'CONFIRMED') throw new Error('MATCH_NOT_JOINABLE');
      if (new Date(r.start_time).getTime() <= Date.now()) throw new Error('MATCH_IN_PAST');

      const maxPlayers = capacityOf(resource.clubSport?.sport?.key, resource.attributes, r.play_format);
      const parts = await tx.reservationParticipant.findMany({
        where: { reservationId },
        orderBy: { joinedAt: 'asc' },
        select: { id: true, userId: true, isOrganizer: true, team: true, slot: true, user: { select: { sex: true } } },
      });
      if (parts.length >= maxPlayers) throw new Error('MATCH_FULL');
      if (parts.some((p) => p.userId === userId)) throw new Error('ALREADY_JOINED');
      await assertMatchWaitlistAccess(tx, reservationId, userId, maxPlayers, parts.length);

      const half = Math.max(1, Math.floor(maxPlayers / 2));

      // Genre : blocage dur (parties Féminine / Mixte). Pour un mixte sans cible explicite,
      // on résout ici l'équipe compatible du joueur (place libre + pas de joueur du même sexe).
      const meta = await tx.reservation.findUnique({ where: { id: reservationId }, select: { matchGender: true } });
      const matchGender = meta?.matchGender ?? null;
      let genderPlacement: { team: number; slot: number | null } | undefined;
      if (matchGender) {
        const joiner = await tx.user.findUnique({ where: { id: userId }, select: { sex: true } });
        const layout = effectiveTeams(parts, maxPlayers).map((p) => ({ team: p.team, sex: p.user?.sex ?? null }));
        // Une place tapée impose déjà l'équipe : le helper la valide au lieu d'en choisir une.
        const team = admitToGenderedMatch(
          matchGender, joiner?.sex ?? null, layout, half,
          (target?.team === 1 || target?.team === 2) ? target.team : null,
        );
        if (team) genderPlacement = { team, slot: null };
      }

      // Place ciblée : validée contre le layout effectif (même dérivation que le DTO,
      // ordre joinedAt) — une place « libre » à l'écran l'est aussi ici, sinon course perdue.
      let placement: { team: number; slot: number | null } | undefined = genderPlacement;
      if (target) {
        if (target.team !== 1 && target.team !== 2) throw new Error('TEAM_INVALID');
        if (target.slot !== undefined && (!Number.isInteger(target.slot) || target.slot < 0 || target.slot >= half)) throw new Error('TEAM_INVALID');
        const layout = effectiveTeams(parts, maxPlayers);
        if (layout.filter((p) => p.team === target.team).length >= half) throw new Error('TEAM_SIDE_FULL');
        if (target.slot !== undefined && layout.some((p) => p.team === target.team && p.slot === target.slot)) throw new Error('TEAM_SLOT_TAKEN');
        placement = { team: target.team, slot: target.slot ?? null };
      }

      // Côté de jeu déclaré (spec 2026-08-15). Ne s'applique QUE si le joueur n'a visé aucune
      // place — le tap l'emporte toujours — et seulement en padel double. L'équipe reste celle
      // que la lecture dériverait, ou celle imposée par le genre : la préférence ne choisit que
      // la PLACE dans l'équipe, jamais l'équipe.
      const sportKey = resource.clubSport?.sport?.key;
      if (!target && sportKey === 'padel' && half >= 2) {
        const joiner = await tx.user.findUnique({ where: { id: userId }, select: { playingSide: true } });
        const layout = effectiveTeams(
          [...parts.map((p) => ({ userId: p.userId, team: p.team, slot: p.slot })),
           { userId, team: placement?.team ?? null, slot: null }],
          maxPlayers,
        );
        const mine = layout.find((p) => p.userId === userId)!;
        const taken = layout.filter((p) => p.userId !== userId && p.team === mine.team).map((p) => p.slot);
        const placed = placeBySide([{ userId, side: joiner?.playingSide ?? null }], half, taken);
        if (placed[userId] !== undefined) placement = { team: mine.team, slot: placed[userId] };
      }

      // ⚠️ Rien à régler si le terrain est déjà soldé : l'organisateur a payé pour tout le
      // monde. Réclamer sa part à l'arrivant faisait encaisser 70 € au club pour un terrain
      // à 40 € — et aucun des deux ne s'en apercevait.
      const priceCents = Math.round(Number(r.total_price) * 100);
      const paidCents = await tx.payment.aggregate({
        where: { reservationId },
        _sum: { amount: true, refundedAmount: true },
      }).then((a) =>
        Math.round(Number(a._sum.amount ?? 0) * 100) - Math.round(Number(a._sum.refundedAmount ?? 0) * 100),
      );
      const remainingDueCents = Math.max(0, priceCents - paidCents);
      const partCents = nominalShareCents(priceCents, maxPlayers);
      const duCents = payableCents(partCents, remainingDueCents);

      // ⚠️ L'abonnement s'applique ICI, au moment où la place est prise — pas seulement au
      // balayage de la caisse (`autoApplySubscriptionCoverage`), qui ne passe que quand le club
      // ouvre Planning ou Encaissement. Sans ça (trou trouvé le 2026-08-17), un abonné qui
      // rejoignait se voyait réclamer sa part, et l'avenue « Payer en ligne » le débitait par
      // CARTE d'une place que son abonnement couvrait — le tunnel de réservation, lui, propose
      // l'abonnement depuis toujours (`confirmReservation`, `paymentSource.subscriptionId`).
      const isOffPeak = classifySlot(
        resource.club.offPeakHours as OffPeakHours | null,
        new Date(r.start_time), new Date(r.end_time), resource.club.timezone,
      ) === 'OFF_PEAK';
      // ⚠️ Un CARNET À ENTRÉES ne se cumule PAS avec l'abonnement : une entrée vaut UNE PLACE
      // (`PackageService.consume` décrémente de 1 quel que soit le montant), donc lui faire
      // payer le solde d'une remise brûlerait une entrée entière pour une demi-place — le joueur
      // perdrait ce qu'il a acheté sans que rien ne le lui dise. Le porte-monnaie, lui, se
      // cumule : il paie en euros, l'abonnement lui en fait dépenser MOINS.
      const pkg = settlement?.settle === 'PACKAGE'
        ? await tx.memberPackage.findUnique({ where: { id: settlement.packageId } })
        : null;
      const carnetEntrees = pkg?.kind === 'ENTRIES';
      const coverage = duCents > 0 && !carnetEntrees
        ? await pickCoveringSubscription(tx, {
            clubId: club.id, userId, sportKey: sportKey ?? '', isOffPeak,
            // ⚠️ Assiette = la part NOMINALE (prix ÷ places), **pas** ce qui reste dû : c'est
            // l'assiette du balayage de la caisse, et une remise doit donner le même chiffre des
            // deux côtés. Sur un terrain à moitié réglé, « −50 % de la part » et « −50 % du
            // reste » ne font pas le même montant.
            nominalShareCents: partCents,
            startTime: new Date(r.start_time), timezone: resource.club.timezone, reservationId,
          })
        : null;
      // …puis plafonné à ce que le joueur doit réellement : l'abonnement ne pose jamais un
      // paiement au-delà du reste dû du terrain.
      const coverCents = Math.min(coverage?.coverCents ?? 0, duCents);
      // Ce qui reste à régler APRÈS l'abonnement : 0 pour un abonnement « inclus », le solde
      // pour une remise (`DISCOUNT`). C'est ce reste, jamais `duCents`, qui décide s'il y a
      // encore un paiement à tenir.
      const resteCents = Math.max(0, duCents - coverCents);

      const enLigne = settlement?.settle === 'ONLINE' && resteCents > 0;
      const created = await tx.reservationParticipant.create({
        data: {
          reservationId, userId, isOrganizer: false, share: new Prisma.Decimal(0),
          paymentStatus: enLigne ? 'DUE' : 'NONE',
          paymentDeadline: enLigne ? holdDeadline(new Date()) : null,
          ...(placement ?? {}),
        },
      });
      await this.applyShares(tx, [...parts.map((p) => ({ id: p.id, isOrganizer: p.isOrganizer })), { id: created.id, isOrganizer: false }], priceCents, maxPlayers);

      // Couverture par abonnement : paiement « sans argent » (méthode SUBSCRIPTION), attribué à
      // la place du joueur — exactement ce qu'écrivent `confirmReservation` et le balayage de la
      // caisse. ⚠️ `participantId` est indispensable : sans lui, la couverture d'un arrivant
      // baisserait le reste dû du terrain sans que sa place à LUI apparaisse réglée, et le
      // comptoir réclamerait sa part à l'organisateur.
      if (coverage && coverCents > 0) {
        const receiptNo = await PackageService.nextReceiptNo(tx, club.id);
        await tx.payment.create({
          data: {
            reservationId,
            participantId: created.id,
            clubId: club.id,
            amount: new Prisma.Decimal(coverCents).div(100),
            method: 'SUBSCRIPTION',
            sourceSubscriptionId: coverage.subscription.id,
            receiptNo,
          },
        });
        if (resteCents === 0) {
          await tx.reservationParticipant.update({
            where: { id: created.id },
            data: { paymentStatus: 'PAID', paymentDeadline: null },
          });
        }
      }

      // ⚠️ `resteCents`, jamais `duCents` : un abonnement à remise entamé, le carnet ne paie que
      // le solde — sinon le joueur dépenserait une entrée pour un montant déjà réglé en partie.
      if (settlement && settlement.settle === 'PACKAGE' && resteCents > 0) {
        // `pkg` a été relu plus haut (son `kind` décide du cumul avec l'abonnement) ; les gardes
        // d'appartenance restent ICI, à l'endroit où le solde est réellement consommé.
        if (!pkg || pkg.userId !== userId || pkg.clubId !== club.id) throw new Error('PACKAGE_NOT_FOUND');
        const amount = new Prisma.Decimal(resteCents).div(100);
        await PackageService.consume(tx, pkg, amount);

        // ⚠️ Une ligne de caisse, sinon l'avoir baisse sans que le club voie rien et le reste
        // dû ne descend pas. `payerName` est un INSTANTANÉ : `participantId` passe à NULL
        // (SetNull) dès que le joueur quitte la partie, et la caisse attribuerait sinon le
        // paiement à l'organisateur. `sourcePackageId` est ce qui permet à `refundOnLeave` de
        // recréditer le bon solde au départ.
        const payer = await tx.user.findUnique({ where: { id: userId }, select: { firstName: true, lastName: true } });
        const receiptNo = await PackageService.nextReceiptNo(tx, club.id);
        await tx.payment.create({
          data: {
            reservationId,
            participantId: created.id,
            clubId: club.id,
            amount,
            method: pkg.kind === 'ENTRIES' ? 'PACK_CREDIT' : 'WALLET',
            sourcePackageId: pkg.id,
            status: 'CAPTURED',
            receiptNo,
            payerName: payer ? `${payer.firstName} ${payer.lastName}` : null,
          },
        });
        await tx.reservationParticipant.update({
          where: { id: created.id },
          data: { paymentStatus: 'PAID', paymentDeadline: null },
        });
      }

      // ⚠️ `dueCents` sort de la transaction : c'est lui, et pas le montant affiché avant le
      // clic, qui dit au client s'il reste un formulaire de carte à ouvrir. Un abonné parti sur
      // « Payer en ligne » depuis un rail multi-clubs (dont le DTO ignore l'abonnement) doit
      // atterrir sur une place déjà réglée, pas sur un paiement de 0 €.
      await completeMatchWaitlist(tx, reservationId, userId);
      return { id: reservationId, dueCents: resteCents };
    }, { timeout: 10_000 });

    // Après commit, best-effort : prévenir l'organisateur qu'un joueur a rejoint.
    // Fire-and-forget (pas de await) : un SMTP lent/injoignable ne doit jamais retarder
    // la réponse au joueur qui vient de rejoindre.
    void this.safeNotify(() => notifyOpenMatchJoin(reservationId, userId));
    return result;
  }

  /**
   * Retrait d'un joueur d'une partie ouverte.
   * - target == acteur : départ volontaire (« Quitter »).
   * - target ≠ acteur : seul l'organisateur peut retirer un autre joueur (NOT_ORGANIZER sinon).
   * On ne retire jamais l'organisateur (il annule la résa pour dissoudre la partie).
   */
  async removeOpenMatchPlayer(slug: string, reservationId: string, actorUserId: string, targetUserId: string) {
    const club = await this.resolveActiveMember(slug, actorUserId);

    const outcome = await serializableTx(async (tx) => {
      const locked = await tx.$queryRaw<Array<{ start_time: Date; resource_id: string; total_price: string; play_format: string | null }>>`
        SELECT start_time, resource_id, total_price, play_format FROM reservations WHERE id = ${reservationId} FOR UPDATE
      `;
      const r = locked[0];
      if (!r) throw new Error('RESERVATION_NOT_FOUND');
      const resource = await tx.resource.findUnique({ where: { id: r.resource_id }, select: { clubId: true, attributes: true, clubSport: { select: { sport: { select: { key: true } } } } } });
      if (!resource || resource.clubId !== club.id) throw new Error('CLUB_MISMATCH');
      if (new Date(r.start_time).getTime() <= Date.now()) throw new Error('MATCH_IN_PAST');
      const maxPlayers = capacityOf(resource.clubSport?.sport?.key, resource.attributes, r.play_format);

      const parts = await tx.reservationParticipant.findMany({
        where: { reservationId },
        select: { id: true, userId: true, isOrganizer: true, paymentStatus: true },
      });
      const actor = parts.find((p) => p.userId === actorUserId);
      if (!actor) throw new Error('PARTICIPANT_NOT_FOUND');
      const isSelf = actorUserId === targetUserId;
      if (!isSelf && !actor.isOrganizer) throw new Error('NOT_ORGANIZER');

      const target = parts.find((p) => p.userId === targetUserId);
      if (!target) throw new Error('PARTICIPANT_NOT_FOUND');
      if (target.isOrganizer) throw new Error(isSelf ? 'ORGANIZER_CANNOT_LEAVE' : 'CANNOT_REMOVE_ORGANIZER');

      // ⚠️ Capturer les paiements AVANT la suppression : `Payment.participantId` passe à NULL
      // (onDelete: SetNull) dès que la ligne disparaît. Chercher « les paiements de ce
      // participant » APRÈS le `delete` (comme le faisait le code avant ce correctif) ne trouve
      // donc plus jamais rien — le lien est déjà coupé par la base elle-même. Bug réel, invisible
      // aux tests (qui simulent Prisma sans jamais rejouer une vraie cascade de clé étrangère),
      // découvert en test manuel (2026-08-09) : un joueur payait en ligne, quittait, n'était
      // jamais remboursé.
      const payments = await tx.payment.findMany({
        where: { participantId: target.id, status: { in: ['CAPTURED', 'PARTIALLY_REFUNDED'] } },
        select: { id: true, amount: true, refundedAmount: true, method: true },
      });

      await tx.reservationParticipant.delete({ where: { id: target.id } });
      const remaining = parts.filter((p) => p.id !== target.id).map((p) => ({ id: p.id, isOrganizer: p.isOrganizer }));
      await this.applyShares(tx, remaining, Math.round(Number(r.total_price) * 100), maxPlayers);
      return { isSelf, participantId: target.id, startTime: r.start_time, wasDue: target.paymentStatus === 'DUE', payments };
    }, { timeout: 10_000 });

    // ⚠️ Départ pendant qu'un règlement en ligne était en cours (`DUE`, ni le client ni le
    // webhook n'ont encore confirmé) : la ligne vient de disparaître AVANT que
    // `confirmParticipantPayment` n'ait pu s'exécuter. Si une charge Stripe existe réellement,
    // le webhook la trouvera introuvable et lèvera `ParticipantPaymentGoneError` (terminale,
    // cf. `stripe-webhooks.ts`) — SANS `Payment` local et donc SANS remboursement possible ici
    // (`refundOnLeave` ne voit que les paiements déjà en base). Trou connu et ACCEPTÉ : bloquer
    // le départ irait à l'encontre de « le départ ne doit jamais échouer sur un remboursement »
    // (design décision 5). Hors log, en dehors de la transaction (`serializableTx` rejoue son
    // callback sur conflit de sérialisation — un effet de bord Sentry n'y a pas sa place), on se
    // contente de rendre le cas visible : la même trace que celle que pose déjà le webhook côté
    // Task 14 si la charge finit par arriver.
    if (outcome.wasDue) {
      reportError(new Error('DUE_PARTICIPANT_LEFT_BEFORE_CONFIRMATION'), {
        source: 'openMatch:removeOpenMatchPlayer', participantId: outcome.participantId, reservationId,
      });
    }

    // Remboursement du départ — APRÈS commit et en best-effort : le départ est acquis, un
    // Stripe lent ou muet ne doit pas le reprendre (même raisonnement qu'autoRefundOnCancel).
    // ⚠️ La place libérée redevient vendable : sous `ALWAYS`, garder l'argent ferait encaisser
    // deux fois la même place. ⚠️ `outcome.payments` a été capturé AVANT le `delete`, dans la
    // même transaction — voir le commentaire sur cette capture plus haut.
    await this.refundOnLeave(outcome.payments, club, outcome.startTime);

    // Best-effort après commit, fire-and-forget : prévenir la bonne personne sans retarder la réponse.
    if (outcome.isSelf) void this.safeNotify(() => notifyOpenMatchLeft(reservationId, targetUserId));
    else                void this.safeNotify(() => notifyOpenMatchRemoved(reservationId, targetUserId));
    // Une place vient de se libérer : prévenir les alertes horaires correspondantes.
    void this.safeNotify(() => this.matchAlerts.matchAndNotify(reservationId).then(() => undefined));
    return { id: reservationId };
  }

  /**
   * Rembourse le règlement en ligne d'un participant qui vient de quitter une partie ouverte,
   * selon `Club.matchLeaveRefund` (`ALWAYS` par défaut, sinon `WITHIN_CUTOFF` = même délai que
   * l'annulation d'une réservation). Best-effort : appelé APRÈS le commit du départ, un
   * remboursement en échec (Stripe muet, course avec un remboursement manuel…) ne doit jamais
   * faire échouer un départ déjà acquis — chaque paiement est tenté indépendamment, l'échec de
   * l'un n'empêche pas les suivants.
   *
   * ⚠️ `payments` est capturé PAR L'APPELANT avant la suppression du participant, dans la même
   * transaction — `Payment.participantId` passe à NULL (onDelete: SetNull) dès que la ligne
   * disparaît, donc une recherche par participantId APRÈS coup ne trouve plus jamais rien.
   *
   * ⚠️ **Le remboursement va sur le moyen d'origine** — `RefundService` s'en charge (Stripe pour
   * `ONLINE`, recrédit porte-monnaie/carnet pour un prépayé) : ne jamais court-circuiter vers un
   * avoir.
   */
  private async refundOnLeave(
    payments: Array<{ id: string; amount: unknown; refundedAmount: unknown; method: string }>,
    club: { id: string; matchLeaveRefund: 'ALWAYS' | 'WITHIN_CUTOFF'; cancellationCutoffHours: number },
    startTime: Date,
  ): Promise<void> {
    if (club.matchLeaveRefund === 'WITHIN_CUTOFF') {
      const deadline = startTime.getTime() - Math.max(0, club.cancellationCutoffHours) * 3_600_000;
      if (Date.now() > deadline) return; // hors délai : le club ne rembourse pas un départ tardif
    }
    for (const p of payments) {
      const cents = Math.round(Number(p.amount) * 100) - Math.round(Number(p.refundedAmount) * 100);
      if (cents <= 0) continue; // déjà intégralement remboursé
      try {
        await this.refundService.refund({
          paymentId: p.id, clubId: club.id, amount: cents / 100,
          reason: 'Départ d’une partie ouverte', method: p.method,
          // Quitter une partie ouverte qu'on avait rejointe : le frais de réservation en ligne est
          // RENDU (décision Emil 2026-11-29) — engagement plus léger qu'une
          // réservation, on ne pénalise pas le départ. Seulement si le club rembourse (cf. délai).
          feeRefund: 'return',
        });
      } catch (err) {
        reportError(err, { source: 'openMatch:refundOnLeave' });
      }
    }
  }

  /** Confirmation demandée par le CLIENT : vérifie le PaymentIntent auprès de Stripe avant de
   *  déléguer. Même patron que `TournamentService.confirmRegistrationPaymentFromClient` /
   *  `EventService.confirmRegistrationPaymentFromClient`.
   *
   *  Toute route exposée à un joueur DOIT passer par ici : `confirmParticipantPayment` fait
   *  confiance à son appelant (cf. son commentaire), ce qui n'est vrai que du webhook signé.
   *  Branchée directement sur une route, elle laissait n'importe quel membre connecté marquer
   *  une part payée — la sienne ou celle d'un tiers — avec un identifiant de PaymentIntent
   *  inventé, sans jamais interroger Stripe. */
  async confirmParticipantPaymentFromClient(
    participantId: string,
    userId: string,
    stripePaymentIntentId: string,
  ): Promise<void> {
    const participant = await prisma.reservationParticipant.findUnique({
      where: { id: participantId },
      select: {
        id: true, userId: true, share: true,
        reservation: {
          select: {
            id: true,
            resource: { select: { clubId: true, club: { select: { stripeAccountId: true } } } },
          },
        },
      },
    });
    if (!participant) throw new Error('PARTICIPANT_NOT_FOUND');
    if (participant.userId !== userId) throw new Error('UNAUTHORIZED');

    const stripeAccountId = participant.reservation.resource.club.stripeAccountId;
    // Sans compte connecté il n'y a rien à interroger : refuser plutôt qu'encaisser sur parole.
    if (!stripeAccountId) throw new Error('STRIPE_NOT_CONFIGURED');

    const pi = await new StripeService().retrievePaymentIntent(stripePaymentIntentId, stripeAccountId);
    if (!pi || pi.status !== 'succeeded') throw new Error('NOT_PAYABLE');
    // Le PaymentIntent doit désigner CE participant et CE club — metadata posées par le
    // serveur à la création (stripe.service.ts::createPaymentIntent). Sans ce lien,
    // n'importe quel paiement réussi du club validerait n'importe quelle part.
    if (
      pi.metadata?.participantId !== participantId ||
      pi.metadata?.clubId !== participant.reservation.resource.clubId
    ) {
      throw new Error('PAYMENT_INTENT_MISMATCH');
    }
    // Part du CLUB (hors frais de réservation en ligne) comparée au prix de la place.
    if (clubAmountOfIntent(pi) < Math.round(Number(participant.share) * 100)) {
      throw new Error('PAYMENT_INTENT_MISMATCH');
    }

    return this.confirmParticipantPayment(participantId, { stripePaymentIntentId: pi.id, platformFeeCents: feeOfIntent(pi) });
  }

  /**
   * Confirme le règlement en ligne de la part d'un participant : DUE → PAID + Payment ONLINE
   * attribué à ce joueur (c'est `participantId` qui le fait apparaître réglé en caisse).
   *
   * ⚠️ **FAIT CONFIANCE À SON APPELANT** : elle n'authentifie ni le payeur ni le paiement — le
   * `stripePaymentIntentId` fourni est écrit tel quel, jamais revérifié auprès de Stripe. Sûre
   * uniquement depuis le webhook signé (où le participantId sort des metadata d'un PI déjà
   * authentifié par Stripe) ou depuis `confirmParticipantPaymentFromClient`, qui revérifie le
   * PaymentIntent avant de déléguer ici. **Ne jamais la brancher directement sur une route
   * joueur.**
   *
   * ⚠️ **Idempotent, appelé DEUX fois** — par le client au retour de Stripe et par le webhook,
   * dans un ordre non garanti. La bascule est un `updateMany` conditionné sur `DUE` : la
   * seconde tentative ne compte aucune ligne et n'écrit aucun paiement.
   *
   * ⚠️ Un participant introuvable lève `ParticipantPaymentGoneError` (message NON
   * `UPPER_SNAKE_CASE`). Contrairement à `onInvoicePaid` côté abonnements, ce n'est PAS une
   * course que rejouer pourrait résoudre : la ligne `ReservationParticipant` est toujours
   * committée AVANT que le PaymentIntent qui la référence n'existe (`clubs.ts::/stripe/intent`
   * la lit d'abord), donc « introuvable » ne peut signifier que « supprimée depuis » (départ via
   * `removeOpenMatchPlayer`) — elle ne reviendra jamais. Le webhook Stripe
   * (`stripe-webhooks.ts`) traite spécifiquement cette erreur (via
   * `instanceof ParticipantPaymentGoneError`) comme terminale : 200, pas de rejeu.
   */
  async confirmParticipantPayment(
    participantId: string,
    opts: { stripePaymentIntentId: string; stripePaymentMethodId?: string; platformFeeCents?: number },
  ): Promise<void> {
    const participant = await prisma.reservationParticipant.findUnique({
      where: { id: participantId },
      select: {
        id: true, share: true, paymentStatus: true,
        reservation: { select: { id: true, resource: { select: { clubId: true } } } },
        user: { select: { firstName: true, lastName: true } },
      },
    });
    if (!participant) throw new ParticipantPaymentGoneError(participantId);
    if (participant.paymentStatus !== 'DUE') return; // déjà confirmé → no-op idempotent

    await serializableTx(async (tx) => {
      const flip = await tx.reservationParticipant.updateMany({
        where: { id: participantId, paymentStatus: 'DUE' },
        data: { paymentStatus: 'PAID', paymentDeadline: null },
      });
      if (flip.count === 0) return; // course perdue : l'autre confirmeur a déjà encaissé

      const clubId = participant.reservation.resource.clubId;
      const receiptNo = await PackageService.nextReceiptNo(tx, clubId);
      await tx.payment.create({
        data: {
          reservationId: participant.reservation.id,
          participantId: participant.id,
          clubId,
          amount: participant.share,
          method: 'ONLINE',
          status: 'CAPTURED',
          stripePaymentIntentId: opts.stripePaymentIntentId,
          stripePaymentMethodId: opts.stripePaymentMethodId ?? undefined,
          receiptNo,
          platformFeeCents: opts.platformFeeCents || null,
          // Instantané du nom AU MOMENT du paiement : `participantId` passe à NULL (onDelete:
          // SetNull) dès que le joueur quitte la partie — sans cette copie, la caisse attribuerait
          // le paiement à l'organisateur après coup, pour un remboursement que lui n'a pas reçu.
          payerName: `${participant.user.firstName} ${participant.user.lastName}`,
        },
      });
    }, { timeout: 10_000 });
  }

  /**
   * Libère la place d'un joueur dont le règlement en ligne a expiré : la ligne est supprimée
   * et les parts recalculées, exactement comme un départ volontaire — mais sans remboursement,
   * puisque rien n'a été encaissé.
   *
   * ⚠️ Bascule conditionnée sur `DUE` : entre la lecture du job et cette suppression, le
   * paiement a pu aboutir. Supprimer sans la condition retirerait un joueur qui vient de payer.
   */
  async releaseExpiredParticipant(participantId: string): Promise<void> {
    const reservationId = await serializableTx(async (tx) => {
      const p = await tx.reservationParticipant.findUnique({
        where: { id: participantId },
        select: {
          id: true, paymentStatus: true, isOrganizer: true,
          reservation: { select: { id: true, totalPrice: true, playFormat: true, resource: { select: { attributes: true, clubSport: { select: { sport: { select: { key: true } } } } } } } },
        },
      });
      if (!p || p.paymentStatus !== 'DUE' || p.isOrganizer) return null;

      await tx.reservationParticipant.delete({ where: { id: p.id } });

      const remaining = await tx.reservationParticipant.findMany({
        where: { reservationId: p.reservation.id },
        select: { id: true, isOrganizer: true },
      });
      const capacity = capacityOf(p.reservation.resource.clubSport?.sport?.key, p.reservation.resource.attributes, p.reservation.playFormat);
      await this.applyShares(tx, remaining, Math.round(Number(p.reservation.totalPrice) * 100), capacity);
      return p.reservation.id;
    }, { timeout: 10_000 });

    // Une place vient de se libérer : prévenir les alertes horaires correspondantes, exactement
    // comme un départ volontaire (`removeOpenMatchPlayer`). Best-effort, fire-and-forget.
    if (reservationId) void this.safeNotify(() => this.matchAlerts.matchAndNotify(reservationId).then(() => undefined));
  }

  /**
   * Ajout d'un joueur à une partie ouverte par l'organisateur.
   * Seul l'organisateur peut ajouter (NOT_ORGANIZER sinon) ; la cible doit être membre ACTIVE.
   * Miroir du join : transaction Serializable + FOR UPDATE, recalcul des parts, notif best-effort.
   */
  /**
   * L'organisateur ajoute un joueur sur SA partie ouverte. `target` = la place visée sur le
   * mini-terrain. ⚠️ Sur une partie genrée, cette place est la RÈGLE et non une préférence :
   * l'équipe visée est VALIDÉE, et le geste refusé (`GENDER_TEAM_FULL`) si le sexe y est déjà
   * représenté — miroir exact du chemin réservation (`applyAddParticipant`).
   */
  async addOpenMatchPlayer(
    slug: string, reservationId: string, organizerUserId: string, targetUserId: string,
    target?: { team?: 1 | 2; slot?: number },
  ) {
    if (!targetUserId || typeof targetUserId !== 'string') throw new Error('VALIDATION_ERROR');

    const club = await this.resolveActiveMember(slug, organizerUserId);

    const result = await serializableTx(async (tx) => {
      const locked = await tx.$queryRaw<Array<{ status: string; visibility: string; start_time: Date; resource_id: string; total_price: string; play_format: string | null }>>`
        SELECT status, visibility, start_time, resource_id, total_price, play_format FROM reservations WHERE id = ${reservationId} FOR UPDATE
      `;
      const r = locked[0];
      if (!r) throw new Error('RESERVATION_NOT_FOUND');

      const resource = await tx.resource.findUnique({
        where: { id: r.resource_id },
        // `clubSport.sport.key` : le placement par côté de jeu déclaré ne vaut qu'en padel.
        select: { clubId: true, attributes: true, clubSport: { select: { sport: { select: { key: true } } } } },
      });
      if (!resource || resource.clubId !== club.id) throw new Error('CLUB_MISMATCH');
      if (r.visibility !== 'PUBLIC' || r.status !== 'CONFIRMED') throw new Error('MATCH_NOT_JOINABLE');
      if (new Date(r.start_time).getTime() <= Date.now()) throw new Error('MATCH_IN_PAST');

      const maxPlayers = capacityOf(resource.clubSport?.sport?.key, resource.attributes, r.play_format);
      const parts = await tx.reservationParticipant.findMany({
        where: { reservationId },
        select: { id: true, userId: true, isOrganizer: true, team: true, slot: true, user: { select: { sex: true } } },
      });
      const actor = parts.find((p) => p.userId === organizerUserId);
      if (!actor || !actor.isOrganizer) throw new Error('NOT_ORGANIZER');

      const targetMembership = await tx.clubMembership.findUnique({
        where: { userId_clubId: { userId: targetUserId, clubId: club.id } },
        select: { status: true },
      });
      if (!targetMembership) throw new Error('MEMBERSHIP_REQUIRED');
      if (targetMembership.status === 'BLOCKED') throw new Error('MEMBERSHIP_BLOCKED');

      // ALREADY_JOINED avant MATCH_FULL (diagnostic plus clair quand la cible est déjà présente).
      if (parts.some((p) => p.userId === targetUserId)) throw new Error('ALREADY_JOINED');
      await assertMatchWaitlistAccess(tx, reservationId, targetUserId, maxPlayers, parts.length);
      if (parts.length >= maxPlayers) throw new Error('MATCH_FULL');

      // Genre : blocage dur, miroir du join. Pour un mixte, on place la cible sur une équipe
      // compatible (place libre + pas de joueur du même sexe) ; aucune → GENDER_TEAM_FULL.
      const meta = await tx.reservation.findUnique({ where: { id: reservationId }, select: { matchGender: true } });
      const matchGender = meta?.matchGender ?? null;
      let genderPlacement: { team: number; slot: number | null } | undefined;
      const halfPlaces2 = Math.max(1, Math.floor(maxPlayers / 2));
      if (matchGender) {
        const targetUser = await tx.user.findUnique({ where: { id: targetUserId }, select: { sex: true } });
        const layout = effectiveTeams(parts, maxPlayers).map((p) => ({ team: p.team, sex: p.user?.sex ?? null }));
        const team = admitToGenderedMatch(
          matchGender, targetUser?.sex ?? null, layout, halfPlaces2, target?.team ?? null,
        );
        if (team) genderPlacement = { team, slot: null };
      }
      // Place visée : elle l'emporte sur le choix du genre (qui vient de la valider) et sur la
      // préférence de côté. Équipe déjà pleine → on le dit.
      if (target?.team) {
        if (effectiveTeams(parts, maxPlayers).filter((p) => p.team === target.team).length >= halfPlaces2) {
          throw new Error('TEAM_SIDE_FULL');
        }
        genderPlacement = { team: target.team, slot: target.slot ?? null };
      }

      // Côté de jeu déclaré (spec 2026-08-15) : le joueur ajouté par l'organisateur n'est pas
      // devant son écran, sa préférence est la SEULE chose qui le place — sinon il tombe au
      // remplissage. Comme au join, la préférence ne choisit que la place, jamais l'équipe.
      let placement: { team: number; slot: number | null } | undefined = genderPlacement;
      const sportKey = resource.clubSport?.sport?.key;
      const halfPlaces = Math.max(1, Math.floor(maxPlayers / 2));
      if (sportKey === 'padel' && halfPlaces >= 2) {
        const added = await tx.user.findUnique({ where: { id: targetUserId }, select: { playingSide: true } });
        const layout = effectiveTeams(
          [...parts.map((p) => ({ userId: p.userId, team: p.team, slot: p.slot })),
           { userId: targetUserId, team: placement?.team ?? null, slot: null }],
          maxPlayers,
        );
        const mine = layout.find((p) => p.userId === targetUserId)!;
        const taken = layout.filter((p) => p.userId !== targetUserId && p.team === mine.team).map((p) => p.slot);
        const placed = placeBySide([{ userId: targetUserId, side: added?.playingSide ?? null }], halfPlaces, taken);
        if (placed[targetUserId] !== undefined) placement = { team: mine.team, slot: placed[targetUserId] };
      }

      const created = await tx.reservationParticipant.create({
        data: { reservationId, userId: targetUserId, isOrganizer: false, share: new Prisma.Decimal(0), ...(placement ?? {}) },
      });
      const priceCents = Math.round(Number(r.total_price) * 100);
      await this.applyShares(tx, [...parts.map((p) => ({ id: p.id, isOrganizer: p.isOrganizer })), { id: created.id, isOrganizer: false }], priceCents, maxPlayers);
      await completeMatchWaitlist(tx, reservationId, targetUserId);
      return { id: reservationId };
    }, { timeout: 10_000 });

    void this.safeNotify(() => notifyOpenMatchAdded(reservationId, targetUserId));
    return result;
  }

  /** Réorganise les équipes (+ places G/D) d'une partie ouverte (organisateur seul). Transaction Serializable + FOR UPDATE. */
  async setTeams(slug: string, reservationId: string, organizerUserId: string, teams: Record<string, number>, slots?: Record<string, number>) {
    const club = await this.resolveActiveMember(slug, organizerUserId);
    await serializableTx(async (tx) => {
      const locked = await tx.$queryRaw<Array<{ start_time: Date; resource_id: string; play_format: string | null }>>`
        SELECT start_time, resource_id, play_format FROM reservations WHERE id = ${reservationId} FOR UPDATE
      `;
      const r = locked[0];
      if (!r) throw new Error('RESERVATION_NOT_FOUND');
      const resource = await tx.resource.findUnique({ where: { id: r.resource_id }, select: { clubId: true, attributes: true, clubSport: { select: { sport: { select: { key: true } } } } } });
      if (!resource || resource.clubId !== club.id) throw new Error('CLUB_MISMATCH');
      const parts = await tx.reservationParticipant.findMany({ where: { reservationId }, select: { userId: true, isOrganizer: true, user: { select: { sex: true } } } });
      const actor = parts.find((p) => p.userId === organizerUserId);
      if (!actor || !actor.isOrganizer) throw new Error('NOT_ORGANIZER');
      const maxPlayers = capacityOf(resource.clubSport?.sport?.key, resource.attributes, r.play_format);

      // Mixte : le nouveau layout doit rester ≤1 par sexe par équipe (1H+1F). WOMEN n'a pas
      // de contrainte d'équipe (tous déjà femmes).
      const meta = await tx.reservation.findUnique({ where: { id: reservationId }, select: { matchGender: true } });
      assertMixedTeams(meta?.matchGender ?? null, parts.map((p) => ({ userId: p.userId, sex: p.user?.sex ?? null })), teams);

      await applyTeams(tx, reservationId, teams, maxPlayers, slots);
    }, { timeout: 10_000 });
    return { id: reservationId };
  }

  /** Quitter une partie ouverte (départ volontaire) — délègue au retrait unifié. */
  async leaveOpenMatch(slug: string, reservationId: string, userId: string) {
    return this.removeOpenMatchPlayer(slug, reservationId, userId, userId);
  }
}
