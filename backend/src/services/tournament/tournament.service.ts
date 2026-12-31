import { Prisma, RefereeContactPolicy, TournamentGender, TournamentStatus } from '@prisma/client';
import { reportError } from '../../observability/reportError';
import { prisma } from '../../db/prisma';
import { serializableTx } from '../../db/serializable';
import * as notify from '../../email/notifications';
import { RatingService } from '../rating/rating.service';
import { groupChatService } from '../chat/groupChat.service';
import { occupiesSpotWhere, holdDeadline, entryFeeCents } from './registrationPayment';
import { PackageService } from '../caisse/package.service';
import { StripeService } from '../caisse/stripe.service';
import { clubAmountOfIntent, feeOfIntent, platformFeeCents } from '../caisse/platformFee';
import { RefundService } from '../caisse/refund.service';
import { LEGAL_SOCLE_SELECT, LEGAL_SOCLE_WHERE, clubLegalComplete } from '../club/legalSocle';
import {
  CONTACT_POLICIES, hostContactable, hostChannels, hostContactSettings, hasOpenChannel,
  HOST_CONTACT_SELECT, type HostChannels,
} from './hostContact';
import { normalizeContactValue } from './refereeContactValue';
import { isScoreFormat, type ScoreFormatKey } from '../tournamentDraw/scoreFormat';
import { validateTournamentCategory } from '../tournamentDraw/tournamentCategory';
import { winnerPoints } from '../tournamentDraw/fftPoints';
import { drawVisible, pairsVisible, resolveDrawVisibility, resolvePairsVisibility } from '../tournamentDraw/detailsVisibility';
import { defaultsToApply, mergeRefereeDefaults, normalizeRefereeDefaults, type RefereeDefaults } from '../tournamentDraw/refereeDefaults';
import { agendaCardStateHash, GENDER_CARD_LABEL } from '../cards/agendaCardState';
import { courtBlockService } from '../reservation/courtBlock.service';
import { ClubService } from '../club/club.service';
import { FftRankingService, type FftRankHint } from '../fftRanking/fftRanking.service';
import { MAX_RANK_POINTS, comparePairWeight, pairWeight } from '../tournamentDraw/pairWeight';

type Sex = 'MALE' | 'FEMALE';

/**
 * Plafond de l'import d'inscriptions. Le moteur TMC accepte 4 à 50 paires ; au-delà de 200
 * lignes, c'est un mauvais fichier, pas un gros tournoi.
 */
export const REGISTRATION_IMPORT_MAX_ROWS = 200;

/**
 * ⚠️ Instancié UNE fois ici : `createMember` est le point de passage unique de « créer ou
 * retrouver un joueur du club », et l'import d'inscriptions doit emprunter exactement le même —
 * c'est lui qui pose l'adresse de synthèse d'un joueur sans email, sur un domaine bloqué au
 * transport. Aucun cycle d'import : `club.service` ne connaît pas les tournois.
 */
const clubService = new ClubService();
const fftRanking = new FftRankingService();

/**
 * ⚠️ Seul un rang CONFIRMÉ (par le joueur ou son club) s'écrit tout seul. Un rang trouvé par le
 * nom n'est que proposé au J/A, dans le cockpit : un homonyme fausserait les têtes de série.
 */
const confirmedRank = (ranks: Map<string, FftRankHint>, userId: string): number | null => {
  const hint = ranks.get(userId);
  return hint?.confirmed ? hint.rank : null;
};

/** Rangs et poids à poser à la création d'un binôme ; rien à écrire si aucun rang n'est connu. */
const newPairRanks = (ranks: Map<string, FftRankHint>, captainUserId: string, partnerUserId: string) => {
  const captainRankPoints = confirmedRank(ranks, captainUserId);
  const partnerRankPoints = confirmedRank(ranks, partnerUserId);
  if (captainRankPoints === null && partnerRankPoints === null) return {};
  return { captainRankPoints, partnerRankPoints, seedWeight: pairWeight(captainRankPoints, partnerRankPoints, null) };
};

export interface CreateTournamentInput {
  clubSportId: string;
  name: string;
  category: string;
  gender: TournamentGender;
  openToWomen?: boolean;
  description?: string | null;
  contactInfo?: string | null;
  refereeUserId?: string | null; // J/A désigné — validé serveur (assertRefereeValid), null = aucun
  startTime: string | Date;
  endTime?: string | Date | null;
  registrationDeadline: string | Date;
  maxTeams?: number | null;
  entryFee?: number | null;
  requirePrepayment?: boolean;
  scoreFormat?: ScoreFormatKey;
}
export type UpdateTournamentInput = Partial<CreateTournamentInput & { status: TournamentStatus }>;

/**
 * Colonnes d'un tournoi exposables sans authentification.
 *
 * ALLOWLIST, et non retrait a posteriori : les lectures publiques sont anonymes
 * (`GET /api/clubs/:slug/tournaments`, `/api/tournaments/:id`, `/api/tournaments/national`),
 * or un `include` renvoie *toutes* les colonnes du modèle — donc `refereeUserId`, un userId
 * interne, en clair (spec §7 : « nom seul, jamais le userId »). Énumérer ce qui sort plutôt
 * que ce qui reste garantit qu'une colonne privée *future* ne fuitera pas par défaut.
 *
 * Le nom du J/A s'expose via la relation `referee` projetée en `{ name }` (cf. `getById`).
 * Les chemins ADMIN (`listForAdmin`, `getForAdmin`) n'utilisent pas cette projection : le
 * picker de `/admin/tournaments` a besoin de `refereeUserId` pour se pré-sélectionner.
 */
const PUBLIC_TOURNAMENT_SELECT = {
  id: true, clubId: true, clubSportId: true, name: true, category: true, gender: true,
  openToWomen: true, description: true, contactInfo: true, startTime: true, endTime: true,
  registrationDeadline: true, maxTeams: true, entryFee: true, requirePrepayment: true,
  status: true, createdAt: true, updatedAt: true,
  /**
   * ⚠️ **`scoreFormat` manquait, et ça se voyait à l'écran** : `TournamentBriefCard` lit
   * `t.scoreFormat` sur le DTO public, le recevait donc `undefined`, et `formatLabel` repliait
   * en silence sur le défaut — la fiche publique annonçait « 1 set de 9 jeux avec point
   * décisif » pour TOUS les tournois, quel que soit leur vrai format. Une allowlist protège des
   * fuites ; l'oubli inverse, lui, ne se signale jamais.
   */
  scoreFormat: true,
  /** La couleur de la section pour cette épreuve — la page joueur la porte aussi. */
  palette: true,
} satisfies Prisma.TournamentSelect;

/**
 * Contactabilité du J/A d'un tournoi par ses inscrits.
 * Délègue à `hostContactable` (`./hostContact`) — logique et doc du kill-switch partagées
 * avec l'organisateur d'event, voir ce module pour le détail.
 */
function refereeContactable(
  m: { status: string; isReferee: boolean; refereeContactPolicy: RefereeContactPolicy } | null | undefined,
  registrationDeadline: Date,
  now: Date,
): boolean {
  return hostContactable(
    m ? { status: m.status, facet: m.isReferee, policy: m.refereeContactPolicy } : null,
    registrationDeadline,
    now,
  );
}

/** Un joueur vu par le juge-arbitre à la table de marque. `userId` volontairement absent. */
export interface RefereePlayerRow {
  firstName: string;
  lastName: string;
  avatarUrl: string | null;
  phone: string | null;
  membershipNo: string | null; // licence — le J/A la vérifie à la table de marque
}

export interface RefereeRegistrationRow {
  id: string;
  status: string;
  paymentStatus: string;
  waitlistPosition: number | null;
  captain: RefereePlayerRow;
  partner: RefereePlayerRow; // toujours présent : TournamentRegistration.partnerUserId est requis
}

export interface RefereeTournamentRow {
  id: string;
  name: string;
  category: string;
  gender: string;
  status: string;
  startTime: Date;
  endTime: Date | null;
  registrationDeadline: Date;
  maxTeams: number | null;
  confirmedCount: number;
  waitlistCount: number;
}

export type MarkTablePresence = 'UNSEEN' | 'PRESENT' | 'ABSENT';

/** Un joueur vu à la table de marque. `userId` volontairement présent (cf. bloc « Table de marque »). */
export interface MarkTablePlayer {
  userId: string;
  firstName: string;
  lastName: string;
  avatarUrl: string | null;
  phone: string | null;
  membershipNo: string | null;
  presence: MarkTablePresence;
  /** Éligibilité d'un remplaçant (composition genrée) — jamais affiché comme étiquette. */
  sex: 'MALE' | 'FEMALE' | null;
}

export interface MarkTableRegistration {
  id: string;
  status: string;
  paymentStatus: string;
  waitlistPosition: number | null;
  captain: MarkTablePlayer;
  partner: MarkTablePlayer;
}

export interface MarkTableBenchEntry {
  userId: string;
  firstName: string;
  lastName: string;
  avatarUrl: string | null;
  phone: string | null;
  membershipNo: string | null;
  source: 'FORFEIT' | 'WALK_IN' | 'WAITLIST_RELEASED';
  sex: 'MALE' | 'FEMALE' | null;
}

export interface MarkTableLogEntry {
  id: string;
  kind: string;
  data: Record<string, unknown>;
  actorName: string | null;
  createdAt: Date;
}

export interface MarkTableView {
  tournament: { id: string; name: string; category: string; gender: string; openToWomen: boolean; maxTeams: number | null; groupChatEnabled: boolean; drawStatus: string; startTime: Date };
  registrations: MarkTableRegistration[];
  bench: MarkTableBenchEntry[];
  recentLog: MarkTableLogEntry[];
  pointedCount: number;
  totalSlots: number;
  waitlistCount: number;
}

/** Erreur métier avec, optionnellement, le joueur concerné ("self" | "partner"). */
function appError(code: string, subject?: 'self' | 'partner'): Error {
  return Object.assign(new Error(code), subject ? { subject } : {});
}

const PLAYER_NAME = { id: true, email: true, firstName: true, lastName: true } as const;

export class TournamentService {
  /**
   * Le tableau lancé (RUNNING/COMPLETED) FIGE la composition : toute mutation
   * d'inscription est refusée 409. Seul `replacePlayer` reste permis (le tableau
   * référence des regId, remplacer un joueur du binôme coule naturellement) —
   * le forfait se déclare alors au score du match (`forfeitTeam`), plus ici.
   */
  private assertDrawNotRunning(drawStatus?: string): void {
    if (drawStatus === 'RUNNING' || drawStatus === 'COMPLETED') throw new Error('DRAW_RUNNING');
  }

  // ---------------------------------------------------------------- Inscription

  /** Inscrit un binôme (capitaine connecté + coéquipier par identifiant). */
  async register(tournamentId: string, captainUserId: string, partnerUserId: string) {
    const tournament = await prisma.tournament.findUnique({
      where: { id: tournamentId },
      select: { id: true, clubId: true, gender: true, openToWomen: true, status: true, registrationDeadline: true, maxTeams: true, requirePrepayment: true, drawStatus: true, clubSport: { select: { sport: { select: { key: true } } } } },
    });
    if (!tournament) throw new Error('TOURNAMENT_NOT_FOUND');
    if (tournament.status !== 'PUBLISHED') throw new Error('TOURNAMENT_NOT_OPEN');
    this.assertDrawNotRunning(tournament.drawStatus);
    if (new Date() >= tournament.registrationDeadline) throw new Error('REGISTRATION_CLOSED');

    await this.resolveAndAssertEligible(tournament, captainUserId, partnerUserId);

    const ranks = await fftRanking.tournamentRanks(tournament.clubSport?.sport.key, [captainUserId, partnerUserId]);
    const paid = tournament.requirePrepayment;
    const registration = await serializableTx(async (tx) => {
      await tx.$queryRaw`SELECT id FROM tournaments WHERE id = ${tournamentId} FOR UPDATE`;
      await this.assertNoActiveRegistration(tx, tournamentId, [captainUserId, partnerUserId]);
      const now = new Date();
      const confirmed = await tx.tournamentRegistration.count({ where: { tournamentId, ...occupiesSpotWhere(now) } });
      const status = tournament.maxTeams == null || confirmed < tournament.maxTeams ? 'CONFIRMED' : 'WAITLISTED';
      return tx.tournamentRegistration.create({
        data: {
          tournamentId, captainUserId, partnerUserId, status,
          ...newPairRanks(ranks, captainUserId, partnerUserId),
          ...(paid ? { paymentStatus: 'DUE', paymentDeadline: status === 'CONFIRMED' ? holdDeadline(now) : null } : {}),
        },
      });
    }, { timeout: 10_000 });

    // Pour une place CONFIRMED payante, la notif d'inscription part au paiement confirmé.
    if (!paid || registration.status === 'WAITLISTED') {
      this.safeNotify(() => notify.notifyTournamentRegistration(registration.id));
    }
    const payment = paid ? { mode: (registration.status === 'CONFIRMED' ? 'payment' : 'setup') as 'payment' | 'setup' } : null;
    return { registration, payment };
  }

  // ------------------------------------------------- Import du fichier d'inscriptions

  /**
   * **Import du fichier d'inscriptions d'un tournoi** — le fichier que le club envoie à son
   * juge-arbitre. C'est le premier « non » d'un
   * J/A à qui on demande de ressaisir quarante binômes à la main.
   *
   * ⚠️ **NE PASSE PAS par `register()`, et c'est délibéré.** `register` est le chemin du
   * JOUEUR : il exige une adhésion, un téléphone, un numéro de licence et un sexe connu sur
   * les deux joueurs, et refuse après la date de clôture. Un fichier club ne porte presque
   * jamais tout ça, et l'import arrive justement APRÈS la clôture. C'est un acte
   * administratif, exactement comme le comptoir qui pose une réservation pour un invité —
   * même rapport qu'entre `adminCreateReservation` et `holdSlot`.
   *
   * ⚠️ **Le genre reste contrôlé, mais seulement quand il est CONNU.** Refuser une paire dont
   * le fichier ne dit pas le sexe rejetterait la quasi-totalité des lignes ; l'accepter en
   * silence mettrait des messieurs dans un tableau Dames. On accepte et on le SIGNALE
   * (`unverified`), pour que le J/A sache exactement quelles paires vérifier.
   *
   * ⚠️ **Aucune notification, aucun paiement.** Quarante binômes importés, c'est quatre-vingts
   * emails — la salve de démo du 2026-08-08 en moins drôle. Et l'argent a été encaissé par le
   * club à sa façon : poser un `paymentStatus: DUE` réclamerait une seconde fois.
   *
   * ⚠️ **Jamais transactionnel, jamais parallèle** (mêmes raisons qu'`importMembers`) : on écrit
   * ce qui passe, on restitue le motif de chaque refus avec le numéro de ligne du TABLEUR, et
   * `createMember` lit-puis-écrit sur l'adresse — deux lignes concurrentes de même email
   * passeraient toutes deux la lecture.
   */
  async importRegistrations(
    clubId: string,
    tournamentId: string,
    rows: unknown,
  ): Promise<{
    created: number;
    total: number;
    /** Paires écrites dont le genre n'a pas pu être vérifié, faute de sexe connu. */
    unverified: Array<{ line: number; pair: string }>;
    rejected: Array<{ line: number; pair: string; reason: string }>;
  }> {
    if (!Array.isArray(rows) || rows.length === 0) throw new Error('VALIDATION_ERROR');
    if (rows.length > REGISTRATION_IMPORT_MAX_ROWS) throw new Error('IMPORT_TOO_LARGE');

    const tournament = await prisma.tournament.findFirst({
      where: { id: tournamentId, clubId },
      select: { id: true, clubId: true, gender: true, openToWomen: true, maxTeams: true, drawStatus: true, status: true },
    });
    if (!tournament) throw new Error('TOURNAMENT_NOT_FOUND');
    /**
     * ⚠️ **Un tournoi ANNULÉ n'accueille rien**, même de la main du juge-arbitre — la MÊME
     * garde que les quatre gestes du tableau (`tournamentDraw.service`). Sans elle, on
     * inscrivait quarante binômes à une épreuve qui n'aura pas lieu, en créant leurs comptes.
     *
     * ⚠️ Un BROUILLON, lui, est accepté : préparer sa liste avant de publier est exactement
     * l'ordre dans lequel un club travaille. L'import est un acte administratif, il n'a pas la
     * porte du joueur (`register`, qui exige PUBLISHED et la date de clôture).
     */
    if (tournament.status === 'CANCELLED') throw new Error('TOURNAMENT_CANCELLED');
    // Un tableau lancé fige la composition : importer y ajouterait des paires qui n'ont
    // aucune place où entrer.
    this.assertDrawNotRunning(tournament.drawStatus);

    const str = (v: unknown) => (typeof v === 'string' ? v.trim() : '');
    /**
     * Rang fédéral. ⚠️ **Même borne que la saisie à la main** (`MAX_RANK_POINTS`, que
     * `updateDrawWeights` fait respecter) : sans elle, le serveur acceptait ici un nombre que
     * le J/A n'aurait jamais pu taper. Le rang 0 n'existe pas : gardé, il ferait d'un joueur
     * non classé la tête de série n°1 (le plus petit poids passe devant).
     * ⚠️ **Hors bornes = ABSENCE, jamais zéro et jamais un refus de la ligne** : un classement
     * illisible ne doit pas coûter son binôme au club (même règle que le parseur client).
     */
    const num = (v: unknown) => (
      typeof v === 'number' && Number.isInteger(v) && v >= 1 && v <= MAX_RANK_POINTS ? v : null
    );

    let created = 0;
    const rejected: Array<{ line: number; pair: string; reason: string }> = [];
    const unverified: Array<{ line: number; pair: string }> = [];
    /** Les joueurs réellement ADMIS, à faire entrer dans le groupe de discussion (cf. plus bas). */
    const joined: string[] = [];

    for (let i = 0; i < rows.length; i += 1) {
      const r = rows[i] as { captain?: unknown; partner?: unknown };
      // La ligne annoncée est celle du TABLEUR : en-tête compris, la 1ʳᵉ donnée est en ligne 2.
      const line = i + 2;
      const side = (v: unknown) => {
        const o = (v ?? {}) as Record<string, unknown>;
        return {
          firstName: str(o.firstName), lastName: str(o.lastName),
          email: str(o.email) || null, rankPoints: num(o.rankPoints),
        };
      };
      const cap = side(r.captain);
      const par = side(r.partner);
      const label = (p: { firstName: string; lastName: string }) => `${p.firstName} ${p.lastName}`.trim();
      // ⚠️ Le séparateur ne se pose qu'entre DEUX noms : une ligne à qui il manque un joueur
      // est justement celle qu'on rejette, et « Ada / » se lit comme un bug de plus, là où le
      // compte rendu doit nommer la ligne à corriger sans rien ajouter de faux.
      const pair = [label(cap), label(par)].filter(Boolean).join(' / ') || `ligne ${line}`;

      if (!cap.firstName || !par.firstName) {
        rejected.push({ line, pair, reason: 'Il manque un des deux joueurs.' });
        continue;
      }
      if (cap.email && par.email && cap.email.toLowerCase() === par.email.toLowerCase()) {
        rejected.push({ line, pair, reason: 'Le même joueur est inscrit deux fois dans le binôme.' });
        continue;
      }

      try {
        // ⚠️ `allowNoContact` : un fichier d'inscriptions sans adresse ni téléphone est le cas
        // COURANT (une liste recopiée depuis un papier d'accueil). `createMember` pose alors une
        // adresse de synthèse sur un domaine bloqué au transport.
        const [capOut, parOut] = [
          await clubService.createMember(clubId, {
            firstName: cap.firstName, lastName: cap.lastName || cap.firstName,
            email: cap.email, allowNoContact: true,
          }),
          await clubService.createMember(clubId, {
            firstName: par.firstName, lastName: par.lastName || par.firstName,
            email: par.email, allowNoContact: true,
          }),
        ];
        if (capOut.userId === parOut.userId) {
          rejected.push({ line, pair, reason: 'Le même joueur est inscrit deux fois dans le binôme.' });
          continue;
        }

        const [capUser, parUser] = await Promise.all([
          prisma.user.findUnique({ where: { id: capOut.userId }, select: { sex: true } }),
          prisma.user.findUnique({ where: { id: parOut.userId }, select: { sex: true } }),
        ]);
        if (capUser?.sex && parUser?.sex) {
          // Le MÊME juge que l'inscription joueur : deux règles de genre divergeraient.
          this.assertGender(tournament.gender, capUser.sex as Sex, parUser.sex as Sex, tournament.openToWomen);
        } else {
          unverified.push({ line, pair });
        }

        const admitted = await serializableTx(async (tx) => {
          await tx.$queryRaw`SELECT id FROM tournaments WHERE id = ${tournamentId} FOR UPDATE`;
          await this.assertNoActiveRegistration(tx, tournamentId, [capOut.userId, parOut.userId]);
          const now = new Date();
          const confirmed = await tx.tournamentRegistration.count({ where: { tournamentId, ...occupiesSpotWhere(now) } });
          const status = tournament.maxTeams == null || confirmed < tournament.maxTeams ? 'CONFIRMED' : 'WAITLISTED';
          await tx.tournamentRegistration.create({
            data: {
              tournamentId, captainUserId: capOut.userId, partnerUserId: parOut.userId, status,
              captainRankPoints: cap.rankPoints, partnerRankPoints: par.rankPoints,
              // ⚠️ `pairWeight` et jamais une addition écrite ici : c'est le point de passage
              // unique du poids d'une paire, partagé avec `updateDrawWeights`. Deux additions
              // finiraient par ne plus placer les têtes de série au même endroit.
              seedWeight: pairWeight(cap.rankPoints, par.rankPoints, null),
            },
          });
          return status === 'CONFIRMED';
        }, { timeout: 10_000 });
        if (admitted) joined.push(capOut.userId, parOut.userId);
        created += 1;
      } catch (err) {
        const code = err instanceof Error ? err.message : 'ERREUR';
        rejected.push({
          line, pair,
          reason: code === 'ALREADY_REGISTERED' ? 'Un de ces joueurs est déjà inscrit à ce tournoi.'
            : code === 'GENDER_MISMATCH' ? 'Ce binôme ne correspond pas au genre du tableau.'
              : code === 'VALIDATION_ERROR' ? 'Ligne incomplète.'
                : code === 'USER_NOT_FOUND' ? 'Adresse réservée à la plateforme.'
                  : code,
        });
      }
    }

    /**
     * ⚠️ **Les importés entrent dans le groupe de discussion**, comme tout binôme admis par un
     * autre chemin (`syncPromotion` est appelée par les huit autres). Sans ça, l'import arrivant
     * le plus souvent APRÈS la clôture — donc le groupe déjà ouvert —, les quarante binômes
     * n'étaient dans aucune conversation : le J/A annonçait « terrain changé, pluie » à la
     * poignée de gens inscrits en ligne, et croyait avoir prévenu tout le monde.
     *
     * ⚠️ **En UN appel** (la fonction est variadique) et sur les seuls CONFIRMÉS : la liste
     * d'attente n'est pas dans le groupe, et quarante appels séparés feraient quarante lectures
     * du même groupe. Best-effort, comme partout ailleurs : un groupe muet ne doit pas faire
     * échouer un import déjà écrit.
     */
    if (joined.length > 0) {
      void groupChatService.syncPromotion('tournament', tournamentId, ...joined)
        .catch((e) => reportError(e, { source: 'groupChat:syncPromotion' }));
    }

    return { created, total: rows.length, unverified, rejected };
  }

  /** Confirmation demandée par le CLIENT : vérifie le PaymentIntent auprès de Stripe avant
   *  de déléguer. Même patron que `OfferService.confirmFromClient`.
   *
   *  Toute route exposée à un joueur DOIT passer par ici : `confirmRegistrationPayment` fait
   *  confiance à son appelant (cf. son commentaire), ce qui n'est vrai que du webhook signé.
   *  Branchée directement sur une route, elle laissait n'importe qui marquer une inscription
   *  payée — la sienne ou celle d'un tiers — avec un identifiant inventé. */
  async confirmRegistrationPaymentFromClient(regId: string, userId: string, stripePaymentIntentId: string) {
    const reg = await prisma.tournamentRegistration.findUnique({
      where: { id: regId },
      select: {
        id: true, captainUserId: true,
        tournament: { select: { clubId: true, entryFee: true, club: { select: { stripeAccountId: true } } } },
      },
    });
    if (!reg) throw new Error('REGISTRATION_NOT_FOUND');
    if (reg.captainUserId !== userId) throw new Error('UNAUTHORIZED');

    const stripeAccountId = reg.tournament.club.stripeAccountId;
    // Sans compte connecté il n'y a rien à interroger : refuser plutôt qu'encaisser sur parole.
    if (!stripeAccountId) throw new Error('STRIPE_NOT_CONFIGURED');

    const pi = await new StripeService().retrievePaymentIntent(stripePaymentIntentId, stripeAccountId);
    if (!pi || pi.status !== 'succeeded') throw new Error('NOT_PAYABLE');
    // Le PaymentIntent doit désigner CETTE inscription et CE club — metadata posées par le
    // serveur à la création (stripe.service.ts). Sans ce lien, n'importe quel paiement réussi
    // du club validerait n'importe quelle place.
    if (pi.metadata?.tournamentRegistrationId !== regId || pi.metadata?.clubId !== reg.tournament.clubId) {
      throw new Error('PAYMENT_INTENT_MISMATCH');
    }
    // Part du CLUB (hors frais de réservation en ligne) comparée au prix de l'inscription.
    if (clubAmountOfIntent(pi) < entryFeeCents(reg.tournament.entryFee)) {
      throw new Error('PAYMENT_INTENT_MISMATCH');
    }

    return this.confirmRegistrationPayment(regId, { stripePaymentIntentId: pi.id, platformFeeCents: feeOfIntent(pi) });
  }

  /** Confirme le paiement d'une inscription DUE → PAID + Payment ONLINE. Idempotent (client + webhook).
   *
   *  ⚠️ FAIT CONFIANCE À SON APPELANT : elle n'authentifie ni le payeur ni le paiement. Sûre
   *  uniquement depuis le webhook signé, où le regId sort des metadata d'un PI déjà authentifié
   *  par Stripe. Depuis une route joueur, passer par `confirmRegistrationPaymentFromClient`. */
  async confirmRegistrationPayment(regId: string, opts: { stripePaymentIntentId: string; platformFeeCents?: number }) {
    const reg = await prisma.tournamentRegistration.findUnique({
      where: { id: regId },
      select: { id: true, paymentStatus: true, tournament: { select: { clubId: true, entryFee: true } } },
    });
    if (!reg) throw new Error('REGISTRATION_NOT_FOUND');
    if (reg.paymentStatus !== 'DUE') return reg; // déjà confirmé / non payant → no-op idempotent

    const amountCents = entryFeeCents(reg.tournament.entryFee);
    const result = await serializableTx(async (tx) => {
      const flip = await tx.tournamentRegistration.updateMany({
        where: { id: regId, paymentStatus: 'DUE' },
        data: { paymentStatus: 'PAID', paymentDeadline: null },
      });
      if (flip.count === 0) return null; // confirmé concurremment
      const receiptNo = await PackageService.nextReceiptNo(tx, reg.tournament.clubId);
      await tx.payment.create({
        data: {
          clubId: reg.tournament.clubId, tournamentRegistrationId: regId,
          amount: new Prisma.Decimal(amountCents).div(100),
          method: 'ONLINE', status: 'CAPTURED', stripePaymentIntentId: opts.stripePaymentIntentId, receiptNo,
          platformFeeCents: opts.platformFeeCents || null,
        },
      });
      return tx.tournamentRegistration.findUnique({ where: { id: regId } });
    }, { timeout: 10_000 });

    if (result) this.safeNotify(() => notify.notifyTournamentRegistration(regId));
    return result ?? reg;
  }

  /** Envoi d'email best-effort, fire-and-forget : ne doit jamais retarder la réponse HTTP
   *  (un SMTP lent/injoignable bloquerait sinon toute inscription pendant plusieurs dizaines
   *  de secondes — un échec est loggé, jamais propagé, ni attendu). */
  private safeNotify(fn: () => Promise<void>): void {
    try {
      Promise.resolve(fn()).catch((err) => reportError(err, { source: 'safeNotify:tournament' }));
    } catch (err) {
      reportError(err, { source: 'safeNotify:tournament' });
    }
  }

  /** Refuse d'activer le paiement en ligne si le club n'a pas Stripe ACTIVE, si son socle légal
   *  est incomplet (collecter avant de vendre), ou si le montant est < 0,50 €. */
  private async assertPrepaymentAllowed(clubId: string, entryFeeCentsValue: number): Promise<void> {
    const club = await prisma.club.findUnique({
      where: { id: clubId }, select: { stripeAccountStatus: true, ...LEGAL_SOCLE_SELECT },
    });
    if (club?.stripeAccountStatus !== 'ACTIVE') throw new Error('ONLINE_PAYMENT_NOT_ENABLED');
    if (!clubLegalComplete(club)) throw new Error('ONLINE_PAYMENT_NOT_ENABLED');
    if (entryFeeCentsValue < 50) throw new Error('ONLINE_PAYMENT_NOT_ENABLED');
  }

  /** Change de coéquipier : conserve statut + place en liste d'attente (createdAt inchangé). */
  async changePartner(tournamentId: string, captainUserId: string, partnerUserId: string) {
    const tournament = await prisma.tournament.findUnique({
      where: { id: tournamentId },
      select: { id: true, clubId: true, gender: true, openToWomen: true, status: true, registrationDeadline: true, drawStatus: true, clubSport: { select: { sport: { select: { key: true } } } } },
    });
    if (!tournament) throw new Error('TOURNAMENT_NOT_FOUND');
    if (tournament.status !== 'PUBLISHED') throw new Error('TOURNAMENT_NOT_OPEN');
    this.assertDrawNotRunning(tournament.drawStatus);
    if (new Date() >= tournament.registrationDeadline) throw new Error('REGISTRATION_LOCKED');

    await this.resolveAndAssertEligible(tournament, captainUserId, partnerUserId);
    const ranks = await fftRanking.tournamentRanks(tournament.clubSport?.sport.key, [partnerUserId]);

    const { updated, previous } = await serializableTx(async (tx) => {
      await tx.$queryRaw`SELECT id FROM tournaments WHERE id = ${tournamentId} FOR UPDATE`;
      const reg = await tx.tournamentRegistration.findFirst({
        where: { tournamentId, captainUserId, status: { not: 'CANCELLED' } },
        select: { id: true, partnerUserId: true, captainRankPoints: true, captain: { select: PLAYER_NAME }, partner: { select: PLAYER_NAME } },
      });
      if (!reg) throw new Error('REGISTRATION_NOT_FOUND');
      await this.assertNoActiveRegistration(tx, tournamentId, [captainUserId, partnerUserId], reg.id);
      // Le nouveau coéquipier n'a pas reçu la convocation : la paire redevient « à prévenir ».
      // `convocationAt` est le brouillon du J/A, il ne sort pas vers un joueur.
      // Le rang de l'ancien coéquipier part avec lui : le garder fausserait le poids de la paire.
      const partnerRankPoints = confirmedRank(ranks, partnerUserId);
      const rankData = reg.partnerUserId === partnerUserId ? {} : {
        partnerRankPoints, seedWeight: pairWeight(reg.captainRankPoints ?? null, partnerRankPoints, null),
      };
      const updated = await tx.tournamentRegistration.update({
        where: { id: reg.id }, data: { partnerUserId, ...rankData, convocationSentFor: null, participationAnswer: null }, omit: { convocationAt: true },
      });
      return { updated, previous: reg };
    }, { timeout: 10_000 });

    // L'ancien coéquipier apprend qu'il ne joue plus, le nouveau qu'il est inscrit. Le capitaine,
    // lui, vient de faire le geste.
    const out = previous.partner;
    if (out && out.id !== partnerUserId) {
      this.safeNotify(() => notify.notifyTournamentReplacement({
        tournamentId, removedPlayer: out,
        remainingPlayerName: `${previous.captain.firstName} ${previous.captain.lastName}`.trim(),
        byCaptain: true,
      }));
      this.safeNotify(() => notify.notifyTournamentRegistration(updated.id, {
        newUserId: partnerUserId, removedName: `${out.firstName} ${out.lastName}`.trim(), byCaptain: true,
      }));
    }
    return updated;
  }

  /** Libère une place dont le paiement initial a expiré (CONFIRMED+DUE échue) et promeut le suivant. */
  async releaseExpiredRegistration(regId: string): Promise<void> {
    const reg = await prisma.tournamentRegistration.findUnique({
      where: { id: regId },
      select: { id: true, status: true, paymentStatus: true, tournamentId: true, tournament: { select: { requirePrepayment: true } } },
    });
    if (!reg || reg.status !== 'CONFIRMED' || reg.paymentStatus !== 'DUE') return;
    const { cancelled, promotedRegistrationId } = await serializableTx(async (tx) => {
      await tx.$queryRaw`SELECT id FROM tournaments WHERE id = ${reg.tournamentId} FOR UPDATE`;
      return this.cancelAndPromoteTx(tx, reg.tournamentId, regId, true, reg.tournament.requirePrepayment);
    }, { timeout: 10_000 });
    if (promotedRegistrationId && reg.tournament.requirePrepayment) {
      // Payant : la notif de promotion part du débit réussi (safeCharge), pas ici, pour ne pas doubler.
      this.safeNotify(() => notify.notifyTournamentCancellation(cancelled.id));
      // Ce chemin court-circuite notifyCancellation (pour ne pas doubler la notif de promotion),
      // donc son syncRemoval ne se déclenche pas ici : on le fait explicitement — c'est justement
      // le cas courant d'une DUE payante expirée avec liste d'attente, le scénario réel du gap.
      void groupChatService.syncRemoval('tournament', reg.tournamentId, cancelled.captainUserId, cancelled.partnerUserId).catch((e) => reportError(e, { source: 'groupChat:syncRemoval' }));
      await this.safeCharge(promotedRegistrationId);
    } else {
      await this.notifyCancellation(cancelled.id, promotedRegistrationId);
    }
  }

  /** Le capitaine se désinscrit avant la deadline ; promotion auto du 1er en attente. */
  async cancelRegistration(tournamentId: string, captainUserId: string) {
    const tournament = await prisma.tournament.findUnique({
      where: { id: tournamentId },
      select: { registrationDeadline: true, clubId: true, requirePrepayment: true, drawStatus: true },
    });
    if (!tournament) throw new Error('TOURNAMENT_NOT_FOUND');
    this.assertDrawNotRunning(tournament.drawStatus);
    if (new Date() >= tournament.registrationDeadline) throw new Error('REGISTRATION_LOCKED');

    const { cancelled, promotedRegistrationId, refundInfo } = await serializableTx(async (tx) => {
      await tx.$queryRaw`SELECT id FROM tournaments WHERE id = ${tournamentId} FOR UPDATE`;
      const reg = await tx.tournamentRegistration.findFirst({
        where: { tournamentId, captainUserId, status: { not: 'CANCELLED' } },
        select: { id: true, status: true, paymentStatus: true },
      });
      if (!reg) throw new Error('REGISTRATION_NOT_FOUND');
      const res = await this.cancelAndPromoteTx(tx, tournamentId, reg.id, reg.status === 'CONFIRMED', tournament.requirePrepayment);
      let refundInfo: { paymentId: string; amount: number; regId: string } | null = null;
      if (reg.paymentStatus === 'PAID') {
        const pay = await tx.payment.findFirst({ where: { tournamentRegistrationId: reg.id, method: 'ONLINE' }, select: { id: true, amount: true } });
        if (pay) refundInfo = { paymentId: pay.id, amount: Number(pay.amount), regId: reg.id };
      }
      return { ...res, refundInfo };
    }, { timeout: 10_000 });

    if (promotedRegistrationId && tournament.requirePrepayment) {
      // Payant : la notif de promotion part du débit réussi (chargePromotedRegistration), pas ici, pour ne pas doubler.
      this.safeNotify(() => notify.notifyTournamentCancellation(cancelled.id));
      await this.safeCharge(promotedRegistrationId);
    } else {
      await this.notifyCancellation(cancelled.id, promotedRegistrationId);
    }
    // Remboursement best-effort post-commit (seulement si paiement ONLINE trouvé).
    if (refundInfo) await this.safeRefund(refundInfo, tournament.clubId, 'keep'); // le joueur se désinscrit lui-même
    return cancelled;
  }

  /** Notifie désinscription + éventuelle promotion auto. Best-effort, hors transaction. */
  private async notifyCancellation(cancelledRegId: string, promotedRegistrationId: string | null): Promise<void> {
    this.safeNotify(() => notify.notifyTournamentCancellation(cancelledRegId));
    // Retrait best-effort du groupe de chat pour le binôme annulé : une DUE incluse au groupe
    // à la clôture (encore dans son délai de paiement) qui expire plus tard sans jamais quitter
    // le groupe est une fuite « membre fantôme ». syncRemoval no-op si le groupe n'existe pas
    // encore (sûr aussi sur le chemin désinscription-avant-clôture, structurellement pré-groupe).
    const cancelledReg = await prisma.tournamentRegistration.findUnique({ where: { id: cancelledRegId }, select: { tournamentId: true, captainUserId: true, partnerUserId: true } });
    if (cancelledReg) void groupChatService.syncRemoval('tournament', cancelledReg.tournamentId, cancelledReg.captainUserId, cancelledReg.partnerUserId).catch((e) => reportError(e, { source: 'groupChat:syncRemoval' }));
    if (promotedRegistrationId) {
      this.safeNotify(() => notify.notifyTournamentPromotion(promotedRegistrationId));
      const promoted = await prisma.tournamentRegistration.findUnique({ where: { id: promotedRegistrationId }, select: { tournamentId: true, captainUserId: true, partnerUserId: true } });
      if (promoted) void groupChatService.syncPromotion('tournament', promoted.tournamentId, promoted.captainUserId, promoted.partnerUserId).catch((e) => reportError(e, { source: 'groupChat:syncPromotion' }));
    }
  }

  /** Débite la place promue en best-effort : un échec post-commit ne doit jamais casser la réponse de désinscription. */
  private async safeCharge(regId: string): Promise<void> {
    try {
      await this.chargePromotedRegistration(regId);
    } catch (err) {
      console.error('[paiement] débit promotion échoué (réconciliation par webhook) :', err);
    }
  }

  /** Remboursement best-effort ; ne fait jamais échouer l'annulation. Motif traçable. */
  private async safeRefund(info: { paymentId: string; amount: number; regId: string }, clubId: string, feeRefund: 'keep' | 'return', reason = 'Désinscription avant clôture'): Promise<void> {
    try {
      await new RefundService().refund({ paymentId: info.paymentId, clubId, amount: info.amount, reason, feeRefund });
      await prisma.tournamentRegistration.update({ where: { id: info.regId }, data: { paymentStatus: 'REFUNDED' } });
    } catch (err) {
      console.error('[refund] remboursement tournoi échoué', err);
    }
  }

  /** Passe une inscription CANCELLED et, si elle était CONFIRMED, promeut le 1er WAITLISTED. Renvoie l'inscription annulée + l'id éventuellement promu. À appeler dans une transaction qui détient déjà le verrou du tournoi. */
  private async cancelAndPromoteTx(tx: Prisma.TransactionClient, tournamentId: string, regId: string, wasConfirmed: boolean, paid = false) {
    const cancelled = await tx.tournamentRegistration.update({
      where: { id: regId },
      data: { status: 'CANCELLED', cancelledAt: new Date() },
    });
    let promotedRegistrationId: string | null = null;
    if (wasConfirmed) {
      const next = await tx.tournamentRegistration.findFirst({
        where: { tournamentId, status: 'WAITLISTED' },
        orderBy: { createdAt: 'asc' },
        select: { id: true },
      });
      if (next) {
        await tx.tournamentRegistration.update({
          where: { id: next.id },
          data: { status: 'CONFIRMED', ...(paid ? { paymentDeadline: holdDeadline(new Date()) } : {}) },
        });
        promotedRegistrationId = next.id;
      }
    }
    return { cancelled, promotedRegistrationId };
  }

  /** Débite off-session une place promue payante (DUE). Échec → libère la place et promeut le suivant. Best-effort, post-commit. */
  async chargePromotedRegistration(regId: string): Promise<void> {
    const reg = await prisma.tournamentRegistration.findUnique({
      where: { id: regId },
      select: { id: true, status: true, paymentStatus: true, captainUserId: true, partnerUserId: true, tournamentId: true, tournament: { select: { clubId: true, entryFee: true } } },
    });
    if (!reg || reg.status !== 'CONFIRMED' || reg.paymentStatus !== 'DUE') return;
    const amountCents = entryFeeCents(reg.tournament.entryFee);

    let piId: string;
    try {
      piId = await new StripeService().chargeRegistrationOffSession({
        clubId: reg.tournament.clubId, userId: reg.captainUserId, registrationId: regId, kind: 'tournament', amountCents, places: 2,
        idempotencyKey: `reg-charge-${regId}`,
      });
    } catch {
      // Carte refusée / absente → on libère cette place et on promeut le suivant.
      const { cancelled, promotedRegistrationId } = await serializableTx(async (tx) => {
        await tx.$queryRaw`SELECT id FROM tournaments WHERE id = ${reg.tournamentId} FOR UPDATE`;
        return this.cancelAndPromoteTx(tx, reg.tournamentId, regId, true, true);
      }, { timeout: 10_000 });
      this.safeNotify(() => notify.notifyTournamentCancellation(cancelled.id));
      void groupChatService.syncRemoval('tournament', reg.tournamentId, cancelled.captainUserId, cancelled.partnerUserId).catch((e) => reportError(e, { source: 'groupChat:syncRemoval' }));
      // La récursion notifiera elle-même la promotion du suivant (sur débit réussi) — ne pas pré-notifier ici (doublon).
      if (promotedRegistrationId) await this.chargePromotedRegistration(promotedRegistrationId);
      return;
    }

    await serializableTx(async (tx) => {
      const flip = await tx.tournamentRegistration.updateMany({ where: { id: regId, paymentStatus: 'DUE' }, data: { paymentStatus: 'PAID', paymentDeadline: null } });
      if (flip.count === 0) return;
      const receiptNo = await PackageService.nextReceiptNo(tx, reg.tournament.clubId);
      await tx.payment.create({
        data: { clubId: reg.tournament.clubId, tournamentRegistrationId: regId, amount: new Prisma.Decimal(amountCents).div(100), method: 'ONLINE', status: 'CAPTURED', stripePaymentIntentId: piId, receiptNo, platformFeeCents: platformFeeCents(2) || null },
      });
    }, { timeout: 10_000 });
    this.safeNotify(() => notify.notifyTournamentPromotion(regId));
    void groupChatService.syncPromotion('tournament', reg.tournamentId, reg.captainUserId, reg.partnerUserId).catch((e) => reportError(e, { source: 'groupChat:syncPromotion' }));
  }

  // --------------------------------------------------------- Lectures publiques

  /** Tournois PUBLISHED à venir d'un club (par slug), avec compteurs de places. */
  async listPublicByClubSlug(slug: string) {
    const club = await prisma.club.findUnique({ where: { slug }, select: { id: true, status: true } });
    if (!club || club.status !== 'ACTIVE') throw new Error('CLUB_NOT_FOUND');
    const tournaments = await prisma.tournament.findMany({
      where: { clubId: club.id, status: 'PUBLISHED' },
      orderBy: { startTime: 'asc' },
      select: { ...PUBLIC_TOURNAMENT_SELECT, clubSport: { select: { sport: { select: { key: true, name: true } } } } },
    });
    const withCounts = await this.withCounts(tournaments);
    return withCounts.map(({ clubSport, ...t }) => ({ ...t, sport: clubSport?.sport ?? null }));
  }

  /**
   * Agrégat public : tournois PUBLISHED à venir des clubs ACTIVE ayant opté pour le
   * calendrier national. Tout le filtrage/tri fin se fait côté client (volume modeste).
   * La projection `club` inclut le département (facette) + la timezone (libellé de date).
   */
  async listNationalTournaments(opts?: { monthsAhead?: number }) {
    const now = new Date();
    const horizon = new Date(now);
    horizon.setMonth(horizon.getMonth() + (opts?.monthsAhead ?? 6));
    const tournaments = await prisma.tournament.findMany({
      where: {
        status: 'PUBLISHED',
        startTime: { gte: now, lte: horizon },
        club: { status: 'ACTIVE', sitePublished: true, listTournamentsNationally: true, ...LEGAL_SOCLE_WHERE },
      },
      select: {
        ...PUBLIC_TOURNAMENT_SELECT,
        club: { select: { slug: true, name: true, city: true, department: true, departmentCode: true, timezone: true, accentColor: true, logoUrl: true, latitude: true, longitude: true } },
        clubSport: { select: { sport: { select: { key: true, name: true } } } },
      },
      orderBy: { startTime: 'asc' },
    });
    const withCounts = await this.withCounts(tournaments);
    return withCounts.map(({ clubSport, ...t }) => ({ ...t, sport: clubSport?.sport ?? null }));
  }

  /**
   * Détail public d'un tournoi (DRAFT masqué) + compteurs.
   * Le J/A désigné y est exposé **par son nom seul** (spec §7) : c'est lui qui répond du
   * tournoi, mais son userId reste interne — d'où la projection `{ name }` plutôt que l'objet.
   * `contactable` est un booléen CALCULÉ (politique perso + clôture + kill-switch facette,
   * cf. `refereeContactable`) — jamais `refereeUserId`, jamais la relation brute.
   */
  async getById(tournamentId: string) {
    const t = await prisma.tournament.findUnique({
      where: { id: tournamentId },
      select: {
        ...PUBLIC_TOURNAMENT_SELECT,
        // accentColor : lu pour le hash de la carte OG (il en teinte le bandeau) — donnée de
        // marque déjà publique sur toutes les surfaces du club.
        club: { select: { slug: true, name: true, timezone: true, accentColor: true } },
        clubSport: { select: { sport: { select: { key: true, name: true } } } },
        // La contactabilité se calcule via la relation (clubMemberships du J/A, filtrée sur
        // t.clubId en JS) : refereeUserId n'est jamais lu sur ce chemin public.
        referee: { select: { firstName: true, lastName: true, clubMemberships: { select: { clubId: true, status: true, isReferee: true, refereeContactPolicy: true } } } },
        drawStatus: true, pairsVisibility: true, drawVisibility: true,
      },
    });
    if (!t || t.status === 'DRAFT') throw new Error('TOURNAMENT_NOT_FOUND');
    const { referee, drawStatus, pairsVisibility, drawVisibility, ...rest } = t;
    // Ce que la page joueur peut montrer — calculé ICI, une fois (cf. `detailsVisibility.ts`).
    const visibilityState = { pairsVisibility, drawVisibility, drawStatus, startTime: t.startTime };
    const [withCount] = await this.withCounts([rest]);
    const membership = referee?.clubMemberships.find((m) => m.clubId === t.clubId) ?? null;
    return {
      ...withCount,
      pairsVisibility: resolvePairsVisibility(pairsVisibility),
      drawVisibility: resolveDrawVisibility(drawVisibility),
      pairsVisible: pairsVisible(visibilityState, new Date()),
      drawVisible: drawVisible(visibilityState),
      /**
       * Ce que gagne le vainqueur, servi par le SERVEUR.
       *
       * ⚠️ **Le barème FFT ne doit exister qu'à un endroit.** Le recopier côté client pour
       * afficher un chiffre en ferait deux tables jumelles à tenir d'accord — la famille de
       * piège la plus coûteuse du projet. Le client ne connaît aucun barème : il reçoit un
       * nombre, ou `null` pour une catégorie hors registre (un vieux P1500), et n'affiche
       * alors rien.
       */
      winnerPoints: winnerPoints(t.category),
      // Version d'état de la carte OG : hash dérivé, jamais une colonne. Consommé par
      // generateMetadata (og:image ?v=) et par l'URL de partage (?s=).
      cardVersion: agendaCardStateHash({
        name: t.name,
        startTime: t.startTime.toISOString(),
        endTime: t.endTime ? t.endTime.toISOString() : null,
        registrationDeadline: t.registrationDeadline.toISOString(),
        confirmedCount: withCount.confirmedCount,
        capacity: t.maxTeams,
        chips: [t.category, GENDER_CARD_LABEL[t.gender]],
        cancelled: t.status === 'CANCELLED',
        accentColor: t.club.accentColor,
      }),
      referee: referee ? {
        name: `${referee.firstName} ${referee.lastName}`.trim(),
        contactable: refereeContactable(membership, t.registrationDeadline, new Date()),
      } : null,
    };
  }

  /** Liste publique des binômes inscrits (noms + avatar + niveau), confirmés puis liste d'attente. DRAFT masqué. */
  async listParticipants(tournamentId: string, viewerId?: string | null, now: Date = new Date()) {
    const t = await prisma.tournament.findUnique({
      where: { id: tournamentId },
      select: {
        status: true, drawStatus: true, drawConfig: true,
        clubId: true, refereeUserId: true, startTime: true, pairsVisibility: true, showRankPoints: true,
        clubSport: { select: { sport: { select: { key: true } } } },
      },
    });
    if (!t || t.status === 'DRAFT') throw new Error('TOURNAMENT_NOT_FOUND');
    /**
     * ⚠️ **La liste cachée l'est au SERVEUR** (`pairsVisible`, cf. `detailsVisibility.ts`) :
     * masquer l'onglet laisserait la liste lisible par une simple requête. Le lecteur garde
     * SA paire (il sait avec qui il joue), le J/A et l'équipe du club voient tout.
     */
    let onlyViewer = false;
    // Le J/A et l'équipe du club voient tout — posé une fois, pour les deux caches.
    let insiderMemo: boolean | null = null;
    const isInsider = async () => insiderMemo ??= !!viewerId && (viewerId === t.refereeUserId || !!(await prisma.clubMember.findFirst({
      where: { clubId: t.clubId, userId: viewerId }, select: { id: true },
    })));
    // Classements et poids cachés par le J/A (`showRankPoints` à faux) : retirés AU SERVEUR, la
    // page n'a plus qu'à ne pas les recevoir. Les numéros de tête de série restent (le tableau
    // les montre de toute façon).
    const hidePoints = t.showRankPoints === false && !(await isInsider());
    if (!pairsVisible(t, now)) {
      if (!(await isInsider())) {
        if (!viewerId) return [];
        onlyViewer = true;
      }
    }
    const registrations = await prisma.tournamentRegistration.findMany({
      where: {
        tournamentId, status: { not: 'CANCELLED' },
        ...(onlyViewer ? { OR: [{ captainUserId: viewerId! }, { partnerUserId: viewerId! }] } : {}),
      },
      orderBy: [{ status: 'asc' }, { createdAt: 'asc' }], // CONFIRMED avant WAITLISTED, puis ordre d'inscription
      select: {
        id: true,
        status: true,
        captainUserId: true,
        partnerUserId: true,
        // Classements et poids de paire : c'est l'ordre de force du tournoi, et c'est ce qui
        // place les têtes de série. Les points de classement sont une donnée FÉDÉRALE
        // publique, au même titre que le niveau Palova déjà exposé ici.
        seedWeight: true,
        captainRankPoints: true,
        partnerRankPoints: true,
        createdAt: true,
        captain: { select: { firstName: true, lastName: true, avatarUrl: true } },
        partner: { select: { firstName: true, lastName: true, avatarUrl: true } },
      },
    });
    const allUserIds = [...new Set(registrations.flatMap((r) => [r.captainUserId, r.partnerUserId]))];
    const ratingService = new RatingService();
    const sportKey = t.clubSport?.sport?.key ?? 'padel';
    const levels = allUserIds.length ? await ratingService.getLevelsForUsers(allUserIds, sportKey) : {};
    // captainUserId/partnerUserId exposés (additif) : entrée « Envoyer un message » côté front.
    /**
     * L'ordre de force du tableau.
     *
     * ⚠️ **Dès qu'un tirage existe, c'est SON ordre qui fait foi** (`drawConfig.regIds`, posé
     * par le moteur) : recalculer un classement à côté en referait un second, et la liste
     * annoncerait « TS3 » à une paire que le tableau a placée ailleurs — la famille des
     * « DEUX calculs jumeaux ».
     * ⚠️ Avant le tirage, on trie sur la **clé principale du moteur** (poids décroissant, sans
     * poids en dernier) : c'est une force PRÉVISIONNELLE, et elle deviendra le tirage.
     */
    const regIds = (t.drawConfig as { regIds?: string[] } | null)?.regIds ?? null;
    const seedOf = new Map<string, number>();
    if (regIds) regIds.forEach((id, i) => seedOf.set(id, i + 1));

    const ranked = [...registrations].sort((a, b) => {
      // Les listes d'attente restent derrière : elles ne sont dans aucun tableau.
      if (a.status !== b.status) return a.status === 'CONFIRMED' ? -1 : 1;
      const sa = seedOf.get(a.id);
      const sb = seedOf.get(b.id);
      if (sa != null && sb != null) return sa - sb;
      if (sa != null) return -1;
      if (sb != null) return 1;
      const byWeight = comparePairWeight(a.seedWeight, b.seedWeight);
      if (byWeight !== 0) return byWeight;
      return a.createdAt.getTime() - b.createdAt.getTime();
    });

    return ranked.map((r) => ({
      ...r,
      ...(hidePoints ? { seedWeight: null, captainRankPoints: null, partnerRankPoints: null } : {}),
      captainLevel: levels[r.captainUserId] ?? null,
      partnerLevel: levels[r.partnerUserId] ?? null,
      // Numéro de tête de série RÉEL, seulement quand le tirage existe. `null` = pas encore
      // tiré : la liste est un pronostic, pas une désignation.
      seed: seedOf.get(r.id) ?? null,
    }));
  }

  /** Inscriptions actives du joueur connecté (capitaine OU partenaire), tous clubs, avec tél + licence du binôme. */
  async listUserRegistrations(userId: string) {
    const regs = await prisma.tournamentRegistration.findMany({
      where: { status: { not: 'CANCELLED' }, OR: [{ captainUserId: userId }, { partnerUserId: userId }] },
      orderBy: { tournament: { startTime: 'asc' } },
      include: {
        // Payload joueur (pas admin) : même projection publique que les autres lectures.
        tournament: {
          select: {
            ...PUBLIC_TOURNAMENT_SELECT,
            askParticipation: true,
            club: { select: { slug: true, name: true, timezone: true, accentColor: true } },
            clubSport: { select: { sport: { select: { key: true, name: true } } } },
          },
        },
        captain: { select: { id: true, firstName: true, lastName: true, email: true, phone: true } },
        partner: { select: { id: true, firstName: true, lastName: true, email: true, phone: true } },
      },
    });

    // Licence (membershipNo) de chaque joueur dans le club du tournoi concerné.
    const wanted = new Map<string, { userId: string; clubId: string }>();
    for (const r of regs) {
      wanted.set(`${r.captainUserId}:${r.tournament.clubId}`, { userId: r.captainUserId, clubId: r.tournament.clubId });
      wanted.set(`${r.partnerUserId}:${r.tournament.clubId}`, { userId: r.partnerUserId, clubId: r.tournament.clubId });
    }
    const memberships = wanted.size
      ? await prisma.clubMembership.findMany({
          where: { OR: [...wanted.values()].map((k) => ({ userId: k.userId, clubId: k.clubId })) },
          select: { userId: true, clubId: true, membershipNo: true },
        })
      : [];
    const licByKey = new Map(memberships.map((m) => [`${m.userId}:${m.clubId}`, m.membershipNo]));

    return regs.map(({ convocationAt: _draft, convocationSentFor, ...r }) => {
      const { clubSport, ...tournament } = r.tournament;
      return {
        ...r,
        // L'heure ANNONCÉE, jamais le brouillon du J/A (`convocationAt`).
        convocation: r.status === 'CONFIRMED' ? convocationSentFor ?? null : null,
        tournament: { ...tournament, sport: clubSport?.sport ?? null },
        captain: { ...r.captain, phone: r.captainUserId === userId ? r.captain.phone : null },
        partner: { ...r.partner, phone: r.partnerUserId === userId ? r.partner.phone : null },
        captainLicense: licByKey.get(`${r.captainUserId}:${r.tournament.clubId}`) ?? null,
        partnerLicense: licByKey.get(`${r.partnerUserId}:${r.tournament.clubId}`) ?? null,
      };
    });
  }

  /** Ajoute confirmedCount / waitlistCount à une liste de tournois. */
  private async withCounts<T extends { id: string }>(tournaments: T[]) {
    if (tournaments.length === 0) return [] as (T & { confirmedCount: number; waitlistCount: number })[];
    const grouped = await prisma.tournamentRegistration.groupBy({
      by: ['tournamentId', 'status'],
      where: { tournamentId: { in: tournaments.map((t) => t.id) }, status: { not: 'CANCELLED' } },
      _count: { _all: true },
    });
    const count = (id: string, status: string) =>
      grouped.find((g) => g.tournamentId === id && g.status === status)?._count._all ?? 0;
    return tournaments.map((t) => ({ ...t, confirmedCount: count(t.id, 'CONFIRMED'), waitlistCount: count(t.id, 'WAITLISTED') }));
  }

  // ----------------------------------------------------------- Admin (club)

  /** Tous les tournois du club (DRAFT inclus) + compteurs. */
  async listForAdmin(clubId: string) {
    const tournaments = await prisma.tournament.findMany({ where: { clubId }, orderBy: { startTime: 'desc' } });
    return this.withCounts(tournaments);
  }

  /** Détail admin : tournoi + inscriptions actives avec coordonnées (nom/tél/sexe/licence). */
  async getForAdmin(tournamentId: string, clubId: string) {
    const t = await prisma.tournament.findFirst({ where: { id: tournamentId, clubId } });
    if (!t) throw new Error('TOURNAMENT_NOT_FOUND');
    const registrations = await prisma.tournamentRegistration.findMany({
      where: { tournamentId, status: { not: 'CANCELLED' } },
      orderBy: [{ status: 'asc' }, { createdAt: 'asc' }],
      include: {
        captain: { select: { id: true, firstName: true, lastName: true, email: true, phone: true, sex: true } },
        partner: { select: { id: true, firstName: true, lastName: true, email: true, phone: true, sex: true } },
      },
    });
    const userIds = [...new Set(registrations.flatMap((r) => [r.captainUserId, r.partnerUserId]))];
    const memberships = userIds.length
      ? await prisma.clubMembership.findMany({ where: { clubId, userId: { in: userIds } }, select: { userId: true, membershipNo: true } })
      : [];
    const licenseByUser = new Map(memberships.map((m) => [m.userId, m.membershipNo]));
    return {
      tournament: t,
      registrations: registrations.map((r) => ({
        ...r,
        captainLicense: licenseByUser.get(r.captainUserId) ?? null,
        partnerLicense: licenseByUser.get(r.partnerUserId) ?? null,
      })),
    };
  }

  async createTournament(clubId: string, input: CreateTournamentInput) {
    const data = this.validateTournamentInput(input, true);
    const cs = await prisma.clubSport.findFirst({ where: { id: input.clubSportId, clubId }, select: { id: true } });
    if (!cs) throw new Error('CLUB_SPORT_NOT_FOUND');
    if (data.requirePrepayment) await this.assertPrepaymentAllowed(clubId, Math.round(Number((data as any).entryFee ?? 0) * 100));
    if (data.refereeUserId !== undefined) await this.assertRefereeValid(clubId, data.refereeUserId as string | null);
    // Les réglages par défaut du J/A désigné remplissent ce que la saisie ne tranche pas.
    const defaults = defaultsToApply(
      await this.refereeDefaultsOf(clubId, data.refereeUserId as string | null | undefined),
      'creating', new Set(Object.keys(data)),
    );
    return prisma.tournament.create({
      data: { clubId, clubSportId: input.clubSportId, ...defaults, ...data } as Prisma.TournamentUncheckedCreateInput,
    });
  }

  async updateTournament(tournamentId: string, clubId: string, input: UpdateTournamentInput) {
    const found = await prisma.tournament.findFirst({
      where: { id: tournamentId, clubId },
      select: { id: true, status: true, startTime: true, entryFee: true, requirePrepayment: true, refereeUserId: true,
        pairsVisibility: true, drawVisibility: true, palette: true, showRankPoints: true, groupChatAnnounceOnly: true },
    });
    if (!found) throw new Error('TOURNAMENT_NOT_FOUND');
    const data = this.validateTournamentInput(input, false);
    if (input.status !== undefined) {
      if (!['DRAFT', 'PUBLISHED', 'CANCELLED'].includes(input.status as string)) throw new Error('VALIDATION_ERROR');
      (data as Record<string, unknown>).status = input.status;
    }
    // Effective requirePrepayment après cette màj : si on l'active, exiger Stripe ACTIVE + montant valide.
    const willRequire = input.requirePrepayment !== undefined ? Boolean(input.requirePrepayment) : found.requirePrepayment;
    // Annuler ne doit jamais exiger de corriger une info légale sans rapport — le gate ne
    // porte que sur l'activation/le maintien du paiement en ligne, pas sur son extinction.
    if (willRequire && input.status !== 'CANCELLED') {
      const fee = input.entryFee !== undefined ? Number(input.entryFee) : Number(found.entryFee);
      await this.assertPrepaymentAllowed(clubId, Math.round(fee * 100));
    }
    // Garde de désignation sur le CHANGEMENT seulement. Le J/A garde sa mission quand la
    // facette lui est retirée (elle ne fait que le rendre désignable) et le formulaire renvoie
    // toujours refereeUserId — via l'option de repli « J/A actuel (hors liste) » : valider à
    // chaque PATCH figeait le tournoi dès son J/A déchu (même changer le nombre d'équipes
    // échouait en REFEREE_INVALID). En désigner un NOUVEAU sans la facette reste refusé.
    // ⚠️ Pas de pendant à la création : sans valeur précédente, la garde y est inconditionnelle.
    if (data.refereeUserId !== undefined && data.refereeUserId !== found.refereeUserId) {
      await this.assertRefereeValid(clubId, data.refereeUserId as string | null);
      // Désignation tardive : les réglages par défaut du J/A ne remplissent que ce que PERSONNE
      // n'a encore tranché pour ce tournoi — jamais par-dessus un choix fait dans ses réglages.
      Object.assign(data, defaultsToApply(await this.refereeDefaultsOf(clubId, data.refereeUserId as string | null), found));
    }
    const updated = await prisma.tournament.update({ where: { id: tournamentId }, data });
    // Tournoi déplacé : les convocations portent l'ancienne date. Mieux vaut plus d'heure du tout
    // qu'une heure fausse sur la page du joueur — le J/A en repose et prévient à nouveau.
    if (data.startTime !== undefined && found.startTime
      && (data.startTime as Date).getTime() !== found.startTime.getTime()) {
      await prisma.tournamentRegistration.updateMany({
        where: { tournamentId, OR: [{ convocationAt: { not: null } }, { convocationSentFor: { not: null } }, { participationAnswer: { not: null } }] },
        data: { convocationAt: null, convocationSentFor: null, participationAnswer: null, participationAnsweredAt: null },
      });
      // Un brouillon n'a prévenu personne, une annulation a son propre mail, et corriger la date
      // d'un tournoi passé n'intéresse plus les joueurs.
      if (found.status === 'PUBLISHED' && (input.status ?? 'PUBLISHED') === 'PUBLISHED' && (data.startTime as Date) > new Date()) {
        const previousStart = found.startTime;
        this.safeNotify(() => notify.notifyTournamentMoved(tournamentId, previousStart));
      }
    }
    // Désignation tardive : un J/A nommé APRÈS la création du groupe (montée à la clôture des
    // inscriptions) n'y entrerait jamais. Best-effort, jamais bloquant pour la mise à jour.
    // Pas de pendant à la création : aucun groupe n'existe encore, l'appel serait un no-op.
    if (data.refereeUserId !== undefined) {
      void groupChatService.syncHost('tournament', tournamentId, found.refereeUserId, data.refereeUserId as string | null)
        .catch((e) => reportError(e, { source: 'groupChat:syncHost' }));
    }
    if (input.status === 'CANCELLED' && found.status !== 'CANCELLED') {
      // Les terrains repartent en vente tout de suite, et ceux qui guettaient un créneau sont
      // prévenus. ⚠️ Bloquant, pas `void` : un tournoi annulé dont les courts restent fermés,
      // c'est une journée de recette perdue sans que rien ne l'explique.
      await courtBlockService.releaseCourtBlocks(clubId, { kind: 'tournament', id: tournamentId });
      this.safeNotify(() => notify.notifyActivityCancelledByClub('tournament', tournamentId));
      // Rembourse les inscrits payés en ligne APRÈS la notif (la notif cible les regs par
      // status, pas paymentStatus — aucune interférence). Best-effort, jamais bloquant.
      await this.refundAllPaidRegistrations(tournamentId, clubId, 'Annulation par le club');
      void groupChatService.syncCancellation('tournament', tournamentId).catch((e) => reportError(e, { source: 'groupChat:syncCancellation' }));
    }
    return updated;
  }

  async deleteTournament(tournamentId: string, clubId: string) {
    const found = await prisma.tournament.findFirst({ where: { id: tournamentId, clubId }, select: { id: true } });
    if (!found) throw new Error('TOURNAMENT_NOT_FOUND');
    const active = await prisma.tournamentRegistration.count({ where: { tournamentId, status: { not: 'CANCELLED' } } });
    if (active > 0) throw new Error('HAS_REGISTRATIONS'); // utiliser status=CANCELLED pour annuler à la place
    // ⚠️ AVANT le delete : `Reservation.tournamentId` est en SetNull, après suppression plus rien
    // ne dit quels blocages appartenaient à ce tournoi — ils resteraient fermés pour toujours.
    await courtBlockService.releaseCourtBlocks(clubId, { kind: 'tournament', id: tournamentId });
    await prisma.tournament.delete({ where: { id: tournamentId } });
  }

  /** Promotion manuelle d'un binôme en attente par le club (override, sans contrôle de place). */
  async adminPromoteRegistration(tournamentId: string, regId: string, clubId: string) {
    const reg = await this.findClubRegistration(tournamentId, regId, clubId);
    if (reg.status !== 'WAITLISTED') throw new Error('VALIDATION_ERROR');
    const t = await prisma.tournament.findUnique({ where: { id: tournamentId }, select: { requirePrepayment: true, drawStatus: true } });
    this.assertDrawNotRunning(t?.drawStatus);
    if (t?.requirePrepayment) {
      // Verrou + bascule conditionnelle : deux promotions concurrentes de la même place ne posent DUE qu'une fois → un seul débit.
      const promoted = await serializableTx(async (tx) => {
        await tx.$queryRaw`SELECT id FROM tournaments WHERE id = ${tournamentId} FOR UPDATE`;
        return tx.tournamentRegistration.updateMany({
          where: { id: regId, status: 'WAITLISTED' },
          data: { status: 'CONFIRMED', paymentStatus: 'DUE', paymentDeadline: holdDeadline(new Date()) },
        });
      }, { timeout: 10_000 });
      // Une autre promotion a déjà gagné → ne pas re-débiter.
      if (promoted.count > 0) await this.chargePromotedRegistration(regId);
      // La synchro du groupe de chat part de `chargePromotedRegistration` (sur débit réellement
      // réussi) — pas d'ici, où `regId` peut déjà avoir été annulé/recasqué par la cascade de refus de carte.
      return prisma.tournamentRegistration.findUnique({ where: { id: regId } });
    }
    const promoted = await prisma.tournamentRegistration.update({ where: { id: regId }, data: { status: 'CONFIRMED' } });
    this.safeNotify(() => notify.notifyTournamentPromotion(promoted.id));
    void groupChatService.syncPromotion('tournament', tournamentId, promoted.captainUserId, promoted.partnerUserId).catch((e) => reportError(e, { source: 'groupChat:syncPromotion' }));
    return promoted;
  }

  /** Rembourse (best-effort) toutes les inscriptions payées en ligne d'un tournoi — utilisé quand le club annule l'épreuve entière. */
  private async refundAllPaidRegistrations(tournamentId: string, clubId: string, reason: string): Promise<void> {
    const paid = await prisma.tournamentRegistration.findMany({
      where: { tournamentId, status: { not: 'CANCELLED' }, paymentStatus: 'PAID' },
      select: { id: true },
    });
    for (const reg of paid) {
      const pay = await prisma.payment.findFirst({ where: { tournamentRegistrationId: reg.id, method: 'ONLINE' }, select: { id: true, amount: true } });
      if (pay) await this.safeRefund({ paymentId: pay.id, amount: Number(pay.amount), regId: reg.id }, clubId, 'return', reason); // le club annule l'épreuve
    }
  }

  /** Désinscription manuelle par le club (promeut le 1er en attente si c'était un CONFIRMED). */
  async adminRemoveRegistration(tournamentId: string, regId: string, clubId: string) {
    await this.findClubRegistration(tournamentId, regId, clubId); // vérifie l'appartenance au club
    const t = await prisma.tournament.findUnique({ where: { id: tournamentId }, select: { requirePrepayment: true, drawStatus: true } });
    this.assertDrawNotRunning(t?.drawStatus);
    const { cancelled, promotedRegistrationId, refundInfo } = await serializableTx(async (tx) => {
      await tx.$queryRaw`SELECT id FROM tournaments WHERE id = ${tournamentId} FOR UPDATE`;
      const reg = await tx.tournamentRegistration.findFirst({
        where: { id: regId, status: { not: 'CANCELLED' } },
        select: { id: true, status: true, paymentStatus: true },
      });
      if (!reg) throw new Error('REGISTRATION_NOT_FOUND');
      const res = await this.cancelAndPromoteTx(tx, tournamentId, regId, reg.status === 'CONFIRMED', t?.requirePrepayment ?? false);
      let refundInfo: { paymentId: string; amount: number; regId: string } | null = null;
      if (reg.paymentStatus === 'PAID') {
        const pay = await tx.payment.findFirst({ where: { tournamentRegistrationId: reg.id, method: 'ONLINE' }, select: { id: true, amount: true } });
        if (pay) refundInfo = { paymentId: pay.id, amount: Number(pay.amount), regId: reg.id };
      }
      return { ...res, refundInfo };
    }, { timeout: 10_000 });

    if (promotedRegistrationId && t?.requirePrepayment) {
      // Payant : la notif de promotion part du débit réussi (chargePromotedRegistration), pas ici, pour ne pas doubler.
      this.safeNotify(() => notify.notifyTournamentCancellation(cancelled.id));
      await this.safeCharge(promotedRegistrationId);
    } else {
      await this.notifyCancellation(cancelled.id, promotedRegistrationId);
    }
    // Remboursement best-effort du binôme retiré (post-commit, seulement si paiement ONLINE trouvé).
    if (refundInfo) await this.safeRefund(refundInfo, clubId, 'return', 'Retrait par le club');
    void groupChatService.syncRemoval('tournament', tournamentId, cancelled.captainUserId, cancelled.partnerUserId).catch((e) => reportError(e, { source: 'groupChat:syncRemoval' }));
    return cancelled;
  }

  private async findClubRegistration(tournamentId: string, regId: string, clubId: string) {
    const reg = await prisma.tournamentRegistration.findFirst({
      where: { id: regId, tournamentId, tournament: { clubId } },
      select: { id: true, status: true },
    });
    if (!reg) throw new Error('REGISTRATION_NOT_FOUND');
    return reg;
  }

  /** Valide + normalise les champs d'un tournoi. `requireAll` pour la création. */
  private validateTournamentInput(input: UpdateTournamentInput, requireAll: boolean) {
    const data: Record<string, unknown> = {};
    const setStr = (key: 'name', value?: string) => {
      const v = (value ?? '').trim();
      if (requireAll && !v) throw new Error('VALIDATION_ERROR');
      if (value !== undefined) { if (!v) throw new Error('VALIDATION_ERROR'); data[key] = v; }
    };
    setStr('name', input.name);
    // La catégorie n'est plus une chaîne libre : elle décide du barème de points, donc une
    // faute de frappe rendait le tournoi inclassable SANS que rien ne le dise. Le P1500,
    // retiré du calendrier fédéral, reste accepté pour que les vieux tournois puissent
    // être réenregistrés tels quels (cf. `tournamentCategory.ts`).
    if (requireAll || input.category !== undefined) {
      data.category = validateTournamentCategory(input.category);
    }

    if (requireAll || input.gender !== undefined) {
      if (!['MEN', 'WOMEN', 'MIXED'].includes(input.gender as string)) throw new Error('VALIDATION_ERROR');
      data.gender = input.gender;
    }
    if (input.scoreFormat !== undefined) {
      if (!isScoreFormat(input.scoreFormat)) throw new Error('SCORE_FORMAT_INVALID');
      data.scoreFormat = input.scoreFormat;
    }
    if (input.openToWomen !== undefined) data.openToWomen = Boolean(input.openToWomen);
    if (input.description !== undefined) data.description = (input.description ?? '')?.toString().trim() || null;
    if (input.contactInfo !== undefined) data.contactInfo = (input.contactInfo ?? '')?.toString().trim() || null;
    if (input.refereeUserId !== undefined) data.refereeUserId = (input.refereeUserId ?? '').toString().trim() || null;

    const parseDate = (v: string | Date) => { const d = new Date(v); if (isNaN(d.getTime())) throw new Error('VALIDATION_ERROR'); return d; };
    if (requireAll || input.startTime !== undefined) data.startTime = parseDate(input.startTime as string | Date);
    if (requireAll || input.registrationDeadline !== undefined) data.registrationDeadline = parseDate(input.registrationDeadline as string | Date);
    if (input.endTime !== undefined) data.endTime = input.endTime ? parseDate(input.endTime) : null;

    if (input.maxTeams !== undefined) {
      if (input.maxTeams === null) data.maxTeams = null;
      else { const n = Math.trunc(Number(input.maxTeams)); if (isNaN(n) || n < 1) throw new Error('VALIDATION_ERROR'); data.maxTeams = n; }
    }
    if (input.entryFee !== undefined) {
      if (input.entryFee === null) data.entryFee = null;
      else { const f = Number(input.entryFee); if (isNaN(f) || f < 0) throw new Error('VALIDATION_ERROR'); data.entryFee = new Prisma.Decimal(f); }
    }
    if (input.requirePrepayment !== undefined) data.requirePrepayment = Boolean(input.requirePrepayment);
    return data;
  }

  // ----------------------------------------------------------------- Helpers

  /** Vérifie l'éligibilité du capitaine et du coéquipier (résolus par id). */
  private async resolveAndAssertEligible(
    tournament: { clubId: string; gender: TournamentGender; openToWomen: boolean },
    captainUserId: string,
    partnerUserId: string,
  ): Promise<void> {
    if (!partnerUserId) throw appError('PARTNER_NOT_FOUND', 'partner');
    if (partnerUserId === captainUserId) throw new Error('PARTNER_IS_SELF');

    const [captain, partner] = await Promise.all([
      prisma.user.findUnique({ where: { id: captainUserId }, select: { id: true, sex: true, phone: true } }),
      prisma.user.findUnique({ where: { id: partnerUserId }, select: { id: true, sex: true, phone: true } }),
    ]);
    if (!captain) throw new Error('USER_NOT_FOUND');
    if (!partner) throw appError('PARTNER_NOT_FOUND', 'partner');

    const [capM, partM] = await Promise.all([
      prisma.clubMembership.findUnique({ where: { userId_clubId: { userId: captain.id, clubId: tournament.clubId } }, select: { status: true, membershipNo: true } }),
      prisma.clubMembership.findUnique({ where: { userId_clubId: { userId: partner.id, clubId: tournament.clubId } }, select: { status: true, membershipNo: true } }),
    ]);

    if (capM?.status === 'BLOCKED') throw appError('MEMBERSHIP_BLOCKED', 'self');
    if (!capM) throw appError('MEMBERSHIP_REQUIRED', 'self');
    if (partM?.status === 'BLOCKED') throw appError('MEMBERSHIP_BLOCKED', 'partner');
    if (!partM) throw appError('MEMBERSHIP_REQUIRED', 'partner');

    if (!captain.phone) throw appError('PHONE_REQUIRED', 'self');
    if (!partner.phone) throw appError('PHONE_REQUIRED', 'partner');

    if (!capM.membershipNo) throw appError('LICENSE_REQUIRED', 'self');
    if (!partM.membershipNo) throw appError('LICENSE_REQUIRED', 'partner');

    if (!captain.sex) throw appError('SEX_REQUIRED', 'self');
    if (!partner.sex) throw appError('SEX_REQUIRED', 'partner');

    this.assertGender(tournament.gender, captain.sex as Sex, partner.sex as Sex, tournament.openToWomen);
  }

  private assertGender(gender: TournamentGender, a: Sex, b: Sex, openToWomen: boolean): void {
    // Tableau "Messieurs" ouvert aux femmes (convention FFT) = tableau open : toute composition acceptée.
    if (gender === 'MEN' && openToWomen) return;
    const ok =
      gender === 'MEN'   ? a === 'MALE' && b === 'MALE' :
      gender === 'WOMEN' ? a === 'FEMALE' && b === 'FEMALE' :
      /* MIXED */          (a === 'MALE' && b === 'FEMALE') || (a === 'FEMALE' && b === 'MALE');
    if (!ok) throw new Error('GENDER_MISMATCH');
  }

  /** Aucun des userIds donnés ne doit déjà figurer dans un binôme actif du tournoi. */
  private async assertNoActiveRegistration(client: Prisma.TransactionClient, tournamentId: string, userIds: string[], excludeRegId?: string): Promise<void> {
    const dup = await client.tournamentRegistration.findFirst({
      where: {
        tournamentId,
        status: { not: 'CANCELLED' },
        ...(excludeRegId ? { id: { not: excludeRegId } } : {}),
        OR: [{ captainUserId: { in: userIds } }, { partnerUserId: { in: userIds } }],
      },
      select: { id: true },
    });
    if (dup) throw new Error('ALREADY_REGISTERED');
  }

  // ------------------------------------------------------- Espace juge-arbitre
  // Gate = facette ClubMembership.isReferee + propriété du tournoi. PAS un rôle : un J/A
  // n'a aucun droit sur le reste du club. Miroir de l'espace coach (lesson.service.ts).

  /** Étage 1 — « es-tu J/A de ce club ? ». Adhésion ACTIVE + facette. Gate de l'espace arbitrage. */
  async resolveReferee(clubId: string, userId: string): Promise<boolean> {
    const m = await prisma.clubMembership.findUnique({
      where: { userId_clubId: { userId, clubId } },
      select: { status: true, isReferee: true },
    });
    return !!m && m.status === 'ACTIVE' && m.isReferee;
  }

  /**
   * Réglage de contact de l'hôte (par club). Gate posé par la route (facette J/A OU organisateur).
   * `suggested` vient du profil et ne sert QU'au pré-remplissage du champ dans l'UI : la
   * coordonnée réellement exposée est toujours celle qui a été saisie et enregistrée.
   */
  async getRefereeContactPolicy(clubId: string, userId: string) {
    const [m, u] = await Promise.all([
      prisma.clubMembership.findUnique({
        where: { userId_clubId: { userId, clubId } },
        select: HOST_CONTACT_SELECT,
      }),
      prisma.user.findUnique({ where: { id: userId }, select: { phone: true, email: true } }),
    ]);
    return {
      policy: m?.refereeContactPolicy ?? 'AFTER_DEADLINE',
      messaging: m?.refereeContactMessaging ?? true,
      phone: m?.refereeContactPhone ?? null,
      email: m?.refereeContactEmail ?? null,
      suggested: { phone: u?.phone ?? null, email: u?.email ?? null },
    };
  }

  /**
   * Patch partiel du réglage. Chaque champ est listé EXPLICITEMENT : un `data` construit par
   * recopie du body laisserait un champ inconnu produire un 200 sans écriture (piège maison).
   *
   * Les canaux sont INDÉPENDANTS et cumulables. Une coordonnée vidée décoche son canal — il n'y
   * a donc pas d'état « activé mais sans coordonnée » à rattraper, et chaque coordonnée est
   * validée contre son propre format (le mélange téléphone/email n'est plus représentable).
   */
  async setRefereeContact(
    clubId: string,
    userId: string,
    patch: { policy?: string; messaging?: unknown; phone?: unknown; email?: unknown },
  ) {
    const current = await prisma.clubMembership.findUnique({
      where: { userId_clubId: { userId, clubId } },
      select: HOST_CONTACT_SELECT,
    });
    if (!current) throw new Error('NOT_A_HOST');

    const data: {
      refereeContactPolicy?: RefereeContactPolicy;
      refereeContactMessaging?: boolean;
      refereeContactPhone?: string | null;
      refereeContactEmail?: string | null;
    } = {};

    if (patch.policy !== undefined) {
      if (!CONTACT_POLICIES.includes(patch.policy as RefereeContactPolicy)) throw new Error('VALIDATION_ERROR');
      data.refereeContactPolicy = patch.policy as RefereeContactPolicy;
    }
    if (patch.messaging !== undefined) {
      if (typeof patch.messaging !== 'boolean') throw new Error('VALIDATION_ERROR');
      data.refereeContactMessaging = patch.messaging;
    }
    if (patch.phone !== undefined) data.refereeContactPhone = normalizeContactValue('PHONE', patch.phone);
    if (patch.email !== undefined) data.refereeContactEmail = normalizeContactValue('EMAIL', patch.email);

    if (Object.keys(data).length === 0) return hostContactSettings(current);

    const m = await prisma.clubMembership.update({
      where: { userId_clubId: { userId, clubId } },
      data,
      select: HOST_CONTACT_SELECT,
    });
    return hostContactSettings(m);
  }

  /**
   * **Les réglages par défaut du J/A** (cf. `tournamentDraw/refereeDefaults.ts`). Ils vivent sur
   * SA fiche de club (`ClubMembership`) et ne sont lus qu'au moment où il est désigné sur un
   * tournoi, où ils sont RECOPIÉS — jamais relus au rendu.
   */
  async refereeDefaultsOf(clubId: string, refereeUserId: string | null | undefined): Promise<RefereeDefaults> {
    if (!refereeUserId) return {};
    const m = await prisma.clubMembership.findUnique({
      where: { userId_clubId: { userId: refereeUserId, clubId } },
      select: { refereeTournamentDefaults: true },
    });
    return normalizeRefereeDefaults(m?.refereeTournamentDefaults);
  }

  async getRefereeDefaults(clubId: string, userId: string): Promise<RefereeDefaults> {
    return this.refereeDefaultsOf(clubId, userId);
  }

  async setRefereeDefaults(clubId: string, userId: string, patch: Record<string, unknown>): Promise<RefereeDefaults> {
    const m = await prisma.clubMembership.findUnique({
      where: { userId_clubId: { userId, clubId } },
      select: { refereeTournamentDefaults: true },
    });
    if (!m) throw new Error('NOT_A_REFEREE');
    const next = mergeRefereeDefaults(m.refereeTournamentDefaults, patch);
    await prisma.clubMembership.update({
      where: { userId_clubId: { userId, clubId } },
      data: { refereeTournamentDefaults: next as Prisma.InputJsonValue },
    });
    return next;
  }

  /**
   * Porte commune aux deux chemins de contact du J/A : inscrit non-annulé (capitaine ou
   * partenaire) + J/A désigné + politique re-calculée serveur (jamais confiée au client).
   *
   * ⚠️ Le retour porte des DONNÉES PERSONNELLES (numéro, email du J/A) en plus du
   * `refereeUserId`. Il ne doit JAMAIS être renvoyé tel quel dans une réponse HTTP — pas de
   * `res.json(await service.assertRefereeContactable(...))`. Les appelants légitimes sont
   * `getRefereeContact` (qui ne rend que les canaux ouverts) et `assertRefereeDmAllowed` (qui
   * n'en garde que l'identité).
   */
  async assertRefereeContactable(tournamentId: string, meId: string): Promise<{
    refereeUserId: string; clubSlug: string; channels: HostChannels;
  }> {
    const t = await prisma.tournament.findUnique({
      where: { id: tournamentId },
      select: {
        status: true, clubId: true, refereeUserId: true, registrationDeadline: true,
        club: { select: { slug: true } },
      },
    });
    if (!t || t.status === 'DRAFT') throw new Error('TOURNAMENT_NOT_FOUND');
    const reg = await prisma.tournamentRegistration.findFirst({
      where: { tournamentId, status: { not: 'CANCELLED' }, OR: [{ captainUserId: meId }, { partnerUserId: meId }] },
      select: { id: true },
    });
    if (!reg) throw new Error('NOT_REGISTERED');
    if (!t.refereeUserId) throw new Error('TOURNAMENT_NO_REFEREE');
    const membership = await prisma.clubMembership.findUnique({
      where: { userId_clubId: { userId: t.refereeUserId, clubId: t.clubId } },
      select: { status: true, isReferee: true, ...HOST_CONTACT_SELECT },
    });
    // Le `!membership` explicite est redondant avec `refereeContactable(null) === false`, mais
    // il rend la non-nullité vérifiable par le compilateur ci-dessous, sans `!`.
    if (!membership || !refereeContactable(membership, t.registrationDeadline, new Date())) {
      throw new Error('REFEREE_NOT_CONTACTABLE');
    }
    return {
      refereeUserId: t.refereeUserId,
      clubSlug: t.club.slug,
      channels: hostChannels(membership),
    };
  }

  /**
   * Canaux à afficher sur la fiche, pour un inscrit. Mêmes gardes que la porte DM (elles sont
   * partagées) plus une : un J/A qui n'a ouvert AUCUN canal est injoignable, et la fiche
   * retombe sur le contact du club.
   */
  async getRefereeContact(tournamentId: string, meId: string): Promise<HostChannels> {
    const { channels } = await this.assertRefereeContactable(tournamentId, meId);
    if (!hasOpenChannel(channels)) throw new Error('REFEREE_NOT_CONTACTABLE');
    return channels;
  }

  /** Porte du DM : un J/A qui a décoché la messagerie ne reçoit pas de message, même s'il
   *  reste joignable autrement. */
  async assertRefereeDmAllowed(tournamentId: string, meId: string): Promise<{ refereeUserId: string; clubSlug: string }> {
    const { refereeUserId, clubSlug, channels } = await this.assertRefereeContactable(tournamentId, meId);
    if (!channels.messaging) throw new Error('REFEREE_NOT_CONTACTABLE');
    return { refereeUserId, clubSlug };
  }

  /**
   * Étage 2 — « ce tournoi est-il le tien ? ».
   * TOURNAMENT_NOT_FOUND (inexistant / autre club) | TOURNAMENT_NOT_YOURS (autre J/A).
   * Publique : appelée aussi bien depuis les méthodes ci-dessous que directement par les
   * routes de la table de marque (clubs.ts), dont le cœur partagé (assertTournamentInClub)
   * ne vérifie que le club, jamais la propriété — l'étage 2 doit donc être posé à la porte J/A.
   */
  async assertRefereeOwnsTournament(tournamentId: string, clubId: string, userId: string) {
    const t = await prisma.tournament.findUnique({
      where: { id: tournamentId },
      select: { clubId: true, refereeUserId: true },
    });
    if (!t || t.clubId !== clubId) throw new Error('TOURNAMENT_NOT_FOUND');
    if (t.refereeUserId !== userId) throw new Error('TOURNAMENT_NOT_YOURS');
    return t;
  }

  /**
   * Le J/A désigné doit être un membre ACTIVE du club portant la facette. REFEREE_INVALID sinon.
   * Sans ce contrôle, désigner un `refereeUserId` arbitraire ouvrirait l'espace J/A du club à
   * n'importe quel User de la plateforme, non-membre compris : c'est une garde de sécurité.
   */
  private async assertRefereeValid(clubId: string, refereeUserId: string | null) {
    if (!refereeUserId) return; // null = retirer le J/A, rien à vérifier
    if (!(await this.resolveReferee(clubId, refereeUserId))) throw new Error('REFEREE_INVALID');
  }

  /**
   * Promotion d'un binôme en attente par le J/A (sur SON tournoi). Délègue au cœur admin.
   * Pas de verrou temporel : le J/A doit pouvoir agir PENDANT le tournoi. Les règles de
   * deadline / tableau lancé sont portées par le cœur — on ne les redouble pas ici.
   */
  async refereePromoteRegistration(clubId: string, userId: string, tournamentId: string, regId: string) {
    await this.assertRefereeOwnsTournament(tournamentId, clubId, userId);
    return this.adminPromoteRegistration(tournamentId, regId, clubId);
  }

  /** Retrait d'un binôme par le J/A (sur SON tournoi). Délègue au cœur admin. */
  async refereeRemoveRegistration(clubId: string, userId: string, tournamentId: string, regId: string) {
    await this.assertRefereeOwnsTournament(tournamentId, clubId, userId);
    return this.adminRemoveRegistration(tournamentId, regId, clubId);
  }

  /**
   * Tournois du J/A (à venir asc ; passés desc, cap 30).
   * « À venir » = PAS ENCORE FINI, càd `endTime ?? startTime >= now` — jamais `startTime` seul :
   * `endTime` est nullable (le repli sur startTime est obligatoire) et le J/A doit agir PENDANT son
   * tournoi, qui doit donc rester là où il va le chercher. Ni trou, ni doublon entre les deux scopes.
   */
  async listRefereeTournaments(clubId: string, userId: string, scope: 'upcoming' | 'past'): Promise<RefereeTournamentRow[]> {
    const now = new Date();
    const tournaments = await prisma.tournament.findMany({
      where: {
        clubId,
        refereeUserId: userId,
        OR: scope === 'upcoming'
          ? [{ endTime: { gte: now } }, { endTime: null, startTime: { gte: now } }]
          : [{ endTime: { lt: now } }, { endTime: null, startTime: { lt: now } }],
      },
      orderBy: { startTime: scope === 'upcoming' ? 'asc' : 'desc' },
      ...(scope === 'past' ? { take: 30 } : {}),
      select: {
        id: true, name: true, category: true, gender: true, status: true,
        startTime: true, endTime: true, registrationDeadline: true, maxTeams: true,
      },
    });
    return this.withCounts(tournaments);
  }

  /** Roster J/A d'un tournoi : binômes + contacts + licence. `userId` jamais exposé. */
  async refereeListRegistrations(clubId: string, userId: string, tournamentId: string): Promise<RefereeRegistrationRow[]> {
    await this.assertRefereeOwnsTournament(tournamentId, clubId, userId);

    const registrations = await prisma.tournamentRegistration.findMany({
      where: { tournamentId, status: { not: 'CANCELLED' } },
      orderBy: [{ status: 'asc' }, { createdAt: 'asc' }], // CONFIRMED avant WAITLISTED, puis ordre d'inscription
      select: {
        id: true,
        status: true,
        paymentStatus: true,
        captainUserId: true,
        partnerUserId: true,
        captain: { select: { firstName: true, lastName: true, avatarUrl: true, phone: true } },
        partner: { select: { firstName: true, lastName: true, avatarUrl: true, phone: true } },
      },
    });

    // Licences en une requête groupée pour tous les joueurs du tableau (pas de N+1).
    const userIds = [...new Set(registrations.flatMap((r) => [r.captainUserId, r.partnerUserId]))];
    const memberships = userIds.length
      ? await prisma.clubMembership.findMany({ where: { clubId, userId: { in: userIds } }, select: { userId: true, membershipNo: true } })
      : [];
    const licenseByUser = new Map(memberships.map((m) => [m.userId, m.membershipNo]));

    const toPlayer = (u: Omit<RefereePlayerRow, 'membershipNo'>, playerId: string): RefereePlayerRow => ({
      ...u,
      membershipNo: licenseByUser.get(playerId) ?? null,
    });

    let waitlistIdx = 0;
    return registrations.map((r) => ({
      id: r.id,
      status: r.status,
      paymentStatus: r.paymentStatus,
      waitlistPosition: r.status === 'WAITLISTED' ? ++waitlistIdx : null,
      captain: toPlayer(r.captain, r.captainUserId),
      partner: toPlayer(r.partner, r.partnerUserId),
    }));
  }

  // ─────────────────────────────────────────────────────────── Table de marque
  // Gate = fait de la ROUTE appelante (resolveReferee+propriété côté J/A, STAFF côté admin).
  // Les méthodes ci-dessous sont le CŒUR PARTAGÉ, appelé par les deux portes.

  /** Vérifie que le tournoi appartient au club. TOURNAMENT_NOT_FOUND sinon. */
  private async assertTournamentInClub(clubId: string, tournamentId: string) {
    const t = await prisma.tournament.findFirst({
      where: { id: tournamentId, clubId },
      select: { id: true, name: true, category: true, gender: true, openToWomen: true, maxTeams: true, groupChatEnabled: true, drawStatus: true, startTime: true },
    });
    if (!t) throw new Error('TOURNAMENT_NOT_FOUND');
    return t;
  }

  /**
   * Le J/A (ou le staff) peut écrire à un PARTICIPANT de son tournoi, même si ce joueur a coupé
   * ses DM : il est déjà ajouté d'office au groupe de chat du tournoi avec ce même J/A, refuser
   * le 1-à-1 serait incohérent. La garde d'ACCÈS (J/A propriétaire / STAFF) est faite par la
   * route appelante, comme tous les gestes de cette surface. Renvoie le slug du club (contexte
   * de branding de la conversation).
   *
   * ⚠️ « Participant » = inscrit non annulé **OU** présent au banc. Se limiter aux inscrits
   * serait un piège : le rescapé d'un forfait a une inscription CANCELLED et le retardataire
   * n'en a jamais eu — or ce sont exactement les gens que le J/A doit joindre.
   */
  async assertContactableParticipant(clubId: string, tournamentId: string, userId: string): Promise<string> {
    const reg = await prisma.tournamentRegistration.findFirst({
      where: {
        tournamentId, status: { not: 'CANCELLED' }, tournament: { clubId },
        OR: [{ captainUserId: userId }, { partnerUserId: userId }],
      },
      select: { id: true },
    });
    if (!reg) {
      const bench = await prisma.tournamentBenchEntry.findFirst({
        where: { tournamentId, userId, tournament: { clubId } },
        select: { id: true },
      });
      if (!bench) throw new Error('REGISTRATION_NOT_FOUND');
    }
    const club = await prisma.club.findUnique({ where: { id: clubId }, select: { slug: true } });
    if (!club) throw new Error('TOURNAMENT_NOT_FOUND');
    return club.slug;
  }

  /**
   * `userId` exposé ici (contrairement à `refereeListRegistrations`, en lecture seule) :
   * cette vue sert à AGIR (remplacer/apparier), il faut un identifiant à renvoyer au
   * serveur. Jamais atteignable sans être J/A du tournoi ou STAFF du club — jamais public.
   */
  async listMarkTable(clubId: string, tournamentId: string): Promise<MarkTableView> {
    const t = await this.assertTournamentInClub(clubId, tournamentId);

    const registrations = await prisma.tournamentRegistration.findMany({
      where: { tournamentId, status: { not: 'CANCELLED' } },
      orderBy: [{ status: 'asc' }, { createdAt: 'asc' }],
      select: {
        id: true, status: true, paymentStatus: true,
        captainUserId: true, partnerUserId: true, captainPresence: true, partnerPresence: true,
        captain: { select: { firstName: true, lastName: true, avatarUrl: true, phone: true, sex: true } },
        partner: { select: { firstName: true, lastName: true, avatarUrl: true, phone: true, sex: true } },
      },
    });
    const bench = await prisma.tournamentBenchEntry.findMany({
      where: { tournamentId },
      orderBy: { createdAt: 'asc' },
      select: {
        userId: true, source: true,
        user: { select: { firstName: true, lastName: true, avatarUrl: true, phone: true, sex: true } },
      },
    });
    const recentLogRows = await prisma.tournamentLogEntry.findMany({
      where: { tournamentId },
      orderBy: { createdAt: 'desc' },
      take: 5,
      select: { id: true, kind: true, data: true, createdAt: true, actor: { select: { firstName: true, lastName: true } } },
    });

    const userIds = [...new Set([
      ...registrations.flatMap((r) => [r.captainUserId, r.partnerUserId]),
      ...bench.map((b) => b.userId),
    ])];
    const memberships = userIds.length
      ? await prisma.clubMembership.findMany({ where: { clubId, userId: { in: userIds } }, select: { userId: true, membershipNo: true } })
      : [];
    const licenseByUser = new Map(memberships.map((m) => [m.userId, m.membershipNo]));

    const toPlayer = (u: { firstName: string; lastName: string; avatarUrl: string | null; phone: string | null; sex: 'MALE' | 'FEMALE' | null }, userId: string, presence: MarkTablePresence): MarkTablePlayer => ({
      userId, firstName: u.firstName, lastName: u.lastName, avatarUrl: u.avatarUrl, phone: u.phone,
      membershipNo: licenseByUser.get(userId) ?? null, presence, sex: u.sex,
    });

    let waitlistIdx = 0;
    let pointedCount = 0;
    const mapped = registrations.map((r) => {
      if (r.captainPresence === 'PRESENT') pointedCount++;
      if (r.partnerPresence === 'PRESENT') pointedCount++;
      return {
        id: r.id, status: r.status, paymentStatus: r.paymentStatus,
        waitlistPosition: r.status === 'WAITLISTED' ? ++waitlistIdx : null,
        captain: toPlayer(r.captain, r.captainUserId, r.captainPresence),
        partner: toPlayer(r.partner, r.partnerUserId, r.partnerPresence),
      };
    });

    return {
      tournament: t,
      registrations: mapped,
      bench: bench.map((b) => ({
        userId: b.userId, firstName: b.user.firstName, lastName: b.user.lastName,
        avatarUrl: b.user.avatarUrl, phone: b.user.phone, sex: b.user.sex,
        membershipNo: licenseByUser.get(b.userId) ?? null, source: b.source,
      })),
      recentLog: recentLogRows.map((l) => ({
        id: l.id, kind: l.kind, data: l.data as Record<string, unknown>, createdAt: l.createdAt,
        actorName: l.actor ? `${l.actor.firstName} ${l.actor.lastName}`.trim() : null,
      })),
      pointedCount,
      totalSlots: mapped.filter((r) => r.status === 'CONFIRMED').length * 2,
      waitlistCount: mapped.filter((r) => r.status === 'WAITLISTED').length,
    };
  }

  /** Journal complet du tournoi, plus récent d'abord. Pas de curseur (v1 : cap simple). */
  async listMarkTableLog(clubId: string, tournamentId: string): Promise<MarkTableLogEntry[]> {
    await this.assertTournamentInClub(clubId, tournamentId);
    const rows = await prisma.tournamentLogEntry.findMany({
      where: { tournamentId },
      orderBy: { createdAt: 'desc' },
      take: 200,
      select: { id: true, kind: true, data: true, createdAt: true, actor: { select: { firstName: true, lastName: true } } },
    });
    return rows.map((l) => ({
      id: l.id, kind: l.kind, data: l.data as Record<string, unknown>, createdAt: l.createdAt,
      actorName: l.actor ? `${l.actor.firstName} ${l.actor.lastName}`.trim() : null,
    }));
  }

  /** Écrit une entrée de journal. À appeler DANS la transaction de l'acte qu'elle documente. */
  private async writeLog(tx: Prisma.TransactionClient, tournamentId: string, actorUserId: string, kind: string, data: Record<string, unknown>) {
    await tx.tournamentLogEntry.create({ data: { tournamentId, actorUserId, kind, data: data as Prisma.InputJsonValue } });
  }

  /** Pointage d'un joueur. Pas de gate temporel — pointer se fait à tout moment. */
  async setPresence(clubId: string, tournamentId: string, regId: string, side: 'CAPTAIN' | 'PARTNER', presence: MarkTablePresence, actorUserId: string) {
    const reg = await prisma.tournamentRegistration.findFirst({
      where: { id: regId, tournamentId, tournament: { clubId }, status: { not: 'CANCELLED' } },
      select: { id: true, captainUserId: true, partnerUserId: true, captain: { select: { firstName: true, lastName: true } }, partner: { select: { firstName: true, lastName: true } } },
    });
    if (!reg) throw new Error('REGISTRATION_NOT_FOUND');
    const player = side === 'CAPTAIN' ? reg.captain : reg.partner;
    await prisma.$transaction(async (tx) => {
      await tx.tournamentRegistration.update({
        where: { id: regId },
        data: side === 'CAPTAIN' ? { captainPresence: presence } : { partnerPresence: presence },
      });
      await this.writeLog(tx, tournamentId, actorUserId, 'CHECK_IN', {
        playerName: `${player.firstName} ${player.lastName}`.trim(), presence,
      });
    });
  }

  /** Promotion depuis la table de marque : délègue au cœur admin, puis journalise. */
  async markTablePromote(clubId: string, tournamentId: string, regId: string, actorUserId: string) {
    const promoted = await this.adminPromoteRegistration(tournamentId, regId, clubId);
    // `adminPromoteRegistration` renvoie nullable côté paiement (re-findUnique après une promotion
    // concurrente qui aurait pu annuler la place entretemps) — cas résiduel, on journalise seulement si trouvé.
    const full = promoted
      ? await prisma.tournamentRegistration.findUnique({
          where: { id: promoted.id },
          select: { captain: { select: { firstName: true, lastName: true } }, partner: { select: { firstName: true, lastName: true } } },
        })
      : null;
    if (full) {
      await prisma.tournamentLogEntry.create({
        data: { tournamentId, actorUserId, kind: 'PROMOTE', data: { nameA: `${full.captain.firstName} ${full.captain.lastName}`.trim(), nameB: `${full.partner.firstName} ${full.partner.lastName}`.trim() } as Prisma.InputJsonValue },
      });
    }
    return promoted;
  }

  /** Retrait depuis la table de marque : délègue au cœur admin, puis journalise. */
  async markTableRemove(clubId: string, tournamentId: string, regId: string, actorUserId: string) {
    const before = await prisma.tournamentRegistration.findUnique({
      where: { id: regId },
      select: { captain: { select: { firstName: true, lastName: true } }, partner: { select: { firstName: true, lastName: true } } },
    });
    const removed = await this.adminRemoveRegistration(tournamentId, regId, clubId);
    if (before) {
      await prisma.tournamentLogEntry.create({
        data: { tournamentId, actorUserId, kind: 'REMOVE', data: { nameA: `${before.captain.firstName} ${before.captain.lastName}`.trim(), nameB: `${before.partner.firstName} ${before.partner.lastName}`.trim() } as Prisma.InputJsonValue },
      });
    }
    return removed;
  }

  // ------------------------------------------------------- Forfait & banc

  /** Adhésion ACTIVE requise (pas BLOCKED, pas absente). NOT_A_MEMBER sinon. Pas de garde phone/licence (spec : le J/A juge). */
  private async assertActiveMember(clubId: string, userId: string): Promise<void> {
    const m = await prisma.clubMembership.findUnique({ where: { userId_clubId: { userId, clubId } }, select: { status: true } });
    if (!m || m.status !== 'ACTIVE') throw new Error('NOT_A_MEMBER');
  }

  /**
   * Forfait d'un côté d'un binôme : annule TOUTE l'inscription (le schéma n'autorise pas un
   * côté vide) et place le coéquipier survivant sur le banc pour qu'il puisse être repêché
   * (appariement ou remplacement ailleurs — hors périmètre ici). Réutilise `cancelAndPromoteTx`
   * (promotion auto du 1er en attente, mêmes règles que `adminRemoveRegistration`).
   */
  async declareForfeit(clubId: string, tournamentId: string, regId: string, side: 'CAPTAIN' | 'PARTNER', actorUserId: string) {
    const reg = await prisma.tournamentRegistration.findFirst({
      where: { id: regId, tournamentId, tournament: { clubId }, status: { not: 'CANCELLED' } },
      select: {
        id: true, status: true, captainUserId: true, partnerUserId: true,
        captain: { select: { firstName: true, lastName: true } }, partner: { select: { firstName: true, lastName: true } },
      },
    });
    if (!reg) throw new Error('REGISTRATION_NOT_FOUND');
    const t = await prisma.tournament.findUnique({ where: { id: tournamentId }, select: { requirePrepayment: true, drawStatus: true } });
    this.assertDrawNotRunning(t?.drawStatus);
    const forfeited = side === 'CAPTAIN' ? reg.captain : reg.partner;
    const remaining = side === 'CAPTAIN' ? { user: reg.partner, id: reg.partnerUserId } : { user: reg.captain, id: reg.captainUserId };

    const { cancelled, promotedRegistrationId } = await prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM tournaments WHERE id = ${tournamentId} FOR UPDATE`;
      const res = await this.cancelAndPromoteTx(tx, tournamentId, regId, reg.status === 'CONFIRMED', t?.requirePrepayment ?? false);
      await tx.tournamentBenchEntry.create({ data: { tournamentId, userId: remaining.id, source: 'FORFEIT', addedById: actorUserId } });
      await this.writeLog(tx, tournamentId, actorUserId, 'FORFEIT', {
        forfeitedName: `${forfeited.firstName} ${forfeited.lastName}`.trim(),
        remainingName: `${remaining.user.firstName} ${remaining.user.lastName}`.trim(),
      });
      return res;
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable, timeout: 10_000 });

    if (promotedRegistrationId && t?.requirePrepayment) {
      this.safeNotify(() => notify.notifyTournamentCancellation(cancelled.id));
      await this.safeCharge(promotedRegistrationId);
    } else {
      await this.notifyCancellation(cancelled.id, promotedRegistrationId);
    }
    void groupChatService.syncRemoval('tournament', tournamentId, cancelled.captainUserId, cancelled.partnerUserId).catch((e) => reportError(e, { source: 'groupChat:syncRemoval' }));
    return cancelled;
  }

  /** Ajoute un retardataire au banc (membre actif requis). Idempotent via l'index unique.
   *  N'assure PAS que `tournamentId` appartient à `clubId` : c'est le rôle de la route
   *  appelante (cf. commentaire d'en-tête « Gate = fait de la ROUTE appelante ») —
   *  `clubId` ne sert ici qu'à vérifier l'adhésion du joueur ajouté. */
  async addToBench(clubId: string, tournamentId: string, userId: string, actorUserId: string) {
    await this.assertActiveMember(clubId, userId);
    const dup = await prisma.tournamentRegistration.findFirst({
      where: { tournamentId, status: { not: 'CANCELLED' }, OR: [{ captainUserId: userId }, { partnerUserId: userId }] },
      select: { id: true },
    });
    if (dup) throw new Error('ALREADY_REGISTERED');
    const already = await prisma.tournamentBenchEntry.findUnique({ where: { tournamentId_userId: { tournamentId, userId } } });
    if (already) throw new Error('ALREADY_ON_BENCH');
    const user = await prisma.user.findUnique({ where: { id: userId }, select: { firstName: true, lastName: true } });
    await prisma.$transaction(async (tx) => {
      await tx.tournamentBenchEntry.create({ data: { tournamentId, userId, source: 'WALK_IN', addedById: actorUserId } });
      await this.writeLog(tx, tournamentId, actorUserId, 'ADD_LATE', { playerName: user ? `${user.firstName} ${user.lastName}`.trim() : userId });
    });
  }

  /** Retrait manuel du banc. BENCH_ENTRY_NOT_FOUND si absent. L'appartenance au club est
   *  vérifiée dans le `deleteMany` lui-même (`tournament: { clubId }`) plutôt que via un
   *  aller-retour séparé : un tournoi d'un autre club ne supprime simplement rien (count 0). */
  async removeFromBench(clubId: string, tournamentId: string, userId: string, actorUserId: string) {
    const del = await prisma.tournamentBenchEntry.deleteMany({ where: { tournamentId, userId, tournament: { clubId } } });
    if (del.count === 0) throw new Error('BENCH_ENTRY_NOT_FOUND');
    void actorUserId; // pas de journal pour un simple retrait manuel (acte correctif, pas un événement de jeu)
  }

  // ---------------------------------------------------------- Remplacement

  /**
   * Remplace UN côté d'un binôme, sur SA place (même regId, même paiement — intouché).
   * Ne dépend d'aucun forfait/pointage préalable : fonctionne sur n'importe quel côté (absent
   * ou non — aucun gate de présence côté serveur, l'UI ne propose que les côtés ABSENT comme
   * cibles). Téléphone/licence ne sont PAS bloquants (contrairement à l'inscription normale) :
   * seules l'adhésion ACTIVE et la composition (sexe) sont des gardes dures. Outrepasse la
   * clôture des inscriptions (le J/A doit pouvoir agir PENDANT le tournoi). Ne touche JAMAIS
   * `paymentStatus`/`paymentDeadline` : le paiement reste attaché à l'inscription, remplacer
   * un joueur — même le capitaine payeur — ne déclenche aucune charge ni remboursement.
   */
  async replacePlayer(
    clubId: string, tournamentId: string, regId: string,
    side: 'CAPTAIN' | 'PARTNER', newUserId: string, actorUserId: string,
    opts?: { releaseWaitlistedRegId?: string | null },
  ) {
    const reg = await prisma.tournamentRegistration.findFirst({
      where: { id: regId, tournamentId, tournament: { clubId }, status: { not: 'CANCELLED' } },
      select: {
        id: true, captainUserId: true, partnerUserId: true, captainRankPoints: true, partnerRankPoints: true,
        tournament: { select: { gender: true, openToWomen: true, clubSport: { select: { sport: { select: { key: true } } } } } },
        captain: { select: { firstName: true, lastName: true, email: true } },
        partner: { select: { firstName: true, lastName: true, email: true } },
      },
    });
    if (!reg) throw new Error('REGISTRATION_NOT_FOUND');
    if (newUserId === reg.captainUserId || newUserId === reg.partnerUserId) throw new Error('ALREADY_REGISTERED');

    await this.assertActiveMember(clubId, newUserId);
    const dup = await prisma.tournamentRegistration.findFirst({
      where: { tournamentId, status: { not: 'CANCELLED' }, id: { not: regId }, OR: [{ captainUserId: newUserId }, { partnerUserId: newUserId }] },
      select: { id: true },
    });

    // Le remplaçant vient d'un binôme en liste d'attente : on libère cette inscription dans la
    // MÊME transaction que le remplacement, et son partenaire tombe au banc. L'id est EXIGÉ de
    // l'appelant, jamais déduit du `dup` — libérer l'inscription d'un tiers ne doit jamais
    // pouvoir arriver par inadvertance.
    let releaseTarget: string | null = null;
    if (dup) {
      if (!opts?.releaseWaitlistedRegId || opts.releaseWaitlistedRegId !== dup.id) throw new Error('ALREADY_REGISTERED');
      // Pré-vérification RAPIDE, HORS transaction : refuse tout de suite les cas grossiers
      // (mauvais id, déjà confirmée, ne contient pas ce joueur) sans ouvrir de transaction pour
      // rien. Ce n'est PAS elle qui décide qui va au banc — deux J/A pourraient viser la même
      // inscription en attente au même instant, donc cette lecture peut être PÉRIMÉE dès qu'on
      // atteint le verrou. La décision réelle (qui reste, qui part) est REFAITE sous `FOR
      // UPDATE` dans la transaction ci-dessous, jamais à partir de cette lecture-ci.
      const precheck = await prisma.tournamentRegistration.findFirst({
        where: {
          id: opts.releaseWaitlistedRegId, tournamentId, status: 'WAITLISTED',
          OR: [{ captainUserId: newUserId }, { partnerUserId: newUserId }],
        },
        select: { id: true, status: true },
      });
      // Volontairement le MÊME code que le refus ordinaire : on ne révèle pas pourquoi
      // (inscription confirmée, autre tournoi, ne contient pas ce joueur).
      if (!precheck || precheck.status !== 'WAITLISTED') throw new Error('ALREADY_REGISTERED');
      releaseTarget = opts.releaseWaitlistedRegId;
    }

    const newUser = await prisma.user.findUnique({ where: { id: newUserId }, select: { id: true, sex: true, firstName: true, lastName: true, email: true } });
    if (!newUser) throw new Error('USER_NOT_FOUND');
    if (!newUser.sex) throw new Error('SEX_REQUIRED');

    const otherSide = side === 'CAPTAIN' ? reg.partner : reg.captain;
    const otherUserId = side === 'CAPTAIN' ? reg.partnerUserId : reg.captainUserId;
    const otherUser = await prisma.user.findUnique({ where: { id: otherUserId }, select: { sex: true } });
    if (!otherUser?.sex) throw new Error('SEX_REQUIRED');

    const captainSex = side === 'CAPTAIN' ? newUser.sex : otherUser.sex;
    const partnerSex = side === 'CAPTAIN' ? otherUser.sex : newUser.sex;
    this.assertGender(reg.tournament.gender, captainSex as Sex, partnerSex as Sex, reg.tournament.openToWomen);

    const removedPlayer = side === 'CAPTAIN' ? reg.captain : reg.partner;
    const removedPlayerId = side === 'CAPTAIN' ? reg.captainUserId : reg.partnerUserId;

    const paid = releaseTarget
      ? (await prisma.tournament.findUnique({ where: { id: tournamentId }, select: { requirePrepayment: true } }))?.requirePrepayment ?? false
      : false;

    // Le rang du joueur remplacé part avec lui : le garder fausserait le poids de la paire.
    const newRank = confirmedRank(
      await fftRanking.tournamentRanks(reg.tournament.clubSport?.sport.key, [newUserId]), newUserId);
    const rankData = side === 'CAPTAIN'
      ? { captainRankPoints: newRank, seedWeight: pairWeight(newRank, reg.partnerRankPoints ?? null, null) }
      : { partnerRankPoints: newRank, seedWeight: pairWeight(reg.captainRankPoints ?? null, newRank, null) };

    let release: { id: string; benchUserId: string; benchName: string } | null = null;

    await prisma.$transaction(async (tx) => {
      if (releaseTarget) {
        await tx.$queryRaw`SELECT id FROM tournaments WHERE id = ${tournamentId} FOR UPDATE`;
        // Relecture SOUS LE VERROU : seule cette lecture, faite APRÈS `FOR UPDATE`, fait foi
        // pour déterminer qui reste au banc — la pré-vérification plus haut n'était qu'un
        // filtre rapide et peut être périmée si une autre transaction a libéré/annulé cette
        // même inscription entre-temps (deux J/A visant le même binôme en attente). Même code
        // générique en cas d'obsolescence : on ne révèle pas pourquoi (information-hiding).
        const wl = await tx.tournamentRegistration.findFirst({
          where: {
            id: releaseTarget, tournamentId, status: 'WAITLISTED',
            OR: [{ captainUserId: newUserId }, { partnerUserId: newUserId }],
          },
          select: {
            id: true, status: true, captainUserId: true, partnerUserId: true,
            captain: { select: { firstName: true, lastName: true } },
            partner: { select: { firstName: true, lastName: true } },
          },
        });
        if (!wl || wl.status !== 'WAITLISTED') throw new Error('ALREADY_REGISTERED');
        const staying = wl.captainUserId === newUserId
          ? { id: wl.partnerUserId, u: wl.partner }
          : { id: wl.captainUserId, u: wl.captain };
        release = { id: wl.id, benchUserId: staying.id, benchName: `${staying.u.firstName} ${staying.u.lastName}`.trim() };

        // wasConfirmed: false — une inscription en attente n'occupe pas de place, donc AUCUNE
        // promotion en cascade. On passe par le cœur d'annulation partagé plutôt qu'un update
        // brut : la logique de remboursement n'est pas court-circuitée.
        await this.cancelAndPromoteTx(tx, tournamentId, release.id, false, paid);
        await tx.tournamentBenchEntry.create({
          data: { tournamentId, userId: release.benchUserId, source: 'WAITLIST_RELEASED', addedById: actorUserId },
        });
      }
      await tx.tournamentRegistration.update({
        where: { id: regId },
        // `convocationSentFor: null` : le remplaçant n'a pas reçu la convocation de la paire.
        data: side === 'CAPTAIN'
          ? { captainUserId: newUserId, ...rankData, captainPresence: 'PRESENT', convocationSentFor: null, participationAnswer: null }
          : { partnerUserId: newUserId, ...rankData, partnerPresence: 'PRESENT', convocationSentFor: null, participationAnswer: null },
      });
      await tx.tournamentBenchEntry.deleteMany({ where: { tournamentId, userId: newUserId } });
      await this.writeLog(tx, tournamentId, actorUserId, 'REPLACE', {
        removedName: `${removedPlayer.firstName} ${removedPlayer.lastName}`.trim(),
        newName: `${newUser.firstName} ${newUser.lastName}`.trim(),
        ...(release ? { fromWaitlist: true, benchedName: release.benchName } : {}),
      });
      // La transaction passe en Serializable + FOR UPDATE dès qu'une libération est tentée
      // (elle touche désormais deux inscriptions, et `release` lui-même n'est connu qu'une
      // fois DANS le callback ci-dessus — l'option de transaction doit se décider sur
      // `releaseTarget`, connu avant l'appel) — même garde que `declareForfeit`. Le chemin de
      // swap ordinaire (pas de release) garde son isolation par défaut, inchangée par cette task.
    }, releaseTarget ? { isolationLevel: Prisma.TransactionIsolationLevel.Serializable, timeout: 10_000 } : undefined);

    // Ancien joueur : son propre email (`registration.replaced`), ciblé (le regId a déjà changé de titulaire, notifyTournamentCancellation ne l'atteindrait plus).
    this.safeNotify(() => notify.notifyTournamentReplacement({
      tournamentId,
      removedPlayer: { id: removedPlayerId, email: removedPlayer.email, firstName: removedPlayer.firstName, lastName: removedPlayer.lastName },
      remainingPlayerName: `${otherSide.firstName} ${otherSide.lastName}`.trim(),
    }));
    // Remplaçant + coéquipier restant : notif d'inscription standard sur la même inscription (même regId).
    // Celui-ci reçoit « votre coéquipier change », pas une seconde « inscription confirmée ».
    this.safeNotify(() => notify.notifyTournamentRegistration(regId, {
      newUserId, removedName: `${removedPlayer.firstName} ${removedPlayer.lastName}`.trim(),
    }));
    if (release) this.safeNotify(() => notify.notifyTournamentCancellation(release!.id));
    void groupChatService.syncRemoval('tournament', tournamentId, removedPlayerId).catch((e) => reportError(e, { source: 'groupChat:syncRemoval' }));
    void groupChatService.syncPromotion('tournament', tournamentId, newUserId).catch((e) => reportError(e, { source: 'groupChat:syncPromotion' }));
  }

  // ------------------------------------------------- Appariement & binôme tardif

  /**
   * Cœur partagé d'appariement/tardif : mêmes validations que `register` SAUF la deadline
   * (le J/A doit pouvoir apparier/ajouter PENDANT le tournoi, après clôture des inscriptions).
   * `fromBench` détermine si les 2 joueurs sont retirés du banc après création.
   */
  private async createPairedRegistration(clubId: string, tournamentId: string, userAId: string, userBId: string, actorUserId: string, logKind: 'PAIR' | 'ADD_LATE', fromBench: boolean) {
    const tournament = await prisma.tournament.findUnique({
      where: { id: tournamentId },
      select: { id: true, clubId: true, gender: true, openToWomen: true, status: true, maxTeams: true, requirePrepayment: true, drawStatus: true, clubSport: { select: { sport: { select: { key: true } } } } },
    });
    if (!tournament || tournament.clubId !== clubId) throw new Error('TOURNAMENT_NOT_FOUND');
    if (tournament.status !== 'PUBLISHED') throw new Error('TOURNAMENT_NOT_OPEN');
    this.assertDrawNotRunning(tournament.drawStatus);
    if (userAId === userBId) throw new Error('PARTNER_IS_SELF');

    await this.assertActiveMember(clubId, userAId);
    await this.assertActiveMember(clubId, userBId);
    const [userA, userB] = await Promise.all([
      prisma.user.findUnique({ where: { id: userAId }, select: { id: true, sex: true, firstName: true, lastName: true } }),
      prisma.user.findUnique({ where: { id: userBId }, select: { id: true, sex: true, firstName: true, lastName: true } }),
    ]);
    if (!userA || !userB) throw new Error('USER_NOT_FOUND');
    if (!userA.sex || !userB.sex) throw new Error('SEX_REQUIRED');
    this.assertGender(tournament.gender, userA.sex as Sex, userB.sex as Sex, tournament.openToWomen);

    const ranks = await fftRanking.tournamentRanks(tournament.clubSport?.sport.key, [userAId, userBId]);
    const paid = tournament.requirePrepayment;
    const registration = await prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM tournaments WHERE id = ${tournamentId} FOR UPDATE`;
      await this.assertNoActiveRegistration(tx, tournamentId, [userAId, userBId]);
      const now = new Date();
      const confirmed = await tx.tournamentRegistration.count({ where: { tournamentId, ...occupiesSpotWhere(now) } });
      const status = tournament.maxTeams == null || confirmed < tournament.maxTeams ? 'CONFIRMED' : 'WAITLISTED';
      const created = await tx.tournamentRegistration.create({
        data: {
          tournamentId, captainUserId: userAId, partnerUserId: userBId, status,
          ...newPairRanks(ranks, userAId, userBId),
          ...(paid ? { paymentStatus: 'DUE', paymentDeadline: status === 'CONFIRMED' ? holdDeadline(now) : null } : {}),
        },
      });
      if (fromBench) await tx.tournamentBenchEntry.deleteMany({ where: { tournamentId, userId: { in: [userAId, userBId] } } });
      await this.writeLog(tx, tournamentId, actorUserId, logKind, {
        nameA: `${userA.firstName} ${userA.lastName}`.trim(), nameB: `${userB.firstName} ${userB.lastName}`.trim(),
      });
      return created;
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable, timeout: 10_000 });

    // Même règle que `register` : place CONFIRMED payante → la notif part au paiement confirmé.
    if (!paid || registration.status === 'WAITLISTED') {
      this.safeNotify(() => notify.notifyTournamentRegistration(registration.id));
    }
    if (registration.status === 'CONFIRMED') {
      void groupChatService.syncPromotion('tournament', tournamentId, userAId, userBId).catch((e) => reportError(e, { source: 'groupChat:syncPromotion' }));
    }
    return registration;
  }

  /** Deux joueurs du banc forment un nouveau binôme. Ils sortent du banc dans la transaction. Journal `PAIR`. */
  async pairFromBench(clubId: string, tournamentId: string, userAId: string, userBId: string, actorUserId: string) {
    return this.createPairedRegistration(clubId, tournamentId, userAId, userBId, actorUserId, 'PAIR', true);
  }

  /** Binôme tardif direct (sans passer par le banc). Journal `ADD_LATE`. */
  async addLateRegistration(clubId: string, tournamentId: string, captainUserId: string, partnerUserId: string, actorUserId: string) {
    return this.createPairedRegistration(clubId, tournamentId, captainUserId, partnerUserId, actorUserId, 'ADD_LATE', false);
  }
}
