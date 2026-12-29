// Agrégat statistique d'un joueur — matchs, sets, jeux, séries, partenaires et adversaires
// fréquents. Module PUR : aucun accès Prisma, aucune horloge (les fenêtres s'ancrent sur les
// dates des données), sur le modèle de `playerTogether.ts`.
//
// ⚠️ **L'agrégat porte sur TOUT l'historique confirmé, jamais sur la page d'historique
// affichée.** C'est la raison d'être de ce module : la fiche calculait ses chiffres côté
// client depuis les 10 matchs chargés, et affichait donc « 10 matchs » sous un en-tête qui
// annonçait « 13 matchs depuis juin 2026 » — deux nombres contradictoires à 40 px d'écart,
// dont le plus visible était faux. Toute évolution qui referait l'agrégat sur `matches`
// (la page) réintroduirait ce bug à l'identique.
//
// ⚠️ Ce module est le **pendant serveur** de `computePlayerStats` (frontend/lib/level/playerStats.ts),
// qui reste en service pour MES propres matchs (déjà tous chargés dans « Mon profil › Niveau »).
// Les deux doivent rendre les mêmes chiffres sur les mêmes données : un joueur qui lit sa
// fiche et celle que voit son partenaire ne doit pas y trouver deux bilans différents. Les
// définitions à tenir identiques sont : un set compte pour celui qui a le plus de jeux (un set
// nul ne compte pour personne), un match nul n'entre ni dans `played` ni dans la forme, et la
// série en cours est signée.

import { DateTime } from 'luxon';

export interface AggregateMatchPlayer {
  userId: string;
  team: number;
  firstName: string;
  lastName: string;
  pseudo: string | null;
}

export interface AggregateMatchRow {
  /** Équipe du joueur SUJET de la fiche. */
  myTeam: number;
  playedAt: Date;
  sets: [number, number][];
  winningTeam: number | null;
  players: AggregateMatchPlayer[];
  /** Fuseau du club où le match s'est joué — indispensable aux habitudes de jeu : `playedAt`
   *  est en UTC, et un match de 20 h à Paris y est stocké à 18 h. Sans lui, « joue en soirée »
   *  deviendrait « joue l'après-midi » pour tout le monde, six mois par an. */
  timezone: string;
}

/** Bilan avec un autre joueur — sert aux deux listes (partenaires et adversaires). */
export interface PeerStat {
  userId: string;
  firstName: string;
  lastName: string;
  pseudo: string | null;
  played: number;
  /** Victoires du SUJET dans ces matchs — donc « gagnés ensemble » côté partenaire, et
   *  « gagnés contre lui » côté adversaire. Le libellé est porté par l'écran, pas ici. */
  wins: number;
}

/** Tranches de la journée, en heure LOCALE du club. Quatre, pas cinq : « fin de matinée » et
 *  « début d'après-midi » ne changent rien à la décision de proposer un match. */
export type DaySlot = 'MORNING' | 'NOON' | 'AFTERNOON' | 'EVENING';

/** Habitudes de jeu, dérivées des dates de matchs — jamais déclarées par le joueur (d'autres applis,
 *  lui, les fait saisir : un champ de plus à remplir, et faux dès qu'on change de rythme).
 *  Chaque moitié est indépendante et vaut `null` quand rien ne se dégage. */
export interface PlayPattern {
  /** Jour de semaine dominant, convention Luxon 1 = lundi … 7 = dimanche. */
  weekday: number | null;
  /** Part de ce jour dans les matchs, en % entier (utile pour nuancer le libellé). */
  weekdayShare: number;
  slot: DaySlot | null;
  slotShare: number;
}

export interface PlayerAggregate {
  /** Matchs décidés (un vainqueur désigné) — un nul n'entre pas dans le ratio. */
  played: number;
  wins: number;
  losses: number;
  /** % entier, `null` si aucun match décidé. */
  winRate: number | null;
  setsWon: number;
  setsLost: number;
  gamesWon: number;
  gamesLost: number;
  /** Signée : +N victoires d'affilée, −N défaites, 0 si aucun match. */
  currentStreak: number;
  bestWinStreak: number;
  /** ≤ `FORM_LENGTH` derniers résultats, du plus ancien au plus récent. */
  form: ('W' | 'L')[];
  partners: PeerStat[];
  opponents: PeerStat[];
  /** L'adversaire contre qui le sujet perd le plus, `null` s'il n'y en a pas de net. */
  nemesis: PeerStat | null;
  /** Celui contre qui il gagne le plus — « son client », au sens du tennis. */
  favouriteOpponent: PeerStat | null;
  /** Quand il joue d'habitude, `null` si rien ne se dégage. */
  playPattern: PlayPattern | null;
}

/** Rencontres minimales avant de désigner une bête noire ou un client : à deux matchs, un
 *  résultat de plus renverse le verdict, et l'écran affirmerait quelque chose de faux. */
export const RIVALRY_MIN_MATCHES = 3;
/** Matchs minimaux avant de parler d'habitudes de jeu. */
export const PATTERN_MIN_MATCHES = 5;
/** Parts en deçà desquelles il n'y a pas d'habitude, seulement du hasard. Le seuil du jour est
 *  plus bas : il se partage entre sept valeurs, la tranche entre quatre. */
export const WEEKDAY_MIN_SHARE = 30;
export const SLOT_MIN_SHARE = 40;

/** Longueur de la bande de forme. 10 plutôt que 5 : sur une fiche qu'on consulte pour décider
 *  d'un match, cinq résultats se lisent comme du hasard. */
export const FORM_LENGTH = 10;
/** Combien de partenaires / adversaires fréquents on retient. */
export const PEERS_KEPT = 4;

const byFrequency = (a: PeerStat, b: PeerStat): number =>
  b.played - a.played || b.wins - a.wins || a.userId.localeCompare(b.userId);

/**
 * Bête noire et client, cherchés sur TOUS les adversaires — pas sur les quatre plus fréquents.
 * ⚠️ C'est le piège de cette paire : les rivalités les plus parlantes ne sont pas les plus
 * fréquentes, et un tri par fréquence appliqué d'abord ferait disparaître un adversaire
 * rencontré cinq fois et jamais battu au profit d'un autre vu six fois à 50 %.
 *
 * Le verdict n'est rendu que s'il est tranché : un bilan à 50 % ne fait ni une bête noire ni un
 * client, et l'un ne peut donc jamais désigner la même personne que l'autre.
 */
function findRivalries(all: PeerStat[]): { nemesis: PeerStat | null; favouriteOpponent: PeerStat | null } {
  const eligible = all.filter((p) => p.played >= RIVALRY_MIN_MATCHES);
  if (eligible.length === 0) return { nemesis: null, favouriteOpponent: null };
  const rate = (p: PeerStat) => p.wins / p.played;
  // Départage par nombre de rencontres : à taux égal, la rivalité la plus fournie l'emporte.
  const worst = eligible.reduce((a, b) => (rate(b) < rate(a) || (rate(b) === rate(a) && b.played > a.played) ? b : a));
  const best = eligible.reduce((a, b) => (rate(b) > rate(a) || (rate(b) === rate(a) && b.played > a.played) ? b : a));
  return {
    nemesis: rate(worst) < 0.5 ? worst : null,
    favouriteOpponent: rate(best) > 0.5 ? best : null,
  };
}

/** Le plus fréquent d'une distribution, avec sa part en % entier. */
function dominant<T extends string | number>(counts: Map<T, number>, total: number): { key: T; share: number } | null {
  let top: { key: T; count: number } | null = null;
  for (const [key, count] of counts) {
    if (!top || count > top.count) top = { key, count };
  }
  return top ? { key: top.key, share: Math.round((top.count / total) * 100) } : null;
}

/** Tranche de la journée d'une heure locale (0-23). */
export function slotOfHour(hour: number): DaySlot {
  if (hour < 12) return 'MORNING';
  if (hour < 14) return 'NOON';
  if (hour < 18) return 'AFTERNOON';
  return 'EVENING';
}

/**
 * Agrège l'historique COMPLET d'un joueur. `rows` peut arriver dans n'importe quel ordre : le
 * tri chronologique est refait ici, parce que les séries et la forme en dépendent directement
 * (même précédent défensif que `buildTogetherSummary`).
 *
 * Renvoie toujours un objet, jamais `null` — c'est l'écran qui décide de se taire à zéro match,
 * et le distinguo « pas de match » / « pas le droit de voir » lui appartient.
 */
export function buildPlayerAggregate(rows: AggregateMatchRow[]): PlayerAggregate {
  const chronological = rows
    .slice()
    .sort((a, b) => a.playedAt.getTime() - b.playedAt.getTime());

  let wins = 0, losses = 0, setsWon = 0, setsLost = 0, gamesWon = 0, gamesLost = 0;
  let bestWinStreak = 0, run = 0;
  const results: ('W' | 'L')[] = [];
  const partners = new Map<string, PeerStat>();
  const opponents = new Map<string, PeerStat>();
  const weekdayCounts = new Map<number, number>();
  const slotCounts = new Map<DaySlot, number>();

  for (const m of chronological) {
    // Habitudes : lues en heure LOCALE du club, sur tous les matchs (y compris les nuls —
    // ils ont bien été joués à une heure et un jour donnés).
    const local = DateTime.fromJSDate(m.playedAt, { zone: m.timezone || 'Europe/Paris' });
    weekdayCounts.set(local.weekday, (weekdayCounts.get(local.weekday) ?? 0) + 1);
    const slot = slotOfHour(local.hour);
    slotCounts.set(slot, (slotCounts.get(slot) ?? 0) + 1);

    // Un match sans vainqueur (nul) ne compte ni en victoire ni en défaite, et ne rompt pas
    // une série — mais ses sets et ses jeux ont bien été joués, donc ils comptent.
    const decided = m.winningTeam != null;
    const won = m.winningTeam === m.myTeam;
    if (decided) {
      if (won) { wins++; run++; bestWinStreak = Math.max(bestWinStreak, run); }
      else { losses++; run = 0; }
      results.push(won ? 'W' : 'L');
    }

    for (const [a, b] of m.sets) {
      const mine = m.myTeam === 1 ? a : b;
      const theirs = m.myTeam === 1 ? b : a;
      if (mine > theirs) setsWon++;
      else if (theirs > mine) setsLost++;
      gamesWon += mine;
      gamesLost += theirs;
    }

    for (const p of m.players) {
      // Le sujet lui-même n'est ni son partenaire ni son adversaire. On le reconnaît à son
      // absence des deux registres : l'appelant ne le passe jamais en `players`… sauf qu'il
      // le passe, justement (le payload d'un match porte les 4 joueurs). D'où le filtre par
      // identité, fait par l'appelant via `subjectId` — cf. `buildPlayerAggregateFor`.
      const registry = p.team === m.myTeam ? partners : opponents;
      const cur = registry.get(p.userId)
        ?? { userId: p.userId, firstName: p.firstName, lastName: p.lastName, pseudo: p.pseudo, played: 0, wins: 0 };
      cur.played++;
      if (decided && won) cur.wins++;
      registry.set(p.userId, cur);
    }
  }

  // Série en cours, signée, lue depuis la fin.
  let currentStreak = 0;
  for (let i = results.length - 1; i >= 0; i--) {
    const w = results[i] === 'W';
    if (currentStreak === 0) currentStreak = w ? 1 : -1;
    else if (currentStreak > 0 && w) currentStreak++;
    else if (currentStreak < 0 && !w) currentStreak--;
    else break;
  }

  const played = wins + losses;
  const allOpponents = [...opponents.values()];
  const { nemesis, favouriteOpponent } = findRivalries(allOpponents);

  // Habitudes : silence total sous le minimum de matchs, et chaque moitié se tait seule si
  // rien ne domine — une phrase prudente (« joue un peu de tout ») serait pire que rien.
  const total = chronological.length;
  const topWeekday = total >= PATTERN_MIN_MATCHES ? dominant(weekdayCounts, total) : null;
  const topSlot = total >= PATTERN_MIN_MATCHES ? dominant(slotCounts, total) : null;
  const weekday = topWeekday && topWeekday.share >= WEEKDAY_MIN_SHARE ? topWeekday : null;
  const daySlot = topSlot && topSlot.share >= SLOT_MIN_SHARE ? topSlot : null;
  const playPattern: PlayPattern | null = weekday || daySlot
    ? {
        weekday: weekday?.key ?? null,
        weekdayShare: weekday?.share ?? 0,
        slot: daySlot?.key ?? null,
        slotShare: daySlot?.share ?? 0,
      }
    : null;

  return {
    played, wins, losses,
    winRate: played > 0 ? Math.round((wins / played) * 100) : null,
    setsWon, setsLost, gamesWon, gamesLost,
    currentStreak, bestWinStreak,
    form: results.slice(-FORM_LENGTH),
    partners: [...partners.values()].sort(byFrequency).slice(0, PEERS_KEPT),
    opponents: allOpponents.sort(byFrequency).slice(0, PEERS_KEPT),
    nemesis, favouriteOpponent, playPattern,
  };
}

/**
 * Même chose, en retirant d'abord le sujet de la liste des joueurs de chaque match. C'est la
 * porte d'entrée normale : un payload de match porte les 4 joueurs, sujet compris, et sans ce
 * retrait le sujet finirait en tête de ses propres « partenaires fréquents ».
 */
export function buildPlayerAggregateFor(subjectId: string, rows: AggregateMatchRow[]): PlayerAggregate {
  return buildPlayerAggregate(
    rows.map((r) => ({ ...r, players: r.players.filter((p) => p.userId !== subjectId) })),
  );
}
