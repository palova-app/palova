import type { LeaderboardEntry } from '../api';

// Helpers PURS du classement : tri, regroupement par palier, et mise en mots de l'activité.
// Aucune horloge lue ici — `now` est toujours passé par l'appelant (même règle que `levelTrend`) :
// c'est ce qui les rend testables, et ce qui évite un écart serveur/client au rendu.

/** Les trois lectures d'un classement. `level` reste le défaut : c'est l'ordre officiel. */
export type LeaderboardSort = 'level' | 'progress' | 'activity';

export const SORT_LABELS: { value: LeaderboardSort; label: string }[] = [
  { value: 'level', label: 'Niveau' },
  { value: 'progress', label: 'Qui monte' },
  { value: 'activity', label: 'Les plus actifs' },
];

/**
 * ⚠️ **Le tri ne renumérote JAMAIS.** `rank` est le rang au niveau, calculé par le serveur ;
 * trier par progression ne fait pas de celui qui monte le plus le « 1ᵉʳ ». Deux joueurs
 * verraient sinon deux rangs différents pour eux-mêmes selon l'onglet ouvert.
 *
 * ⚠️ Tri STABLE et total : à valeur égale on retombe sur le rang, sinon l'ordre des ex æquo
 * change à chaque rendu et la liste paraît vivante alors que rien n'a bougé.
 */
export function sortEntries(entries: LeaderboardEntry[], sort: LeaderboardSort): LeaderboardEntry[] {
  const out = entries.slice();
  if (sort === 'progress') {
    // Sans match dans la fenêtre (`delta30d` absent ou null), on ne monte ni ne descend :
    // ces joueurs vont en fin de liste, jamais confondus avec un 0,0 (qui a joué sans bouger).
    return out.sort((a, b) => {
      const da = a.delta30d ?? null, db = b.delta30d ?? null;
      if (da === null && db === null) return a.rank - b.rank;
      if (da === null) return 1;
      if (db === null) return -1;
      return db - da || a.rank - b.rank;
    });
  }
  if (sort === 'activity') {
    return out.sort((a, b) => {
      const ta = a.lastPlayedAt ? Date.parse(a.lastPlayedAt) : null;
      const tb = b.lastPlayedAt ? Date.parse(b.lastPlayedAt) : null;
      if (ta === null && tb === null) return a.rank - b.rank;
      if (ta === null) return 1;
      if (tb === null) return -1;
      return tb - ta || a.rank - b.rank;
    });
  }
  return out.sort((a, b) => a.rank - b.rank);
}

/**
 * Ce qu'il faut dire au lecteur quand la colonne triée est ENTIÈREMENT vide — `null` s'il y a
 * quelque chose à lire.
 *
 * ⚠️ Sans ce mot, l'onglet ment par omission : `sortEntries` retombe sur le rang quand il n'a
 * rien à comparer, donc « Qui monte » sert exactement la liste « Niveau », et le lecteur en
 * conclut que le premier du club est celui qui progresse le plus. Ça vise le cas le plus
 * ordinaire — un club à son premier mois, où personne n'a encore d'historique.
 *
 * ⚠️ Une seule valeur connue suffit à le taire : un bandeau qui reste affiché alors qu'il y a
 * quelque chose à lire devient le bruit qu'on apprend à ignorer.
 */
export function sortNotice(entries: LeaderboardEntry[], sort: LeaderboardSort): string | null {
  if (entries.length === 0) return null;             // l'état vide de la liste parle déjà
  if (sort === 'progress' && !entries.some((e) => e.delta30d != null)) {
    return 'Personne n’a changé de niveau ce mois-ci.';
  }
  if (sort === 'activity' && !entries.some((e) => e.lastPlayedAt != null)) {
    return 'Aucun match joué ces trois derniers mois.';
  }
  return null;                                        // `level` lit une colonne toujours pleine
}

/** Tranches de niveau consécutives, dans l'ordre du classement. Un palier n'apparaît que s'il
 *  a des joueurs — on ne pose pas d'en-tête au-dessus de rien. */
export function groupByTier(entries: LeaderboardEntry[]): { tier: string; entries: LeaderboardEntry[] }[] {
  const out: { tier: string; entries: LeaderboardEntry[] }[] = [];
  for (const e of entries) {
    const last = out[out.length - 1];
    if (last && last.tier === e.tier) last.entries.push(e);
    else out.push({ tier: e.tier, entries: [e] });
  }
  return out;
}

/**
 * « joué aujourd'hui », « il y a 3 semaines », « pas joué depuis 3 mois ».
 *
 * ⚠️ `null` n'est pas une absence de données mais une information : le serveur ne remonte que
 * 90 jours, un joueur sans ligne n'a donc rien joué depuis — c'est le cas le plus utile de
 * tous (savoir qu'on écrit à quelqu'un qui a décroché). ⚠️ `undefined`, lui, EST une absence
 * (backend antérieur) : on rend alors la chaîne vide, jamais une phrase inventée.
 */
export function lastPlayedLabel(iso: string | null | undefined, now: number): string {
  if (iso === undefined) return '';
  if (iso === null) return 'pas joué depuis 3 mois';
  const days = Math.floor((now - Date.parse(iso)) / 86400e3);
  if (days <= 0) return 'joué aujourd’hui';
  if (days === 1) return 'joué hier';
  if (days < 7) return `il y a ${days} jours`;
  if (days < 31) {
    const w = Math.round(days / 7);
    return `il y a ${w} semaine${w > 1 ? 's' : ''}`;
  }
  const m = Math.round(days / 30);
  return `il y a ${m} mois`;
}

/** Un joueur « en activité » : a joué dans les 30 derniers jours. Sert la pastille de vie. */
export function isActive(iso: string | null | undefined, now: number): boolean {
  return !!iso && now - Date.parse(iso) <= 30 * 86400e3;
}

/** Repli sans casse ni accents — l'idiome déjà en place dans `lib/admin/members.ts`,
 *  `lib/caisse/collect.ts` et `lib/tournament/markTable.ts`. */
const fold = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

/**
 * Ce joueur répond-il à la recherche ? Prénom, nom, ou « prénom nom ».
 *
 * ⚠️ **Les accents sont ignorés dans les DEUX sens** : on tape rarement les accents en
 * cherchant vite, et un « Theo » saisi sans accent doit trouver « Théo » comme l'inverse.
 *
 * ⚠️ **Une recherche vide rend `true` pour tout le monde.** C'est l'appelant qui décide de ne
 * pas filtrer du tout — et de garder alors les en-têtes de palier, `LevelScale` et « Charger
 * plus ». Rendre `false` ici viderait la page au montage.
 */
export function matchesQuery(entry: LeaderboardEntry, query: string): boolean {
  const q = fold(query.trim());
  if (!q) return true;
  const first = fold(entry.firstName);
  const last = fold(entry.lastName);
  return first.includes(q) || last.includes(q) || `${first} ${last}`.includes(q);
}
