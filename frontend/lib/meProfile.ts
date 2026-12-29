// Helpers PURS de la page Mon profil. Aucune horloge, aucun fetch, aucun JSX.
// Miroir de lib/admin/adminSettings.ts (Réglages du club) — même mécanique baseline/brouillon.
import type { MyProfile, Sex, PlayingSide, Handedness, StatsVisibility } from '@/lib/api';

export type ProfileTabKey = 'identite' | 'clubs' | 'niveau' | 'preferences' | 'confidentialite' | 'portefeuille' | 'securite';

export const PROFILE_TABS: { key: ProfileTabKey; label: string }[] = [
  { key: 'identite',        label: 'Identité' },
  { key: 'clubs',           label: 'Mes clubs' },
  { key: 'niveau',          label: 'Niveau' },
  { key: 'preferences',     label: 'Préférences' },
  { key: 'confidentialite', label: 'Confidentialité' },
  { key: 'portefeuille',    label: 'Portefeuille' },
  { key: 'securite',        label: 'Sécurité' },
];

/** Lit `?tab=` d'une query string ; défaut et valeur inconnue → 'identite'. */
export function parseProfileTab(search: string): ProfileTabKey {
  const raw = new URLSearchParams(search).get('tab');
  return PROFILE_TABS.some((t) => t.key === raw) ? (raw as ProfileTabKey) : 'identite';
}

/** Le CTA de la notif « X aimerait voir vos stats » pointe vers ?tab=confidentialite&suggest=CLUB_MEMBERS
 *  — seule valeur jamais émise par le backend (cf. notifyStatsAccessRequested), donc seule reconnue ici. */
export function suggestedVisibilityFromQuery(search: string): StatsVisibility | null {
  return new URLSearchParams(search).get('suggest') === 'CLUB_MEMBERS' ? 'CLUB_MEMBERS' : null;
}

/** Corps du PATCH /api/me. Assignable au paramètre de `api.updateMyProfile` (champs optionnels). */
export interface UpdateProfileBody {
  phone: string | null;
  sex: Sex | null;
  playingSide: PlayingSide | null;
  dominantHand: Handedness | null;
  birthDate: string | null;
  preferredSportId: string | null;
  locale: string | null;
  address: string | null;
  postalCode: string | null;
  city: string | null;
  showInLeaderboard: boolean;
  autoMatchProposals: boolean;
  acceptsFriendRequests: boolean;
  acceptsDirectMessages: boolean;
  statsVisibility: StatsVisibility;
}

/**
 * UNIQUE source de vérité des champs enregistrés — sert aussi au calcul isDirty.
 * ⚠️ Tout champ éditable d'un onglet DOIT figurer ici, sinon il est silencieusement
 * non-dirty et non-sauvé (piège documenté côté Réglages : showOtherClubsReservations).
 *
 * Trois normalisations, parce que la forme de LECTURE diffère de celle du FORMULAIRE :
 *  - preferredSport est un objet en lecture, un id en écriture ;
 *  - birthDate est un ISO complet en lecture, un YYYY-MM-DD dans le formulaire ;
 *  - locale absente s'affiche « fr » dans le <select>, donc vaut « fr » ici.
 * Les deux côtés passant par ce builder, ni un retour serveur en ISO ni une locale
 * nulle affichée « Français » ne rendent la page dirty sans changement visible.
 */
export function buildProfileBody(p: MyProfile): UpdateProfileBody {
  return {
    phone: p.phone?.trim() || null,
    sex: p.sex,
    playingSide: p.playingSide,
    dominantHand: p.dominantHand,
    birthDate: p.birthDate ? p.birthDate.slice(0, 10) : null,
    preferredSportId: p.preferredSport?.id ?? null,
    locale: p.locale ?? 'fr',
    address: p.address?.trim() || null,
    postalCode: p.postalCode?.trim() || null,
    city: p.city?.trim() || null,
    showInLeaderboard: p.showInLeaderboard,
    autoMatchProposals: p.autoMatchProposals,
    acceptsFriendRequests: p.acceptsFriendRequests,
    acceptsDirectMessages: p.acceptsDirectMessages,
    statsVisibility: p.statsVisibility,
  };
}

/** Vrai si le brouillon diffère de la baseline sur un champ enregistré. */
export function isDirty(server: MyProfile, draft: MyProfile): boolean {
  return JSON.stringify(buildProfileBody(server)) !== JSON.stringify(buildProfileBody(draft));
}

/** Caractères tolérés dans un numéro de tel (FR ou international, espacé ou non). */
const PHONE_CHARS_RE = /^[0-9+()\s.-]+$/;

/**
 * Contrôle SOUPLE, jamais bloquant (aucun format unique n'est imposé aux joueurs) :
 * un champ vide reste valide (le tel est optionnel), sinon on rejette les lettres et
 * les longueurs improbables. Sert uniquement d'indice visuel dans ProfileIdentity.
 */
export function phoneLooksValid(value: string): boolean {
  const v = value.trim();
  if (!v) return true;
  if (!PHONE_CHARS_RE.test(v)) return false;
  const digits = v.replace(/[^0-9]/g, '');
  return digits.length >= 6 && digits.length <= 15;
}

/**
 * Contrôle SOUPLE (même logique que phoneLooksValid) : un champ vide reste valide,
 * sinon on exige un code postal FR à 5 chiffres — seul format utilisé par l'app
 * aujourd'hui (métier franco-français, cf. CLAUDE.md).
 */
export function postalCodeLooksValid(value: string): boolean {
  const v = value.trim();
  if (!v) return true;
  return /^[0-9]{5}$/.test(v);
}

/** Licence = seconde ressource (endpoint distinct). Comparaison trim, comme l'envoi. */
export function licenceDirty(server: string, draft: string): boolean {
  return server.trim() !== draft.trim();
}

/**
 * Année d'adhésion pour la chip « Membre depuis {année} ».
 * Lit les 4 premiers caractères de l'ISO plutôt que `new Date()` : pur, sans fuseau
 * (un 31/12 23h UTC ne bascule pas d'année selon le fuseau du lecteur), donc stable.
 * Le plancher 1900 rend la fonction totale : il rejette `NaN` (date illisible) ET 0
 * (`Number('    ')` vaut 0 — sans lui, un blanc afficherait « Membre depuis 0 »).
 */
export function memberSinceYear(since: string | null | undefined): number | null {
  if (!since) return null;
  const y = Number(since.slice(0, 4));
  return y > 1900 ? y : null;
}
