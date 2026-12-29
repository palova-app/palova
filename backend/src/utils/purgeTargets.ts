// Cibles de la purge de `prisma/seed-prod-demo.ts` — le geste le plus destructeur du projet
// (suppression DÉFINITIVE de clubs et de comptes en production). Fonctions pures, testées.
//
// Ce module vit sous `src/` et non à côté du script qui l'utilise : un module partagé entre
// `prisma/` et son test doit rester entièrement sous `src/`, sinon `npm run build` casse
// (contrainte double rootDir tsc/jest — même motif que `announcementSeed`).

/** Domaines de messagerie grand public : jamais un critère de purge. Derrière ces adresses il
 *  y a de VRAIES personnes (Emil et ses testeurs) — la faute de frappe qui en glisserait un
 *  dans `--domaines` serait irréparable. */
const DOMAINES_INTERDITS = [
  'gmail.com', 'googlemail.com', 'proton.me', 'protonmail.com', 'outlook.com', 'outlook.fr',
  'hotmail.com', 'hotmail.fr', 'yahoo.com', 'yahoo.fr', 'free.fr', 'orange.fr', 'sfr.fr',
  'wanadoo.fr', 'laposte.net', 'icloud.com', 'me.com', 'mailo.com', 'ik.me',
];

/** Lit une option `--nom=a,b,c` : liste normalisée, ou `undefined` si l'option est absente. */
function listeOption(argv: string[], nom: string): string[] | undefined {
  const arg = argv.find((a) => a.startsWith(`--${nom}=`));
  if (arg === undefined) return undefined;
  return [...new Set(
    arg.slice(nom.length + 3).split(',').map((s) => s.trim().toLowerCase()).filter(Boolean),
  )];
}

/**
 * Slugs à purger : la liste de démo par défaut, ou EXACTEMENT ce que `--slugs=` demande.
 *
 * ⚠️ `--slugs=` vide LÈVE au lieu de retomber sur les défauts : sans ça, une liste mal
 * recopiée effacerait l'écosystème de démo entier en croyant n'effacer rien.
 */
export function parsePurgeSlugs(argv: string[], defauts: string[]): string[] {
  const slugs = listeOption(argv, 'slugs');
  if (slugs === undefined) return defauts;
  if (slugs.length === 0) throw new Error('--slugs= est vide : donnez au moins un slug, ou retirez l\'option pour purger la démo.');
  return slugs;
}

/**
 * Slugs à PEUPLER : les six de la démo par défaut, ou exactement ce que `--slugs=` demande.
 *
 * ⚠️ Un slug inconnu LÈVE, là où `parsePurgeSlugs` l'accepte : la purge peut viser n'importe
 * quel club, le peuplement ne sait créer que les clubs codés en dur. Sans cette garde,
 * `--slugs=dmo` (faute de frappe) ne sèmerait rien et le script annoncerait un succès sur zéro
 * club — exactement ce qu'on ne veut pas d'une commande jouée en production.
 *
 * ⚠️ La raison d'être de l'option : la prod ne porte plus QUE le club vitrine (les cinq
 * comparses y ont été supprimés le 2026-08-05). Un rejeu sans filtre les ressusciterait, et
 * `listedInDirectory` étant posé à `true`, ils repartiraient dans l'annuaire public.
 */
export function parseSeedSlugs(argv: string[], connus: string[]): string[] {
  const slugs = parsePurgeSlugs(argv, connus);
  const inconnu = slugs.find((s) => !connus.includes(s));
  if (inconnu) throw new Error(`Slug inconnu : ${inconnu} (attendus : ${connus.join(', ')}).`);
  return slugs;
}

/**
 * Domaines d'e-mail des comptes à emporter avec les clubs. Le domaine de démo est TOUJOURS
 * présent ; `--domaines=` en AJOUTE (les clubs fantômes d'un seed plus ancien portent
 * `lyon.demo.fr`, `bordeaux.demo.fr`… — sans eux, purger ces clubs laisse 400 orphelins).
 */
export function parsePurgeDomains(argv: string[], defaut: string): string[] {
  const extra = listeOption(argv, 'domaines');
  if (extra === undefined) return [defaut];
  if (extra.length === 0) throw new Error('--domaines= est vide : donnez au moins un domaine, ou retirez l\'option.');
  const interdit = extra.find((d) => DOMAINES_INTERDITS.includes(d));
  if (interdit) throw new Error(`Domaine de messagerie grand public refusé : ${interdit} (de vraies personnes sont derrière).`);
  return [...new Set([defaut, ...extra])];
}

/** Adresses nommées à supprimer (`--comptes=`), pour les comptes rattachés à aucun club. */
export function parsePurgeAccounts(argv: string[]): string[] {
  return listeOption(argv, 'comptes') ?? [];
}

/**
 * Critère des comptes à supprimer AVEC les clubs visés.
 *
 * ⚠️ DOUBLE, et il doit le rester : appartenir à un club visé ET porter l'un des domaines
 * listés. Le critère par domaine seul aurait effacé 42 comptes `abodemo-*` rattachés à un tout
 * autre club (bug trouvé le 30/07). Conséquence voulue : purger un club dont les comptes
 * portent un autre domaine supprime le club, jamais les comptes.
 */
export function memberWhere(clubIds: string[], domains: string[]) {
  return {
    clubId: { in: clubIds },
    user: { OR: domains.map((d) => ({ email: { endsWith: `@${d}` } })) },
  };
}

/**
 * Critère des comptes nommés à supprimer.
 *
 * ⚠️ `isSuperAdmin: false` est DANS le WHERE, pas dans une vérification préalable : aucun
 * appelant ne peut l'oublier. `super@palova.fr` est l'unique super-admin de la production —
 * le supprimer fermerait `/superadmin` à jamais, et donc la seule façon de créer un club
 * depuis que le libre-service est fermé.
 */
export function accountWhere(emails: string[]) {
  return { email: { in: emails, mode: 'insensitive' as const }, isSuperAdmin: false };
}
