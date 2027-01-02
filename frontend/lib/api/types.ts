// Types de l'API, extraits de `lib/api.ts` le 2026-10-13.
import type { ScoreFormatKey } from '../tournament/scoreFormat';
import type { SocialLink } from '../club/socialLinks';
import type { TournoiPaletteKey } from '../tournament/tournamentPalette';
import type { Visibility } from '../tournament/detailsVisibility';
import type { WeeklyHours } from '../booking/openingHours';

// --- Types ---

// --- Broadcasts ---
export interface ClubBroadcastItem {
  delivery?: import('../admin/broadcast').BroadcastDelivery | null;
  id: string;
  title: string;
  body: string;
  url: string | null;
  kind: 'INFO' | 'COMMERCIAL';
  recipientCount: number;
  createdAt: string;
}

// --- Emails automatiques personnalisables (admin) ---
export interface EmailVarDef { key: string; label: string; sample: string; }
export interface AdminEmailSummary { type: string; group: string; title: string; description: string; customized: boolean; }
export interface EmailDraft { subject: string; heading: string; bodyHtml: string; ctaLabel?: string; footerNote?: string; }
export interface AdminEmailDetail {
  type: string; group: string; title: string; description: string; hasCta: boolean;
  vars: EmailVarDef[];
  defaults: { subject: string; heading: string; bodyHtml: string; ctaLabel?: string; footerNote?: string };
  override: { subject: string; heading: string; bodyHtml: string; ctaLabel: string | null; footerNote: string | null } | null;
}

// --- Notifications ---
export interface AppNotification {
  id: string; clubId: string | null; category: string; type: string;
  title: string; body: string; url: string | null; data: unknown;
  readAt: string | null; createdAt: string;
}
export interface NotificationPage { items: AppNotification[]; nextCursor: string | null; }
export interface NotifPrefRow { category: string; channel: string; enabled: boolean }

export interface Sport {
  id: string;
  key: string;
  name: string;
  resourceNoun: string;
  defaultSlotStepMin: number;
  defaultDurationsMin: number[];
  icon: string | null;
  surfaces: string[];
  published: boolean;
  hasLighting: boolean;
  /** Loué en entier : celui qui réserve paie tout (simulateur de golf). */
  soldWhole?: boolean;
}

export interface SportCatalogBody {
  name: string;
  icon?: string;
  resourceNoun: string;
  defaultSlotStepMin: number;
  defaultDurationsMin: number[];
  surfaces: string[];
  hasLighting: boolean;
  soldWhole?: boolean;
}

export interface ManagedClub {
  clubId: string;
  slug: string;
  name: string;
  role: 'OWNER' | 'ADMIN' | 'STAFF';
  accentColor: string;
}

/** Code de la porte, servi aux SEULS joueurs de la réservation. `code` null tant qu'il n'est pas prêt ;
 *  heures null = code fixe du club. */
export interface DoorAccess { status: 'READY' | 'PREPARING' | 'UNAVAILABLE'; code: string | null; from: string | null; to: string | null }

export type AccessMode = 'NONE' | 'STATIC' | 'NEOP';
export interface AccessArea { id: string; name: string }
/** Réglages du code de porte. Ni mot de passe ni code fixe : on sait seulement s'ils existent. */
export interface AccessSettings {
  mode: AccessMode;
  neopLogin: string;
  hasNeopPassword: boolean;
  hasStaticCode: boolean;
  defaultAreaId: string | null;
  courtAreas: Record<string, string>;
  courts: { id: string; name: string }[];
  failures: { reservationId: string; status: string; attempts: number; lastError: string | null; nextAttemptAt: string | null; startTime: string; cancelled: boolean; courtName: string }[];
}
export interface SaveAccessSettingsBody {
  mode?: AccessMode; neopLogin?: string; neopPassword?: string; staticCode?: string;
  defaultAreaId?: string | null; courtAreas?: Record<string, string>;
}

export interface MyReservation {
  access?: DoorAccess | null;
  id: string;
  startTime: string;
  endTime: string;
  status: 'PENDING' | 'CONFIRMED' | 'CANCELLED';
  totalPrice: string;
  resource: { id: string; name: string; sport?: { key: string; name: string } | null; club: { name: string; slug: string; timezone: string; accentColor?: string; playerChangeCutoffHours?: number; cancellationCutoffHours?: number; refundOnCancelWithinCutoff?: boolean } };
  capacity: number;
  visibility?: 'PRIVATE' | 'PUBLIC';
  competitive?: boolean;
  gender?: OpenMatchGender | null;
  targetLevelMin?: number | null;
  targetLevelMax?: number | null;
  /** Le viewer est-il TITULAIRE (`Reservation.userId`) ? Gouverne annuler / éditer les joueurs /
   *  ouvrir la partie — à ne jamais lire directement : passer par `isReservationOwner()`. */
  viewerIsOrganizer: boolean;
  /** Part du viewer dans le total (null s'il n'est pas dans les participants). */
  myShare?: number | null;
  participants: { id: string; userId: string; isOrganizer: boolean; firstName: string; lastName: string; pseudo?: string | null; avatarUrl: string | null; level?: UserLevel | null; team?: 1 | 2 | null; slot?: number | null; playingSide?: PlayingSide | null }[];
}

export interface MyMatchPlayer {
  userId: string;
  team: number;
  firstName: string;
  lastName: string;
  pseudo?: string | null;
  isMe: boolean;
  confirmation?: 'PENDING' | 'CONFIRMED' | 'DISPUTED';
}

export interface MatchComment {
  id: string;
  body: string;
  createdAt: string;
  isStaff: boolean;
  author: { firstName: string; lastName: string; pseudo?: string | null; avatarUrl: string | null };
}
export interface MatchThread {
  status: 'PENDING' | 'CONFIRMED' | 'DISPUTED' | 'CANCELLED';
  comments: MatchComment[];
}

export interface MyMatch {
  matchId: string;
  reservationId: string | null;
  status: 'PENDING' | 'CONFIRMED' | 'DISPUTED' | 'CANCELLED';
  sets: [number, number][];
  playedAt: string;
  confirmDeadline?: string;
  /** Posé quand les DEUX équipes ont proposé un score, jamais effacé : sans accord à
   *  l'échéance, le match sera annulé (le club n'arbitre plus). */
  disputedAt?: string | null;
  winningTeam: number | null;
  competitive?: boolean;
  myTeam: number;
  myConfirmation: 'PENDING' | 'CONFIRMED' | 'DISPUTED';
  ratingAfter: number | null;
  needsMyConfirmation: boolean;
  commentCount: number;
  /** `slug` optionnel (champ additif) : sert au cloisonnement par club de l'onglet « Mes matchs ». */
  club: { name: string; slug?: string };
  sport: { name: string };
  resource: { name: string } | null;
  players: MyMatchPlayer[];
}

export interface PlayerProfileHeader {
  userId: string;
  firstName: string;
  lastName: string;
  pseudo: string | null;
  avatarUrl: string | null;
  level: MyRating;
  sharedClubs: { id: string; name: string; slug: string }[];
  playingSide: PlayingSide | null;
  dominantHand: Handedness | null;
  /** Socle factuel, TOUJOURS visible (indépendant du réglage de confidentialité). */
  playingSince: string | null;
  totalMatches: number;
  /** Le lecteur est le sujet de la fiche — vrai depuis « Mon profil › Niveau », qui y mène.
   *  ⚠️ Ne jamais le redériver d'un `canRequestStats` à faux : il l'est aussi si on est bloqué. */
  isMe: boolean;
}

export interface TogetherLastMatch {
  playedAt: string;
  sets: [number, number][];
  viewerTeam: number;
}

export interface TogetherSummary {
  togetherPlayed: number;
  togetherWins: number;
  againstPlayed: number;
  viewerWinsAgainst: number;
  targetWinsAgainst: number;
  lastTogetherMatch: TogetherLastMatch | null;
}

export interface PlayerMatchParticipant {
  userId: string;
  team: number;
  firstName: string;
  lastName: string;
  pseudo: string | null;
  isMe: boolean;
  /** Niveau de ce joueur au moment du match (`ratingBefore`), `null` si le match n'était pas
   *  classé — on n'affiche alors rien plutôt qu'un zéro. */
  level: number | null;
}

export interface PlayerMatchSummary {
  matchId: string;
  /** Toujours 'CONFIRMED' — requis par computePlayerStats (lib/level/playerStats.ts), réutilisé tel quel. */
  status: 'CONFIRMED';
  sets: [number, number][];
  playedAt: string;
  winningTeam: number | null;
  myTeam: number;
  players: PlayerMatchParticipant[];
  /** Ce que ce match a fait au niveau du sujet (`ratingAfter − ratingBefore`), `null` si le
   *  match n'était pas classé. Déjà arrondi par le serveur. */
  levelDelta: number | null;
}

/** Pourquoi les stats restent fermées — miroir du type backend. Le lecteur ne doit jamais
 *  lire que la cible « n'a rien ouvert » quand elle l'a fait pour un cercle dont il est
 *  simplement absent. */
export type StatsClosedReason = 'BLOCKED' | 'NOBODY' | 'FRIENDS_ONLY' | 'CLUB_MEMBERS_ONLY';

/** Bilan avec un autre joueur — miroir de `PeerStat` (backend/src/services/player/playerAggregate.ts).
 *  `wins` compte toujours les victoires du SUJET de la fiche : « gagnés ensemble » pour un
 *  partenaire, « gagnés contre lui » pour un adversaire. */
export interface PlayerPeerStat {
  userId: string;
  firstName: string;
  lastName: string;
  pseudo: string | null;
  played: number;
  wins: number;
}

/** Bilan calculé par le SERVEUR sur l'historique complet — miroir de `PlayerAggregate`.
 *  ⚠️ Ne jamais le remplacer par un `computePlayerStats(profile.matches)` : `matches` n'est
 *  qu'une page de 10, et le bilan afficherait moins de matchs que l'en-tête juste au-dessus. */
export interface PlayerAggregate {
  played: number;
  wins: number;
  losses: number;
  winRate: number | null;
  setsWon: number;
  setsLost: number;
  gamesWon: number;
  gamesLost: number;
  currentStreak: number;
  bestWinStreak: number;
  form: ('W' | 'L')[];
  partners: PlayerPeerStat[];
  opponents: PlayerPeerStat[];
  /** Celui contre qui il perd le plus / gagne le plus. `null` quand rien n'est tranché. */
  nemesis: PlayerPeerStat | null;
  favouriteOpponent: PlayerPeerStat | null;
  /** Quand il joue d'habitude — dérivé des dates de matchs, jamais déclaré. */
  playPattern: PlayPattern | null;
}

export type DaySlot = 'MORNING' | 'NOON' | 'AFTERNOON' | 'EVENING';

/** Miroir de `PlayPattern` (backend). `weekday` suit la convention Luxon : 1 = lundi … 7 = dimanche
 *  — la même que `offPeakHours` et les horaires d'ouverture. */
export interface PlayPattern {
  weekday: number | null;
  weekdayShare: number;
  slot: DaySlot | null;
  slotShare: number;
}

export interface FftEntryView {
  rank: number; lastName: string; firstName: string; nationality: string;
  league: string; tournaments: number; evolution: string;
}
export type FftStateView =
  | { kind: 'NO_IMPORT' }
  | { kind: 'SEX_REQUIRED' }
  | { kind: 'NOT_FOUND'; reconfirm: boolean }
  | { kind: 'CANDIDATES'; reconfirm: boolean; near?: boolean; candidates: (FftEntryView & { nameKey?: string; confirmable: boolean })[] }
  | { kind: 'LINKED'; entry: FftEntryView; confirmedBy: 'PLAYER' | 'CLUB' | 'AUTO' };
export interface FftListRow { /** Absents tant que la source ne les donne pas (ou les donne faux) : la colonne disparaît alors. */ club?: string | null; points?: number | null; 
  rank: number; lastName: string; firstName: string; league: string; evolution: string; tournaments: number;
  /** Du plus ancien au plus récent ; vide si un homonyme empêche de suivre le joueur. */
  history: { month: string; rank: number }[];
}
export interface FftRankingList {
  month: string | null; months: string[]; leagues: string[];
  total: number; page: number; pageSize: number; rows: FftListRow[];
}
export interface FftRankingMeta { month: string; publishedAt: string; publishedOfficial: boolean; exportedAt: string | null }
/** « Mon padel » : le rang que le joueur recopie lui-même. */
export interface DeclaredRank { month: string; rank: number }
export interface MyPadel {
  current: { month: string; date: string; official: boolean }; next: { month: string; date: string; official: boolean };
  oldestMonth: string; ranks: DeclaredRank[]; goal: number | null;
  shared: boolean; sharing: 'ALLOWED' | 'MINOR' | 'BIRTHDATE_REQUIRED';
  /** Numéro de licence chez un club, ou déjà un rang saisi. */
  licensed: boolean;
}
export interface FftPlace { name: string; rank: number; total: number }
/** Mes chiffres officiels, quand ma fiche est trouvée dans un classement chargé. */
export interface FftSheet {
  month: string; rank: number; total: number; points: number | null; evolution: string; tournaments: number;
  league: FftPlace;
  /** Parmi les membres du club reliés à leur fiche, pas le rang au club selon la FFT. */
  clubs: FftPlace[];
  best: { rank: number; month: string } | null; history: DeclaredRank[];
}
/** Un tournoi joué dans Palova, ma place connue. */
export interface PadelResult {
  tournamentId: string; name: string; date: string; category: string; club: { name: string; slug: string };
  partner: string; place: number; teams: number | null; points: number | null;
}
export interface FftRankingState { ranking: FftRankingMeta | null; state: FftStateView }
export type FftBadge = Pick<FftEntryView, 'rank' | 'league' | 'tournaments' | 'evolution'> & FftRankingMeta;
export interface FftImportView extends FftRankingMeta { rowCount: number; importedAt: string }
export interface FftFetchRow { id: string; month: string; sex: 'MALE' | 'FEMALE'; url: string; ok: boolean; reason: string | null; createdAt: string }
export interface FftRankingStatus {
  imports: { MALE: FftImportView | null; FEMALE: FftImportView | null };
  next: { month: string; date: string; official: boolean };
  late: boolean;
  fetches: FftFetchRow[];
}
export interface FftFetchReport {
  month: string;
  results: { sex: 'MALE' | 'FEMALE'; ok: boolean; reason?: string; url?: string; already?: boolean; loadedMonth?: string }[];
}
export interface FftCsvRow {
  rank: number; lastName: string; firstName: string; rawName: string; nationality: string;
  league: string; points: number; evolution: string; tournaments: number;
}

export interface PlayerProfile {
  header: PlayerProfileHeader;
  canViewStats: boolean;
  /** Rang FFT daté — `null` si pas de lien, ou si les stats sont fermées. */
  fftRanking: FftBadge | null;
  /** `null` quand les stats sont visibles. */
  statsClosedReason: StatsClosedReason | null;
  canRequestStats: boolean;
  matches: PlayerMatchSummary[];
  /** Matchs répondant à la recherche (tout l'historique si elle est vide) — à ne pas confondre
   *  avec `matches.length`, qui n'est que la page servie. */
  matchesTotal: number;
  hasMoreMatches: boolean;
  together: TogetherSummary | null;
  levelPoints: RatingPoint[];
  /** `null` tant que `canViewStats` est faux. */
  stats: PlayerAggregate | null;
}

export interface MatchToRecordPlayer {
  userId: string;
  isOrganizer: boolean;
  firstName: string;
  lastName: string;
  pseudo?: string | null;
  avatarUrl: string | null;
  team: 1 | 2;
  slot: number;
}

export interface MatchToRecord {
  reservationId: string;
  startTime: string;
  endTime: string;
  competitive?: boolean;
  visibility?: 'PRIVATE' | 'PUBLIC';
  club: { slug: string; name: string; timezone: string };
  resourceName: string;
  sport: { key: string; name: string };
  players: MatchToRecordPlayer[];
}

export interface MatchToConfirmPlayer {
  userId: string;
  firstName: string;
  lastName: string;
  pseudo?: string | null;
  avatarUrl: string | null;
  team: 1 | 2;
}

export interface MatchToConfirm {
  matchId: string;
  playedAt: string;
  sets: [number, number][];
  competitive: boolean;
  confirmDeadline: string;
  /** Les deux équipes ont proposé un score : sans accord à l'échéance, le match est annulé. */
  disputedAt?: string | null;
  club: { slug: string; name: string; timezone: string };
  resourceName: string | null;
  players: MatchToConfirmPlayer[];
}

export interface ClubMatchPlayer {
  userId: string; team: number; confirmation: 'PENDING' | 'CONFIRMED' | 'DISPUTED';
  user: { firstName: string; lastName: string };
}
export interface ClubMatch {
  id: string; status: 'PENDING' | 'CONFIRMED' | 'DISPUTED' | 'CANCELLED';
  sets: [number, number][]; playedAt: string; winningTeam: number | null; confirmDeadline: string;
  players: ClubMatchPlayer[];
  commentCount: number;
  cancelledAt?: string | null;
  cancelledReason?: string | null;
}

export interface ReservationPlayer {
  id: string;
  userId: string;
  isOrganizer: boolean;
  firstName: string;
  lastName: string;
  pseudo?: string | null;
  avatarUrl: string | null;
  share: string;
  team?: 1 | 2 | null;
  slot?: number | null; // place au sein de l'équipe (0=G, 1=D), concrète en padel
  playingSide?: PlayingSide | null; // côté DÉCLARÉ au profil — informatif, ne place personne
}
export interface ReservationPlayers {
  id: string;
  capacity: number;
  participants: ReservationPlayer[];
  sportKey?: string;
}

export interface Resource {
  id: string;
  name: string;
  attributes: { surface?: string; coverage?: 'indoor' | 'outdoor' | 'semi'; lighting?: boolean } & Record<string, unknown>;
  price: string;
  openHour: number;
  closeHour: number;
}

export interface ClubSportPublic {
  id: string;
  slotStepMin: number | null;
  durationsMin: number[];
  sport: Sport;
  resources: Resource[];
}

export interface ClubSummary {
  id: string;
  slug: string;
  name: string;
  city: string | null;
  region: string | null;
  latitude: number | null;
  longitude: number | null;
  description: string | null;
  /** Ligne de signature du club (60 car. max) ; null si non renseignée. */
  tagline: string | null;
  accentColor: string;
  logoUrl: string | null;
  coverImageUrl: string | null;
  sports: { key: string; name: string; icon: string | null }[];
  resourceCount: number;
}

export type BookingReleaseMode = 'DAY_AT_HOUR' | 'ROLLING_SLOT' | 'WINDOW_SHIFT';

// Sections du Club-house configurables par le club (ordre + visibilité).
// 'sponsors' = visibilité seule (position fixe en bas de page).
export type ClubHouseSectionKey = 'kiosk' | 'matches' | 'events' | 'reservations' | 'ranking' | 'offers' | 'clubCard' | 'sponsors';
export interface ClubHouseSectionSetting { key: ClubHouseSectionKey; visible: boolean; }

/** Ce qu'il faut pour peindre la page « ouverture prochaine » sans second appel : renvoyé par
 *  `resolveClubSlug` quand — et seulement quand — le club n'a pas publié son site. */
export interface ClubBrand {
  name: string;
  tagline: string | null;
  logoUrl: string | null;
  accentColor: string;
  backgroundTint: string;
  titleFont: string;
  /** Ce qu'annonce la page fermée. Optionnels : un payload d'avant ce lot ne les porte pas,
   *  et `closedTexts` (`lib/access/closedSite.ts`) retombe alors sur « Ouverture prochaine » —
   *  le comportement d'avant, à l'identique. */
  closedReason?: string | null;
  closedBadge?: string | null;
  closedMessage?: string | null;
}

export interface ClubDetail {
  cashUi?: { common: boolean; sales: boolean; day: boolean };
  /** Code de porte ouvert sur ce serveur (éteint par défaut). */
  accessControl?: boolean;
  id: string;
  slug: string;
  name: string;
  address: string;
  city: string | null;
  country: string | null;
  description: string | null;
  timezone: string;
  logoUrl: string | null;
  logoWideUrl: string | null;
  logoWideDarkUrl: string | null;
  coverImageUrl: string | null;
  accentColor: string;
  defaultThemeMode: string;
  /** Personnalisation visuelle du club (catalogues fermés, cf. lib/theme/theme.ts). */
  backgroundTint: string;
  titleFont: string;
  tagline: string | null;
  status: string;
  publicBookingDays: number;
  memberBookingDays: number;
  bookingReleaseMode: BookingReleaseMode;
  publicReleaseHour: number;
  memberReleaseHour: number;
  showOtherClubsReservations: boolean;
  requireOnlinePayment: boolean;
  requireCardFingerprint: boolean;
  // Statut du compte Stripe Connect du club (enum non nullable côté Prisma,
  // défaut NONE). Sert à savoir si le paiement en ligne est réellement actif.
  stripeAccountStatus: string;
  levelSystemEnabled: boolean;
  cancellationCutoffHours: number;
  refundOnCancelWithinCutoff: boolean;
  matchLeaveRefund: 'ALWAYS' | 'WITHIN_CUTOFF';
  /** Bornes (heures pleines) de la grille des feuilles d'alerte, DÉRIVÉES par le serveur des
   *  horaires effectifs de tous les terrains actifs. Additif : absent = repli 8h–23h
   *  (cf. `lib/matchAlerts.alertHourBounds`). */
  alertHours?: { open: number; close: number };
  /** Plages d'heures creuses par jour de semaine — sert le filtre Creuses/Pleines de /parties
   *  (`clubHasOffPeakHours`). Additif : absent avant le 2026-09-01. */
  offPeakHours?: OffPeakHours | null;
  clubHouseSections?: ClubHouseSectionSetting[] | null; // null/absent = ordre adaptatif par défaut
  clubHouseKioskSeconds?: number; // auto-défilement du kiosque « À la une » (s) ; 0 = manuel ; absent = 6
  clubSports: ClubSportPublic[];
  hasOffersPage?: boolean; // « Nos offres » a un texte publié ou des formules visibles ; absent = inconnu
  legalReady?: boolean; // socle légal minimal complet (cf. backend/src/services/club/legalSocle.ts) ; absent/true = normal
  onlinePaymentEnabled?: boolean; // additif : stripeAccountStatus ACTIVE ET socle légal complet
  /** Le club a publié son site (décision du club, distincte de l'annuaire). Additif comme
   *  `legalReady` : absent/true = publié. ⚠️ Les lecteurs doivent donc tester `=== false`,
   *  jamais `!sitePublished` — un payload partiel ne doit jamais accuser un club d'être
   *  en préparation alors qu'il est en ligne. */
  sitePublished?: boolean;
  /** Le site du club renvoie-t-il vers `palova.fr` ? Additif comme `sitePublished` :
   *  absent/true = les portes sont ouvertes. ⚠️ Ne jamais tester `!showPlatformLinks` — passer
   *  par `showsPlatformDoors` (`lib/access/platformDoors.ts`), qui teste `=== false`. */
  showPlatformLinks?: boolean;
  /** Mur fermé : prévenir le joueur qu'il a des réservations dans d'autres clubs ? Additif,
   *  absent/true = on prévient. Sans effet quand les portes sont ouvertes. */
  warnOtherClubBookings?: boolean;
}

export interface MemberSubscription {
  /** Équivalent mensuel de tous les abonnements actifs du membre, calculé par le serveur. */
  monthlyRevenueCents?: number;
  id: string;                    // id de la Subscription (pour renew/change/cancel)
  planId: string;
  planName: string;
  expiresAt: string;             // ISO
  periodPriceSnapshot: string;   // Decimal sérialisé (tarif figé du membre, pour UNE période)
  periodMonths: number;
  billingMode: BillingMode;
  commitmentEndsAt: string | null;
  cancelAt: string | null;
  freeExitSince: string | null;
  /** Date la plus proche à laquelle l'arrêt peut prendre effet — calculée par le SERVEUR.
   *  Ne jamais la recalculer côté client : la sortie libre (art. L215-1) l'efface. */
  cancelFloor: string;
  sportKeys: string[];
}

export interface Member {
  id: string;          // id de l'adhésion (ClubMembership)
  userId: string;
  firstName: string;
  lastName: string;
  email: string;
  phone: string | null;
  isSubscriber: boolean;
  membershipNo: string | null;
  status: 'ACTIVE' | 'BLOCKED';
  note: string | null;
  watch?: boolean;     // drapeau « à surveiller »
  staffRole?: 'OWNER' | 'ADMIN' | 'STAFF' | null; // rôle back-office (table ClubMember), null = membre simple
  isCoach?: boolean;   // anime des cours (table coaches, liée au compte)
  isReferee?: boolean; // facette juge-arbitre (ClubMembership.isReferee) — toujours peuplé par listMembers
  since?: string;
  // --- enrichissements liste (additifs, cf. listMembers) ---
  avatarUrl?: string | null;
  level?: UserLevel | null;              // niveau padel (null si pas de rating / système désactivé)
  hasActiveSubscription?: boolean;
  subscriptionPlan?: string | null;      // nom de la formule d'abonnement club active
  subscription?: MemberSubscription | null; // abo actif complet (cycle de vie sur la ligne, contexte abonnés)
  hasActivePackage?: boolean;            // carnet / porte-monnaie encore utilisable
  lastSeenAt?: string | null;            // dernière réservation confirmée passée (ISO), null si aucune
}

export interface MemberNote {
  id: string;
  body: string;
  createdAt: string;
  author: { firstName: string; lastName: string } | null;
}

// Passif d'un joueur dans un club (admin) — montants en strings décimales ("36.00").
export interface MemberHistoryReservation {
  id: string;
  status: 'PENDING' | 'CONFIRMED' | 'CANCELLED';
  type: 'COURT' | 'COACHING' | 'TOURNAMENT' | 'EVENT';
  startTime: string;
  endTime: string;
  cancelledAt: string | null;
  lateCancel: boolean;
  resourceName: string;
  sportKey: string | null;
  isOrganizer: boolean;
  attributedAmount: string;
  dueAmount: string;
  participants: Array<{ userId: string; firstName: string; lastName: string; isOrganizer: boolean }>;
  match: { winningTeam: number | null; myTeam: number | null; sets: [number, number][]; competitive: boolean } | null;
}

// Entrée fusionnée de l'agenda à venir (résa/tournoi/event/cours), tri asc, cap 5.
export interface MemberUpcomingEntry {
  kind: 'reservation' | 'tournament' | 'event' | 'lesson';
  id: string;
  title: string;
  startTime: string;
  status: string | null;
}

export interface MemberHistory {
  member: {
    userId: string; firstName: string; lastName: string; pseudo: string | null; email: string;
    phone: string | null; avatarUrl: string | null;
    isSubscriber: boolean; membershipNo: string | null;
    status: 'ACTIVE' | 'BLOCKED'; watch: boolean; hasActivePackage: boolean; since: string;
    membershipId: string;
    birthDate: string | null; sex: Sex | null;
    address: string | null; postalCode: string | null; city: string | null;
    staffRole: 'OWNER' | 'ADMIN' | 'STAFF' | null;
    isCoach: boolean; isReferee: boolean;
    isOrganizer: boolean;
    note: string | null;
  };
  reservations: MemberHistoryReservation[];
  counts: { total: number; confirmed: number; cancelled: number; lateCancelled: number; noShow: number; upcoming: number; noShowCharged: number };
  noShowChargedLastAt: string | null;
  heatmap: number[][];
  favorites: { resource: { name: string; count: number } | null; sportKey: string | null; weekday: number | null };
  finance: {
    totalSpent: string; averageBasket: string; outstanding: string;
    paymentsByMethod: Record<string, string>;
    revenueByMonth: Array<{ month: string; net: string }>;
    prepaid: {
      balances: Array<{
        id: string; kind: 'ENTRIES' | 'WALLET'; name: string;
        creditsRemaining: number | null; amountRemaining: string | null;
        purchasedAt: string; expiresAt: string | null;
      }>;
      consumption: Array<{ at: string; method: string; amount: string; packageName: string }>;
    };
  };
  /** Le niveau du membre et son bilan — **le même que celui que le joueur lit sur son profil**
   *  (`playerRecord` côté serveur, 2026-09-12) : mêmes chiffres, tous clubs, et rendus par les
   *  mêmes composants (`PlayerStatsBilan`, `LevelCurve`, `PlayerPeers`). */
  game: {
    sportKey: string;
    level: number | null; tier: string | null; isProvisional: boolean;
    levelPoints: RatingPoint[];
    stats: PlayerAggregate;
  };
  loyalty: {
    firstVisitAt: string | null; lastVisitAt: string | null; daysSinceLastVisit: number | null;
    tenureDays: number; playsPerMonth: number; cancellationRate: number; atRisk: boolean;
  };
  upcoming: MemberUpcomingEntry[];
  subscription: {
    id: string; planId: string; planName: string; expiresAt: string;
    periodPriceSnapshot: string; periodMonths: number; billingMode: BillingMode;
    commitmentEndsAt: string | null; cancelAt: string | null; freeExitSince: string | null;
    /** Borne d'arrêt calculée par le SERVEUR — jamais recalculée côté client. */
    cancelFloor: string; sportKeys: string[];
  } | null;
}

export interface PlayerMembership {
  clubId: string;
  slug: string;
  isSubscriber: boolean;
  status: 'ACTIVE' | 'BLOCKED';
  isFavorite: boolean;
  club: ClubSummary;
}

/**
 * ⚠️ `email` est FACULTATIF, et ce qu'on met à la place dépend du TÉLÉPHONE (cf.
 * `createMember`) : avec un téléphone c'est un **invité** du comptoir, sans rien c'est un
 * **licencié importé**. Les deux adresses sont de synthèse et refusées au transport.
 * ⚠️ `sex` reste optionnel mais vaut d'être posé : sans lui, le joueur se verra refuser
 * l'entrée d'une partie Féminine ou Mixte, sans que le caissier puisse l'expliquer.
 */
export type CreateMemberBody = { firstName: string; lastName: string; email?: string; phone?: string; membershipNo?: string; sex?: 'MALE' | 'FEMALE' };
export type UpdateMemberBody = Partial<{
  isSubscriber: boolean; membershipNo: string | null; status: 'ACTIVE' | 'BLOCKED'; note: string | null;
  phone: string | null; firstName: string; lastName: string; pseudo: string | null;
  birthDate: string | null; sex: Sex | null;
  address: string | null; postalCode: string | null; city: string | null;
}>;

// Plages d'heures creuses par jour (weekday Luxon 1=lundi..7=dimanche), plusieurs
// plages possibles par jour, précision à la minute. Hors plage (ou jour absent) = heures pleines.
export type OffPeakRange = { start: number; startMin?: number; end: number; endMin?: number };
export type OffPeakHours = Record<number, Array<OffPeakRange>>;

export interface CourtSponsor {
  name: string;
  logoUrl: string;
  linkUrl: string | null;
}

export interface PublicResource {
  id: string;
  name: string;
  attributes: { surface?: string; coverage?: 'indoor' | 'outdoor' | 'semi'; lighting?: boolean } & Record<string, unknown>;
  price: string;
  offPeakPrice: string | null;
  openHour: number;
  closeHour: number;
  photoUrl: string | null;
  description: string | null;
  sponsor: CourtSponsor | null;
  club: { slug: string; name: string; timezone: string; status: string; accentColor: string };
  clubSport: { durationsMin: number[]; sport: { key: string; name: string; resourceNoun: string; defaultDurationsMin: number[] } };
}

/** Une ligne de la galerie « Nos installations » (/club) — un terrain, avec ou sans fiche. */
export interface CourtGalleryItem {
  id: string;
  name: string;
  attributes: { surface?: string; coverage?: 'indoor' | 'outdoor' | 'semi'; lighting?: boolean } & Record<string, unknown>;
  price: string;
  offPeakPrice: string | null;
  photoUrl: string | null;
  description: string | null;
  sponsor: CourtSponsor | null;
  sport: { key: string; name: string };
}

export interface TimeSlot {
  startTime: string;
  endTime: string;
  available: boolean;
  price: string;    // prix du créneau (tarif creux si entièrement en heures creuses)
  offPeak: boolean; // true si le créneau est ENTIÈREMENT en heures creuses
  originalPrice?: string; // prix avant promo (présent si remisé)
  promoName?: string;     // nom de la promo (présent si remisé)
}

export interface ClubAvailability {
  resource: {
    id: string;
    name: string;
    attributes: { surface?: string; format?: string; coverage?: 'indoor' | 'outdoor' | 'semi'; lighting?: boolean } & Record<string, unknown>;
    price: string;
    offPeakPrice: string | null;
    sport: { key: string; name: string };
    clubSportId: string;
    hasProfile: boolean; // fiche vitrine (photo/description/partenaire) — booléen seulement, jamais le contenu
  };
  slots: TimeSlot[];
}

export interface ReservationParticipant {
  id: string;
  userId: string;
  isOrganizer: boolean;
  share: string;
}

export interface Reservation {
  id: string;
  resourceId: string;
  userId: string;
  startTime: string;
  endTime: string;
  status: 'PENDING' | 'CONFIRMED' | 'CANCELLED';
  visibility?: 'PRIVATE' | 'PUBLIC';
  totalPrice: string;
  createdAt: string;
  participants?: ReservationParticipant[];
}

/** Réponse de DELETE /reservations/:id — Reservation + remboursements auto effectués. */
export interface CancelledWithRefund extends Reservation {
  refunded?: Array<{ paymentId: string; amount: string; method: PaymentMethod }>;
}

export interface HoldParams {
  resourceId: string;
  startTime: string;
  endTime: string;
  partnerUserIds?: string[];
  visibility?: 'PRIVATE' | 'PUBLIC';
  targetLevelMin?: number | null;
  targetLevelMax?: number | null;
}

/** Place ciblée au moment de rejoindre une partie ouverte (tap sur une place libre). */
export type JoinTarget = { team: 1 | 2; slot: number };

export interface OpenMatchPlayer {
  userId: string;
  firstName: string;
  lastName: string;
  pseudo?: string | null;
  avatarUrl: string | null;
  isOrganizer: boolean;
  level?: UserLevel | null;
  team?: 1 | 2 | null;
  slot?: number | null; // place au sein de l'équipe (0=G, 1=D), concrète en padel
  playingSide?: PlayingSide | null; // côté DÉCLARÉ au profil — informatif, ne place personne
}

export type OpenMatchGender = 'WOMEN' | 'MIXED';

export interface OpenMatch {
  /** Fiche d'UNE partie seulement, et pour ses joueurs : absent des listes. */
  access?: DoorAccess | null;
  id: string;
  resourceName: string;
  startTime: string;
  endTime: string;
  maxPlayers: number;
  pricePerPlayer: string; // part d'un joueur, en euros — calculée par le serveur, jamais par le client
  /** Ce qu'un arrivant devrait RÉELLEMENT régler, en centimes — plafonné au reste dû du
   *  terrain (0 si déjà soldé) ET diminué de ce que l'abonnement du viewer couvre. Jamais
   *  recalculé côté client. */
  amountDueCents?: number;
  /** Part de `pricePerPlayer` absorbée par l'abonnement du viewer, en centimes (0 = aucun).
   *  Sert à DIRE pourquoi il n'y a rien à régler — jamais à recalculer le montant. */
  subscriptionCoversCents?: number;
  spotsLeft: number;
  full: boolean;
  viewerIsParticipant: boolean;
  viewerIsOrganizer: boolean;
  players: OpenMatchPlayer[];
  targetLevelMin?: number | null;
  targetLevelMax?: number | null;
  competitive?: boolean; // Amicale (false) / Classée (true) ; défaut true si absent
  gender?: OpenMatchGender | null; // Féminine / Mixte ; null = ouverte à tous
  lastMessageAt: string | null;
  sport?: { key: string; name: string }; // toujours peuplé par le backend (parties padel)
  unreadCount: number;
  messageCount: number; // total de messages non supprimés (affiché sur « Discuter »)
  cardVersion?: string; // hash d'état de la carte OG — versionne l'URL de partage (?s=) et l'og:image
}

export interface OpenMatchMessage {
  id: string;
  author: { userId: string; firstName: string; lastName: string; avatarUrl: string | null; pseudo?: string | null };
  body: string;
  imageUrl: string | null;
  createdAt: string;
  deleted: boolean;
  edited: boolean;
}

/** Fil d'une partie + droit d'écriture. `canWrite: false` = fil ARCHIVÉ (partie annulée ou
 *  redevenue privée) : on relit, on ne poste plus. Le serveur en est seul juge — le client ne
 *  le redéduit jamais d'une date ou d'un statut, sous peine de diverger de la garde réelle.
 *  ⚠️ Porte aussi son propre CONTEXTE (titre, fuseau, droit de modérer) depuis le 2026-09-06 :
 *  ni la feuille ni le futur volet de la boîte de réception n'ont à le recevoir en props pour
 *  un fil d'un club qu'ils ne connaissent pas déjà. */
export interface OpenMatchThread {
  messages: OpenMatchMessage[];
  canWrite: boolean;
  canModerate: boolean;
  resourceName: string;
  startTime: string;
  timezone: string;
}

export interface MatchAlert {
  id: string;
  recurring: boolean;
  windowStart: string | null; // ISO UTC ; présent seulement si ponctuelle
  windowEnd: string | null;
  daysOfWeek: number[]; // 1=lundi..7=dimanche ; présent seulement si récurrente
  fromHm: string | null; // "HH:mm" ; présent seulement si récurrente
  toHm: string | null;
  endsAt: string | null; // ISO UTC ; optionnel, seulement si récurrente
  targetLevelMin: number | null; // fourchette de niveau optionnelle (null = « à mon niveau »)
  targetLevelMax: number | null;
}

export type CreateMatchAlertBody =
  | { date: string; from: string; to: string; targetLevelMin?: number | null; targetLevelMax?: number | null }
  | { recurring: true; daysOfWeek: number[]; from: string; to: string; endsAt?: string | null; targetLevelMin?: number | null; targetLevelMax?: number | null };

/**
 * Alerte « un créneau s'est libéré » — même forme que MatchAlert, SANS fourchette de niveau :
 * on achète un terrain, on ne rejoint pas des gens. Portée tous sports.
 */
export interface SlotAlert {
  id: string;
  recurring: boolean;
  windowStart: string | null; // ISO UTC ; présent seulement si ponctuelle
  windowEnd: string | null;
  daysOfWeek: number[];       // 1=lundi..7=dimanche ; présent seulement si récurrente
  fromHm: string | null;      // "HH:mm" ; présent seulement si récurrente
  toHm: string | null;
  endsAt: string | null;      // ISO UTC ; optionnel, seulement si récurrente
}

export type CreateSlotAlertBody =
  | { date: string; from: string; to: string }
  | { recurring: true; daysOfWeek: number[]; from: string; to: string; endsAt?: string | null };

export interface CreateClubBody {
  name: string;
  slug?: string;
  address?: string;
  city?: string;
  timezone?: string;
  siret: string;      // requis en self-service (/clubs/new)
  ownerPhone: string; // requis en self-service (/clubs/new)
  acceptSaasTerms: boolean; // case CGV Palova + annexe DPA obligatoire, cf. spec conformité légale
}

export interface RegisterBody {
  email: string;
  password: string;
  firstName: string;
  lastName: string;
  phone?: string;
  preferredSportId?: string;
  playingSide?: PlayingSide; // côté de jeu, demandé en contexte padel seulement
  acceptTerms: boolean; // case CGU + confidentialité obligatoire, cf. spec conformité légale
}

export interface AuthResponse {
  token: string;
  user: { id: string; email: string; firstName: string; lastName: string; isSuperAdmin: boolean };
  // Clubs gérés par le compte — posés par le serveur pour que `finishAuth` route sans repasser
  // par un 2e aller-retour (`getMyClubs`), qui coûtait un aller-retour réseau de plus à la connexion.
  memberships: ManagedClub[];
}

// Réponse d'inscription : aucun token, le compte attend la validation par code email.
export interface RegisterPending {
  pendingVerification: true;
  email: string;
  devCode?: string; // présent uniquement en dev (sans SMTP)
}

export interface ClubAdminDetail {
  id: string;
  slug: string;
  name: string;
  description: string | null;
  address: string;
  city: string | null;
  country: string | null;
  timezone: string;
  logoUrl: string | null;
  logoWideUrl: string | null;
  logoWideDarkUrl: string | null;
  coverImageUrl: string | null;
  accentColor: string;
  defaultThemeMode: string;
  /** Personnalisation visuelle du club (catalogues fermés, cf. lib/theme/theme.ts). */
  backgroundTint: string;
  titleFont: string;
  tagline: string | null;
  status: string;
  /** Le club a publié son site (décision du club). Distinct de `listedInDirectory`, qui ne
   *  concerne que l'annuaire : non publié, le site n'est pas ouvert du tout au public. */
  sitePublished: boolean;
  /** Page servie quand le site est fermé : motif, et les deux textes que le club a retouchés
   *  (NULL = les textes du motif, cf. `lib/access/closedSite.ts`). */
  closedReason: string;
  closedBadge: string | null;
  closedMessage: string | null;
  listedInDirectory: boolean;
  showPlatformLinks: boolean;
  warnOtherClubBookings: boolean;
  listTournamentsNationally: boolean;
  listOpenMatchesNationally?: boolean; // additif (parties ouvertes sur la vitrine palova.fr)
  showOffersPublicly: boolean;
  publicBookingDays: number;
  memberBookingDays: number;
  bookingReleaseMode: BookingReleaseMode;
  publicReleaseHour: number;
  memberReleaseHour: number;
  offPeakHours: OffPeakHours | null;
  // Horaires d ouverture par jour de semaine (1=lundi..7=dimanche). null = rien de reglé.
  weeklyHours: WeeklyHours | null;
  bookingQuotas: BookingQuotas | null;
  playerChangeCutoffHours: number;
  cancellationCutoffHours: number;
  showOtherClubsReservations: boolean;
  refundOnCancelWithinCutoff: boolean;
  matchLeaveRefund: 'ALWAYS' | 'WITHIN_CUTOFF';
  stripeAccountId: string | null;
  stripeAccountStatus: 'NONE' | 'PENDING' | 'ACTIVE' | 'RESTRICTED';
  requireOnlinePayment: boolean;
  requireCardFingerprint: boolean;
  quickPaymentMethods: PaymentMethod[];
  /** Moyens nommés par le club (« Chèque vacances »…) — encaissés en OTHER + note. */
  customPaymentMethods?: string[];
  payAtClubOnly?: boolean;
  /** Email au club à chaque nouvelle pré-inscription (option, éteinte par défaut). */
  preRegistrationEmail?: boolean;
  /** Adresse de contact publique du club (Page club) — destinataire des emails de pré-inscription, repli `legalEmail`. */
  contactEmail?: string | null;
  vatEnabled?: boolean;
  clubHouseSections?: ClubHouseSectionSetting[] | null;
  clubHouseKioskSeconds?: number;
  levelSystemEnabled: boolean;
  legalEntityName: string | null;
  legalForm: string | null;
  siret: string | null;
  /** Raison sociale renvoyée par l'API d'État à la création — pré-remplit `legalEntityName`
   *  dans le wizard. `null` si l'API était injoignable ce jour-là. Jamais écrite par le club. */
  siretLegalName: string | null;
  vatNumber: string | null;
  legalRepresentative: string | null;
  legalEmail: string | null;
  legalPhone: string | null;
  mediatorName: string | null;
  mediatorUrl: string | null;
}

/** Statut d'avancement du paramétrage (guide de démarrage), dérivé de l'état réel. */
export interface OnboardingStatus {
  hasLogo: boolean;
  sportsCount: number;
  resourcesCount: number;
  hasPresentation: boolean;
  stripeStatus: 'NONE' | 'PENDING' | 'ACTIVE' | 'RESTRICTED';
  offersCount: number;
  eventsCount: number;
  hasLegalInfo: boolean;
}

// --- Contenu club (pages légales/offres + FAQ) ---

export type ClubPageKind = 'CGV' | 'MENTIONS_LEGALES' | 'CONFIDENTIALITE' | 'OFFRES';

export interface PublicClubPage {
  kind: ClubPageKind;
  bodyMarkdown: string;
  updatedAt: string | null;
  isFallback?: boolean;
}

export interface FaqEntry { id: string; category: string; question: string; answer: string }
export interface PublicClubFaq {
  socle: FaqEntry[];
  custom: { id: string; category: string | null; question: string; answer: string }[];
}

export interface AdminClubPage {
  kind: ClubPageKind;
  bodyMarkdown: string;
  published: boolean;
  source: 'TEMPLATE' | 'CUSTOM';
  updatedAt: string;
}

export interface AdminFaqItem {
  id: string;
  question: string;
  answerMarkdown: string;
  category: string | null;
  sortOrder: number;
  published: boolean;
}

export type PutPageBody = { bodyMarkdown: string; published?: boolean };
export type FaqItemBody = Partial<{ question: string; answerMarkdown: string; category: string | null; published: boolean }>;

export type SocleAdminState = 'PALOVA' | 'CLUB' | 'MASQUEE' | 'A_REMPLIR';
export interface AdminSocleFaqEntry { id: string; category: string; question: string; answer: string; state: SocleAdminState }

// Quotas de réservations COURT par joueur (réglage club, null = désactivé).
// UPCOMING = résas à venir simultanées ; WEEKLY = semaine calendaire lun-dim.
// Limite null = illimité, 0 = bloqué.
export interface QuotaLimits { peak: number | null; offPeak: number | null }
export interface BookingQuotas {
  model: 'UPCOMING' | 'WEEKLY';
  subscriber: QuotaLimits;
  nonSubscriber: QuotaLimits;
}

// État du quota du joueur (compteur « 3/5 »). Une classe à null = illimitée (non affichée) ;
// l'objet entier est null si le club n'a pas de quotas ou si toutes les limites sont illimitées.
export interface QuotaCount { used: number; limit: number }
export interface MyQuotaStatus {
  model: 'UPCOMING' | 'WEEKLY';
  peak: QuotaCount | null;
  offPeak: QuotaCount | null;
}

export type UpdateClubBody = Partial<{
  name: string;
  description: string;
  address: string;
  city: string;
  timezone: string;
  logoUrl: string;
  coverImageUrl: string | null;
  accentColor: string;
  defaultThemeMode: string;
  backgroundTint: string;
  titleFont: string;
  tagline: string | null;
  /** ⚠️ Absent de `buildUpdateBody` à dessein : la publication s'écrit IMMÉDIATEMENT, hors du
   *  brouillon différé de /admin/settings. L'y mettre ferait clignoter `isDirty` après chaque
   *  bascule (même piège que `groupChatEnabled`). */
  sitePublished: boolean;
  /** Page servie quand le site est fermé : motif, et les deux textes que le club a retouchés
   *  (NULL = les textes du motif, cf. `lib/access/closedSite.ts`). */
  closedReason: string;
  closedBadge: string | null;
  closedMessage: string | null;
  listedInDirectory: boolean;
  showPlatformLinks: boolean;
  warnOtherClubBookings: boolean;
  listTournamentsNationally: boolean;
  listOpenMatchesNationally: boolean;
  showOffersPublicly: boolean;
  publicBookingDays: number;
  memberBookingDays: number;
  bookingReleaseMode: BookingReleaseMode;
  publicReleaseHour: number;
  memberReleaseHour: number;
  offPeakHours: OffPeakHours | null;
  // Horaires d ouverture par jour de semaine (1=lundi..7=dimanche). null = rien de reglé.
  weeklyHours: WeeklyHours | null;
  bookingQuotas: BookingQuotas | null;
  playerChangeCutoffHours: number;
  cancellationCutoffHours: number;
  showOtherClubsReservations: boolean;
  refundOnCancelWithinCutoff: boolean;
  matchLeaveRefund: 'ALWAYS' | 'WITHIN_CUTOFF';
  requireOnlinePayment: boolean;
  requireCardFingerprint: boolean;
  quickPaymentMethods: PaymentMethod[];
  customPaymentMethods: string[];
  payAtClubOnly: boolean;
  preRegistrationEmail: boolean;
  vatEnabled: boolean;
  clubHouseSections: ClubHouseSectionSetting[] | null;
  clubHouseKioskSeconds: number;
  levelSystemEnabled: boolean;
  legalEntityName: string;
  legalForm: string;
  siret: string;
  vatNumber: string;
  legalRepresentative: string;
  legalEmail: string;
  legalPhone: string;
  mediatorName: string;
  mediatorUrl: string;
}>;

// --- Types back-office ---

/** Ce qui retient un sport activé. Tout à zéro = il peut être retiré. */
export interface ClubSportBlockers {
  resources: number;
  tournaments: number;
  events: number;
  series: number;
}

export interface AdminClubSport {
  id: string;
  slotStepMin: number | null;
  durationsMin: number[];
  sport: { id: string; key: string; name: string; resourceNoun: string; defaultDurationsMin: number[]; surfaces: string[]; hasLighting: boolean };
  // Servis par le serveur (jamais recalculés ici : le client ne voit ni les tournois, ni les
  // events, ni les séries de ce sport). Optionnels le temps qu'une réponse ancienne circule.
  removable?: boolean;
  blockers?: ClubSportBlockers;
}

/** Ligne de lot pour PUT /admin/sports — un sport ajouté ou dont les durées ont changé. */
export interface SportsBatchItem {
  sportId: string;
  durationsMin: number[];
}

export interface AdminResource {
  id: string;
  name: string;
  attributes: { surface?: string; format?: string; coverage?: 'indoor' | 'outdoor' | 'semi'; lighting?: boolean } & Record<string, unknown>;
  isActive: boolean;
  price: string;
  offPeakPrice: string | null;
  openHour: number;   // hérité : plus lu par la grille, conservé le temps du nettoyage
  closeHour: number;  // idem
  slotStepMin: number | null;
  /** Horaires propres à CE terrain ; null = il suit ceux du club. */
  weeklyHours: WeeklyHours | null;
  photoUrl: string | null;
  description: string | null;
  sponsorId: string | null;
  clubSport: { id: string; slotStepMin: number | null; durationsMin: number[]; sport: { key: string; name: string; resourceNoun: string; defaultSlotStepMin: number; defaultDurationsMin: number[]; surfaces: string[]; hasLighting: boolean; soldWhole?: boolean } };
}

export interface CreateResourceBody {
  clubSportId: string;
  name: string;
  attributes?: Record<string, unknown>;
  price: number;
  offPeakPrice?: number | null;
  openHour?: number;
  closeHour?: number;
  slotStepMin?: number | null;
}

export type UpdateResourceBody = Partial<Omit<CreateResourceBody, 'clubSportId'>> & {
  description?: string | null;
  sponsorId?: string | null;
  photoUrl?: string | null;
  /** Objet = horaires propres au terrain ; `null` = revenir à ceux du club ; absent = ne pas toucher. */
  weeklyHours?: WeeklyHours | null;
};

export interface AdminReservationFilters {
  date?: string;
  resourceId?: string;
  status?: 'PENDING' | 'CONFIRMED' | 'CANCELLED';
}

/** Un joueur posé par le comptoir : un compte existant (userId), ou un invité à créer. */
export type AdminPlayerRef = string | { newMember: { firstName: string; lastName: string; email?: string; phone?: string } };

export interface CreateReservationBody {
  /** Simple ou double (tennis, badminton, pickleball) ; absent = défaut du sport. */
  playFormat?: 'SINGLE' | 'DOUBLE';
  /**
   * Les terrains visés. Un tournoi sur six courts est UN geste, plus six saisies.
   * ⚠️ `resourceId` reste accepté par le serveur (repli à un élément), mais tout appelant neuf
   * passe par `resourceIds` : deux chemins d'écriture finiraient par diverger.
   */
  resourceIds?: string[];
  resourceId?: string;
  date: string;       // YYYY-MM-DD
  startTime: string;  // HH:mm
  endTime: string;    // HH:mm
  type: ReservationType;
  title?: string;
  /** Note interne — l'équipe du club seulement, jamais un DTO public. */
  notes?: string;
  /** Titulaire (place 0). Remplace `memberUserId`, que le serveur garde en repli. */
  holder?: AdminPlayerRef;
  /** Les autres places du terrain. */
  players?: AdminPlayerRef[];
  memberUserId?: string;
  price?: number;
  /** Créneau OFFERT : 0 € DÉCIDÉ + motif écrit dans la note interne. Exclusif avec `price`. */
  free?: { reason: string };
  /** Prévenir les joueurs posés. Défaut serveur : true. */
  notify?: boolean;
  /**
   * Ouvrir les places restantes dans la foulée : le créneau naît partie ouverte.
   * ⚠️ Exige un titulaire et un seul terrain — sans organisateur, une partie ouverte n'a ni
   * hôte ni clé de répartition du prix (le serveur refuse en `OPEN_MATCH_NEEDS_HOLDER`).
   */
  openMatch?: {
    targetLevelMin?: number | null;
    targetLevelMax?: number | null;
    matchGender?: OpenMatchGender | null;
    competitive?: boolean;
  };
  // Cours (Lot 2) — paramètres optionnels si type=COACHING
  lessonParams?: { coachId: string; capacity: number; lessonKind: 'INDIVIDUAL' | 'COLLECTIVE'; allowSelfEnroll: boolean };
}

/**
 * Le compte rendu d'une création, mono comme multi.
 *
 * ⚠️ UNE seule forme de réponse quel que soit le nombre de terrains : deux formes selon le cas
 * seraient un piège pour le prochain appelant. Le succès PARTIEL est rendu — quatre terrains
 * posés, deux déjà vendus — et jamais silencieux.
 * ⚠️ Rien de créé n'est pas un succès : le serveur répond alors 409, pas un 201 vide.
 * ⚠️ `skipped` est la forme PARTAGÉE avec les terrains bloqués d'une épreuve, et c'est le même
 * composant qui l'affiche (`CourtBlocksConflicts`).
 */
export interface CreateReservationResult {
  /**
   * ⚠️ Chaque créneau créé porte ce que la création n'a PAS pu faire, sans pour autant se
   * défaire : un joueur refusé (capacité, genre) et l'ouverture des places refusée (créneau
   * passé, sport sans parties ouvertes, roster incompatible). Rendu, jamais tu — le comptoir a
   * le joueur en face de lui.
   */
  created: Array<ClubReservation & {
    rejectedPlayers?: Array<{ userId: string; reason: string }>;
    openMatchError?: string | null;
  }>;
  skipped: CourtBlockConflict[];
}

export interface RescheduleReservationBody {
  resourceId: string;
  date: string;       // YYYY-MM-DD
  startTime: string;  // HH:mm
  endTime: string;    // HH:mm
}

export type PaymentMethod = 'CASH' | 'CARD' | 'TRANSFER' | 'ONLINE' | 'OTHER' | 'VOUCHER' | 'CHEQUE' | 'CLUB' | 'PACK_CREDIT' | 'WALLET' | 'MEMBER' | 'SUBSCRIPTION';
export type PackageKind = 'ENTRIES' | 'WALLET';
export type VoucherStatus = 'PENDING_REIMBURSEMENT' | 'REIMBURSED';

export type PaymentStatus = 'PENDING' | 'AUTHORIZED' | 'CAPTURED' | 'FAILED' | 'REFUNDED' | 'PARTIALLY_REFUNDED';

export interface Payment {
  id: string;
  amount: string;
  method: PaymentMethod;
  /** Joueur (participant) auquel le paiement est attribué ; null = réservation entière / place anonyme. */
  participantId?: string | null;
  payerName: string | null;
  note: string | null;
  voucherRef: string | null;
  voucherIssuer: string | null;
  voucherStatus: VoucherStatus | null;
  createdAt: string;
  /** Statut du paiement (présent depuis la feature payments-foundations). */
  status?: PaymentStatus;
  /** Montant déjà remboursé, string décimale (ex. "13.00"). */
  refundedAmount?: string;
  /** Numéro de reçu séquentiel, null si non encore attribué. */
  receiptNo?: number | null;
}

export interface Refund {
  id: string;
  paymentId: string;
  clubId: string;
  /** Montant remboursé, string décimale (ex. "13.00") — l'API sérialise le Decimal Prisma. */
  amount: string;
  reason: string | null;
  method: PaymentMethod;
  createdAt: string;
}

export interface AddPaymentBody {
  amount: number;
  method?: PaymentMethod;
  payerName?: string;
  note?: string;
  sourcePackageId?: string;
  voucherRef?: string;
  voucherIssuer?: string;
  participantId?: string; // attribue l'encaissement à un joueur précis de la résa
  /** Montant tapé au comptoir au-delà de la part du joueur — le serveur plafonne au terrain. */
  overShare?: boolean;
}

export type SubscriptionBenefit = 'INCLUDED' | 'DISCOUNT';
/** PAST_DUE = facture impayée, relances Stripe en cours. Statut d'ALERTE, pas un verrou :
 *  la couverture dépend de la date, pas de lui. */
export type SubscriptionStatus = 'ACTIVE' | 'PAST_DUE' | 'CANCELLED';
/** ONE_OFF = période réglée en une fois (caisse ET en ligne) ; RECURRING = prélèvement
 *  reconduit par Stripe, souscription en ligne UNIQUEMENT. */
export type BillingMode = 'ONE_OFF' | 'RECURRING';

export interface SubscriptionPlan {
  counterSellable?: boolean;
  id: string;
  /** Vendu sur demande acceptée par le club, payé au comptoir. */
  preRegistration?: boolean;
  name: string;
  description: string | null;
  imageUrl: string | null;
  sportKeys: string[];
  billingMode: BillingMode;
  periodPrice: string;         // Decimal sérialisé — prix d'UNE période
  /** Ce qu'on encaisse si on vend AUJOURD'HUI (prorata de saison compris) — calculé par le serveur. */
  priceNow?: string;
  /** Saison entamée : false = prix plein, true = au prorata. */
  prorateSeason?: boolean;
  periodMonths: number;        // durée d'une période (1, 3, 12…)
  commitmentMonths: number;    // 0 = sans engagement (toujours 0 en ONE_OFF)
  fixedStartAt: string | null; // saison à dates fixes : les deux bornes, ou aucune
  fixedEndAt: string | null;
  saleOpensAt: string | null;  // fenêtre de commercialisation
  saleClosesAt: string | null;
  offPeakOnly: boolean;
  benefit: SubscriptionBenefit;
  discountPercent: number | null;
  dailyCap: number | null;
  weeklyCap: number | null;
  isActive: boolean;
  createdAt: string;
}

export interface Subscription {
  id: string;
  planId: string;
  status: SubscriptionStatus;
  startedAt: string;
  expiresAt: string;
  periodPriceSnapshot: string;
  billingMode: BillingMode;
  periodMonths: number;
  commitmentEndsAt: string | null;
  cancelAt: string | null;
  freeExitSince: string | null;
  sportKeys: string[];
  offPeakOnly: boolean;
  benefit: SubscriptionBenefit;
  discountPercent: number | null;
  dailyCap: number | null;
  weeklyCap: number | null;
  /** Date la plus proche à laquelle l'arrêt peut prendre effet — calculée par le SERVEUR.
   *  Ne jamais la recalculer côté client : la sortie libre (art. L215-1) l'efface. */
  cancelFloor: string;
  plan: { name: string };
}

export type CreateSubscriptionPlanBody = {
  preRegistration?: boolean;
  name: string; description?: string | null; sportKeys: string[];
  billingMode: BillingMode; periodPrice: number; periodMonths: number; commitmentMonths: number;
  fixedStartAt?: string | null; fixedEndAt?: string | null;
  saleOpensAt?: string | null;  saleClosesAt?: string | null;
  prorateSeason?: boolean;
  offPeakOnly?: boolean; benefit: SubscriptionBenefit; discountPercent?: number | null;
  dailyCap?: number | null; weeklyCap?: number | null;
};
export type UpdateSubscriptionPlanBody = Partial<CreateSubscriptionPlanBody & { isActive: boolean; imageUrl: string | null }>;
export interface SellSubscriptionBody {
  note?: string;
  planId: string; method?: PaymentMethod; payerName?: string; voucherRef?: string; voucherIssuer?: string;
}

// --- Pilotage /admin/abonnes ---
export interface SubscriberRow {
  periodMonths?: number;
  id: string;
  user: { id: string; firstName: string; lastName: string; avatarUrl: string | null };
  planId: string;
  planName: string;
  status: SubscriptionStatus;
  startedAt: string;
  expiresAt: string;
  periodPriceSnapshot: string;
  sportKeys: string[];
  billingMode: BillingMode;
  commitmentEndsAt: string | null;
  cancelAt: string | null;
  /** Posée quand une échéance de reconduction est passée sans avis (art. L215-1) :
   *  l'engagement n'est alors plus opposable. */
  freeExitSince: string | null;
  /** Date la plus proche à laquelle l'arrêt peut prendre effet, calculée par le SERVEUR.
   *  Ne jamais la recalculer côté client. */
  cancelFloor: string;
}
export interface SubscriptionPlanSummary {
  periodMonths?: number;
  monthlyRevenueCents?: number;
  id: string; name: string; periodPrice: string; benefit: SubscriptionBenefit;
  discountPercent: number | null; sportKeys: string[]; isActive: boolean; activeCount: number;
}
export interface SubscriptionOverview {
  kpis: { activeCount: number; monthlyRevenueCents: number; expiringSoonCount: number };
  plans: SubscriptionPlanSummary[];
  subscribers: SubscriberRow[];
}
export interface RenewSubscriptionBody { method?: PaymentMethod; payerName?: string; voucherRef?: string; voucherIssuer?: string; }
export interface ChangeSubscriptionBody extends RenewSubscriptionBody { planId: string; }

export interface PackageTemplate {
  id: string;
  preRegistration?: boolean;
  kind: PackageKind;
  name: string;
  sportKeys: string[];
  description: string | null;
  imageUrl: string | null;
  price: string;
  entriesCount: number | null;
  walletAmount: string | null;
  validityDays: number | null;
  isActive: boolean;
  createdAt: string;
  /** Pouls de ventes (agrégat serveur). Absent des vieux payloads → optionnel. */
  stats?: { soldCount: number; activeCount: number; outstandingAmount: string };
}

export interface Promotion {
  id: string;
  clubId?: string;
  name: string;
  startDate: string;   // 'YYYY-MM-DD'
  endDate: string;     // 'YYYY-MM-DD'
  windowStart: number | null; // minutes depuis minuit
  windowEnd: number | null;
  kind: 'PERCENT' | 'FIXED';
  percentOff: number | null;
  fixedPrice: string | null;  // Decimal sérialisé (euros)
  enabled: boolean;
  resourceIds: string[];
  createdAt: string;
}
export type CreatePromotionBody = {
  name: string; startDate: string; endDate: string;
  kind: 'PERCENT' | 'FIXED'; percentOff?: number | null; fixedPrice?: number | null;
  windowStart?: number | null; windowEnd?: number | null; enabled?: boolean; resourceIds?: string[];
};
export type UpdatePromotionBody = Partial<CreatePromotionBody>;

export interface MemberPackage {
  id: string;
  kind: PackageKind;
  creditsTotal: number | null;
  creditsRemaining: number | null;
  amountTotal: string | null;
  amountRemaining: string | null;
  purchasedAt: string;
  expiresAt: string | null;
  template: { name: string; sportKeys: string[] };
}

/** Solde actif renvoyé par l'endpoint de masse — porte en plus le userId du joueur. */
export type ActiveMemberPackage = MemberPackage & { userId: string };

// --- Mon Palova : portefeuille cross-club ---
export interface MyWalletClub { slug: string; name: string; accentColor: string }
export interface MyWalletEntry {
  club: MyWalletClub;
  subscriptions: Subscription[];
  packages: MemberPackage[];
}

/** Ce que le retrait de la carte casserait — annoncé au joueur, jamais bloquant. */
export interface MyPaymentMethodBlocking {
  recurringSubscriptions: number;
  fingerprintRequired: boolean;
}

export interface MyPaymentMethod {
  brand: string | null;
  last4: string | null;
  expMonth: number | null;
  expYear: number | null;
  blocking: MyPaymentMethodBlocking;
}

export interface MyPayment {
  id: string;
  date: string;            // ISO
  amountCents: number;
  refundedCents: number;
  method: PaymentMethod;
  status: PaymentStatus;
  label: string;
}

export interface AccountDeletionSummary {
  blockingClubs: string[];
  futureReservations: number;
  activeSubscriptions: number;
  balances: string[];
}

export interface CaissePayment extends Payment {
  reservation: {
    id: string; startTime: string; endTime: string;
    resource: { name: string };
    user: { firstName: string; lastName: string } | null;
  } | null;
  memberPackage: {
    id: string; kind: PackageKind;
    user: { firstName: string; lastName: string };
    template: { name: string };
  } | null;
  // Vente (ou renouvellement) d'un abonnement au comptoir ou en ligne.
  subscriptionSale?: {
    id: string;
    user: { firstName: string; lastName: string };
    plan: { name: string };
  } | null;
  tournamentRegistration?: {
    id: string;
    captain: { firstName: string; lastName: string };
    tournament: { name: string };
  } | null;
  eventRegistration?: {
    id: string;
    user: { firstName: string; lastName: string };
    event: { name: string };
  } | null;
  // Joueur qui a réglé SA part en rejoignant une partie ouverte (Payment.participantId) —
  // distinct de reservation.user (l'organisateur, celui qui a réservé le terrain). Sans ce
  // champ, la caisse attribue à tort tout paiement d'un participant à l'organisateur.
  participant?: { user: { firstName: string; lastName: string } } | null;
}

export interface CaisseSummary {
  refunds?: Refund[];
  refunded?: string;
  date: string;
  totalsByMethod: Partial<Record<PaymentMethod, string>>;
  collected: string;
  payments: CaissePayment[];
}

export interface MonthlySummary {
  year: number;
  month: number;
  /** TOUS les moyens, argent ET prépayé — c'est `isMoneyMethod` qui sépare les deux familles. */
  totalsByMethod: Record<string, string>;
  /** Argent réellement entré, remboursements déduits. */
  collected: string;
  refunded: string;
  byDay: { date: string; net: string }[];
  /**
   * D'où vient l'argent. ⚠️ La somme de `byNature` vaut EXACTEMENT `collected` — elle est
   * calculée par le serveur dans la même passe, jamais re-totalisée côté client.
   * `count` est le nombre de VENTES : un remboursement retranche le montant sans décrémenter
   * le compteur, la vente ayant bien eu lieu.
   */
  byNature: { nature: string; amount: string; count: number }[];
  /** Qui a encaissé. `userId: null` = aucun agent (paiement en ligne). Somme = `collected`. */
  byCollector: { userId: string | null; name: string | null; amount: string; count: number }[];
  /**
   * Ventilation du moyen `OTHER`, sous lequel vivent les moyens que le club a nommés lui-même
   * (le nom est dans `Payment.note`). `note: null` = un « Autre » sans nom.
   */
  customMethods: { note: string | null; amount: string; count: number }[];
  /**
   * Les repères sans lesquels « 91,75 € » ne se lit pas : le mois précédent et le même mois
   * l'an dernier. Chacun porte le seul chiffre comparable — l'encaissé net.
   */
  previous: { collected: string };
  lastYear: { collected: string };
}

/**
 * L'état d'une journée de caisse.
 *
 * ⚠️ `expectedCents` n'est QUE des espèces : carte, virement et en ligne se rapprochent par la
 * banque, pas par le tiroir. ⚠️ Sur une journée close, c'est l'attendu FIGÉ à la signature,
 * jamais un recalcul — un remboursement saisi le lendemain ne doit pas changer l'écart qu'un
 * caissier a signé.
 */
export interface CashSessionEvent {
  id: string;
  kind: 'CLOSE' | 'REOPEN';
  businessDate: string;
  occurredAt: string;
  operatorId: string | null;
  operatorName: string | null;
  note: string | null;
  openingFloatCents: number;
  cashInCents: number | null;
  cashOutCents: number | null;
  expectedCents: number | null;
  countedCents: number | null;
  varianceCents: number | null;
  snapshotComplete: boolean;
}

export interface CashSessionDay {
  version?: number;
  snapshotComplete?: boolean;
  liveCashInCents?: number;
  liveCashOutCents?: number;
  reopenedByUserId?: string | null;
  businessDate: string;
  open: boolean;
  closed: boolean;
  openingFloatCents: number;
  cashInCents: number | null;
  cashOutCents: number | null;
  expectedCents: number | null;
  countedCents: number | null;
  /** `null` tant que rien n'a été compté. Un écart n'est ni une erreur ni un blocage. */
  varianceCents: number | null;
  note: string | null;
  closedAt: string | null;
  openedByUserId: string | null;
  closedByUserId: string | null;
}

/**
 * Ce que le club doit ENCORE, et ce qu'il touchera.
 *
 * ⚠️ `deferredCents` est de l'ARGENT ENCAISSÉ D'AVANCE (produits constatés d'avance), pas la
 * valeur de prestation : un porte-monnaie « 200 € pour 180 € » à moitié consommé pèse 90 €,
 * pas 100 €. `entriesRemaining` et `walletRemainingCents` disent, eux, la prestation due — et
 * ils ne s'additionnent jamais entre eux, l'un compte des entrées et l'autre des euros.
 */
export interface AccountingCommitments {
  prepaid: {
    deferredCents: number;
    entriesRemaining: number;
    walletRemainingCents: number;
    holders: number;
    expiringSoon: { count: number; deferredCents: number };
  };
  recurring: {
    /** Revenu récurrent mensuel. `PAST_DUE` en est exclu : un impayé n'est pas une recette. */
    monthlyCents: number;
    activeCount: number;
    /** Les abonnés à relancer — pas des abonnés perdus. */
    pastDueCount: number;
  };
}

export interface SellPackageBody {
  note?: string;
  templateId: string;
  method?: PaymentMethod;
  payerName?: string;
  voucherRef?: string;
  voucherIssuer?: string;
}

// Recharge d'un solde existant (top-up encaissé) : entrées OU montant selon le kind du solde.
export interface RechargePackageBody {
  addEntries?: number; price?: number; addAmount?: number;
  method?: PaymentMethod; payerName?: string; voucherRef?: string; voucherIssuer?: string;
}
// Correction d'un solde (valeur cible, sans argent) — motif obligatoire (journalisé).
export interface AdjustPackageBody { newCredits?: number; newAmount?: number; reason: string }

export type CreatePackageTemplateBody = {
  kind: PackageKind; name: string; description?: string | null; price: number;
  entriesCount?: number; walletAmount?: number; validityDays?: number | null; sportKeys?: string[];
  preRegistration?: boolean;
};
export type UpdatePackageTemplateBody = Partial<{
  name: string; description: string | null; imageUrl: string | null; price: number;
  validityDays: number | null; isActive: boolean; sportKeys: string[];
  entriesCount: number; walletAmount: number;
}>;

export type AnnouncementKind = 'INFO' | 'OFFER' | 'TOURNAMENT' | 'EVENT';

export interface Announcement {
  id: string;
  title: string;
  body: string;
  linkUrl: string | null;
  imageUrl: string | null;
  kind: AnnouncementKind;
  validUntil: string | null;
  eventAt: string | null;
  isPublished: boolean;
  pinned: boolean;
  sortOrder: number;
  createdAt: string;
  updatedAt: string;
}

export interface ClubPhoto { id: string; url: string; caption: string | null; sortOrder: number; }

export interface ClubPresentation {
  presentationText: string | null;
  coverImageUrl: string | null;
  address: string; city: string | null;
  latitude: number | null; longitude: number | null;
  contactPhone: string | null; contactEmail: string | null;
  openingHoursText: string | null;
  foundedYear: number | null;
  amenities: string[];
  /** Services nommés par le club, hors catalogue — l'icône vient de CUSTOM_AMENITY_ICONS. */
  customAmenities: CustomAmenity[];
  /** Réseaux du club, dans l'ordre du registre (`lib/club/socialLinks`). Absent d'un backend ancien. */
  socialLinks?: SocialLink[];
  photos: ClubPhoto[];
}

export interface CustomAmenity { label: string; icon: string }

export interface PublicPlan {
  id: string; name: string; description: string | null; imageUrl: string | null;
  billingMode: BillingMode; periodPrice: string; periodMonths: number; commitmentMonths: number;
  /** Ce que le joueur paiera aujourd'hui (prorata de saison compris). Absent d'un backend ancien. */
  priceNow?: string;
  fixedStartAt: string | null; fixedEndAt: string | null;
  saleOpensAt: string | null; saleClosesAt: string | null;
  offPeakOnly: boolean; benefit: 'INCLUDED' | 'DISCOUNT'; discountPercent: number | null;
  dailyCap: number | null; weeklyCap: number | null; sportKeys: string[];
  /** Sur pré-inscription : « Demander l'inscription » au lieu de « Souscrire ». Absent d'un backend ancien. */
  preRegistration?: boolean;
}
export interface PublicPackageTemplate {
  id: string; name: string; sportKeys: string[]; description: string | null; imageUrl: string | null; kind: 'ENTRIES' | 'WALLET'; price: string;
  entriesCount: number | null; walletAmount: string | null; validityDays: number | null;
  preRegistration?: boolean;
}
export type PreRegistrationStatus = 'PENDING' | 'ACCEPTED' | 'REFUSED' | 'CANCELLED' | 'PAID';
/** Une demande d'offre (pré-inscription). Ne couvre jamais rien : l'adhésion naît à la vente au comptoir. */
export interface PreRegistration {
  id: string; status: PreRegistrationStatus; comment: string | null; decisionNote: string | null;
  createdAt: string; decidedAt: string | null;
  plan: { id: string; name: string; periodPrice: string; periodMonths: number } | null;
  packageTemplate: { id: string; name: string; price: string } | null;
}
export interface AdminPreRegistration extends PreRegistration {
  user: { id: string; firstName: string; lastName: string; email: string; avatarUrl: string | null };
}
export interface PublicOffers { plans: PublicPlan[]; packages: PublicPackageTemplate[]; onlinePurchase: boolean; }

export interface Sponsor {
  id: string;
  name: string;
  logoUrl: string;
  linkUrl: string | null;
  offerText: string | null;
  offerCode: string | null;
  offerUntil: string | null;
  pinned: boolean;
  sortOrder: number;
  isActive: boolean;
  createdAt: string;
}

export type AnnouncementBody = Partial<{ title: string; body: string; linkUrl: string | null; imageUrl: string | null; isPublished: boolean; pinned: boolean; kind: AnnouncementKind; validUntil: string | null; eventAt: string | null; }>;
export type SponsorBody = Partial<{ name: string; logoUrl: string; linkUrl: string | null; sortOrder: number; isActive: boolean; offerText: string; offerCode: string; offerUntil: string; pinned: boolean; }>;

export type ReservationType = 'COURT' | 'COACHING' | 'TOURNAMENT' | 'EVENT';

export interface ParticipantBill {
  id: string;
  userId: string;
  isOrganizer: boolean;
  firstName: string;
  lastName: string;
  share: string;        // part due de ce joueur
  paid: string;         // déjà encaissé pour ce joueur
  outstanding: string;  // reste dû
}

export interface ClubReservation {
  id: string;
  resourceId: string;
  /** Simple ou double choisi à la réservation ; `null`/absent = la règle du sport. */
  playFormat?: 'SINGLE' | 'DOUBLE' | null;
  startTime: string;
  endTime: string;
  status: 'PENDING' | 'CONFIRMED' | 'CANCELLED';
  type: ReservationType;
  title: string | null;
  totalPrice: string;
  /** Le prix a été DÉCIDÉ (0 € compris : « offert »). Cf. dueCents / reservationPricing.ts. */
  priceSet?: boolean;
  paidAmount: string;
  dueAmount: string;  // dû calculé par le backend (prix ou tarif prorata) — source de vérité
  resource: { id: string; name: string };
  user: { id: string; firstName: string; lastName: string; email: string } | null;
  payments: Payment[];
  participants: ParticipantBill[];
  hasCardFingerprint?: boolean;
  /** ⚠️ Décidé par le SERVEUR (`noShowChargeable`) : empreinte bancaire + créneau passé + statut
   *  qui autorise le débit. Ne jamais le redéduire d'un statut ou d'une date côté client — la
   *  règle vit à un seul endroit, et c'est une carte bancaire qui est au bout. */
  canChargeNoShow?: boolean;
  /** Débits d'absence DÉJÀ appliqués à l'organisateur dans ce club, toutes réservations
   *  confondues — donc jamais visible dans les encaissements de celle-ci. Servi seulement pour
   *  les résas facturables (0 ailleurs) : la récidive doit se lire AVANT d'ouvrir la modale. */
  organizerNoShowCount?: number;
  seriesId?: string | null;
  lesson?: { id: string; capacity: number; lessonKind: 'INDIVIDUAL' | 'COLLECTIVE'; coach: { name: string; photoUrl: string | null } } | null;
  /** présent seulement sur la réponse d'une association « créer un membre à la volée puis associer ». */
  createdMember?: { userId: string; tempPassword: string | null; existed: boolean } | null;
}

export interface ClubReservationsResponse {
  reservations: ClubReservation[];
  // capacityMinutes / soldMinutes : minutes OUVRABLES et minutes VENDUES du jour, servies
  // par le serveur (le miroir client des horaires ne connaît pas le repli openHour/closeHour).
  // Additifs : absents quand la requête n'a pas de `date`.
  summary: {
    total: string; paid: string; paidTotal: string; outstanding: string;
    capacityMinutes?: number; soldMinutes?: number;
  };
}

export type SSEEventType = 'slot_held' | 'slot_confirmed' | 'slot_released' | 'connected';

export interface SSEEvent {
  type: SSEEventType;
  resourceId: string;
  reservationId?: string;
  startTime?: string;
  endTime?: string;
  expiresAt?: string;
}

// --- Types tournois ---

export type TournamentGender = 'MEN' | 'WOMEN' | 'MIXED';
export type TournamentStatus = 'DRAFT' | 'PUBLISHED' | 'CANCELLED';
export type RegistrationStatus = 'CONFIRMED' | 'WAITLISTED' | 'CANCELLED';
export type Sex = 'MALE' | 'FEMALE';
export type PlayingSide = 'LEFT' | 'RIGHT' | 'BOTH';
export type Handedness = 'RIGHT' | 'LEFT';

/**
 * Présent dans la réponse de `registerTournament`/`registerEvent`.
 * null = épreuve gratuite → flux habituel.
 * non-null → parcours Stripe : 'payment' = place confirmée, 'setup' = liste d'attente.
 */
export type RegistrationPaymentInfo = { mode: 'payment' | 'setup' } | null;

export interface Tournament {
  id: string;
  clubId: string;
  clubSportId: string;
  name: string;
  category: string;
  gender: TournamentGender;
  scoreFormat?: ScoreFormatKey;
  /** La couleur de la section pour CE tournoi. Absente = le défaut du registre. */
  palette?: TournoiPaletteKey;
  openToWomen: boolean; // Messieurs uniquement : true = tableau "open" (femmes admises), false = 100% hommes
  description: string | null;
  contactInfo: string | null;
  refereeUserId?: string | null; // J/A désigné (facette, pas un rôle) ; ADMIN uniquement — les lectures publiques ne l'exposent pas
  referee?: { name: string; contactable?: boolean } | null; // J/A public : nom seul + contactabilité calculée serveur, jamais le userId
  startTime: string;
  endTime: string | null;
  registrationDeadline: string;
  maxTeams: number | null;
  entryFee: string | null;
  requirePrepayment?: boolean; // true = inscription à régler en ligne via Stripe
  groupChatEnabled?: boolean; // chat de groupe post-clôture (défaut serveur true) ; ADMIN/J/A uniquement
  status: TournamentStatus;
  confirmedCount: number;
  waitlistCount: number;
  sport?: { key: string; name: string } | null; // peuplé par les listes (club / national / mes tournois) ; le détail garde clubSport
}

/** Projection club renvoyée par le calendrier national (publique, sans données privées). */
export interface NationalTournamentClub {
  slug: string;
  name: string;
  city: string | null;
  department: string | null;
  departmentCode: string | null;
  timezone: string;
  accentColor: string;
  logoUrl: string | null;
  latitude: number | null;
  longitude: number | null;
}

/** Un tournoi du calendrier national = tournoi public + son club. */
export interface NationalTournament extends Tournament {
  club: NationalTournamentClub;
}

/** Projection club d'une partie ouverte de la vitrine palova.fr (publique). */
export interface NationalOpenMatchClub {
  slug: string;
  name: string;
  city: string | null;
  timezone: string;
  accentColor: string;
  logoUrl: string | null;
  latitude: number | null;
  longitude: number | null;
  department: string | null;
  departmentCode: string | null;
}

/** Partie ouverte agrégée sur la vitrine palova.fr : partie publique + son club. */
export interface NationalOpenMatch {
  id: string;
  resourceName: string;
  sport: { key: string; name: string };
  startTime: string;
  endTime: string;
  maxPlayers: number;
  pricePerPlayer: string; // part d'un joueur, en euros — calculée par le serveur, jamais par le client
  /** Ce qu'un arrivant devrait RÉELLEMENT régler, en centimes — plafonné au reste dû du
   *  terrain (0 si déjà soldé) ET diminué de ce que l'abonnement du viewer couvre. Jamais
   *  recalculé côté client. */
  amountDueCents?: number;
  /** Part de `pricePerPlayer` absorbée par l'abonnement du viewer, en centimes (0 = aucun).
   *  Sert à DIRE pourquoi il n'y a rien à régler — jamais à recalculer le montant. */
  subscriptionCoversCents?: number;
  spotsLeft: number;
  full: boolean;
  targetLevelMin: number | null;
  targetLevelMax: number | null;
  competitive?: boolean;
  gender?: OpenMatchGender | null;
  players: OpenMatchPlayer[];
  club: NationalOpenMatchClub;
}

export interface TournamentDetail extends Tournament {
  club: { slug: string; name: string; timezone: string };
  clubSport: { sport: { key: string; name: string } };
  /** Version d'état de la carte OG (hash dérivé serveur) : cache-busting de l'aperçu de lien
   * et de l'URL partagée. Jamais une colonne en base. */
  cardVersion?: string;
  /**
   * Points FFT du vainqueur, calculés par le SERVEUR (`winnerPoints`).
   * ⚠️ Le barème ne vit qu'au backend — ne jamais le recopier ici pour dériver ce nombre.
   * `null` = catégorie hors registre (un vieux P1500) : on n'affiche rien.
   */
  winnerPoints?: number | null;
  /**
   * Ce que la page joueur peut montrer, décidé par le SERVEUR (cf. `lib/tournament/detailsVisibility.ts`) :
   * le J/A peut cacher paires et tableau jusqu'au jour J. Absent (ancien backend) = visible.
   */
  pairsVisibility?: Visibility;
  drawVisibility?: Visibility;
  pairsVisible?: boolean;
  drawVisible?: boolean;
}

export interface TournamentRegistrationRecord {
  id: string;
  tournamentId: string;
  captainUserId: string;
  partnerUserId: string;
  status: RegistrationStatus;
  cancelledAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface TournamentParticipant {
  id: string;
  status: RegistrationStatus;
  captain: { firstName: string; lastName: string; avatarUrl: string | null };
  partner: { firstName: string; lastName: string; avatarUrl: string | null };
  captainLevel?: UserLevel | null;
  partnerLevel?: UserLevel | null;
  /** RANG fédéral de chaque joueur (nom historique, ce ne sont pas des points), porté par l'inscription. */
  captainRankPoints?: number | null;
  partnerRankPoints?: number | null;
  /** Poids de la paire (somme des rangs, petit = fort) — ce qui place les têtes de série. */
  seedWeight?: number | null;
  /**
   * Numéro de tête de série RÉEL, ou `null` tant que le tirage n'existe pas : la liste est
   * alors un pronostic trié par poids, pas une désignation.
   */
  seed?: number | null;
  // Additifs (messagerie 1-à-1) : cibles du bouton « Envoyer un message ».
  captainUserId?: string;
  partnerUserId?: string;
}

export interface MyTournamentRegistration {
  id: string;
  status: RegistrationStatus;
  createdAt: string;
  captain: { id: string; firstName: string; lastName: string; email: string; phone: string | null };
  partner: { id: string; firstName: string; lastName: string; email: string; phone: string | null };
  captainLicense: string | null;
  partnerLicense: string | null;
  /** Heure du premier match annoncée par le juge-arbitre ; null = pas de convocation. */
  convocation?: string | null;
  /** « Vous venez toujours ? », pour la paire ; null = pas de réponse. */
  participationAnswer?: 'CONFIRMED' | 'DECLINED' | null;
  tournament: Tournament & { askParticipation?: boolean | null; club: { slug: string; name: string; timezone: string; accentColor?: string } };
}

export interface MyProfile {
  id: string;
  email: string;
  firstName: string;
  lastName: string;
  pseudo: string | null;
  phone: string | null;
  sex: Sex | null;
  playingSide: PlayingSide | null;
  dominantHand: Handedness | null;
  birthDate: string | null;
  avatarUrl: string | null;
  locale: string | null;
  isSuperAdmin: boolean;
  showInLeaderboard: boolean;
  autoMatchProposals: boolean;
  acceptsFriendRequests: boolean;
  acceptsDirectMessages: boolean;
  statsVisibility: StatsVisibility;
  preferredSport: { id: string; key: string; name: string } | null;
  legal?: { cgu: LegalDocStatus; privacy: LegalDocStatus; cgvSaas?: LegalDocStatus };
  address: string | null;
  postalCode: string | null;
  city: string | null;
}

export interface LegalDocStatus { accepted: string | null; current: string }
export type LegalDocumentKey = 'CGU' | 'PRIVACY' | 'CGV_SAAS';
export type StatsVisibility = 'NOBODY' | 'FRIENDS' | 'CLUB_MEMBERS' | 'PALOVA';

export interface MyRating {
  calibrated: boolean;
  level: number | null; // null tant que le joueur n'a pas de niveau (onboarding neutre)
  tier: string;
  isProvisional: boolean;
  reliability: number; // % de fiabilité (dérivé du RD)
  matchesPlayed: number;
}

export interface UserLevel { level: number; tier: string; isProvisional: boolean; reliability: number; }
export interface RatingPoint { playedAt: string; level: number; }

// --- Override admin du niveau (fiche membre) ---
// Une correction manuelle de niveau, mise à plat pour la fiche admin (récent d'abord).
export interface LevelAdjustment {
  id: string;
  previousLevel: number | null;
  newLevel: number;
  reason: string | null;
  createdAt: string;
  staffFirstName: string;
  staffLastName: string;
  sportKey: string;
  sportName: string;
}

// Payload de la fiche niveau admin : niveaux courants par sport (clé = sportKey) + historique.
export interface AdminMemberLevel {
  levels: Record<string, UserLevel>;
  history: LevelAdjustment[];
}

export interface LeaderboardEntry {
  rank: number;
  userId: string;
  firstName: string;
  lastName: string;
  pseudo?: string | null;
  avatarUrl: string | null;
  level: number;
  tier: string;
  matchesPlayed: number;
  /** Progression du niveau sur 30 jours. `null` = n'a pas joué dans la fenêtre (≠ 0, qui veut
   *  dire « a joué et n'a pas bougé »). Optionnel : un backend antérieur au 2026-08-11 ne
   *  l'envoie pas — l'écran se tait alors au lieu d'afficher « = stable » à tort. */
  delta30d?: number | null;
  /** Dernier match confirmé, borné à 90 jours en arrière : `null` = rien depuis 3 mois. */
  lastPlayedAt?: string | null;
}

export interface LeaderboardMe {
  optedIn: boolean;
  ranked: boolean;
  rank: number | null;
  level: number | null;
  matchesPlayed: number;
  matchesToGo: number;
  /** Adversaires DISTINCTS restant à affronter pour être classé (garde-fou anti-matchs
   *  fabriqués : un quatuor qui ne joue qu'entre lui plafonne à 3). Optionnel : un backend
   *  antérieur au 2026-08-10 ne le renvoie pas. */
  opponentsToGo?: number;
  wins: number;
  losses: number;
  streak: number; // signé : +N victoires d'affilée, -N défaites, 0 aucune
}

export interface ClubLeaderboard {
  sport: string;
  entries: LeaderboardEntry[];
  /** `null` pour un visiteur SANS COMPTE : il n'a pas de place au classement, et lui répondre
   *  « il vous manque 5 matchs » ou l'envoyer vers un réglage serait un non-sens. */
  me: LeaderboardMe | null;
}

export interface ClubMatchStats { wins: number; losses: number; streak: number; }

export interface ClubMemberSearchResult {
  id: string;
  firstName: string;
  lastName: string;
  level?: UserLevel | null;
  iFollow?: boolean;   // annoté par searchMembers
  mutual?: boolean;
  friend?: FriendRelation; // annoté par searchMembers
}

export interface Friend {
  id: string;
  firstName: string;
  lastName: string;
  pseudo?: string | null;
  avatarUrl: string | null;
  level?: UserLevel | null;
  mutual: boolean;
  playedTogetherCount?: number;
  lastPlayedTogetherAt?: string | null;
}

export interface FollowRelation {
  iFollow: boolean;
  followsMe: boolean;
  mutual: boolean;
}

export type FriendStatus = 'none' | 'pending_out' | 'pending_in' | 'friends';
export interface FriendRelation {
  status: FriendStatus;
  requestable: boolean;
}
export interface FriendRequests {
  received: Friend[];
  sent: Friend[];
}

// --- Hub social « Mes amis » ---
export interface FriendsAgendaItem {
  kind: 'match' | 'tournament' | 'event';
  id: string;
  startTime: string;
  endTime: string | null;
  label: string;
  friends: { id: string; firstName: string; lastName: string; pseudo?: string | null; avatarUrl: string | null }[];
}
export interface PlayerSuggestion {
  id: string;
  firstName: string;
  lastName: string;
  pseudo?: string | null;
  avatarUrl: string | null;
  level: UserLevel | null;
  lastPlayedAt: string;
  playedCount: number;
  requestable: boolean;
}

// --- Messagerie privée 1-à-1 ---
export interface DmUserInfo { userId: string; firstName: string; lastName: string; pseudo?: string | null; avatarUrl: string | null }
export interface DmReaction { emoji: string; userIds: string[] }
export interface DmMessage {
  id: string; author: DmUserInfo; body: string; imageUrl: string | null;
  createdAt: string; deleted: boolean; edited: boolean; reactions: DmReaction[];
}
export interface DmMeta { myLastReadAt: string | null; otherLastReadAt: string | null; blocked: boolean; hasMore: boolean }
export interface ConversationSummary {
  id: string; other: DmUserInfo; clubId: string | null; lastMessageAt: string | null;
  unreadCount: number;
  lastMessage: { body: string; hasImage: boolean; mine: boolean; deleted: boolean } | null;
}

// --- Boîte de réception unique (DM + groupes + parties) ---
export interface InboxThread {
  kind: 'dm' | 'group' | 'match';
  /** conversationId | tournamentId/eventId | reservationId */
  id: string;
  /** Aiguillage des routes du groupe. Absent pour les autres familles. */
  groupKind?: 'tournament' | 'event';
  /** null pour un DM (il n'appartient à aucun club). */
  club: { slug: string; name: string; accentColor: string } | null;
  title: string;
  avatar: { firstName: string; lastName: string; avatarUrl: string | null; seed: string } | null;
  lastMessage: { body: string; hasImage: boolean; mine: boolean; deleted: boolean } | null;
  lastMessageAt: string;
  unreadCount: number;
  state: 'open' | 'closed';
  stateLabel: string | null;
}

// --- Groupe de chat (tournoi/event) ---
export interface GroupChatMessage {
  id: string; authorId: string; authorName: string; authorAvatarUrl: string | null;
  body: string; imageUrl: string | null; createdAt: string; editedAt: string | null; deleted: boolean;
}
export interface GroupChatMember {
  userId: string;
  name: string;
  avatarUrl: string | null;
  isHost: boolean; // J/A d'un tournoi, organisateur d'un event
}
export type GroupChatView =
  | { exists: false }
  | {
      exists: true; id: string; closed: boolean; closedByName: string | null;
      messages: GroupChatMessage[];
      members?: GroupChatMember[];
      /** Le LECTEUR a mis ce groupe en sourdine (email + push coupés, cloche gardée). */
      muted?: boolean;
      /** Le lecteur ne peut pas écrire : paires cachées jusqu'au jour J, seul le J/A annonce. */
      announceOnly?: boolean;
    };

export type ReportReason = 'HARASSMENT' | 'ILLEGAL' | 'SPAM' | 'OTHER';
export type ReportStatus = 'OPEN' | 'RESOLVED';
export type ReportResolution = 'DELETED' | 'REJECTED';

export type SupportTicketCategory = 'BUG' | 'QUESTION' | 'SUGGESTION' | 'BILLING';

export interface MessageReportRow {
  id: string;
  reason: ReportReason;
  detail: string | null;
  status: ReportStatus;
  resolution: ReportResolution | null;
  createdAt: string;
  resolvedAt: string | null;
  reporter: { id: string; firstName: string; lastName: string };
  message: {
    id: string; body: string; deleted: boolean; createdAt: string;
    author: { id: string; firstName: string; lastName: string };
    hasImage?: boolean;
  };
  match?: { reservationId: string; startTime: string; resourceName: string };
  groupChat?: { kind: 'tournament' | 'event'; objectId: string; objectName: string };
  conversationId?: string;
}

export interface MyClubMembership {
  membershipNo: string | null;
  status: 'ACTIVE' | 'BLOCKED';
  isSubscriber: boolean;
  since?: string; // ISO, date d'adhésion (additif — le PATCH licence ne le renvoie pas)
}

export interface AdminRegistration {
  id: string;
  status: RegistrationStatus;
  createdAt: string;
  captain: { id: string; firstName: string; lastName: string; email: string; phone: string | null; sex: Sex | null };
  partner: { id: string; firstName: string; lastName: string; email: string; phone: string | null; sex: Sex | null };
  captainLicense: string | null;
  partnerLicense: string | null;
}

export interface AdminTournamentDetail {
  tournament: Tournament;
  registrations: AdminRegistration[];
}

export type CreateTournamentBody = {
  clubSportId: string;
  name: string;
  category: string;
  gender: TournamentGender;
  scoreFormat?: ScoreFormatKey;
  /** La couleur de la section pour CE tournoi. Absente = le défaut du registre. */
  palette?: TournoiPaletteKey;
  openToWomen?: boolean;
  description?: string | null;
  contactInfo?: string | null;
  refereeUserId?: string | null; // J/A désigné (vivier `adminGetReferees`) ; null = aucun / retirer
  startTime: string;
  endTime?: string | null;
  registrationDeadline: string;
  maxTeams?: number | null;
  entryFee?: number | null;
  requirePrepayment?: boolean;
  // Additif (Task 16) : suivi local du form pour la case « Chat de groupe » en édition — la
  // bascule réelle passe par adminToggleTournamentGroupChat (immédiate), jamais par ce body.
  groupChatEnabled?: boolean;
};
export type UpdateTournamentBody = Partial<CreateTournamentBody & { status: TournamentStatus }>;

// --- Events (animations : mêlées, stages, soirées…) ---

export type ClubEventKind = 'MELEE' | 'STAGE' | 'SOIREE' | 'INITIATION' | 'AUTRE';
export type ClubEventStatus = 'DRAFT' | 'PUBLISHED' | 'CANCELLED';

export interface ClubEvent {
  id: string;
  clubId: string;
  name: string;
  kind: ClubEventKind;
  description: string | null;
  startTime: string;
  endTime: string | null;
  registrationDeadline: string;
  capacity: number | null;
  price: string | null;            // Decimal sérialisé
  requirePrepayment?: boolean;     // true = inscription à régler en ligne via Stripe
  groupChatEnabled?: boolean;      // chat de groupe post-clôture (défaut serveur true) ; ADMIN uniquement
  memberOnly: boolean;
  status: ClubEventStatus;
  confirmedCount: number;
  waitlistCount: number;
  clubSportId?: string | null;
  sport?: { key: string; name: string } | null; // peuplé par les listes/détail events + mes events
  seriesId?: string | null;        // additif — présent si l'event fait partie d'une série récurrente
  organizerUserId?: string | null; // organisateur désigné (vivier `adminGetOrganizers`) ; null = aucun
}

export interface ClubEventDetail extends ClubEvent {
  club: { slug: string; name: string; timezone: string };
  /** Organisateur désigné — nom seul + booléen calculé serveur. Jamais d'userId ici. */
  organizer?: { name: string; contactable: boolean } | null;
  /** Version d'état de la carte OG (hash dérivé serveur) : cache-busting de l'aperçu de lien
   * et de l'URL partagée. Jamais une colonne en base. */
  cardVersion?: string;
}

export interface EventRegistrationRecord {
  id: string;
  eventId: string;
  userId: string;
  status: RegistrationStatus;
}

export interface EventParticipant {
  id: string;
  status: RegistrationStatus;
  user: { firstName: string; lastName: string; avatarUrl: string | null };
  level?: UserLevel | null;
  // Additif (messagerie 1-à-1) : cible du bouton « Envoyer un message ».
  userId?: string;
}

export interface MyEventRegistration {
  id: string;
  status: RegistrationStatus;
  event: ClubEvent & { club: { slug: string; name: string; timezone: string; accentColor?: string } };
}

export interface AdminEventRegistration {
  id: string;
  status: RegistrationStatus;
  createdAt: string;
  user: { id: string; firstName: string; lastName: string; email: string; phone: string | null };
}

export interface AdminEventDetail {
  event: ClubEvent;
  registrations: AdminEventRegistration[];
}

export type CreateEventBody = {
  name: string;
  kind: ClubEventKind;
  description?: string | null;
  startTime: string;
  endTime?: string | null;
  registrationDeadline: string;
  capacity?: number | null;
  price?: number | null;
  memberOnly?: boolean;
  clubSportId?: string | null;
  requirePrepayment?: boolean;
  // Additif (Task 16) : suivi local du form pour la case « Chat de groupe » en édition — la
  // bascule réelle passe par adminToggleEventGroupChat (immédiate), jamais par ce body.
  groupChatEnabled?: boolean;
  organizerUserId?: string | null;
};
export type UpdateEventBody = Partial<CreateEventBody & { status: ClubEventStatus }>;

export interface ExclusionPeriod {
  start: string; // "YYYY-MM-DD", inclus
  end: string;   // "YYYY-MM-DD", inclus, >= start (date isolée : start === end)
}

export interface CreateEventSeriesBody {
  name: string;
  kind: ClubEventKind;
  description?: string | null;
  capacity?: number | null;
  price?: number | null;
  memberOnly?: boolean;
  requirePrepayment?: boolean;
  clubSportId?: string | null;
  weekday: number;               // 1–7 (1=lundi)
  startLocal: string;            // "HH:mm"
  durationMin: number;
  deadlineLeadMinutes: number;
  startDate: string;              // "YYYY-MM-DD"
  endDate: string;                // "YYYY-MM-DD"
  status: 'DRAFT' | 'PUBLISHED';
  organizerUserId?: string | null;
  excludedPeriods?: ExclusionPeriod[];
}
export interface CreateEventSeriesResult { seriesId: string; created: number; excluded: number; }

export interface PlatformStats {
  clubs: { total: number; active: number; suspended: number };
  users: number;
  reservations: number;
  tournaments: number;
  billing: { mrrCents: number; byTier: number[]; toRegularize: number; pastDue: number };
}

// --- Relevé des frais de réservation en ligne Palova (page club « Frais Palova ») ---
export interface PlatformFeeStatement {
  month: string;
  totalCents: number;
  count: number;
  lines: { paymentId: string; createdAt: string; feeCents: number; receiptNo: number | null; clubAmount: string; refunded: boolean }[];
  months: { month: string; totalCents: number }[];
  vatNotice: string;
  invoice: { available: boolean; number: string | null };
}

// --- Abonnement Palova du club (facturation SaaS, offre au membre actif) ---

export type BillingState = 'EXEMPT' | 'FREE' | 'OK' | 'TO_REGULARIZE' | 'PAST_DUE';

export interface ClubBillingSubscription {
  status: string;
  tier: number;
  tierLabel: string;
  interval: 'month' | 'year';
  priceCents: number;
  currentPeriodEnd: string | null;
  cancelAtPeriodEnd: boolean;
}

export interface ClubBilling {
  activeMembers: number;
  countedAt: string | null;
  observedTier: number;
  tierLabel: string;
  monthlyPriceCents: number;
  yearlyPriceCents: number;
  state: BillingState;
  subscription: ClubBillingSubscription | null;
  snapshots: { month: string; activeMembers: number; tier: number }[];
}

export interface PlatformClubSubscriptionSummary {
  status: string;
  tier: number;
  interval: 'month' | 'year';
  currentPeriodEnd: string | null;
  cancelAtPeriodEnd: boolean;
}

export interface PlatformClubBilling {
  activeMembers: number;
  observedTier: number;
  state: BillingState;
  exempt: boolean;
  subscribedTier: number | null;
  subscription?: PlatformClubSubscriptionSummary | null;
}

export interface PlatformClub {
  id: string;
  slug: string;
  aliases: string[];
  name: string;
  city: string | null;
  status: 'ACTIVE' | 'SUSPENDED';
  createdAt: string;
  owners: { id: string; email: string; firstName: string; lastName: string }[];
  counts: { adherents: number; resources: number };
  billing: PlatformClubBilling;
}

// --- Prospection (campagne d'ouverture) ---

export type ProspectStatus = 'TO_SEND' | 'SENT' | 'REPLIED' | 'UNSUBSCRIBED' | 'BOUNCED' | 'EXCLUDED' | 'INBOUND';

/**
 * Les deux lettres de prospection composées pour un club donné (son nom dans le sujet, ses
 * liens codés). ⚠️ Telles qu'elles partiraient AUJOURD'HUI : ce n'est pas une archive de ce
 * qui est parti — le gabarit peut avoir changé depuis l'envoi.
 */
export interface ProspectMails {
  first: { subject: string; html: string };
  followUp: { subject: string; html: string };
}

/** Ce que rend un envoi ciblé (`platformSendProspectTo`) — même vocabulaire que le lot. */
export type ProspectSendOutcome =
  | 'SENT' | 'FOLLOWED_UP' | 'BOUNCED' | 'QUOTA_REACHED' | 'SUSPENDED' | 'NOT_CONFIGURED' | 'NOT_RUNNING'
  /** La reservation a echoue : ce club venait d'etre pris par un autre envoi. Rien n'est parti. */
  | 'ALREADY_SENT'
  /** Adresse impossible (domaine reserve type .invalid) : club ecarte, rien n'est parti. */
  | 'EXCLUDED';

/** Compte rendu d'un lot envoyé à la main : ce qui est parti, et pourquoi ça s'est arrêté. */
export interface ProspectSendReport {
  requested: number;
  sent: number;
  followedUp: number;
  bounced: number;
  stoppedBy: 'COUNT' | 'DONE' | 'QUOTA_REACHED' | 'BOUNCED' | 'SUSPENDED' | 'NOT_CONFIGURED' | 'NOT_RUNNING';
}

export interface ProspectRow {
  id: string; name: string; email: string; city: string | null; region: string | null;
  code: string; status: ProspectStatus; sentAt: string | null; followUpAt: string | null;
  /** ⚠️ Clics sur le lien du mail, dont ceux des antivirus de messagerie : ne prouve AUCUNE
   *  présence humaine. Seul `humanVisitCount` l'atteste. */
  visitCount: number; firstVisitAt: string | null; lastVisitAt: string | null; note: string | null;
  lastUserAgent: string | null;
  /** Pages réellement affichées par un navigateur (battements de `InvitePulse`). */
  humanVisitCount: number; firstHumanVisitAt: string | null; lastHumanVisitAt: string | null;
  /**
   * ⚠️ Le verdict « ce club a VRAIMENT regardé », calculé par le serveur
   * (`services/prospect/realVisit.ts`) et jamais redérivé ici : le même juge décide de ce que
   * l'écran compte ET de l'alerte envoyée aux super-admins. `humanVisitCount > 0` ne suffit
   * pas — les bacs à sable de détonation d'URL exécutent du JavaScript (constaté le 01/09/2026,
   * trois « visites humaines » arrivées 65 à 87 s après l'envoi).
   */
  realVisit: boolean;
  /** Le carnet : ce qu'on apprend au téléphone. */
  contactName: string | null; contactPhone: string | null; callbackAt: string | null;
  /** Slug du club de démonstration préparé à son enseigne, ou `null`. */
  demoSlug: string | null;
  /** La lettre de ce club : `OPENING` = « ouverture prochaine » (bouton gérant). */
  letterVariant: string | null;
}

/** Ce qu'écrit la fiche « carnet ». Champ absent = inchangé, champ vide = effacé. */
export interface ProspectCardBody {
  contactName?: string | null;
  contactPhone?: string | null;
  callbackAt?: string | null;
  note?: string | null;
}

/** Fiche envoyée pour monter la démonstration d'un prospect. */
export interface ProspectDemoInput {
  name: string;
  address: string;
  city: string;
  postalCode: string;
  accent: string;
  courts: Array<{ coverage: 'indoor' | 'semi' | 'outdoor'; price: number; offPeakPrice: number }>;
  weeklyHours: Record<number, { open: string; close: string }>;
}

export interface ProspectCampaignState {
  running: boolean; dailyQuota: number; suspendedAt: string | null; suspendedReason: string | null;
}

export interface ProspectsPayload {
  items: ProspectRow[];
  campaign: ProspectCampaignState | null;
  sentToday: number;
  ready: boolean;
}

// --- Fiche club détaillée + facturation superadmin (v2) ---

export interface PlatformInvoiceRow {
  id: string;
  stripeInvoiceId: string;
  amountCents: number;
  currency: string;
  status: string; // 'paid' | 'open' | 'failed' | 'void' | 'uncollectible'
  tier: number | null;
  interval: string | null;
  periodStart: string | null;
  periodEnd: string | null;
  paidAt: string | null;
  hostedInvoiceUrl: string | null;
  createdAt: string;
}

export type ImpersonationTargetRole = 'OWNER' | 'ADMIN' | 'STAFF' | 'PLAYER';

export interface ImpersonationTarget {
  userId: string;
  name: string;
  email: string;
  role: ImpersonationTargetRole;
}

export interface StartImpersonationResponse {
  token: string;
  session: { id: string; expiresAt: string; targetName: string; clubSlug: string };
}

export interface PlatformClubDetail {
  id: string;
  slug: string;
  name: string;
  city: string | null;
  address: string;
  timezone: string;
  status: 'ACTIVE' | 'SUSPENDED';
  createdAt: string;
  siret: string | null;
  siretLegalName: string | null;
  siretVerifiedAt: string | null;
  aliases: string[];
  owners: { id: string; email: string; firstName: string; lastName: string }[];
  counts: { adherents: number; resources: number; tournaments: number; events: number };
  stripe: { accountId: string | null; accountStatus: 'NONE' | 'PENDING' | 'ACTIVE' | 'RESTRICTED' };
  billing: {
    exempt: boolean;
    activeMembers: number;
    countedAt: string | null;
    observedTier: number;
    state: BillingState;
    subscription: {
      status: string; tier: number; interval: 'month' | 'year'; priceCents: number;
      currentPeriodEnd: string | null; cancelAtPeriodEnd: boolean;
    } | null;
    snapshots: { month: string; activeMembers: number; tier: number }[];
    invoices: PlatformInvoiceRow[];
  };
  activity: {
    reservationsByMonth: { month: string; count: number }[];
    reservations30d: number;
    lastReservationAt: string | null;
  };
}

export interface PlatformBillingOverview {
  mrrCents: number;
  toRegularize: number;
  pastDue: number;
  byTierObserved: number[];
  byTierSubscribed: number[];
  revenueByMonth: { month: string; amountCents: number }[];
  totalCollectedCents: number;
  invoiceCount: number;
}

export interface PlatformClubActivity {
  clubId: string;
  name: string;
  slug: string;
  status: 'ACTIVE' | 'SUSPENDED';
  activeMembers: number;
  reservations30d: number;
  lastReservationAt: string | null;
}

export interface PlatformUsageStats {
  months: string[];
  growth: { newClubs: number[]; newUsers: number[]; reservations: number[] };
  activity: PlatformClubActivity[];
}

export interface CreateClubByPlatformBody {
  club: { name: string; city?: string; timezone?: string; sportKey?: string; siret?: string };
  // Deux formes exclusives : créer le compte gérant (identité + mot de passe), ou nommer gérant
  // un compte QUI EXISTE DÉJÀ (`attachExisting`, sans rien réécrire dessus). Le cas est courant :
  // le gérant qu'on installe est très souvent déjà joueur sur Palova.
  owner:
    | { firstName: string; lastName: string; email: string; password: string }
    | { email: string; attachExisting: true };
}

/** Réponse de `platformLookupOwner` : de quoi vérifier l'identité AVANT de rattacher. */
export type OwnerCandidate =
  | { found: false }
  | { found: true; id: string; firstName: string; lastName: string };

// --- Coachs ---

export interface LessonStudent {
  id: string;
  status: 'CONFIRMED' | 'WAITLISTED' | 'CANCELLED';
  firstName: string;
  lastName: string;
  avatarUrl: string | null;
  waitlistPosition: number | null;
  /** présent seulement sur la réponse d'une inscription « créer un membre à la volée puis inscrire ». */
  createdMember?: { userId: string; tempPassword: string | null; existed: boolean } | null;
}

export interface Coach {
  id: string;
  clubId: string;
  name: string;
  photoUrl: string | null;
  isActive: boolean;
  sortOrder: number;
}

// --- Séries de réservations ---

export interface CreateSeriesBody {
  resourceId: string;
  type: ReservationType;
  title?: string;
  weekday: number;       // 1–7 (1=lundi)
  startLocal: string;    // "HH:mm"
  durationMin: number;
  startDate: string;     // "YYYY-MM-DD"
  endDate: string;       // "YYYY-MM-DD"
  excludedPeriods?: ExclusionPeriod[];
  /** Le rythme. Absent = WEEKLY à un seul jour, le comportement historique. */
  freq?: SeriesFreq;
  /** Les jours cochés (Luxon 1..7) — « lundi ET mercredi » est UNE série. Absent = `[weekday]`. */
  weekdays?: number[];
  /** Fin par NOMBRE de séances. Posé, il prend le pas sur `endDate`, que le serveur dérive. */
  endCount?: number;
  /** Dates décochées dans l’aperçu, « YYYY-MM-DD » — sautées comme une exclusion. */
  skipDates?: string[];
  /** Titulaire de la série : la location fixe à l’année. Reporté sur CHAQUE séance. */
  holder?: AdminPlayerRef;
  /** Prix d’UNE séance. Exclusif avec `free`. */
  price?: number;
  free?: { reason: string };
  notes?: string;
  // Cours (Lot 2)
  coachId?: string;
  capacity?: number;
  lessonKind?: 'INDIVIDUAL' | 'COLLECTIVE';
  allowSelfEnroll?: boolean;
  enrollmentMode?: 'SERIES' | 'PER_SESSION';
}

/** ⚠️ Miroir de `SeriesFreq` (backend/src/services/reservation/recurrence.ts), le moteur UNIQUE. */
export type SeriesFreq = 'DAILY' | 'WEEKLY' | 'BIWEEKLY' | 'MONTHLY';

/**
 * Le plan qu’on donne à lire à l’aperçu.
 * ⚠️ La fin est un OBJET (`end`), pas une paire date/nombre : c’est la forme du moteur, et
 * l’aperçu doit parler exactement sa langue pour ne pas en devenir le jumeau divergent.
 */
export interface SeriesPreviewPlan {
  freq: SeriesFreq;
  weekdays: number[];
  startLocal: string;
  durationMin: number;
  startDate: string;
  end: { mode: 'DATE'; date: string } | { mode: 'COUNT'; count: number };
  excludedPeriods?: ExclusionPeriod[];
  skipDates?: string[];
}

/** L’état d’une date dans l’aperçu d’une série, tel que le serveur le calcule. */
export type SeriesDateState = 'FREE' | 'TAKEN' | 'CLOSED' | 'EXCLUDED';

export interface SeriesPreviewRow {
  date: string;
  startTime: string | null;
  endTime: string | null;
  state: SeriesDateState;
  /** Qui occupe la place, quand l’état est TAKEN — la MÊME forme que les terrains bloqués. */
  conflict?: CourtBlockConflict;
}

export interface SeriesPreview {
  rows: SeriesPreviewRow[];
  willCreate: number;
  taken: number;
  excluded: number;
}

export interface CreateSeriesResult {
  seriesId: string;
  created: number;
  skipped: Array<{ start: string; reason: string }>;
}

// --- Cours joueur (Lot 3) ---

export interface LessonSummary {
  id: string;
  clubId: string;
  lessonKind: 'INDIVIDUAL' | 'COLLECTIVE';
  allowSelfEnroll: boolean;
  capacity: number;
  confirmedCount: number;
  waitlistCount: number;
  seriesId: string | null;
  coach: { name: string; photoUrl: string | null };
  reservation: { startTime: string; endTime: string; resource: { name: string } };
  sport?: { key: string; name: string } | null;
  series?: { enrollmentMode: 'SERIES' | 'PER_SESSION'; title: string | null } | null;
}

export type LessonDetail = LessonSummary & { club: { slug: string; name: string; timezone: string } };

export interface LessonParticipant {
  id: string;
  status: string;
  firstName: string;
  lastName: string;
  avatarUrl: string | null;
  waitlistPosition: number | null;
}

export interface LessonEnrollmentRecord {
  id: string;
  status: string;
  lessonId: string | null;
  seriesId: string | null;
}

/** Shape retournée par /api/me/lessons : LessonSummary enrichie du club (pour dayKey tz-aware). */
export type MyLessonSummary = LessonSummary & {
  club: { slug: string; name: string; timezone: string; accentColor?: string };
};

export interface MyLessonEnrollment {
  enrollmentId: string;
  status: string;
  lesson: MyLessonSummary;
}

// --- Espace coach (Mes cours) ---

export interface CoachStudentRow {
  id: string;
  status: string;
  firstName: string;
  lastName: string;
  avatarUrl: string | null;
  phone: string | null;
  waitlistPosition: number | null;
}

export interface CoachLessonRow {
  id: string;
  lessonKind: string;
  seriesId: string | null;
  reservation: { startTime: string; endTime: string; resource: { name: string } };
  sport: { key: string; name: string } | null;
  series: { title: string | null; enrollmentMode: string | null } | null;
  capacity: number;
  confirmedCount: number;
  waitlistCount: number;
  students: CoachStudentRow[];
}

// --- Espace juge-arbitre (Arbitrage) ---

export type RefereeContactPolicy = 'ALWAYS' | 'AFTER_DEADLINE' | 'NEVER';

/**
 * Canaux ouverts par l'hôte (J/A ou organisateur) — CUMULABLES, pas exclusifs.
 * Servi par une route AUTHENTIFIÉE ; jamais présent dans un payload public.
 * Une coordonnée non nulle vaut canal ouvert : `null` = décoché.
 */
export interface RefereeContact {
  messaging: boolean;
  phone: string | null;
  email: string | null;
}

/** Réglage complet, tel que servi à l'hôte dans son espace. */
export interface RefereeContactSettings extends RefereeContact {
  policy: RefereeContactPolicy;
  /** Coordonnées du profil, pour PRÉ-REMPLIR les champs. Jamais affichées sur une fiche. */
  suggested: { phone: string | null; email: string | null };
}

/** Un joueur vu par le J/A à la table de marque. `userId` volontairement absent côté serveur. */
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
  // Toujours présent : une inscription de tournoi est un binôme (partnerUserId requis en base).
  partner: RefereePlayerRow;
}

export interface RefereeTournamentRow {
  id: string;
  name: string;
  category: string;
  gender: string;
  status: string;
  startTime: string;            // Date sérialisée en JSON
  endTime: string | null;
  registrationDeadline: string;
  maxTeams: number | null;
  confirmedCount: number;
  waitlistCount: number;
}

/** Vivier des J/A du club (membres actifs portant la facette) — alimente le picker d'un tournoi. */
export interface ClubReferee {
  userId: string;
  firstName: string;
  lastName: string;
  avatarUrl: string | null;
  /** Format de score et groupe de discussion préférés du J/A : pré-remplis à la création. */
  defaults?: { scoreFormat: ScoreFormatKey | null; groupChat: boolean | null };
}

/**
 * Réglages par défaut du J/A (miroir de `backend/src/services/tournamentDraw/refereeDefaults.ts`) :
 * recopiés sur chaque tournoi où il est désigné. Toute clé est facultative = « pas de choix ».
 */
export interface RefereeDefaults {
  pairsVisibility?: Visibility;
  drawVisibility?: Visibility;
  showRankPoints?: boolean;
  scoreFormat?: ScoreFormatKey;
  drawMode?: DrawMode;
  /** `null` = la règle fédérale. */
  seedCount?: number | null;
  palette?: TournoiPaletteKey;
  groupChat?: boolean;
  groupChatAnnounceOnly?: boolean;
}

/** Ce que les joueurs voient d'un tournoi — tout champ est facultatif. */
export interface DrawVisibilityPatch {
  pairsVisibility?: Visibility;
  drawVisibility?: Visibility;
  showRankPoints?: boolean;
  groupChatAnnounceOnly?: boolean;
}

// --- Convocations (J/A + staff). Heures « yyyy-MM-ddTHH:mm », à l'heure du club. ---

export interface ConvocationRow {
  regId: string;
  players: [string, string];
  /** Heure posée par le J/A — brouillon, pas forcément annoncée. */
  at: string | null;
  /** Heure annoncée aux joueurs. */
  sentFor: string | null;
  toSend: boolean;
  /** « Vous venez toujours ? » ; null = pas de réponse. */
  answer?: 'CONFIRMED' | 'DECLINED' | null;
  /** Joueurs de la paire sans adresse mail. */
  unreachable: string[];
}

export interface ConvocationPlanBody { start: string; matchMinutes: number; courts: number }

export interface ConvocationsView {
  canSend: boolean;
  /** Les paires sont-elles interrogées à J-6 et J-3 ? */
  askParticipation?: boolean;
  drawn: boolean;
  defaults: ConvocationPlanBody;
  rows: ConvocationRow[];
}

// --- Table de marque (J/A + staff, cœur partagé backend) ---

export type MarkTablePresence = 'UNSEEN' | 'PRESENT' | 'ABSENT';

export interface MarkTablePlayer {
  userId: string;
  firstName: string;
  lastName: string;
  avatarUrl: string | null;
  phone: string | null;
  membershipNo: string | null;
  presence: MarkTablePresence;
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
  createdAt: string;
}

export interface MarkTableView {
  tournament: { id: string; name: string; category: string; gender: string; openToWomen: boolean; maxTeams: number | null; groupChatEnabled: boolean; drawStatus: DrawStatus; startTime: string };
  registrations: MarkTableRegistration[];
  bench: MarkTableBenchEntry[];
  recentLog: MarkTableLogEntry[];
  pointedCount: number;
  totalSlots: number;
  waitlistCount: number;
}

export type MarkTableSide = 'CAPTAIN' | 'PARTNER';

// --- Tableaux TMC (moteur Monrad routé) ---

export type DrawStatus = 'NONE' | 'COMPOSING' | 'RUNNING' | 'COMPLETED';
export type DrawMode = 'SEEDED' | 'RANDOM';

export interface DrawTeamRef {
  regId: string;
  seed: number | null;
  players: [string, string];
}

export interface DrawMatch {
  id: string;
  round: number;
  position: number;
  label: string;
  bracketFrom: number;
  bracketTo: number;
  teamA: DrawTeamRef | null;
  teamB: DrawTeamRef | null;
  teamABye: boolean;
  teamBBye: boolean;
  sets: number[][] | null;
  winner: 1 | 2 | null;
  forfeitTeam: 1 | 2 | null;
  walkover: boolean;
  winnerRank: number | null;
  loserRank: number | null;
  playedAt: string | null;
  startedAt: string | null;
  courtLabel: string | null;
  winnerToMatchId: string | null;
  winnerToSlot: number | null;
  loserToMatchId: string | null;
  loserToSlot: number | null;
}

/** Rang de la liste mensuelle FFT. `confirmed` faux = trouvé par le nom seul, à vérifier. */
export interface FftRankHint { rank: number; league: string; confirmed: boolean; month: string }

export interface DrawRegistrationRow {
  regId: string;
  seedWeight: number | null;
  captainRankPoints: number | null;
  partnerRankPoints: number | null;
  captainFft?: FftRankHint | null;
  partnerFft?: FftRankHint | null;
  avgRating: number;
  captainName: string;
  partnerName: string;
}

/** Une ligne d'écriture de classements/poids. Champ absent = « ne touche pas ». */
export interface DrawWeightInput {
  regId: string;
  seedWeight?: number | null;
  captainRankPoints?: number | null;
  partnerRankPoints?: number | null;
}

/** Un binôme du fichier d'inscriptions, tel que le parseur client le produit. */
export interface RegistrationImportPayload {
  captain: { firstName: string; lastName: string; email: string | null; rankPoints: number | null };
  partner: { firstName: string; lastName: string; email: string | null; rankPoints: number | null };
}

/**
 * Le compte rendu d'un import. ⚠️ `unverified` n'est PAS une erreur : ce sont les paires
 * écrites dont le genre n'a pas pu être vérifié faute de sexe connu sur les deux joueurs. On
 * les nomme pour que le juge-arbitre sache lesquelles regarder, au lieu de les refuser (ce qui
 * rejetterait la quasi-totalité d'un fichier réel) ou de se taire.
 */
export interface RegistrationImportResult {
  created: number;
  total: number;
  unverified: Array<{ line: number; pair: string }>;
  rejected: Array<{ line: number; pair: string; reason: string }>;
}

export interface DrawRankingRow {
  rank: number;
  regId: string;
  players: [string, string];
  /**
   * Points FFT de la place, ou `null` quand le barème ne sait pas répondre.
   * ⚠️ `null` n'est PAS zéro — la colonne se masque, elle n'annonce jamais « 0 point ».
   * Calculé côté serveur, jamais rejoué ici (l'écran et l'export doivent dire le même nombre).
   */
  points: number | null;
}

export interface TournamentDraw {
  tournament: {
    id: string; name: string; category: string; gender: string; scoreFormat: ScoreFormatKey; palette: TournoiPaletteKey;
    pairsVisibility?: Visibility; drawVisibility?: Visibility;
    showRankPoints?: boolean; groupChatAnnounceOnly?: boolean;
    /** Préférences de tirage du J/A désigné — pré-sélection du cockpit. `seedCount` absent = aucune. */
    drawDefaults?: { drawMode: DrawMode | null; seedCount?: number | null };
  };
  drawStatus: DrawStatus;
  config: { mode: DrawMode; teamCount: number; size: number; byes: number; seedCount: number } | null;
  compositionStale: boolean;
  rounds: number;
  registrations: DrawRegistrationRow[];
  matches: DrawMatch[];
  ranking: DrawRankingRow[];
}

/** Équipe publique : noms seuls (jamais de regId/userId). */
export interface PublicDrawTeam {
  players: [string, string];
  seed: number | null;
}

export interface PublicDrawMatch extends Omit<DrawMatch, 'teamA' | 'teamB' | 'playedAt'> {
  teamA: PublicDrawTeam | null;
  teamB: PublicDrawTeam | null;
}

export interface PublicTournamentDraw {
  tournament: { id: string; name: string; category: string; gender: string; startTime: string; clubName: string; clubSlug: string; scoreFormat: ScoreFormatKey; palette: TournoiPaletteKey };
  drawStatus: DrawStatus;
  size: number;
  rounds: number;
  teamCount: number;
  matches: PublicDrawMatch[];
  ranking: { rank: number; players: [string, string]; points: number | null }[];
}

/** Le prochain match du lecteur — ou celui qui est en cours (`startedAt` non nul). */
export interface MyDrawUpcoming {
  label: string;
  matchNumber: number;
  courtLabel: string | null;
  startedAt: string | null;
  /** Adversaire connu. `null` quand il dépend d'un match amont — voir `source`. */
  opponent: [string, string] | null;
  /** « Vainqueur M12 », « Perdant M7 », « Exempt » — d'où viendra l'adversaire. */
  source: string | null;
}

export interface MyDrawPlayed {
  label: string;
  matchNumber: number;
  opponent: [string, string] | null;
  /** Manches TOUJOURS écrites du côté du lecteur en premier. */
  sets: number[][] | null;
  won: boolean;
}

/**
 * Le tableau vu par un inscrit : son binôme, son prochain match, son parcours, sa place.
 * Servi par une route AUTHENTIFIÉE — le lecteur est identifié par son compte, jamais par
 * rapprochement de noms (deux homonymes du club suffiraient à se tromper de match).
 */
export interface MyTournamentDraw {
  drawStatus: DrawStatus;
  team: { players: [string, string]; seed: number | null };
  upcoming: MyDrawUpcoming | null;
  played: MyDrawPlayed[];
  rank: number | null;
  points: number | null;
}


/** Un terrain bloqué par une épreuve : une réservation ordinaire, sans joueur, à 0 €. */
export interface CourtBlock {
  id: string;
  resourceId: string;
  startTime: string;
  endTime: string;
}

/** Un créneau déjà vendu, que le blocage n'a donc pas pu prendre. */
export interface CourtBlockConflict {
  resourceId: string;
  startTime: string;
  endTime: string;
  reservationId: string;
  status: 'CONFIRMED' | 'PENDING';
  /** null = réservation du club (aucun joueur rattaché). */
  holderName: string | null;
  playerCount: number;
  paidCents: number;
}

export interface CourtBlockResult {
  created: number;
  requested: number;
  blocks: CourtBlock[];
  conflicts: CourtBlockConflict[];
}

/** État courant des blocages d'une épreuve — tout est DÉRIVÉ des réservations par le serveur. */
export interface CourtBlockView {
  resourceIds: string[];
  fromHm: string;
  toHm: string;
  /** Dates locales du club couvertes, "YYYY-MM-DD". */
  days: string[];
  /** Les jours couverts ne sont plus ceux de l'épreuve : ses horaires ont bougé depuis la pose. */
  stale: boolean;
  blocks: CourtBlock[];
}

export interface CourtBlockBody {
  resourceIds: string[];
  fromHm: string;
  toHm: string;
}

/** Épreuve dont on gère les terrains — le segment d'URL suit. */
export type CourtBlockHost = 'tournaments' | 'events';

export interface CourtBlockSeriesResult {
  createdSeries: Array<{
    resourceId: string;
    seriesId: string;
    created: number;
    skipped: Array<{ start: string; reason: string }>;
  }>;
}
export type ClubTaskStatus = 'TODO' | 'DOING' | 'DONE' | 'DEFERRED';
export type TaskPerson = { id: string; firstName: string; lastName: string };
export interface ClubTask {
  id: string; title: string; note: string; status: ClubTaskStatus; assigneeId: string | null;
  assignee: TaskPerson | null; createdBy: TaskPerson | null; updatedBy: TaskPerson | null;
  dueDate: string | null; version: number; createdAt: string; updatedAt: string; completedAt: string | null;
}
export type ClubTaskInput = Pick<ClubTask, 'title' | 'note' | 'status' | 'assigneeId' | 'dueDate'>;
export interface ClubTaskList { items: ClubTask[]; total: number; page: number; pageSize: number; viewerId: string; team: TaskPerson[] }
export interface CounterSearchResults {
  members: { userId: string; firstName: string; lastName: string; phone: string | null; membershipNo: string | null; status: string }[];
  reservations: { id: string; title: string | null; firstName: string | null; lastName: string | null; startTime: string; endTime: string; status: string; resourceName: string; date: string }[];
  moreMembers: boolean; moreReservations: boolean; timezone: string;
}
