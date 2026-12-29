// Helpers purs des tableaux TMC : libellés de tours, groupement, provenance des slots,
// avancement. Aucun DOM, aucun appel réseau (modèle lib/tournament/markTable.ts).
import type { DrawMatch, PublicDrawMatch } from '../api';

/** Sous-ensemble commun aux vues J/A/staff et publique. */
type AnyDrawMatch = DrawMatch | PublicDrawMatch;

/**
 * GÉOMÉTRIE DU TABLEAU — le plateau ENTIER n'est pas un arbre, et c'est le point à comprendre
 * avant de toucher à l'affichage.
 *
 * Un Monrad routé n'élimine personne : chaque match a DEUX sorties (le vainqueur monte, le
 * perdant descend d'une bande) et chaque tour compte donc toujours `taille/2` matchs — 32
 * matchs sur 4 tours pour un tableau de 16, jamais 8 puis 4 puis 2 puis 1. Vouloir tout
 * disposer d'un coup en arbre est sans issue : centrer un match entre ses deux matchs amont
 * place le vainqueur et le perdant à la MÊME hauteur, et deux bandes indépendantes se
 * superposent.
 *
 * La sortie n'est pas de renoncer à l'arbre, c'est de le chercher au bon endroit : la CHAÎNE
 * DES VAINQUEURS, elle, est un arbre binaire parfait. `bracketTrees()` partitionne le tableau
 * en tels arbres — le tableau principal plus les blocs de classement —, chacun se dessinant
 * comme la feuille imprimée que tout le monde sait lire.
 */

/** Un tableau classique : des tours qui se réduisent de moitié jusqu'à un match terminal. */
export interface BracketTree<M extends AnyDrawMatch = AnyDrawMatch> {
  /** Titre du bloc — « Tableau principal », sinon la bande d'entrée. */
  label: string;
  /** Bande de places des matchs d'entrée (les meilleures places encore en jeu). */
  from: number;
  to: number;
  /** Un tableau de matchs par tour, du premier au terminal. Chaque tour vaut la moitié du précédent. */
  rounds: M[][];
}

/**
 * Découpe le tableau en TABLEAUX CLASSIQUES — la forme en arbre que tout joueur de padel
 * reconnaît, et celle des feuilles imprimées.
 *
 * Le plateau entier n'est pas un arbre (chaque match a deux sorties, cf. plus haut), mais la
 * CHAÎNE DES VAINQUEURS en est un : en ne suivant que `winnerTo`, chaque match a exactement
 * deux matchs amont, ou aucun s'il est un match d'entrée. Grouper les matchs par leur terminal
 * (le bout de leur chaîne de vainqueurs) partitionne donc le tableau en arbres binaires
 * PARFAITS, sans perte : un tableau de 16 donne 8 arbres, dont le principal 8→4→2→1 (M1-8,
 * M9-12, M17-18, M25) et sept blocs de classement. Vérifié sur 8, 16 et 32.
 *
 * Les matchs d'entrée d'un bloc de classement reçoivent des PERDANTS du tour précédent — d'où
 * les « Perdant M9 » qu'on y lit avant les premiers scores.
 *
 * Retour trié par meilleure place en jeu : tableau principal, puis places 3-4, 5 à 8, etc.
 *
 * ⚠️ **`teamCount` supprime les places QUI N'EXISTENT PAS.** Douze paires jouent dans un
 * tableau de seize : le plateau porte donc des blocs « 13 · 14 » et « 15 · 16 » dont tous les
 * matchs sont des exemptions. Ils s'affichaient, vides, et un joueur qui a compté douze
 * binômes lisait une page qui en annonce seize.
 *
 * ⚠️ **Le critère est la PLACE, jamais « aucune équipe dans l'arbre ».** Un bloc de classement
 * légitime est vide lui aussi tant que les matchs qui l'alimentent ne sont pas joués — le
 * masquer ferait disparaître la forme du tournoi au moment précis où on la découvre. Une place
 * au-delà de l'effectif, elle, ne peut être atteinte par personne, jamais.
 */
export function bracketTrees<M extends AnyDrawMatch>(matches: M[], teamCount?: number): BracketTree<M>[] {
  const byId = new Map(matches.map((m) => [m.id, m]));
  const terminalOf = (m: M): M => {
    // Garde-fou : un routage circulaire (impossible par construction) ne doit pas figer la page.
    let cur = m;
    for (let hops = 0; hops < matches.length; hops++) {
      const next = cur.winnerToMatchId ? byId.get(cur.winnerToMatchId) : undefined;
      if (!next) break;
      cur = next;
    }
    return cur;
  };

  const groups = new Map<string, M[]>();
  for (const m of matches) {
    const key = terminalOf(m).id;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key)!.push(m);
  }

  const trees = [...groups.values()].map((list): BracketTree<M> => {
    const rounds = groupByRound(list).map((g) => g.matches);
    const entry = rounds[0][0];
    return {
      label: `Places ${entry.bracketFrom} à ${entry.bracketTo}`,
      from: entry.bracketFrom,
      to: entry.bracketTo,
      rounds,
    };
  }).sort((a, b) => a.from - b.from || b.rounds.length - a.rounds.length);

  const kept = teamCount != null && teamCount > 0
    ? trees.filter((t) => t.from <= teamCount)
    : trees;

  // Le premier bloc part de la place 1 et accueille tout le monde : c'est LE tableau.
  if (kept.length > 0) kept[0].label = 'Tableau principal';
  return kept;
}

/**
 * Les matchs qui décident d'une place QUI EXISTE — même règle que `bracketTrees`, pour les vues
 * tour par tour. ⚠️ Sans elle, l'écran de salle d'un tournoi à 24 binômes annonçait un match
 * « places 29-30 » : le tableau fait 32, mais personne ne peut finir 29ᵉ.
 */
export function existingMatches<M extends AnyDrawMatch>(matches: M[], teamCount?: number): M[] {
  if (teamCount == null || teamCount <= 0) return matches;
  const kept = new Set(bracketTrees(matches, teamCount).flatMap((t) => t.rounds.flat().map((m) => m.id)));
  return matches.filter((m) => kept.has(m.id));
}

/**
 * L'état d'un match — quatre situations qui n'appellent pas le même geste : il se joue, il peut
 * partir, il est joué, il n'aura pas lieu (et une cinquième, l'amont pas encore résolu).
 *
 * ⚠️ **Le SEUL juge de l'état d'un match.** Les deux dessins de carte (l'arbre et la liste) le
 * lisent ici : chacun avec sa propre suite de `if` finirait par peindre en vert un match que
 * l'autre montre en attente — et l'écran qui aurait tort serait celui qu'on regarde au bord du
 * terrain.
 */
export type MatchState = 'live' | 'ready' | 'done' | 'bye' | 'pending';

export function matchState(m: AnyDrawMatch): MatchState {
  if (m.teamABye || m.teamBBye) return 'bye';
  if (isLive(m)) return 'live';
  if (m.winner != null) return 'done';
  return m.teamA && m.teamB ? 'ready' : 'pending';
}

/** « 3 · 4 » — les places qu'un tableau de classement départage. */
export function placesLabel([from, to]: [number, number]): string {
  return from === to ? String(from) : `${from} · ${to}`;
}

/** Titre de colonne d'un tour — le dernier porte toutes les finales de classement. */
export function roundLabel(round: number, rounds: number): string {
  return round === rounds ? 'Finales' : `Tour ${round}`;
}

/** Groupes par tour croissant, positions triées dans chaque tour. */
export function groupByRound<M extends AnyDrawMatch>(matches: M[]): { round: number; matches: M[] }[] {
  const byRound = new Map<number, M[]>();
  for (const m of matches) {
    if (!byRound.has(m.round)) byRound.set(m.round, []);
    byRound.get(m.round)!.push(m);
  }
  return [...byRound.entries()]
    .sort(([a], [b]) => a - b)
    .map(([round, ms]) => ({ round, matches: ms.sort((a, b) => a.position - b.position) }));
}

/** Numéro d'affichage « match n » : ordre (tour, position) sur tout le tableau. */
export function matchNumber(m: AnyDrawMatch, all: AnyDrawMatch[]): number {
  const sorted = [...all].sort((a, b) => a.round - b.round || a.position - b.position);
  return sorted.findIndex((x) => x.id === m.id) + 1;
}

/** « 6-3 · 4-6 · 10-7 » — vide sans manches (forfait ou exemption). */
export function formatSets(sets: number[][] | null): string {
  return sets ? sets.map(([a, b]) => `${a}-${b}`).join(' · ') : '';
}

/**
 * Provenance d'un slot vide : « Vainqueur M3 » / « Perdant M7 » (routage amont), « Exempt »
 * sur un bye, vide si la source est inconnue (ne devrait pas arriver). Forme courte volontaire :
 * avant le premier score, ces libellés occupent les deux tiers du plateau — « Vainqueur match 3 »
 * y était tronqué par l'ellipse sur une carte de 262px.
 */
export function slotSourceLabel(m: AnyDrawMatch, slot: 1 | 2, all: AnyDrawMatch[]): string {
  if ((slot === 1 && m.teamABye) || (slot === 2 && m.teamBBye)) return 'Exempt';
  const asWinner = all.find((x) => x.winnerToMatchId === m.id && x.winnerToSlot === slot);
  if (asWinner) return `Vainqueur M${matchNumber(asWinner, all)}`;
  const asLoser = all.find((x) => x.loserToMatchId === m.id && x.loserToSlot === slot);
  if (asLoser) return `Perdant M${matchNumber(asLoser, all)}`;
  return '';
}

/** Jouable = deux équipes réelles connues, pas encore de vainqueur. */
export function playableMatches<M extends AnyDrawMatch>(matches: M[]): M[] {
  return matches.filter((m) => m.winner === null && m.teamA !== null && m.teamB !== null);
}

/** Un match de la file « À lancer », avec le repos de ses deux paires. */
export interface QueueEntry<M extends DrawMatch = DrawMatch> {
  match: M;
  /** Minutes depuis la fin du dernier match JOUÉ de chaque paire ; `null` = pas encore jouée. */
  rest: [number | null, number | null];
  /** Au moins une paire n'a pas eu son repos réglementaire. Avertit, ne bloque jamais. */
  tooEarly: boolean;
}

/**
 * Fin du dernier match JOUÉ d'une paire. Une exemption ou un walkover n'a pas été joué : il ne
 * fatigue personne, il ne compte donc pas.
 */
function lastPlayedEnd(regId: string, matches: DrawMatch[]): number | null {
  let last: number | null = null;
  for (const m of matches) {
    if (m.winner === null || m.walkover || !m.playedAt) continue;
    if (m.teamA?.regId !== regId && m.teamB?.regId !== regId) continue;
    const t = Date.parse(m.playedAt);
    if (!Number.isNaN(t) && (last === null || t > last)) last = t;
  }
  return last;
}

/**
 * **La file « À lancer », dans l'ordre où un J/A les enverrait.**
 *
 * Règle FFT : l'ordre des matchs appartient au J/A, la seule contrainte est le repos minimum
 * d'une paire entre deux matchs (`restMinutes` du format). D'où le tri :
 * 1. les matchs dont les deux paires ont eu leur repos passent devant ceux qui partiraient trop tôt ;
 * 2. tour par tour (un Monrad fait jouer tout le monde à chaque tour) ;
 * 3. dans un tour, la paire la MOINS reposée des deux décide — la plus reposée en tête ;
 * 4. à égalité, l'ordre du tableau.
 *
 * ⚠️ Un match « trop tôt » reste dans la file, en bas et signalé : c'est le J/A qui tranche
 * (un joueur qui demande à enchaîner, un terrain qui se libère en fin de journée).
 */
export function readyQueue<M extends DrawMatch>(
  matches: M[], restMinutes: number, now: Date,
): QueueEntry<M>[] {
  const nowMs = now.getTime();
  const restOf = (regId: string | undefined): number | null => {
    if (!regId) return null;
    const end = lastPlayedEnd(regId, matches);
    return end === null ? null : Math.max(0, Math.floor((nowMs - end) / 60_000));
  };
  // Une paire qui n'a pas encore joué est reposée « à l'infini ».
  const weakest = (r: [number | null, number | null]) =>
    Math.min(r[0] ?? Infinity, r[1] ?? Infinity);

  const entries = playableMatches(matches)
    .filter((m) => m.startedAt === null)
    .map((m) => {
      const rest: [number | null, number | null] = [restOf(m.teamA?.regId), restOf(m.teamB?.regId)];
      return { match: m, rest, tooEarly: weakest(rest) < restMinutes };
    });
  const num = (m: M) => matchNumber(m, matches);
  return entries.sort((a, b) =>
    Number(a.tooEarly) - Number(b.tooEarly)
    || a.match.round - b.match.round
    || weakest(b.rest) - weakest(a.rest)
    || num(a.match) - num(b.match));
}

/** « 45 min », « 1 h 05 » — une durée de repos lisible. */
export function formatRest(minutes: number): string {
  if (minutes < 60) return `${minutes} min`;
  const h = Math.floor(minutes / 60);
  const mm = minutes % 60;
  return `${h} h ${String(mm).padStart(2, '0')}`;
}

/**
 * « x/y matchs joués » — seuls les matchs RÉELS comptent : les exemptions (walkovers,
 * fantômes) sont exclues, les matchs dont l'amont n'est pas résolu comptent comme à jouer.
 */
export function progressCounts(matches: AnyDrawMatch[]): { scored: number; total: number } {
  const scored = matches.filter((m) => m.winner !== null && !m.walkover).length;
  const pending = matches.filter((m) => m.winner === null).length;
  return { scored, total: scored + pending };
}

export function progressLabel(matches: AnyDrawMatch[]): string {
  const { scored, total } = progressCounts(matches);
  return `${scored}/${total} matchs joués`;
}

/**
 * La part jouée du tournoi, pour une jauge.
 * ⚠️ **Elle DÉRIVE de `progressCounts`**, elle ne recompte rien : la jauge de l'écran de salle
 * et le « 12/20 » écrit juste à côté doivent bouger ensemble, et deux comptages jumeaux
 * finiraient par annoncer deux avancements différents sur la même ligne.
 */
export function playedRatio(matches: AnyDrawMatch[]): number {
  const { scored, total } = progressCounts(matches);
  return total === 0 ? 0 : scored / total;
}

/**
 * Les nombres de têtes de série protégeables — miroir de `seedChoices` (backend).
 *
 * ⚠️ Des puissances de 2 uniquement : les TS se placent par BANDES ({1},{2},{3,4},{5..8}…),
 * et une bande à moitié remplie mettrait deux paires de même rang dans des quarts tirés au
 * hasard, ce que la règle fédérale interdit précisément d'arbitrer.
 * ⚠️ Simple aide à la SAISIE : le serveur plafonne de toute façon (`composeSlots`), donc une
 * valeur trop grande n'abîme rien — elle est ramenée au maximum du tableau.
 */
export function seedChoices(size: number, n: number): number[] {
  const max = Math.min(n, size / 2);
  const out: number[] = [];
  for (let k = 2; k <= max; k *= 2) out.push(k);
  return out;
}

/** Aperçu client du tableau pour N binômes (null hors 4..50) — miroir du moteur serveur. */
export function previewBracket(n: number): { size: number; byes: number; seedCount: number } | null {
  if (!Number.isInteger(n) || n < 4 || n > 50) return null;
  let size = 4;
  while (size < n) size *= 2;
  const byes = size - n;
  return { size, byes, seedCount: Math.min(Math.max(size / 4, byes, 2), n) };
}

/** Phrase d'explication du tableau généré (composeur + carte publique). */
export function bracketExplanation(teamCount: number, size: number, byes: number, _seedCount: number): string {
  if (byes === 0) {
    return `${teamCount} binômes → tableau complet de ${size} : tout le monde joue le tour 1.`;
  }
  return `${teamCount} binômes → tableau de ${size} : les têtes de série 1 à ${byes} sont exemptées et entrent directement au tour suivant.`;
}

/**
 * Combien de matchs joue une paire dans un tableau de `size`.
 *
 * ⚠️ **C'est l'argument de vente du format, et il n'était écrit nulle part.** Le Monrad routé
 * n'élimine personne : chaque paire joue TOUS les tours, on perd un match et on descend dans le
 * tableau de classement au lieu de rentrer chez soi. Le nombre de tours est donc `log₂(taille)`,
 * et une paire exemptée du premier tour en joue exactement un de moins.
 *
 * ⚠️ **Ce n'est pas un réglage** : il découle de la taille du tableau. Un joueur qui lit
 * « 3 à 4 matchs » sait ce qu'il vient faire de sa journée — c'est la question qu'il pose au
 * comptoir, et la raison pour laquelle la FFT recommande des poules sous 8 paires.
 */
export function matchesPerPair(size: number, byes: number): { min: number; max: number } {
  const rounds = Math.round(Math.log2(size));
  return { min: byes > 0 ? rounds - 1 : rounds, max: rounds };
}

/** Le même, en une phrase — « 4 matchs » ou « 3 à 4 matchs ». */
export function matchesPerPairLabel(size: number, byes: number): string {
  const { min, max } = matchesPerPair(size, byes);
  return min === max ? `${max} matchs` : `${min} à ${max} matchs`;
}

/** Libellés FR des codes d'erreur du moteur de tableaux. */
export const DRAW_ERRORS: Record<string, string> = {
  NOT_PADEL_TOURNAMENT: 'Les tableaux ne sont disponibles que pour les tournois de padel.',
  DRAW_SIZE_INVALID: 'Il faut entre 4 et 50 binômes confirmés pour composer un tableau.',
  DRAW_NOT_COMPOSING: "Le tableau n'est pas en composition.",
  DRAW_RUNNING: 'Le tableau est lancé — la composition est figée.',
  DRAW_NOT_RUNNING: "Le tableau n'est pas encore lancé.",
  DRAW_STALE: 'Les inscriptions ont changé depuis la composition — recomposez le tableau.',
  MATCH_NOT_FOUND: 'Match introuvable.',
  MATCH_NOT_READY: 'Les deux équipes de ce match ne sont pas encore connues.',
  MATCH_IS_BYE: 'Ce match est une exemption — rien à saisir.',
  DOWNSTREAM_SCORED: 'Des matchs suivants sont déjà scorés.',
  TOURNAMENT_CANCELLED: 'Ce tournoi est annulé — le tableau est gelé.',
  TOURNAMENT_NOT_FOUND: 'Ce tournoi est introuvable.',
  TOURNAMENT_NOT_YOURS: "Vous n'êtes plus juge-arbitre de ce tournoi.",
  NOT_A_REFEREE: 'Accès réservé aux juges-arbitres du club.',
  VALIDATION_ERROR: 'Saisie invalide.',
  SCORE_FORMAT_INVALID: 'Format de score inconnu.',
  MATCH_ALREADY_STARTED: 'Ce match est déjà lancé.',
  MATCH_ALREADY_SCORED: 'Ce match a déjà un score.',
  DRAW_NOT_AVAILABLE: "Le tableau n'est pas encore public.",
  TOURNAMENT_NOT_OPEN: "Publiez d'abord le tournoi.",
  REGISTRATION_NOT_FOUND: "Cette paire n'est plus inscrite.",
  CONVOCATION_CLOSED: 'Le tournoi est terminé : plus de convocation à envoyer.',
  CONVOCATION_NOTHING_TO_SEND: 'Toutes les paires sont déjà prévenues.',
  CONVOCATION_PAST: 'Une des heures à envoyer est déjà passée. Corrigez-la avant l’envoi.',
  // ⚠️ Un code absent de cette table s'affiche BRUT : « IMPORT_TOO_LARGE » sous les yeux du
  // juge-arbitre, sans rien lui dire de ce qu'il doit couper. Le plafond est nommé.
  IMPORT_TOO_LARGE: 'Fichier trop gros : 200 binômes au maximum par import.',
};

/** Message affichable : code connu → libellé FR, sinon le message brut. */
export function drawErrorLabel(e: unknown): string {
  const msg = (e as Error).message;
  return DRAW_ERRORS[msg] ?? msg;
}

/** Un match est en cours s'il a été lancé et n'a pas encore de vainqueur. */
export function isLive(m: { startedAt: string | null; winner: 1 | 2 | null }): boolean {
  return m.startedAt !== null && m.winner === null;
}

/** Minutes écoulées depuis le lancement, 0 minimum. `now` injecté pour les tests. */
export function liveMinutes(startedAt: string | null, now: Date): number {
  if (!startedAt) return 0;
  return Math.max(0, Math.floor((now.getTime() - new Date(startedAt).getTime()) / 60_000));
}

/** « 23 min » / « 1 h 05 » — durée d'un match en cours. */
export function formatElapsed(minutes: number): string {
  if (minutes < 60) return `${minutes} min`;
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return `${h} h ${String(m).padStart(2, '0')}`;
}
