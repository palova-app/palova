// Helpers purs de la table de marque (J/A) : pointage présence, cible de remplacement,
// file de sélection du banc. Aucun DOM, aucun appel réseau — la logique métier de gestes.
import type { MarkTablePresence, MarkTableRegistration, MarkTableSide, MarkTableView } from '../api';

/** Cycle de pointage d'un tap dans la grille : pas vu → présent → absent → pas vu. */
export function nextPresence(p: MarkTablePresence): MarkTablePresence {
  return p === 'UNSEEN' ? 'PRESENT' : p === 'PRESENT' ? 'ABSENT' : 'UNSEEN';
}

/** Libellé FR d'un statut de présence — nom accessible des lignes joueur (la pastille
 *  elle-même est dessinée et `aria-hidden`, cf. `PresencePip`). */
export function presenceLabel(p: MarkTablePresence): string {
  return p === 'PRESENT' ? 'présent' : p === 'ABSENT' ? 'absent' : 'pas encore pointé';
}

/**
 * État d'un binôme, seule information que le J/A lit à distance (elle porte la couleur du
 * liseré de la tuile) :
 *  - `WAITING`    — sur la liste d'attente, hors tableau ;
 *  - `INCOMPLETE` — au moins un absent : c'est CE binôme qui demande une action (remplacer/forfait) ;
 *  - `READY`      — les deux présents, rien à faire ;
 *  - `PENDING`    — personne d'absent, pas encore complet.
 */
export type TeamState = 'WAITING' | 'INCOMPLETE' | 'READY' | 'PENDING';

export function teamState(reg: Pick<MarkTableRegistration, 'status' | 'captain' | 'partner'>): TeamState {
  if (reg.status === 'WAITLISTED') return 'WAITING';
  const both = [reg.captain.presence, reg.partner.presence];
  if (both.includes('ABSENT')) return 'INCOMPLETE';
  if (both.every((p) => p === 'PRESENT')) return 'READY';
  return 'PENDING';
}

/**
 * Décompte des places du tableau (liste d'attente exclue, comme `totalSlots` côté serveur).
 * `pointedCount` du serveur ne compte QUE les présents : le J/A a besoin du détail pour
 * savoir ce qu'il lui reste à faire (un absent est pointé, mais il manque).
 */
export function presenceCounts(regs: MarkTableRegistration[]): { present: number; absent: number; unseen: number; slots: number } {
  const c = { present: 0, absent: 0, unseen: 0, slots: 0 };
  for (const r of regs) {
    if (r.status !== 'CONFIRMED') continue;
    for (const p of [r.captain.presence, r.partner.presence]) {
      c.slots++;
      if (p === 'PRESENT') c.present++;
      else if (p === 'ABSENT') c.absent++;
      else c.unseen++;
    }
  }
  return c;
}

/** Comparaison de noms tolérante aux accents et à la casse (recherche du J/A : on lui
 *  épelle « Lefevre », la base dit « Lefèvre »). */
function fold(s: string): string {
  return s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
}

/** Un binôme correspond à la recherche si l'un de ses deux joueurs correspond (nom ou licence). */
export function registrationMatches(reg: MarkTableRegistration, query: string): boolean {
  const q = fold(query.trim());
  if (!q) return true;
  return [reg.captain, reg.partner].some((p) => (
    fold(`${p.firstName} ${p.lastName}`).includes(q) || (p.membershipNo ?? '').toLowerCase().includes(q)
  ));
}

/** Libellés FR des codes d'erreur backend de la table de marque. */
export const MARK_TABLE_ERRORS: Record<string, string> = {
  NOT_A_MEMBER: "Ce joueur n'est pas membre du club.",
  ALREADY_REGISTERED: 'Ce joueur est déjà engagé dans ce tournoi.',
  ALREADY_ON_BENCH: 'Ce joueur est déjà sur le banc.',
  BENCH_ENTRY_NOT_FOUND: 'Introuvable sur le banc.',
  REGISTRATION_NOT_FOUND: 'Inscription introuvable.',
  SEX_REQUIRED: 'Ce membre doit renseigner son sexe dans son profil avant de jouer un tableau genré.',
  GENDER_MISMATCH: 'Cette composition ne respecte pas le tableau (genre).',
  TOURNAMENT_NOT_OPEN: "Ce tournoi n'accepte plus d'inscriptions.",
  TOURNAMENT_NOT_YOURS: "Vous n'êtes plus juge-arbitre de ce tournoi.",
  TOURNAMENT_NOT_FOUND: 'Ce tournoi est introuvable.',
  NOT_A_REFEREE: 'Accès réservé aux juges-arbitres du club.',
  PARTNER_IS_SELF: 'Un joueur ne peut pas être apparié avec lui-même.',
  DRAW_RUNNING: 'Le tableau est lancé — la composition est figée (les remplacements restent possibles).',
  USER_BLOCKED: 'Vous ne pouvez pas écrire à ce joueur.',
  NOT_CO_MEMBERS: "Ce joueur n'est plus membre actif du club.",
};

/** Message d'erreur affichable : code backend connu → libellé FR, sinon le message brut. */
export function markTableErrorLabel(e: unknown): string {
  const msg = (e as Error).message;
  return MARK_TABLE_ERRORS[msg] ?? msg;
}

/** Vrai sur les 2 pages plein écran de la table de marque (J/A ou staff) — sert à
 * couper le chrome global (footer, bannières) qui casserait le mode "chrome minimal". */
export function isMarkTableRoute(pathname: string): boolean {
  return /^\/me\/refereeing\/[^/]+$/.test(pathname) || /^\/admin\/tournaments\/[^/]+\/table$/.test(pathname);
}

/**
 * Toutes les routes « chrome minimal » (table de marque + tableaux TMC + écran TV) :
 * consommée par Footer/AnalyticsConsent/LegalUpdateBanner pour couper le chrome global.
 */
export function isChromelessRoute(pathname: string): boolean {
  return (
    isMarkTableRoute(pathname) ||
    /^\/me\/refereeing\/[^/]+\/tableaux$/.test(pathname) ||
    /^\/admin\/tournaments\/[^/]+\/tableaux$/.test(pathname) ||
    /^\/tournois\/[^/]+\/ecran$/.test(pathname)
  );
}

/** Libellé FR d'un genre de tableau (miroir de `GENDER_LABEL` de MarkTable, gardé ici pour
 *  que les raisons d'inéligibilité soient calculées avec le reste de la logique pure). */
const GENDER_FR: Record<string, string> = { MEN: 'Messieurs', WOMEN: 'Dames', MIXED: 'Mixte' };

/**
 * Miroir client de `assertGender` (backend, tournament.service.ts). Sert à ne PAS proposer un
 * remplaçant que le serveur refusera — jamais à autoriser quoi que ce soit : le serveur reste
 * souverain.
 *
 * ⚠️ Le test du sexe non renseigné passe AVANT le raccourci « Messieurs ouvert aux femmes » :
 * côté serveur, `SEX_REQUIRED` est levé avant même l'appel à `assertGender`.
 */
export function isCompositionAllowed(
  gender: string, openToWomen: boolean,
  a: 'MALE' | 'FEMALE' | null, b: 'MALE' | 'FEMALE' | null,
): boolean {
  if (!a || !b) return false;
  if (gender === 'MEN' && openToWomen) return true;
  if (gender === 'MEN') return a === 'MALE' && b === 'MALE';
  if (gender === 'WOMEN') return a === 'FEMALE' && b === 'FEMALE';
  return (a === 'MALE' && b === 'FEMALE') || (a === 'FEMALE' && b === 'MALE');
}

export type SubstituteOrigin = 'BENCH' | 'WAITLIST';

export interface SubstituteCandidate {
  userId: string;
  firstName: string;
  lastName: string;
  avatarUrl: string | null;
  /** Origine BENCH : la source du banc, pour le badge. Origine WAITLIST : null. */
  benchSource: 'FORFEIT' | 'WALK_IN' | 'WAITLIST_RELEASED' | null;
  origin: SubstituteOrigin;
  /** Origine WAITLIST : l'inscription à libérer et le partenaire qui tombera au banc. */
  release: { regId: string; partnerName: string; waitlistPosition: number | null } | null;
  /** null = éligible. Sinon la raison, affichée en gris — jamais masquée (masquer se lit
   *  comme un bug : « pourquoi Anne n'est pas dans la liste ? »). */
  ineligible: string | null;
}

/**
 * Le vivier de remplaçants pour UNE place précise, dans l'ordre de disponibilité :
 * banc-forfait (leur binôme est déjà parti, ils attendent) → reste du banc (ordre d'arrivée,
 * déjà trié par le serveur) → liste d'attente par position.
 *
 * L'éligibilité se juge contre le partenaire **qui reste**, jamais contre le joueur remplacé.
 */
export function buildSubstitutes(view: MarkTableView, regId: string, side: MarkTableSide): SubstituteCandidate[] {
  const target = view.registrations.find((r) => r.id === regId);
  if (!target) return [];
  const staying = side === 'CAPTAIN' ? target.partner : target.captain;
  const { gender, openToWomen } = view.tournament;
  const excluded = new Set([target.captain.userId, target.partner.userId]);

  const reason = (sex: 'MALE' | 'FEMALE' | null): string | null => {
    if (isCompositionAllowed(gender, openToWomen, sex, staying.sex)) return null;
    if (!sex) return 'sexe non renseigné dans son profil';
    return `ne convient pas à ce tableau (${GENDER_FR[gender] ?? gender})`;
  };

  const bench: SubstituteCandidate[] = view.bench
    .filter((b) => !excluded.has(b.userId))
    .map((b) => ({
      userId: b.userId, firstName: b.firstName, lastName: b.lastName, avatarUrl: b.avatarUrl,
      benchSource: b.source, origin: 'BENCH' as const, release: null, ineligible: reason(b.sex),
    }));
  // tri stable : les forfaits d'abord, le reste garde l'ordre d'arrivée du serveur
  bench.sort((a, b) => Number(b.benchSource === 'FORFEIT') - Number(a.benchSource === 'FORFEIT'));

  const waiting: SubstituteCandidate[] = [];
  for (const r of view.registrations) {
    if (r.status !== 'WAITLISTED') continue;
    for (const [me, other] of [[r.captain, r.partner], [r.partner, r.captain]] as const) {
      if (excluded.has(me.userId)) continue;
      waiting.push({
        userId: me.userId, firstName: me.firstName, lastName: me.lastName, avatarUrl: me.avatarUrl,
        benchSource: null, origin: 'WAITLIST',
        release: { regId: r.id, partnerName: `${other.firstName} ${other.lastName}`.trim(), waitlistPosition: r.waitlistPosition },
        ineligible: reason(me.sex),
      });
    }
  }

  return [...bench, ...waiting];
}

export interface OpenSlot {
  regId: string;
  side: MarkTableSide;
  /** Le joueur actuellement sur cette place — c'est LUI qu'on remplace. */
  playerName: string;
  /** Le coéquipier qui reste : lève l'ambiguïté entre deux places du même tableau. */
  partnerName: string;
  presence: MarkTablePresence;
  ineligible: string | null;
}

const PRESENCE_RANK: Record<MarkTablePresence, number> = { ABSENT: 0, UNSEEN: 1, PRESENT: 2 };

/**
 * Les places du TABLEAU où l'on peut poser un joueur seul, les manquantes d'abord. La liste
 * d'attente en est exclue : on n'installe personne dans une inscription qui n'a pas de place.
 * `sex` est celui du joueur à placer — l'éligibilité se juge contre le coéquipier qui reste.
 */
export function buildOpenSlots(view: MarkTableView, sex: 'MALE' | 'FEMALE' | null): OpenSlot[] {
  const { gender, openToWomen } = view.tournament;
  const slots: OpenSlot[] = [];
  for (const r of view.registrations) {
    if (r.status === 'WAITLISTED') continue;
    for (const [side, me, other] of [['CAPTAIN', r.captain, r.partner], ['PARTNER', r.partner, r.captain]] as const) {
      // Même ordre de branches que `reason()` dans buildSubstitutes ci-dessus : le partenaire
      // qui reste (`other`) est déjà nommé par `partnerName`, ne pas le re-nommer ici. Le
      // profil incomplet du joueur qu'on cherche à placer (`sex` non renseigné) prime sur le
      // message de conflit de genre.
      const ineligible = isCompositionAllowed(gender, openToWomen, sex, other.sex)
        ? null
        : !sex
          ? 'sexe non renseigné dans son profil'
          : `ne convient pas à ce tableau (${GENDER_FR[gender] ?? gender})`;
      slots.push({
        regId: r.id, side, presence: me.presence,
        playerName: `${me.firstName} ${me.lastName}`.trim(),
        partnerName: `${other.firstName} ${other.lastName}`.trim(),
        ineligible,
      });
    }
  }
  return slots.sort((a, b) => PRESENCE_RANK[a.presence] - PRESENCE_RANK[b.presence]);
}

/**
 * Brouillon posé dans le composer, jamais envoyé tout seul. Un joueur déjà PRESENT n'en reçoit
 * pas : le J/A l'a sous les yeux, lui imposer une phrase serait faux.
 */
export function contactDraft(opts: {
  firstName: string;
  tournamentName: string;
  startLabel: string | null;
  context: 'DRAW' | 'WAITLIST' | 'BENCH';
  presence: MarkTablePresence | null;
}): string | undefined {
  const { firstName, tournamentName, startLabel, context, presence } = opts;
  if (context === 'WAITLIST') {
    return `Bonjour ${firstName}, une place se libère sur ${tournamentName}. Vous êtes toujours disponible ?`;
  }
  if (context === 'BENCH') {
    return `Bonjour ${firstName}, je cherche à vous placer sur ${tournamentName}. Vous êtes toujours là ?`;
  }
  if (presence === 'PRESENT') return undefined;
  const when = startLabel ? ` (début ${startLabel})` : '';
  return `Bonjour ${firstName}, on ne vous a pas encore vu pour ${tournamentName}${when}. Vous arrivez ?`;
}
