/**
 * Aide complète Palova : le mode d'emploi du produit, servi dans le back-office
 * (/admin/support, onglet « Aide ») et aux facettes sans back-office (/me/aide).
 *
 * Contenu STATIQUE et versionné avec le code : il doit rester vrai à chaque déploiement.
 * Ne pas confondre avec :
 *  - `PLATFORM_FAQ` (lib/platform/platformContent.ts) — la vitrine des prospects, sur /faq ;
 *  - la FAQ éditable du club (getClubFaq) — « comment marche NOTRE club », sur /aide.
 *
 * Module PUR : un seul import, celui qui dit à qui appartient cette installation.
 */
import { DIRECTORY_NAME, SELF_HOSTED, SITE_DOMAIN, TOURNAMENT_CALENDAR } from '../platform/operator';

export type HelpRole = 'owner' | 'admin' | 'staff' | 'coach' | 'referee' | 'player';

/** Filtre choisi par le lecteur. `player` n'est pas proposé : sa rubrique échappe au filtre. */
export type HelpFilter = Exclude<HelpRole, 'player'> | 'all';

export interface HelpEntry {
  /** Stable : sert d'ancre #hash et de clé de test. Ne jamais renommer un id publié. */
  id: string;
  category: HelpCategory;
  question: string;
  /** Markdown, rendu par <Markdown>. Chemin d'écran en gras : **Membres → Rôle…**. */
  answer: string;
  /** Rang MINIMAL + facettes concernées — jamais la liste étendue (cf. `concerns`). */
  roles: HelpRole[];
  link?: { href: string; label: string };
}

export const HELP_CATEGORIES = [
  'Démarrer & rôles',
  'Planning & réservations',
  'Caisse, offres & abonnements',
  'Membres & communauté',
  'Tournois & juge-arbitrage',
  'Events & animations',
  'Cours & coachs',
  'Page club & communication',
  'Réglages, légal & facturation',
] as const;

export type HelpCategory = (typeof HELP_CATEGORIES)[number];

// ── Hiérarchie ───────────────────────────────────────────────────────────────
// Miroir de isClubAdmin/isClubOwner (lib/admin/adminRole.ts) : owner ⊇ admin ⊇ staff.
// `coach`, `referee` et `player` sont des FACETTES, hors hiérarchie — un gérant ne
// « contient » pas le coach (c'est déjà le choix fait pour isCoach/isReferee sur
// ClubMembership : des facettes, pas des crans de la hiérarchie RANK).
const RANK: Partial<Record<HelpRole, number>> = { staff: 1, admin: 2, owner: 3 };

/** L'entrée concerne-t-elle ce lecteur ? */
export function concerns(entry: HelpEntry, role: HelpFilter): boolean {
  if (role === 'all') return true;
  if (entry.roles.includes(role)) return true;
  const mine = RANK[role];
  if (mine === undefined) return false; // coach / referee : facette exacte exigée
  return entry.roles.some((r) => { const n = RANK[r]; return n !== undefined && n <= mine; });
}

const BADGE: Record<HelpRole, string> = {
  staff: 'Staff+', admin: 'Admin+', owner: 'Gérant',
  coach: 'Coach', referee: 'J/A', player: 'Adhérent',
};

/**
 * Pastille CALCULÉE depuis `roles`, jamais saisie : un champ libre divergerait du
 * champ qui fait foi au premier oubli — et c'est exactement ce qui rend une aide fausse.
 */
export function roleBadge(entry: HelpEntry): string {
  const ranked = entry.roles.filter((r) => RANK[r] !== undefined).sort((a, b) => RANK[a]! - RANK[b]!);
  const facets = entry.roles.filter((r) => RANK[r] === undefined);
  return [...ranked.slice(0, 1), ...facets].map((r) => BADGE[r]).join(' · ');
}

const fold = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

/**
 * Juge UNIQUE de « ce que le lecteur voit » — le compteur, la liste et l'état vide
 * lisent tous cette fonction. Une recherche aplatit les rubriques côté composant.
 */
export function filterHelp(entries: HelpEntry[], opts: { role: HelpFilter; query: string }): HelpEntry[] {
  const q = fold(opts.query.trim());
  return entries.filter((e) => {
    if (!concerns(e, opts.role)) return false;
    if (!q) return true;
    return fold(e.question).includes(q) || fold(e.answer).includes(q);
  });
}

/**
 * Le lien profond s'affiche-t-il ? Une aide ne doit jamais fabriquer un cul-de-sac :
 * proposer « Ouvrir Frais Palova » à un staff produit un 403.
 * ⚠️ Le rang testé est celui du LECTEUR (contexte hôte), pas le filtre qu'il a choisi.
 */
export function canFollowLink(entry: HelpEntry, viewer: 'OWNER' | 'ADMIN' | 'STAFF' | null): boolean {
  if (!entry.link) return false;
  if (!entry.link.href.startsWith('/admin')) return true;
  const need = Math.min(...entry.roles.map((r) => RANK[r] ?? 99));
  const mine = viewer ? RANK[viewer.toLowerCase() as HelpRole] ?? 0 : 0;
  return need <= mine;
}

/**
 * ⚠️ Les chemins d'écran cités ici suivent la **barre de gauche regroupée** (18 entrées,
 * 2026-08-04) : « Offres & tarifs → Promotions », « Page club → Annonces / Partenaires »,
 * « Communication → Emails automatiques », onglet « Matchs confirmés » dans Signalements. Si cette refonte n'est pas encore dans la branche, ces libellés désignent
 * des pages autonomes (Promotions, Annonces, Partenaires, Emails, Messages, Matchs) — les liens
 * `?tab=` restent valides, ils atterrissent simplement sur la page sans onglet.
 */
const ALL_ENTRIES: HelpEntry[] = [
  // ── Démarrer & rôles ───────────────────────────────────────────────────────
  {
    id: 'palova-cest-quoi',
    category: 'Démarrer & rôles',
    question: 'Qu’est-ce que Palova ?',
    answer:
      'Palova donne à votre club un site de réservation à ses couleurs, à sa propre adresse, et le back-office qui va avec : '
      + 'planning, caisse, membres, offres et abonnements, tournois, events, cours, page club et emails.\n\n'
      + 'Vos adhérents réservent depuis leur téléphone ; vous tenez le comptoir depuis **/admin**.',
    roles: ['staff'],
  },
  {
    id: 'roles-qui-voit-quoi',
    category: 'Démarrer & rôles',
    question: 'Gérant, admin, staff : qui voit quoi ?',
    answer:
      'Le **gérant** est créé avec le club et ne peut être ni supprimé ni rétrogradé : il a tous les droits, dont le compte bancaire (**Paiement en ligne**)' + (SELF_HOSTED ? '' : ' et le relevé **Frais Palova**') + '.\n\n'
      + 'L’**admin** gère la structure du club : réglages, ressources, offres, comptabilité, contenu légal, signalements, et il nomme le staff.\n\n'
      + 'Le **staff** tient le quotidien — planning, caisse, réservations, membres, tournois, events, page club, communication. '
      + 'Les pages réservées aux admins ne lui sont même pas affichées dans la barre de gauche.',
    roles: ['staff'],
  },
  {
    id: 'nommer-admin-staff',
    category: 'Démarrer & rôles',
    question: 'Comment nommer un admin ou un staff ?',
    answer:
      'Ouvrez **Membres**, cliquez sur la ligne de la personne pour ouvrir sa fiche, puis la carte **Rôle & accès** : le sélecteur **Membre / Staff / Admin**.\n\n'
      + 'Elle doit déjà avoir un compte et être membre du club. Le changement est immédiat : à sa prochaine navigation, sa barre de gauche affiche les entrées de son nouveau rôle.\n\n'
      + 'Vous ne pouvez pas modifier votre propre rôle, ni celui du gérant.',
    roles: ['admin'],
    link: { href: '/admin/members', label: 'Ouvrir Membres' },
  },
  {
    id: 'facettes-pas-des-roles',
    category: 'Démarrer & rôles',
    question: 'Coach, juge-arbitre, organisateur : est-ce que ce sont des rôles ?',
    answer:
      'Non — ce sont des **facettes**, cochées dans la même carte **Rôle & accès** de la fiche membre : '
      + '« Coach — anime des cours », « Juge-arbitre — pilote des tournois », « Organisateur d’events — anime les animations du club ».\n\n'
      + 'Elles s’ajoutent au rôle sans le remplacer, et se cumulent librement. Un coach qui n’est pas staff n’a **aucun accès** au back-office : '
      + 'il travaille depuis **Mes cours**, le juge-arbitre et l’organisateur depuis leur espace d’arbitrage.',
    roles: ['admin'],
    link: { href: '/admin/members', label: 'Ouvrir Membres' },
  },
  {
    id: 'onboarding-wizard',
    category: 'Démarrer & rôles',
    question: 'À quoi sert l’assistant de mise en route ?',
    answer:
      'Il déroule la configuration initiale du club en six étapes — identité, sports, terrains, règles de réservation, informations légales, mise en ligne — '
      + 'avec un aperçu en direct de ce que verront vos adhérents.\n\n'
      + 'Il est **ré-ouvrable à tout moment** et sans danger : repasser dessus ne réinitialise rien, chaque étape enregistre ce que vous changez.',
    roles: ['admin'],
    link: { href: '/admin/onboarding', label: 'Ouvrir l’assistant' },
  },
  {
    id: 'guide-demarrage',
    category: 'Démarrer & rôles',
    question: 'Qu’est-ce que le guide de démarrage du tableau de bord ?',
    answer:
      'C’est la pastille de progression en haut du **Tableau de bord** : elle suit quatre jalons — votre page club, vos formules, le paiement en ligne, votre premier tournoi ou event — '
      + 'et ajoute « Terminer la mise en route » tant que l’assistant n’a pas été bouclé.\n\n'
      + 'Chaque jalon est un lien direct vers la page concernée. Vous pouvez masquer le guide une fois le club lancé ; il ne bloque jamais rien.',
    roles: ['admin'],
    link: { href: '/admin', label: 'Ouvrir le tableau de bord' },
  },
  {
    id: 'sous-domaine',
    category: 'Démarrer & rôles',
    question: 'D’où vient l’adresse du site de mon club ?',
    answer:
      `Chaque club a son sous-domaine — \`votreclub.${SITE_DOMAIN}\` — choisi à la création. C’est l’adresse que voient vos adhérents, et celle du back-office (\`votreclub.${SITE_DOMAIN}/admin\`).\n\n`
      + 'En changer se demande à Palova : l’ancienne adresse reste **définitivement valide** et redirige vers la nouvelle, pour ne casser aucun lien déjà partagé.',
    roles: ['admin'],
  },
  {
    id: 'pwa-installer',
    category: 'Démarrer & rôles',
    question: 'Mes adhérents doivent-ils installer une application ?',
    answer:
      'Non. Palova s’ouvre dans n’importe quel navigateur. Vos adhérents peuvent l’ajouter à leur écran d’accueil s’ils le souhaitent — '
      + 'ils y gagnent une icône et les notifications push, rien de plus. Il n’y a rien à télécharger sur un magasin d’applications.',
    roles: ['staff'],
  },
  {
    id: 'gerant-part',
    category: 'Démarrer & rôles',
    question: 'Que se passe-t-il si le gérant quitte le club ?',
    answer:
      'La qualité de gérant ne se transfère pas depuis le back-office : le sélecteur de rôle refuse de toucher au gérant, et un gérant unique ne peut pas supprimer son compte tant qu’il l’est.\n\n'
      + 'Écrivez-nous depuis **Support → Nous écrire** : nous basculons la qualité de gérant sur le compte que vous désignez.',
    roles: ['owner'],
    link: { href: '/admin/support', label: 'Nous écrire' },
  },

  // ── Planning & réservations ────────────────────────────────────────────────
  {
    id: 'planning-lire',
    category: 'Planning & réservations',
    question: 'Comment lire le planning ?',
    answer:
      'Une colonne par terrain, les heures en hauteur, une tuile par réservation. La couleur donne le type — **Terrain**, **Coaching**, **Tournoi**, **Événement** — '
      + 'et les pastilles de paiement l’état d’encaissement.\n\n'
      + 'Le bandeau du haut affiche le taux d’occupation et le total encaissé du jour. **Plein écran** replie la barre de gauche, **Imprimer** sort le planning du jour sur papier.',
    roles: ['staff'],
    link: { href: '/admin/planning', label: 'Ouvrir le planning' },
  },
  {
    id: 'resa-pour-membre',
    category: 'Planning & réservations',
    question: 'Comment réserver pour un membre au comptoir ?',
    answer:
      '**Ajouter**, puis dans le dialogue : le terrain, la date, l’heure, la durée, et le membre via le champ de recherche. '
      + 'Le tarif se remplit tout seul depuis vos règles de prix ; vous pouvez le forcer sur cette réservation.\n\n'
      + 'Si la personne n’a pas encore de compte, créez-la depuis ce même champ : elle devient membre du club et recevra ses emails de confirmation.',
    roles: ['staff'],
    link: { href: '/admin/planning', label: 'Ouvrir le planning' },
  },
  {
    id: 'bloquer-terrain',
    category: 'Planning & réservations',
    question: 'Comment bloquer un terrain (maintenance, privatisation) ?',
    answer:
      'Il n’y a pas de bouton « bloquer » : posez une occupation de type **Événement** sur le créneau, sans membre, avec un titre parlant (« Réfection du gazon »). '
      + 'Le créneau disparaît alors des disponibilités publiques.\n\n'
      + 'Pour une fermeture qui revient chaque semaine, cochez la récurrence dans le même dialogue plutôt que de répéter le geste.',
    roles: ['staff'],
    link: { href: '/admin/planning', label: 'Ouvrir le planning' },
  },
  {
    id: 'deplacer-resa',
    category: 'Planning & réservations',
    question: 'Comment déplacer une réservation ?',
    answer:
      'Glissez sa tuile — vers un autre horaire, ou vers une autre colonne pour changer de terrain. Étirez son bord pour changer la durée.\n\n'
      + 'Le planning refuse le dépôt s’il chevauche une autre réservation. Après le déplacement, un message propose **Annuler** pendant quelques secondes : un remords remet tout en place.',
    roles: ['staff'],
  },
  {
    id: 'annuler-resa',
    category: 'Planning & réservations',
    question: 'Comment annuler une réservation ?',
    answer:
      'Cliquez sa tuile pour ouvrir le détail, puis annulez depuis ce panneau. La réservation reste visible en « Annulée » : l’historique n’est jamais effacé.\n\n'
      + '⚠️ L’annulation ne rembourse pas toute seule un paiement déjà encaissé, ni ne recrédite un carnet consommé — faites le geste de caisse correspondant.',
    roles: ['staff'],
  },
  {
    id: 'serie-recurrente',
    category: 'Planning & réservations',
    question: 'Comment créer une réservation récurrente ?',
    answer:
      'Dans le dialogue **Ajouter**, cochez la répétition : la date choisie donne le jour de la semaine, et vous fixez la date de fin. '
      + 'Palova crée alors une séance par semaine jusqu’à cette date.\n\n'
      + 'Les créneaux déjà pris sont **sautés**, pas écrasés : le compte rendu de création vous dit combien de séances ont été ignorées et pourquoi.',
    roles: ['staff'],
  },
  {
    id: 'serie-exclusion',
    category: 'Planning & réservations',
    question: 'Comment sauter les vacances dans une série ?',
    answer:
      'Toujours dans le dialogue de création : **Exclure une période**, autant de fois que nécessaire (vacances scolaires, fermeture annuelle).\n\n'
      + 'Aucune séance n’est créée sur ces dates — elles sont comptées comme « exclues » dans le compte rendu, pour que vous vérifiiez d’un coup d’œil que la bonne période a sauté.',
    roles: ['staff'],
  },
  {
    id: 'partie-ouverte-admin',
    category: 'Planning & réservations',
    question: 'Qu’est-ce qu’une partie ouverte ?',
    answer:
      'C’est une réservation dont le titulaire laisse une ou plusieurs places libres : les autres joueurs du club la voient dans **Parties** et peuvent la rejoindre en tapant une place vide.\n\n'
      + 'Elle s’ouvre depuis le compte du joueur, après la confirmation de sa réservation. Côté club, elle reste une réservation ordinaire dans le planning.',
    roles: ['staff'],
  },
  {
    id: 'classee-amicale',
    category: 'Planning & réservations',
    question: 'Classée ou amicale : quelle différence ?',
    answer:
      'Une partie **classée** compte pour le niveau des joueurs ; une partie **amicale** n’a aucun effet sur le classement.\n\n'
      + 'Le type est choisi à la réservation et se verrouille dès qu’un résultat a été enregistré. Les amicales ne déclenchent pas la relance « Résultats à saisir » — '
      + 'mais leurs joueurs peuvent toujours saisir un score depuis leurs réservations s’ils le veulent.',
    roles: ['staff'],
  },
  {
    id: 'fenetre-ouverture',
    category: 'Planning & réservations',
    question: 'Pourquoi un créneau n’est-il pas encore réservable ?',
    answer:
      'Parce qu’il est au-delà de votre **fenêtre de réservation** : **Réglages → Réservation** fixe combien de jours à l’avance on peut réserver, '
      + 'avec une fenêtre publique et une fenêtre abonnés plus large.\n\n'
      + 'Les nouvelles journées s’ouvrent à l’heure que vous choisissez (« Ouverture des nouvelles réservations ») : côté joueur, le jour concerné affiche un cadenas et un compte à rebours jusqu’à cette heure-là.',
    roles: ['admin'],
    link: { href: '/admin/settings', label: 'Ouvrir Réglages' },
  },
  {
    id: 'terrains-sports-durees',
    category: 'Planning & réservations',
    question: 'Comment ajouter un terrain, un sport ou une durée ?',
    answer:
      'Les terrains — et toute autre ressource réservable — vivent dans **Ressources** : nom, sport, intérieur/extérieur, tarif.\n\n'
      + 'Les sports proposés par le club et les durées de créneau autorisées se règlent dans **Réglages → Sports**. Un sport sans ressource n’apparaît nulle part côté joueur.',
    roles: ['admin'],
    link: { href: '/admin/courts', label: 'Ouvrir Ressources' },
  },
  {
    id: 'quotas-reservation',
    category: 'Planning & réservations',
    question: 'Comment limiter le nombre de réservations par joueur ?',
    answer:
      '**Réglages → Réservation**, bloc **Quotas de réservation** : le nombre de réservations simultanées autorisées, et la période sur laquelle on les compte.\n\n'
      + 'Le quota s’applique aux réservations prises en ligne par les joueurs ; le comptoir n’est jamais bloqué par lui.',
    roles: ['admin'],
    link: { href: '/admin/settings', label: 'Ouvrir Réglages' },
  },

  // ── Caisse, offres & abonnements ───────────────────────────────────────────
  {
    id: 'surfaces-encaissement',
    category: 'Caisse, offres & abonnements',
    question: 'Quelle surface d’encaissement utiliser ?',
    answer:
      '**Planning** : encaisser en passant, depuis la tuile d’une réservation qu’on a sous les yeux.\n\n'
      + '**Caisse** : la file des réservations du jour, une par une, avec le pavé d’encaissement — c’est le poste du comptoir aux heures de pointe.\n\n'
      + '**Ventes & journée** : le journal de ce qui est entré, les remboursements et la clôture.\n\n'
      + 'Les trois écrivent dans la même caisse : peu importe où vous encaissez, le journal du jour est le même.',
    roles: ['staff'],
  },
  {
    id: 'encaisser-planning',
    category: 'Planning & réservations',
    question: 'Comment encaisser depuis le planning ?',
    answer:
      'Les pastilles sur une tuile disent où en est le paiement. Cliquez-les pour ouvrir le pavé d’encaissement sans quitter le planning : montant, moyen de paiement, validation.\n\n'
      + 'Vous pouvez encaisser la réservation entière ou seulement la part d’un joueur.',
    roles: ['staff'],
    link: { href: '/admin/planning', label: 'Ouvrir le planning' },
  },
  {
    id: 'caisse-file-du-jour',
    category: 'Caisse, offres & abonnements',
    question: 'À quoi sert la page Caisse ?',
    answer:
      'C’est le poste du comptoir : les réservations du jour en file, avec pour chacune le reste dû et le pavé d’encaissement.\n\n'
      + 'Vous choisissez qui paie (la réservation entière ou un joueur), le montant, le moyen de paiement — et vous enchaînez. '
      + 'Un encaissement peut être annulé pendant quelques secondes juste après, avant qu’il ne parte au journal.',
    roles: ['staff'],
    link: { href: '/admin/encaissement', label: 'Ouvrir la caisse' },
  },
  {
    id: 'ventes-journee',
    category: 'Caisse, offres & abonnements',
    question: 'À quoi sert « Ventes & journée » ?',
    answer:
      'C’est le journal du jour : tout ce qui est entré, par moyen de paiement, avec les totaux et la comparaison aux journées équivalentes.\n\n'
      + 'On y trouve aussi les tickets à rembourser, l’édition d’un reçu, et le comptage de la caisse. La flèche du haut change de journée.',
    roles: ['staff'],
    link: { href: '/admin/caisse', label: 'Ouvrir Ventes & journée' },
  },
  {
    id: 'cloture-journee',
    category: 'Caisse, offres & abonnements',
    question: 'Comment clôturer la journée ?',
    answer:
      'Dans **Ventes & journée**, **Compter la caisse** : vous saisissez ce que contient le tiroir, Palova affiche l’écart avec le total espèces attendu.\n\n'
      + 'Les consommations prépayées (carnet, abonnement) sont listées à part : elles occupent un terrain sans faire entrer d’argent ce jour-là, elles ne doivent donc pas peser dans le comptage.',
    roles: ['staff'],
    link: { href: '/admin/caisse', label: 'Ouvrir Ventes & journée' },
  },
  {
    id: 'rembourser',
    category: 'Caisse, offres & abonnements',
    question: 'Comment rembourser un paiement ?',
    answer:
      'Dans **Ventes & journée**, **Rembourser / corriger** sur la ligne concernée : montant (total ou partiel) et motif.\n\n'
      + 'Le remboursement ne peut pas dépasser ce qui a été encaissé, et un paiement déjà remboursé en totalité est refusé — les deux cas vous le disent explicitement.',
    roles: ['staff'],
    link: { href: '/admin/caisse', label: 'Ouvrir Ventes & journée' },
  },
  {
    id: 'moyens-paiement',
    category: 'Caisse, offres & abonnements',
    question: 'Comment ajouter un moyen de paiement maison ?',
    answer:
      '**Réglages → Caisse & paiement** : vous choisissez les moyens proposés en un geste au comptoir (espèces, carte, virement, chèque…) et pouvez en ajouter des vôtres — '
      + 'chèques-vacances, ticket CE, avoir.\n\n'
      + 'Ils apparaissent alors dans le pavé d’encaissement et dans les totaux du journal.',
    roles: ['admin'],
    link: { href: '/admin/settings', label: 'Ouvrir Réglages' },
  },
  {
    id: 'vendre-carnet',
    category: 'Caisse, offres & abonnements',
    question: 'Comment vendre un carnet de séances ?',
    answer:
      'Les modèles de carnets se créent dans **Offres & tarifs → Offres** (nombre de séances, prix, validité, sports concernés).\n\n'
      + 'La vente se fait au comptoir depuis **Ventes & journée** : vous choisissez le membre et le carnet, il est crédité immédiatement sur son compte.',
    roles: ['staff'],
    link: { href: '/admin/caisse', label: 'Ouvrir Ventes & journée' },
  },
  {
    id: 'consommer-carnet',
    category: 'Caisse, offres & abonnements',
    question: 'Comment un carnet se décompte-t-il ?',
    answer:
      'Au moment d’encaisser une réservation, le carnet du joueur est proposé comme moyen de règlement : une séance est retirée et la réservation passe à zéro reste dû.\n\n'
      + 'Le décompte est protégé contre les doubles clics : une même séance ne peut pas être consommée deux fois. En revanche, déplacer une réservation déjà payée par carnet ne rejoue pas la consommation.',
    roles: ['staff'],
  },
  {
    id: 'creer-abonnement',
    category: 'Caisse, offres & abonnements',
    question: 'Comment créer une formule d’abonnement ?',
    answer:
      '**Offres & tarifs → Offres**, puis créez une formule : ce qu’elle couvre (sports, heures pleines ou creuses), son prix, sa période, et si elle se paie une fois ou se prélève chaque mois.\n\n'
      + '⚠️ Une formule à prélèvement automatique **ne se vend qu’en ligne** : elle a besoin du paiement en ligne actif. Une formule payée une fois se vend aussi au comptoir.',
    roles: ['admin'],
    link: { href: '/admin/packages', label: 'Ouvrir Offres & tarifs' },
  },
  {
    id: 'abo-engagement',
    category: 'Caisse, offres & abonnements',
    question: 'Période, engagement, saison : que choisir ?',
    answer:
      'La **période** est ce que l’adhérent paie d’un coup (1 mois, 3 mois, 12 mois). L’**engagement** est la durée pendant laquelle il ne peut pas partir — '
      + 'il vaut zéro par défaut, et reste interdit sur une formule payée une seule fois.\n\n'
      + 'Une formule de **saison** a des dates fixes : un adhérent qui la prend en cours de route paie au prorata, au centime.',
    roles: ['admin'],
  },
  {
    id: 'abo-chatel',
    category: 'Caisse, offres & abonnements',
    question: 'Qu’est-ce que l’avis de reconduction ?',
    answer:
      'La loi (article L215-1) impose de prévenir l’adhérent avant que son abonnement ne se reconduise : Palova envoie cet avis par email, automatiquement, dès qu’il y a un engagement ou une période de plus d’un mois. '
      + 'Un mensuel sans engagement, résiliable à tout moment, en est exempté.\n\n'
      + '⚠️ Si l’avis n’a pas pu partir, l’engagement **cesse d’être opposable** : Palova rouvre alors la résiliation, ce n’est pas un geste commercial mais la loi.',
    roles: ['admin'],
  },
  {
    id: 'abo-arret',
    category: 'Caisse, offres & abonnements',
    question: 'Arrêter un abonnement : tout de suite ou à l’échéance ?',
    answer:
      'Le geste normal est l’**arrêt programmé** : l’abonnement court jusqu’à la fin de la période déjà payée, puis s’éteint. L’adhérent garde ce qu’il a payé.\n\n'
      + 'L’annulation immédiate existe, mais c’est l’exception — elle coupe la couverture séance tenante.',
    roles: ['admin'],
    link: { href: '/admin/packages', label: 'Ouvrir Offres & tarifs' },
  },
  {
    id: 'couverture-abo',
    category: 'Caisse, offres & abonnements',
    question: 'Pourquoi ce créneau est-il déjà payé ?',
    answer:
      'Parce que l’abonnement du joueur le couvre : Palova l’applique automatiquement au moment de la réservation, dans la limite du reste dû.\n\n'
      + '⚠️ Une formule « heures creuses » ne couvre rien tant que le club n’a pas défini ses plages creuses (**Réglages → Tarifs**). '
      + 'Un abonnement en retard de paiement continue de couvrir jusqu’à sa date de fin : c’est une alerte, pas un verrou.',
    roles: ['staff'],
  },
  {
    id: 'promotions',
    category: 'Caisse, offres & abonnements',
    question: 'Comment faire une promotion sur un créneau ?',
    answer:
      '**Offres & tarifs → Promotions** : une remise en pourcentage ou en euros, sur une période et une plage horaire, éventuellement limitée à certains terrains.\n\n'
      + '⚠️ La promotion s’applique aux réservations **prises** pendant qu’elle est active. Déplacer une réservation existante ne la recalcule pas, et le prix affiché côté joueur peut mettre quelques secondes à refléter une promotion tout juste créée.',
    roles: ['admin'],
    link: { href: '/admin/packages?tab=promotions', label: 'Ouvrir Promotions' },
  },

  // ── Membres & communauté ───────────────────────────────────────────────────
  {
    id: 'fichier-membres',
    category: 'Membres & communauté',
    question: 'Que contient le fichier membres ?',
    answer:
      'Tous les comptes rattachés au club, avec la dernière activité, le rôle et les facettes (Staff, Admin, Coach, J/A, Abonné).\n\n'
      + 'Les filtres du haut isolent les abonnés, les coachs, les juges-arbitres, les membres bloqués ou ceux « à surveiller ». '
      + 'Cliquer une ligne ouvre la fiche complète : son historique, ses paiements, ses carnets, son rôle.',
    roles: ['staff'],
    link: { href: '/admin/members', label: 'Ouvrir Membres' },
  },
  {
    id: 'reperer-abonnes',
    category: 'Membres & communauté',
    question: 'Comment repérer les abonnés ?',
    answer:
      'Il n’y a pas de page « Abonnés » : c’est un filtre du fichier membres. Choisissez **Abonnés** dans la barre de filtres — '
      + 'un bandeau récapitule alors ce que représente cette population (nombre, formules, échéances).\n\n'
      + 'La case « Abonné » de la fiche membre, elle, sert à ouvrir la fenêtre de réservation élargie à quelqu’un qui n’a pas d’abonnement souscrit en ligne (adhésion payée hors ligne, par exemple).',
    roles: ['staff'],
    link: { href: '/admin/members', label: 'Ouvrir Membres' },
  },
  {
    id: 'signalement-chat',
    category: 'Membres & communauté',
    question: 'Comment traiter un signalement de message ?',
    answer:
      'Chaque message d’un chat de partie peut être signalé par un joueur (harcèlement, contenu illicite, spam, autre). Ils arrivent dans **Signalements**, avec un compteur dans la barre de gauche.\n\n'
      + 'Deux gestes : **Supprimer le message** (le contenu disparaît, une trace « Message supprimé » reste) ou **Rejeter** si le signalement n’est pas fondé. '
      + 'Les signalements en messagerie privée, eux, sont traités par l’équipe Palova, pas par le club.',
    roles: ['admin'],
    link: { href: '/admin/moderation', label: 'Ouvrir Signalements' },
  },
  {
    id: 'litige-match',
    category: 'Membres & communauté',
    question: 'Des joueurs ne sont pas d’accord sur un score : que faire ?',
    answer:
      '**Rien** : les joueurs règlent ça entre eux. Celui qui n’est pas d’accord propose **un autre score** ; l’autre équipe le confirme, ou en propose un à son tour. Ils peuvent aussi en discuter dans le fil du match.\n\n'
      + 'Sans accord **48 heures** au plus tard après la première saisie, le match est **annulé** : il ne compte pour personne, et les quatre joueurs sont prévenus.\n\n'
      + '⚠️ Le club n’arbitre pas les scores. Si vous constatez une vraie triche sur un match déjà validé, vous pouvez l’annuler depuis l’onglet **Matchs confirmés** de **Signalements** (motif obligatoire).',
    roles: ['admin'],
    link: { href: '/admin/moderation?tab=matchs', label: 'Ouvrir les matchs confirmés' },
  },
  {
    id: 'validation-score',
    category: 'Membres & communauté',
    question: 'Comment un score est-il validé ?',
    answer:
      'Un joueur saisit le résultat. Il est validé **immédiatement** dès qu’un joueur de l’équipe adverse le confirme — le partenaire de celui qui a saisi ne tranche pas, il n’est pas contradictoire.\n\n'
      + 'Sans réaction, le score est validé d’office **24 heures** après la saisie.\n\n'
      + 'Tant qu’il n’est pas validé, chacun des quatre peut **Confirmer**, ou proposer un **Autre score** (le score, pas les équipes ni le type de partie). Si les deux équipes ont proposé un score différent sans tomber d’accord, le match est annulé à l’échéance.',
    roles: ['staff'],
  },
  {
    id: 'correction-score',
    category: 'Membres & communauté',
    question: 'Un joueur s’est trompé en saisissant le score : faut-il vous appeler ?',
    answer:
      'Non. N’importe lequel des quatre joueurs peut proposer un **autre score** tant qu’il n’est pas validé, depuis la carte « Résultat à confirmer » ou depuis Mon agenda → Matchs.\n\n'
      + 'La correction remet les autres joueurs en attente, s’inscrit dans la discussion du match en nommant son auteur, et les prévient. Le club n’est jamais sollicité.\n\n'
      + '⚠️ Seules les **manches** se corrigent. Le type de partie (classée ou amicale) et la composition des équipes ne sont pas modifiables après coup — sans quoi un perdant pourrait effacer sa défaite de son niveau.',
    roles: ['staff'],
  },
  {
    id: 'match-non-termine',
    category: 'Membres & communauté',
    question: 'Un match s’est arrêté en cours (blessure, pluie) : que saisir ?',
    answer:
      'Sur la feuille de score, le lien **Match non terminé** clôt la partie **sans vainqueur** : aucun niveau ne bouge, et la relance « Résultat à saisir » s’éteint au lieu de courir pendant sept jours.\n\n'
      + '⚠️ C’est la bonne sortie, et la seule honnête : un score de match doit compter 2 ou 3 manches avec un vainqueur net. Laisser tomber la manche inachevée donnerait la victoire à une équipe qui n’a rien gagné, et ferait bouger les niveaux.',
    roles: ['staff'],
  },
  {
    id: 'matchs-confirmes',
    category: 'Membres & communauté',
    question: 'Où voir les matchs confirmés ?',
    answer:
      'Onglet **Matchs confirmés** de **Signalements** : l’historique des rencontres validées par les joueurs, celles qui ont fait bouger les niveaux.\n\n'
      + 'Vous pouvez y annuler un match (motif obligatoire) : les niveaux sont recalculés. Il n’apparaît que si le système de niveau est activé.',
    roles: ['admin'],
    link: { href: '/admin/moderation', label: 'Ouvrir Signalements' },
  },
  {
    id: 'niveau-systeme',
    category: 'Membres & communauté',
    question: 'À quoi sert le système de niveau ?',
    answer:
      'Il donne à chaque joueur un niveau qui évolue avec ses résultats, sert à filtrer les parties ouvertes (« à mon niveau ») et à composer des équipes équilibrées.\n\n'
      + 'Il s’active dans **Réglages → Visibilité & joueurs**. Désactivé, les parties restent ouvertes à tous, les scores ne se saisissent plus, et les onglets d’arbitrage de matchs disparaissent.',
    roles: ['admin'],
    link: { href: '/admin/settings', label: 'Ouvrir Réglages' },
  },
  {
    id: 'blocage-joueurs',
    category: 'Membres & communauté',
    question: 'Deux joueurs se bloquent : qu’est-ce que ça change ?',
    answer:
      'Le blocage est **bilatéral et global** : ni l’un ni l’autre ne peut ouvrir de conversation privée, et le blocage est re-vérifié à chaque envoi (bloquer coupe une conversation déjà ouverte).\n\n'
      + 'Cela n’empêche pas de jouer dans la même partie ni de fréquenter le club : c’est une mesure de messagerie, pas une exclusion.',
    roles: ['staff'],
  },
  {
    id: 'bloquer-membre',
    category: 'Membres & communauté',
    question: 'Comment bloquer un membre du club ?',
    answer:
      'Dans sa fiche, carte **Rôle & accès**, bouton **Bloquer**. Le membre ne peut plus réserver ; il apparaît sous le filtre **Bloqués** et le geste se défait avec **Débloquer**.\n\n'
      + '**Supprimer le membre**, juste à côté, le retire du club — à ne pas confondre avec la suppression de son compte Palova, qui n’appartient qu’à lui.',
    roles: ['admin'],
    link: { href: '/admin/members', label: 'Ouvrir Membres' },
  },
  {
    id: 'supprimer-compte-membre',
    category: 'Membres & communauté',
    question: 'Un adhérent demande la suppression de ses données : que faire ?',
    answer:
      'Il la fait lui-même depuis son profil, onglet Sécurité : le compte est **anonymisé**, ses réservations à venir sont annulées.\n\n'
      + 'Les traces comptables du club (paiements) sont conservées le temps des obligations légales — c’est prévu par le RGPD, ce n’est pas un oubli. '
      + 'Un gérant unique de club ne peut pas se supprimer tant qu’il l’est.',
    roles: ['admin'],
  },

  // ── Tournois & juge-arbitrage ──────────────────────────────────────────────
  {
    id: 'creer-tournoi',
    category: 'Tournois & juge-arbitrage',
    question: 'Comment créer un tournoi ?',
    answer:
      '**Tournois → Nouveau tournoi** : titre, description, début, fin, limite d’inscription, catégorie, genre, format de score, frais d’inscription, nombre maximal de binômes.\n\n'
      + 'Il naît en brouillon : rien n’est visible des joueurs tant que vous n’avez pas **Publié**. Un tournoi déjà passé se réutilise avec **Dupliquer**.',
    roles: ['staff'],
    link: { href: '/admin/tournaments', label: 'Ouvrir Tournois' },
  },
  {
    id: 'categorie-genre',
    category: 'Tournois & juge-arbitrage',
    question: 'Comment choisir la catégorie et le genre ?',
    answer:
      'La **catégorie** (P25 à P2000) annonce le niveau visé et sert de repère aux joueurs comme au calendrier national. '
      + 'Le **genre** est Messieurs, Dames ou Mixte, et filtre qui peut s’inscrire.\n\n'
      + 'Les deux restent modifiables tant que le tournoi n’est pas lancé.',
    roles: ['staff'],
  },
  {
    id: 'format-score',
    category: 'Tournois & juge-arbitrage',
    question: 'Comment choisir le format de score ?',
    answer:
      'Le sélecteur propose les formats officiels FFT : la famille (nombre et type de manches, super jeu décisif…) et, quand le format l’autorise, le point décisif à 40A.\n\n'
      + 'Chaque format porte son temps de repos réglementaire entre deux matchs. Choisissez-le à la création : il commande la validation des scores saisis.',
    roles: ['staff'],
    link: { href: '/admin/tournaments', label: 'Ouvrir Tournois' },
  },
  {
    id: 'format-verrouille',
    category: 'Tournois & juge-arbitrage',
    question: 'Pourquoi le format de score n’est-il plus modifiable ?',
    answer:
      'Parce que le tournoi est lancé. Changer le format en cours de route rendrait invalides les scores déjà saisis — Palova le refuse plutôt que de les corrompre.\n\n'
      + 'Tant que rien n’est lancé, le format se change librement depuis **Modifier**.',
    roles: ['staff'],
  },
  {
    id: 'inscriptions-binome',
    category: 'Tournois & juge-arbitrage',
    question: 'Comment s’inscrivent les binômes ?',
    answer:
      'Un joueur s’inscrit **avec son partenaire** : il choisit un membre du club, et la paire compte pour une inscription. Si des frais sont demandés et que le paiement en ligne est actif, la place est tenue quelques minutes le temps du règlement.\n\n'
      + 'Le **rang** de chaque joueur, celui qu’affiche Ten’Up, est porté par l’inscription. Le poids de la paire est la somme des deux rangs : la paire au plus petit poids est tête de série n° 1.',
    roles: ['staff'],
  },
  {
    id: 'liste-attente-tournoi',
    category: 'Tournois & juge-arbitrage',
    question: 'Comment marche la liste d’attente ?',
    answer:
      'Une fois le nombre maximal de binômes atteint, les suivants entrent en attente. Dès qu’une place se libère, le premier en attente est **promu automatiquement** et prévenu.\n\n'
      + 'Vous pouvez aussi promouvoir un binôme à la main depuis **Gestion des binômes** : ouvrez sa fiche par le liseré de couleur, puis **Promouvoir dans le tableau**.',
    roles: ['staff', 'referee'],
  },
  {
    id: 'cloturer-inscriptions',
    category: 'Tournois & juge-arbitrage',
    question: 'Que se passe-t-il à la clôture des inscriptions ?',
    answer:
      'La date limite passée, les inscriptions ferment d’elles-mêmes. C’est aussi le moment où s’ouvre le **groupe de chat** du tournoi, qui réunit tous les inscrits confirmés et l’hôte.\n\n'
      + 'Tout ce qui reste à faire ensuite — gérer les binômes, remplacer, annuler, piocher dans l’attente — se passe dans **Gestion des binômes**.',
    roles: ['staff', 'referee'],
  },
  {
    id: 'designer-ja',
    category: 'Tournois & juge-arbitrage',
    question: 'Comment désigner un juge-arbitre ?',
    answer:
      'Sur la carte du tournoi, la pastille **Juge-arbitre** : elle affiche le nom du J/A désigné, ou « à désigner ». Le vivier proposé est celui des membres portant la facette Juge-arbitre (**Membres → fiche → Rôle & accès**).\n\n'
      + 'Le J/A désigné voit le tournoi apparaître dans son espace d’arbitrage, sans avoir besoin d’un accès au back-office.',
    roles: ['admin'],
    link: { href: '/admin/tournaments', label: 'Ouvrir Tournois' },
  },
  {
    id: 'gestion-binomes',
    category: 'Tournois & juge-arbitrage',
    question: 'Où gérer les binômes après la clôture ?',
    answer:
      '**Gestion des binômes** — depuis la carte du tournoi côté club, ou depuis l’espace d’arbitrage côté J/A. C’est LA surface du jour J : pointage, remplacements, abandons, liste d’attente, contact des joueurs.\n\n'
      + 'Elle reste utilisable sur un tournoi annulé : c’est justement là qu’il faut prévenir et rembourser tout le monde.',
    roles: ['staff', 'referee'],
    link: { href: '/admin/tournaments', label: 'Ouvrir Tournois' },
  },
  {
    id: 'import-inscriptions',
    category: 'Tournois & juge-arbitrage',
    question: 'Comment importer le fichier d’inscriptions du club ?',
    answer:
      'Dans le cockpit du tournoi, étape **Binômes** → **Importer un fichier**. Le fichier doit être un **CSV** '
      + '(depuis Excel : « Enregistrer sous… » puis « CSV UTF-8 »), une ligne par binôme, colonnes dans n’importe quel ordre.\n\n'
      + 'Les deux joueurs sous l’une ou l’autre forme — **Joueur 1** / **Joueur 2** (nom complet), ou **Prénom/Nom capitaine** '
      + 'et **Prénom/Nom coéquipier**. Email et classement sont facultatifs ; le classement (le rang Ten’Up, pas les points) des DEUX joueurs donne le poids de la paire, '
      + 'donc les têtes de série.\n\n'
      + 'Un **aperçu** montre le découpage prénom / nom avant d’écrire quoi que ce soit, et le compte rendu nomme chaque ligne refusée '
      + 'avec son numéro **dans le tableur**.\n\n'
      + '⚠️ Les binômes **« à vérifier »** sont bien inscrits : leur sexe n’est pas connu, on ne peut donc pas contrôler qu’ils vont '
      + 'dans un tableau Messieurs ou Dames. Le sexe se renseigne dans **Membres → fiche du joueur**.\n\n'
      + '⚠️ **L’import ne prévient personne** — ni email, ni notification. Et il ne réclame aucun paiement : l’argent a été encaissé par le club à sa façon.\n\n'
      + '⚠️ Réimporter le même fichier ne reconnaît que les joueurs **qui portent un email**. Sans adresse, ils n’ont aucune identité : '
      + 'les binômes seraient créés une seconde fois.',
    roles: ['staff', 'referee'],
    link: { href: '/admin/tournaments', label: 'Ouvrir Tournois' },
  },
  {
    id: 'menus-binome-joueur',
    category: 'Tournois & juge-arbitrage',
    question: 'Pourquoi y a-t-il deux menus dans Gestion des binômes ?',
    answer:
      'Parce qu’il y a deux objets. Le **liseré de couleur** à gauche d’une ligne ouvre la feuille du **binôme** : promouvoir depuis l’attente, retirer la paire.\n\n'
      + 'Le **⋮ d’un joueur** ouvre la feuille de **cette personne** : la remplacer, lui écrire, l’appeler, ou déclarer que son binôme abandonne.',
    roles: ['staff', 'referee'],
  },
  {
    id: 'forfait-joueur',
    category: 'Tournois & juge-arbitrage',
    question: 'Un joueur ne vient pas : remplacer ou abandonner ?',
    answer:
      'Dans presque tous les cas : **Remplacer**. La place du binôme est conservée, quelqu’un d’autre entre à la place du manquant.\n\n'
      + '**Le binôme abandonne** est l’autre issue : la paire quitte le tournoi, le premier en attente est promu, et le partenaire resté sans coéquipier bascule au banc — d’où il pourra dépanner une autre paire.',
    roles: ['staff', 'referee'],
  },
  {
    id: 'vivier-remplacants',
    category: 'Tournois & juge-arbitrage',
    question: 'Où trouver un remplaçant ?',
    answer:
      'Le remplacement ouvre un **vivier** : d’abord les joueurs déjà sur place — le banc (partenaires libérés par un abandon) et la liste d’attente — puis, s’il est vide, la recherche parmi les membres du club.\n\n'
      + 'Chaque candidat est joignable d’un geste avant qu’on ne l’engage. Prendre quelqu’un qui figure encore dans une autre paire demande une confirmation : on libère alors sa place précédente.',
    roles: ['staff', 'referee'],
  },
  {
    id: 'ja-joignable',
    category: 'Tournois & juge-arbitrage',
    question: 'Comment être joignable en tant que juge-arbitre ?',
    answer:
      'Dans votre espace, carte **Comment vous joindre** : trois canaux **cumulables** — messagerie Palova, téléphone, email — chacun avec son champ, et la fenêtre pendant laquelle on peut vous joindre.\n\n'
      + '⚠️ Un canal ouvert sans coordonnée n’existe pas : renseigner le champ, c’est activer le canal. Ne rien cocher signifie « injoignable ». Vos coordonnées ne sortent jamais d’une page publique : elles ne sont servies qu’aux personnes autorisées à vous contacter.',
    roles: ['referee'],
    link: { href: '/me/refereeing', label: 'Ouvrir mon espace' },
  },
  {
    id: 'chat-tournoi',
    category: 'Tournois & juge-arbitrage',
    question: 'Qu’est-ce que le groupe de chat du tournoi ?',
    answer:
      'Une conversation de groupe ouverte à la clôture des inscriptions : l’hôte (juge-arbitre ou organisateur) et tous les inscrits confirmés. Elle sert aux annonces de dernière minute — horaire décalé, terrain changé, pluie.\n\n'
      + 'Le club ou l’hôte peut la fermer. La modération y est la même que dans les autres chats : chaque message peut être signalé.',
    roles: ['staff', 'referee'],
  },

  // ── Events & animations ────────────────────────────────────────────────────
  {
    id: 'creer-event',
    category: 'Events & animations',
    question: 'Comment créer une animation ou un event ?',
    answer:
      '**Animations → Nouvelle animation** : titre, description, début, fin, limite d’inscription, nombre de places, prix (vide = gratuit), sport concerné.\n\n'
      + 'Comme les tournois, il naît en brouillon et n’est visible qu’une fois **Publié**. **Dupliquer** reprend un event passé à l’identique.',
    roles: ['staff'],
    link: { href: '/admin/events', label: 'Ouvrir Events' },
  },
  {
    id: 'event-recurrent',
    category: 'Events & animations',
    question: 'Comment répéter une animation chaque semaine ?',
    answer:
      'Cochez la récurrence à la création : jour de la semaine, heure de fin (elle fixe la durée), date de fin, et le délai d’inscription avant chaque séance.\n\n'
      + 'Une série est plafonnée à **60 occurrences**. Vous pouvez exclure des périodes (vacances) et prolonger la série plus tard sans tout recréer.',
    roles: ['staff'],
    link: { href: '/admin/events', label: 'Ouvrir Events' },
  },
  {
    id: 'designer-organisateur',
    category: 'Events & animations',
    question: 'Comment désigner un organisateur ?',
    answer:
      'Champ **Organisateur** du formulaire d’event : le vivier est celui des membres portant la facette « Organisateur d’events » (**Membres → fiche → Rôle & accès**).\n\n'
      + 'Son nom s’affiche sur la fiche publique avec un bouton « Contacter », et il entre automatiquement dans le groupe de chat de l’event. Un organisateur désigné après coup y est ajouté aussi.',
    roles: ['admin'],
    link: { href: '/admin/events', label: 'Ouvrir Events' },
  },
  {
    id: 'organisateur-vs-ja',
    category: 'Events & animations',
    question: 'Organisateur ou juge-arbitre : lequel désigner ?',
    answer:
      '**Juge-arbitre** est réservé aux tournois : le mot porte une valeur réglementaire FFT. **Organisateur** est son équivalent côté animations.\n\n'
      + 'Ce sont deux facettes indépendantes : un même membre peut porter l’une, l’autre, les deux ou aucune. Les deux partagent le même réglage « comment me joindre » et le même espace.',
    roles: ['staff'],
  },
  {
    id: 'inscriptions-event',
    category: 'Events & animations',
    question: 'Comment gérer les inscriptions d’un event ?',
    answer:
      'Le panneau **Inscrits** de l’event liste les participants et les personnes en attente. Vous pouvez **Promouvoir** quelqu’un depuis l’attente ou le **Retirer**.\n\n'
      + 'Une place libérée promeut automatiquement le premier en attente, qui en est averti.',
    roles: ['staff'],
    link: { href: '/admin/events', label: 'Ouvrir Events' },
  },
  {
    id: 'annuler-event',
    category: 'Events & animations',
    question: 'Comment annuler un event et prévenir les inscrits ?',
    answer:
      '**Annuler** sur la carte de l’event. Il reste consultable, et son panneau **Inscrits** aussi : c’est précisément là qu’il faut aller pour joindre les gens et les rembourser.\n\n'
      + 'Si l’event était payé en ligne, remboursez depuis **Ventes & journée**. Pour prévenir tout le monde d’un coup, utilisez le groupe de chat ou une diffusion.',
    roles: ['staff'],
    link: { href: '/admin/events', label: 'Ouvrir Events' },
  },
  {
    id: 'event-cote-joueur',
    category: 'Events & animations',
    question: 'Où les joueurs voient-ils les events ?',
    answer:
      'Sur **/events**, qui mélange tournois, animations et cours dans une seule liste, avec des filtres (source, sport, date, prix) et un tiroir repliable.\n\n'
      + 'Les prochains events remontent aussi sur la page d’accueil du club, si la section correspondante est activée dans **Page club**.',
    roles: ['staff'],
  },
  {
    id: 'chat-event',
    category: 'Events & animations',
    question: 'Comment marche le groupe de chat d’un event ?',
    answer:
      'Il se crée tout seul à la clôture des inscriptions et réunit l’organisateur et les inscrits confirmés. La case est cochée par défaut dans le formulaire.\n\n'
      + '⚠️ La décocher **ferme définitivement** un chat déjà créé — ce n’est pas une mise en pause, et l’effet est immédiat, sans passer par « Enregistrer ».',
    roles: ['staff'],
  },

  // ── Cours & coachs ─────────────────────────────────────────────────────────
  {
    id: 'nommer-coach',
    category: 'Cours & coachs',
    question: 'Comment nommer un coach ?',
    answer:
      '**Membres**, fiche de la personne, carte **Rôle & accès**, case « Coach — anime des cours ».\n\n'
      + 'Elle apparaît alors dans le sélecteur de coach du planning, et son espace **Mes cours** s’ouvre. Aucun accès au back-office ne lui est donné au passage : la facette ne remplace pas un rôle.',
    roles: ['admin'],
    link: { href: '/admin/members', label: 'Ouvrir Membres' },
  },
  {
    id: 'creer-cours',
    category: 'Cours & coachs',
    question: 'Comment créer un cours ?',
    answer:
      'Depuis le planning, **Ajouter**, type **Coaching**, puis cochez « Cours encadré (coach + élèves) » : choisissez le coach et la capacité en élèves.\n\n'
      + 'Le cours occupe le terrain comme n’importe quelle réservation, et apparaît dans **Mes cours** côté coach.',
    roles: ['staff'],
    link: { href: '/admin/planning', label: 'Ouvrir le planning' },
  },
  {
    id: 'cours-individuel-collectif',
    category: 'Cours & coachs',
    question: 'Cours individuel ou collectif : comment ça se choisit ?',
    answer:
      'Par la **capacité**. À une place, le cours est individuel ; au-delà, il est collectif et accepte plusieurs élèves.\n\n'
      + 'Il n’y a donc pas de bouton « individuel/collectif » : c’est le nombre d’élèves maximum qui décide.',
    roles: ['staff'],
  },
  {
    id: 'auto-inscription-cours',
    category: 'Cours & coachs',
    question: 'Comment laisser les élèves s’inscrire eux-mêmes ?',
    answer:
      'Cochez « Ouvert à l’auto-inscription des joueurs » à la création du cours. Sans cette case, seuls le club et le coach inscrivent les élèves.\n\n'
      + 'Sur un cours récurrent, un second choix apparaît : inscription **à la série** (le trimestre entier) ou **séance par séance**.',
    roles: ['staff'],
  },
  {
    id: 'changer-coach-cours',
    category: 'Cours & coachs',
    question: 'Comment changer le coach d’un cours ?',
    answer:
      'Ouvrez le cours depuis le planning et choisissez un autre coach. Les élèves déjà inscrits ne bougent pas : seul l’encadrant change.\n\n'
      + 'Le cours quitte alors **Mes cours** de l’ancien coach et apparaît chez le nouveau.',
    roles: ['staff'],
    link: { href: '/admin/planning', label: 'Ouvrir le planning' },
  },
  {
    id: 'espace-coach',
    category: 'Cours & coachs',
    question: 'Que voit un coach dans son espace ?',
    answer:
      '**Mes cours** liste ses cours à venir et passés, et pour chacun ses élèves. Il peut **Ajouter un élève** parmi les membres du club, ou en retirer un.\n\n'
      + 'Retirer un élève d’un cours plein promeut automatiquement le premier en attente.',
    roles: ['coach', 'staff'],
    link: { href: '/me/coaching', label: 'Ouvrir Mes cours' },
  },
  {
    id: 'coach-limites',
    category: 'Cours & coachs',
    question: 'Que ne peut PAS faire un coach ?',
    answer:
      'Un coach qui n’est pas staff n’a **aucun accès au back-office** : ni planning, ni caisse, ni fichier membres. Il ne voit que **ses** cours, et rien des cours d’un autre coach.\n\n'
      + 'Il ne crée pas de cours et ne les déplace pas : c’est le club qui les pose au planning. Pour lui donner plus, il faut lui donner un rôle (Staff ou Admin), pas une facette de plus.',
    roles: ['coach', 'staff'],
  },

  // ── Page club & communication ──────────────────────────────────────────────
  {
    id: 'sections-clubhouse',
    category: 'Page club & communication',
    question: 'Comment choisir ce qui s’affiche sur la page d’accueil du club ?',
    answer:
      '**Page club → Présentation** : la présentation, la galerie de photos, et la liste des sections de la page d’accueil, que vous réordonnez et masquez une par une '
      + '(annonces, prochains events, vos réservations, offres, partenaires…).\n\n'
      + 'Une section vide ne s’affiche pas côté joueur, même si elle est activée.',
    roles: ['staff'],
    link: { href: '/admin/club', label: 'Ouvrir Page club' },
  },
  {
    id: 'annonces-kiosque',
    category: 'Page club & communication',
    question: 'Comment publier une annonce ?',
    answer:
      '**Page club → Annonces** : titre, texte, image, période d’affichage. Les annonces actives tournent dans le kiosque en haut de la page d’accueil du club, qui se balaie du doigt.\n\n'
      + 'Le kiosque affiche les plus récentes ; au-delà, les annonces restent consultables mais ne tournent plus.',
    roles: ['staff'],
    link: { href: '/admin/club?tab=annonces', label: 'Ouvrir Annonces' },
  },
  {
    id: 'partenaires',
    category: 'Page club & communication',
    question: 'Comment afficher mes partenaires ?',
    answer:
      '**Page club → Partenaires** : un logo, un nom, un lien par partenaire. Ils défilent dans une bande sur la page d’accueil du club.\n\n'
      + 'Préférez des logos sur fond transparent : ils s’adaptent au thème clair comme au thème sombre.',
    roles: ['staff'],
    link: { href: '/admin/club?tab=partenaires', label: 'Ouvrir Partenaires' },
  },
  {
    id: 'couleurs-club',
    category: 'Page club & communication',
    question: 'Comment changer les couleurs et la typographie du club ?',
    answer:
      '**Réglages → Identité** : la couleur d’accent (24 teintes validées pour rester lisibles), l’ambiance de fond, le couple de polices et la baseline du club.\n\n'
      + 'Le choix se répercute sur tout le site public du club. Les surfaces de gestion, elles, gardent la typographie de Palova — les montants d’une caisse ne se lisent pas en police décorative.',
    roles: ['admin'],
    link: { href: '/admin/settings', label: 'Ouvrir Réglages' },
  },
  {
    id: 'logo-couverture',
    category: 'Page club & communication',
    question: 'Comment changer le logo ou la photo de couverture ?',
    answer:
      '**Réglages → Identité**. Le logo sert partout où le club se présente (barre de navigation, emails, carte de partage) ; la couverture habille le haut de la page d’accueil.\n\n'
      + 'Palova vous alerte si le logo est trop petit ou trop sombre pour rester lisible.',
    roles: ['admin'],
    link: { href: '/admin/settings', label: 'Ouvrir Réglages' },
  },
  {
    id: 'emails-auto',
    category: 'Page club & communication',
    question: 'Quels emails partent automatiquement ?',
    answer:
      'Une bonne vingtaine, rangés par famille : inscriptions, paiement, abonnements, parties ouvertes, messagerie, organisateur…\n\n'
      + 'Confirmation de réservation, rappel de la veille, promotion depuis une liste d’attente, avis de reconduction : chacun a sa fiche dans **Communication → Emails automatiques**.',
    roles: ['staff'],
    link: { href: '/admin/broadcast?tab=emails', label: 'Ouvrir Emails automatiques' },
  },
  {
    id: 'personnaliser-email',
    category: 'Page club & communication',
    question: 'Comment personnaliser le texte d’un email ?',
    answer:
      'Ouvrez la fiche de l’email : un éditeur riche (gras, listes, liens, images) avec un aperçu de ce que recevra l’adhérent, et la liste des variables disponibles (`{{prenom}}`, `{{date}}`…).\n\n'
      + 'Tant que vous ne personnalisez rien, le texte par défaut de Palova s’applique — et il continue d’évoluer avec le produit.',
    roles: ['staff'],
    link: { href: '/admin/broadcast?tab=emails', label: 'Ouvrir Emails automatiques' },
  },
  {
    id: 'variables-obligatoires',
    category: 'Page club & communication',
    question: 'Pourquoi mon email est-il refusé à l’enregistrement ?',
    answer:
      'Parce qu’il lui manque une variable **obligatoire**. Certains emails portent des mentions que la loi impose (l’avis de reconduction, par exemple) : Palova refuse de les enregistrer sans elles.\n\n'
      + 'Le message d’erreur nomme les variables manquantes : recollez-les dans le corps et réenregistrez.',
    roles: ['staff'],
  },
  {
    id: 'diffusion-message',
    category: 'Page club & communication',
    question: 'Comment envoyer un message à mes membres ?',
    answer:
      '**Communication → Diffusion** : vous rédigez comme un email (mise en forme, images, aperçu), vous choisissez les destinataires, puis les canaux — '
      + '**Email**, **Notification dans l’appli** (la cloche) et **Notification push**.\n\n'
      + 'Le push dépend de la cloche : couper la notification dans l’appli coupe le push. Au moins un canal est obligatoire.',
    roles: ['staff'],
    link: { href: '/admin/broadcast', label: 'Ouvrir Communication' },
  },
  {
    id: 'desinscription-diffusion',
    category: 'Page club & communication',
    question: 'Un membre s’est désinscrit des diffusions : que reçoit-il encore ?',
    answer:
      'Chaque diffusion porte un lien de désinscription en un clic, obligatoire. Un membre désinscrit ne reçoit plus vos messages **commerciaux ou d’information**.\n\n'
      + 'Il continue en revanche de recevoir les emails **de service** liés à ses actes : confirmation de réservation, reçu, rappel, avis de reconduction. Ceux-là ne se refusent pas.',
    roles: ['staff'],
  },

  // ── Réglages, légal & facturation ──────────────────────────────────────────
  {
    id: 'reglages-6-onglets',
    category: 'Réglages, légal & facturation',
    question: 'Que règle chaque onglet des Réglages ?',
    answer:
      '**Identité** : nom, logo, couverture, couleurs, polices, baseline. **Sports** : les sports proposés et les durées de créneau.\n\n'
      + '**Réservation** : fenêtres publique et abonnés, heure d’ouverture des nouvelles journées, règles d’annulation et de changement de joueurs, quotas par joueur. '
      + '**Tarifs** : heures pleines/creuses. **Caisse & paiement** : moyens d’encaissement. '
      + `**Visibilité & joueurs** : présence dans ${DIRECTORY_NAME}, système de niveau.`,
    roles: ['admin'],
    link: { href: '/admin/settings', label: 'Ouvrir Réglages' },
  },
  {
    id: 'socle-legal',
    category: 'Réglages, légal & facturation',
    question: 'Pourquoi la vente en ligne est-elle bloquée ?',
    answer:
      'Parce que le **socle légal** est incomplet. Six champs sont obligatoires avant d’encaisser en ligne : raison sociale, forme juridique, SIRET, directeur de la publication, e-mail de contact, téléphone.\n\n'
      + 'Ils se remplissent dans **Contenu & mentions**. Tant qu’il en manque un, la vente en ligne est refusée et le club n’est pas indexé par les moteurs de recherche.',
    roles: ['admin'],
    link: { href: '/admin/pages', label: 'Ouvrir Contenu & mentions' },
  },
  {
    id: 'publier-cgv',
    category: 'Réglages, légal & facturation',
    question: 'Comment publier mes CGV et mentions légales ?',
    answer:
      '**Contenu & mentions** : Palova pré-remplit des modèles avec vos informations ; vous complétez, vous publiez. Les pages sont alors accessibles depuis le pied de votre site.\n\n'
      + 'Chaque version publiée est conservée : quand un adhérent accepte vos CGV, c’est la version exacte du jour qui est tracée. Le médiateur de la consommation s’y renseigne aussi — c’est une obligation du club, même si Palova ne bloque pas la vente dessus.',
    roles: ['admin'],
    link: { href: '/admin/pages', label: 'Ouvrir Contenu & mentions' },
  },
  {
    id: 'faq-club',
    category: 'Réglages, légal & facturation',
    question: 'Comment répondre aux questions fréquentes de mes adhérents ?',
    answer:
      '**Contenu & mentions** contient aussi la FAQ de votre club : **Nouvelle question**, puis votre réponse. Elle s’affiche sur la page **Aide** de vos adhérents, sous les coordonnées du club.\n\n'
      + 'Elle vient s’ajouter aux réponses fournies par Palova ; c’est l’endroit pour ce qui vous est propre — horaires de vestiaires, prêt de raquettes, parking.',
    roles: ['admin'],
    link: { href: '/admin/pages', label: 'Ouvrir Contenu & mentions' },
  },
  {
    id: 'brancher-stripe',
    category: 'Réglages, légal & facturation',
    question: 'Comment encaisser en ligne ?',
    answer:
      '**Paiement en ligne** (réservé au gérant) : vous connectez le compte Stripe du club. Palova vous emmène sur Stripe pour la vérification d’identité et les coordonnées bancaires, puis vous ramène.\n\n'
      + 'Le socle légal doit être complet avant. Une fois actif, vos adhérents peuvent payer leurs réservations, inscriptions et abonnements en ligne.',
    roles: ['owner'],
    link: { href: '/admin/payments', label: 'Ouvrir Paiement en ligne' },
  },
  {
    id: 'palova-pas-psp',
    category: 'Réglages, légal & facturation',
    question: 'Où arrive l’argent de mes adhérents ?',
    answer:
      'Directement sur **votre** compte Stripe, donc sur votre compte bancaire : Palova n’encaisse pas à votre place, et vous recevez toujours 100 % de votre prix.\n\n'
      + 'C’est vous le vendeur : vos CGV s’appliquent, et c’est vous qui remboursez.',
    roles: ['owner'],
  },
  {
    id: 'paliers-palova',
    category: 'Réglages, légal & facturation',
    question: 'Combien coûte Palova ?',
    answer:
      'Palova est **gratuit pour votre club** : 0 € par mois, quel que soit le nombre de membres.\n\n'
      + 'Quand un joueur paie **en ligne**, il ajoute 0,10 € de frais de réservation par place, en plus de votre prix. Vous recevez toujours 100 % de votre prix ; les paiements au comptoir n’ont jamais de frais, ni pour vous ni pour vos joueurs. **Frais Palova** en donne le relevé mois par mois.',
    roles: ['admin'],
    link: { href: '/admin/billing', label: 'Ouvrir Frais Palova' },
  },
  {
    id: 'publier-son-site',
    category: 'Réglages, légal & facturation',
    question: 'Comment ouvrir mon site au public — et le refermer ?',
    answer:
      'Un club neuf démarre **en préparation** : vous, votre staff et vos membres voyez le site normalement, mais un visiteur extérieur arrive sur une page « ouverture prochaine » aux couleurs du club. Un bandeau vous le rappelle sur chaque page tant que c’est le cas.\n\n'
      + 'Quand vous êtes prêt : **Réglages → Visibilité & joueurs → Publier mon site**. L’assistant de démarrage le fait aussi, à sa dernière étape.\n\n'
      + '⚠️ Dépublier plus tard casse les liens déjà partagés — aperçus de tournois et d’events, pages de parties ouvertes — pour tous ceux qui ne sont pas membres de votre club.',
    roles: ['admin'],
    link: { href: '/admin/settings?tab=visibilite', label: 'Ouvrir Visibilité' },
  },
  {
    id: 'palova-sur-mon-site',
    category: 'Réglages, légal & facturation',
    question: 'Mon site peut-il ne parler que de mon club ?',
    answer:
      'Oui. **Réglages → Visibilité & joueurs → Palova sur votre site** commande tout ce qui, sur votre site, renvoie vers la plateforme : le rond Palova de votre barre, l’entrée « Palova » du menu de vos joueurs, la signature « Propulsé par Palova » du pied de page, et la liste de leurs autres clubs.\n\n'
      + '⚠️ Ce réglage **retire des liens, il n’empêche personne d’aller sur Palova** : un joueur qui tape l’adresse y arrive. C’est une question de présentation, pas une restriction.\n\n'
      + 'Deux choses ne bougent jamais, et c’est volontaire : le lien **CGU Palova** du pied de page — ce sont les conditions que vos joueurs ont acceptées en créant leur compte, ils doivent pouvoir les relire — et les pages **Mon compte** de vos joueurs (leur agenda, leurs clubs, leurs amis, leurs messages), qui leur appartiennent.',
    roles: ['admin'],
    link: { href: '/admin/settings?tab=visibilite', label: 'Ouvrir Visibilité' },
  },
  {
    id: 'visibilite-club',
    category: 'Réglages, légal & facturation',
    question: `Mon club apparaît-il dans ${DIRECTORY_NAME} ?`,
    answer:
      `**Réglages → Visibilité & joueurs** commande votre présence dans l’annuaire des clubs et, séparément, la publication de vos tournois dans ${TOURNAMENT_CALENDAR}.\n\n`
      + `⚠️ Deux conditions s’ajoutent à ces cases, et toutes deux vous appartiennent : votre **site doit être publié**, et votre **socle légal complet**. Tant qu’il manque l’une des deux, votre club n’est ni dans l’annuaire, ni dans ${TOURNAMENT_CALENDAR}, ni dans les moteurs de recherche.`,
    roles: ['admin'],
    link: { href: '/admin/settings', label: 'Ouvrir Réglages' },
  },
  {
    id: 'ouvrir-ticket',
    category: 'Réglages, légal & facturation',
    question: 'Comment joindre l’équipe Palova ?',
    answer:
      '**Support → Nous écrire** : choisissez la nature (bug, question, suggestion, facturation), décrivez ce que vous faisiez et sur quelle page. Vous recevez un numéro de suivi et la réponse arrive par email.\n\n'
      + 'Votre nom, votre email et le nom du club sont transmis avec la demande — c’est écrit sous le formulaire.',
    roles: ['staff'],
    link: { href: '/admin/support?tab=ecrire', label: 'Nous écrire' },
  },
];

/** « Combien coûte Palova ? » décrit NOTRE offre : retirée d'une installation tierce. */
export const HELP_ENTRIES: HelpEntry[] = SELF_HOSTED
  ? ALL_ENTRIES.filter((e) => e.id !== 'paliers-palova')
  : ALL_ENTRIES;
