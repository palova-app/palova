import { PLATFORM_FEE_PER_PLACE_CENTS, formatCentsEur } from '@/lib/booking/platformFee';
import type { IconName } from '@/components/ui/Icon';
/**
 * Tout le texte de /pour-les-clubs, en un seul endroit. Les composants de
 * `components/platform/landing/` n'affichent que ce qui vient d'ici.
 *
 * ⚠️ Chaque phrase est une AFFIRMATION sur le produit : la vérifier dans le code ou CLAUDE.md
 * avant de l'écrire. Ce qui n'existe pas ne s'annonce pas (aucune notification ne prévient de
 * l'ouverture des créneaux ; le niveau ne concerne que le padel ; les données sont en Allemagne).
 * ⚠️ Ni ADOC ni Ten'Up, aucune signature du fondateur (décision d'Emil du 2026-08-24).
 * ⚠️ Aucun tiret long, aucun prix en dur : `__tests__/lib/club/landingContent.test.ts` les refuse.
 */

export const HERO = {
  kicker: 'Le logiciel des clubs de padel et de tennis',
  title: 'Un seul logiciel pour gérer tout votre club.',
  body:
    'Réservations, parties, tournois, cours, abonnements, caisse et site web : votre équipe suit ' +
    'tout au même endroit, et vos joueurs réservent et s\'inscrivent depuis leur téléphone.',
  // Annonce honnête tant qu'aucun club n'utilise Palova au quotidien : à retirer ce jour-là.
  beta: 'Version bêta : nous cherchons 2 ou 3 clubs pilotes.',
  claims: ['0 € par mois, tout inclus', 'Sans engagement', 'Hébergé en Europe'],
  /** Dernier argument, cliquable : mène à /pour-les-clubs/deux-facons. */
  openClaim: 'Code ouvert',
};

// ── Bandeau des sports ───────────────────────────────────────────────────────
export const SPORTS_BAND = {
  title: 'Padel, tennis, squash, badminton, pickleball.',
  body:
    'Un seul logiciel pour tous vos terrains, et un seul compte pour chaque joueur. Au tennis ' +
    'aussi, un joueur peut chercher un adversaire pour un simple : la place se prend depuis ' +
    'son téléphone.',
};

// ── Tout ce que le logiciel gère ─────────────────────────────────────────────
/** L'argument de tête (2026-12-28) : un logiciel complet. `href` mène à la section qui détaille, quand elle existe. */
export const MANAGES: {
  kicker: string; title: string;
  items: Array<{ icon: IconName; title: string; text: string; href?: string }>;
} = {
  kicker: 'Le logiciel complet',
  title: 'Tout ce que Palova gère pour vous',
  items: [
    { icon: 'calendar', title: 'Les réservations', text: 'Le planning de tous vos terrains, vos horaires, vos tarifs et vos règles.', href: '#ouverture' },
    { icon: 'ball', title: 'Les parties', text: 'Les joueurs complètent leurs parties entre eux, puis saisissent leurs scores.', href: '#parties' },
    { icon: 'trophy', title: 'Les tournois', text: 'Inscriptions, liste d\'attente, tableau, scores et écran de salle.', href: '#tournois' },
    { icon: 'whistle', title: 'Les cours et animations', text: 'Vos coachs, leurs élèves et vos soirées, avec les inscriptions en ligne.' },
    { icon: 'users', title: 'Les membres', text: 'Fichier importé, fiche de chacun, abonnements et carnets.', href: '#fiche' },
    { icon: 'euro', title: 'Les encaissements', text: 'Au comptoir ou en ligne, avec la clôture du soir et l\'export comptable.', href: '#caisse' },
    { icon: 'mail', title: 'Les messages', text: 'Confirmations et rappels automatiques, et vos annonces aux membres.', href: '#chat' },
    { icon: 'home', title: 'Le site du club', text: 'À vos couleurs, avec vos parties, vos tournois et vos offres à jour.', href: '#site' },
  ],
};

// ── Les neuf sections ───────────────────────────────────────────────────────
export type ShowcaseFrame = 'phone' | 'screen' | 'tv';

export interface ShowcaseMediaDef {
  frame: ShowcaseFrame;
  /** Image fixe (et image de départ d'une vidéo), sans extension : `<still>.webp` et `<still>@2x.webp`. */
  still: string;
  /** Vidéo MP4 facultative. Absente : l'image fixe suffit. */
  video?: string;
  /** Repli « captures animées » si une vidéo ne peut pas être produite. */
  sequence?: string[];
  alt: string;
}

export interface ShowcaseDef {
  id: string;
  /** Qui la section convainc : les premières accrochent, les suivantes rassurent. */
  audience: 'joueurs' | 'club';
  kicker: string;
  scene: string;
  title: string;
  body: string;
  points: string[];
  media: ShowcaseMediaDef;
}

export const SHOWCASE: ShowcaseDef[] = [
  {
    id: 'parties',
    audience: 'joueurs',
    kicker: 'Parties ouvertes',
    scene: 'Mardi, 18 h 40. Il manque un quatrième pour 20 h, et le groupe WhatsApp ne répond plus.',
    title: 'La partie trouve son quatrième',
    body:
      'Le joueur ouvre sa réservation aux autres membres. Elle apparaît sur le site du club, ' +
      'avec les places libres et le niveau attendu. Un membre tape sur la place vide, confirme, ' +
      'et la partie est complète.',
    points: [
      'Au padel comme au tennis',
      'Une affiche prête à partager, qui dit combien de places il reste',
      'Au padel, parties féminines ou mixtes et fourchette de niveau, si l\'organisateur le souhaite',
    ],
    media: {
      frame: 'phone', still: '/vitrine/parties', video: '/vitrine/parties.mp4',
      alt: 'Une partie ouverte sur téléphone : un joueur tape sur une place libre et la rejoint.',
    },
  },
  {
    id: 'tournois',
    audience: 'joueurs',
    kicker: 'Tournois',
    scene: 'Dimanche, 9 h. Seize binômes, quatre terrains, et un tableur qui existe déjà en deux versions.',
    title: 'Le tournoi tient sur un seul écran',
    body:
      'Le juge-arbitre importe les inscriptions, choisit ses têtes de série et tire le tableau ' +
      'devant la salle. Il lance les matchs terrain par terrain et saisit les scores. Sur la ' +
      'télévision du club, tout le monde suit les matchs en cours, les prochains et les résultats.',
    points: [
      'Les formats de score officiels, de A1 à F',
      'Personne n\'est éliminé : chaque binôme finit avec un classement',
      'Chaque joueur voit son prochain match et son terrain sur son téléphone',
    ],
    media: {
      frame: 'tv', still: '/vitrine/tournois',
      alt: 'L\'écran de salle d\'un tournoi : le match en cours, terrain et chrono.',
    },
  },
  {
    id: 'niveau',
    audience: 'joueurs',
    kicker: 'Niveau',
    scene: '« Tu joues à quel niveau ? » D\'habitude, la réponse tient de l\'impression.',
    title: 'Un niveau qui se gagne sur le terrain',
    body:
      'Chaque match classé fait bouger le niveau des quatre joueurs, selon le score et la force ' +
      'de l\'équipe d\'en face. Le joueur suit sa courbe, le club a son classement, et une grille ' +
      'de huit niveaux dit ce que veut dire 4,3.',
    points: [
      'Le score compte une fois confirmé par l\'équipe adverse',
      'En cas de désaccord, le club tranche depuis son écran',
      'Partie classée ou amicale, au choix de l\'organisateur',
    ],
    media: {
      frame: 'phone', still: '/vitrine/niveau',
      alt: 'Une réservation confirmée, avec la fourchette de niveau réglée pour la partie.',
    },
  },
  {
    id: 'ouverture',
    audience: 'joueurs',
    kicker: 'Mise en vente',
    scene: '23 h 59. Les créneaux du samedi s\'ouvrent à minuit, et des dizaines de joueurs ont la page ouverte.',
    title: 'Minuit, et pas une seconde de plus',
    body:
      'Le club fixe l\'heure de mise en vente. Avant, le joueur voit un compte à rebours et la ' +
      'règle écrite en clair. À l\'heure dite, les créneaux apparaissent sans recharger la page. ' +
      'Un créneau pris disparaît chez tout le monde dans la seconde.',
    points: [
      'Éprouvé à 300 joueurs connectés en même temps, sans une erreur',
      'Deux joueurs ne peuvent jamais payer le même créneau',
      'Un créneau qui se libère prévient ceux qui l\'attendaient',
    ],
    media: {
      frame: 'phone', still: '/vitrine/ouverture', video: '/vitrine/ouverture.mp4',
      alt: 'Le compte à rebours de mise en vente, puis les créneaux qui apparaissent.',
    },
  },
  {
    id: 'chat',
    audience: 'joueurs',
    kicker: 'Discuter',
    scene: '« On se retrouve où ? », « Terrain couvert ou pas ? » : les questions du jour J partaient sur trois messageries différentes.',
    title: 'Un fil par partie, un groupe par tournoi',
    body:
      'Chaque partie ouverte a son fil de discussion, ouvert à tous les joueurs inscrits. ' +
      'Chaque tournoi a son groupe, ouvert dès la clôture des inscriptions, pour que le ' +
      'juge-arbitre ou l\'organisateur touche tout le monde d\'un message.',
    points: [
      'Ouvert à tous les inscrits, fermé aux autres',
      'Le tournoi garde son groupe même après, pour le débrief',
      'Parties, tournois, messages privés : tout arrive dans la même boîte de réception',
    ],
    media: {
      frame: 'phone', still: '/vitrine/chat',
      alt: 'Le fil de discussion d\'une partie ouverte, entre les joueurs inscrits.',
    },
  },
  {
    id: 'fiche',
    audience: 'joueurs',
    kicker: 'Fiche joueur',
    scene: 'Après le match, la même question revient : « on a gagné combien de fois ensemble ? »',
    title: 'Chaque joueur a sa fiche',
    body:
      'Victoires, manches, jeux, courbe de niveau, partenaires les plus fréquents et adversaires ' +
      'les plus coriaces. Le joueur choisit qui peut voir ses chiffres.',
    points: [
      'Le même bilan pour le joueur et pour ceux qui consultent sa fiche',
      'Le club retrouve ces chiffres dans la fiche de chaque membre',
    ],
    media: {
      frame: 'phone', still: '/vitrine/fiche',
      alt: 'La fiche d\'un joueur : bilan de ses matchs, courbe de niveau et partenaires.',
    },
  },
  {
    id: 'site',
    audience: 'club',
    kicker: 'Votre site',
    scene: 'Un joueur cherche votre club sur son téléphone. Il arrive chez vous, pas dans un annuaire qui affiche aussi vos voisins.',
    title: 'Votre site, à votre enseigne',
    body:
      'Logo, couleur, photos, police des titres : le site prend l\'identité du club. L\'accueil ' +
      'montre les parties qui se montent, les prochains tournois, vos offres et vos partenaires. ' +
      'Vous choisissez ce qui s\'affiche, et dans quel ordre.',
    points: [
      'À l\'adresse votre-club.palova.fr',
      'Mode jour et mode nuit',
      'Mentions légales et conditions de vente préparées, à compléter',
    ],
    media: {
      frame: 'screen', still: '/vitrine/site',
      alt: 'La page d\'accueil d\'un club aux couleurs du club.',
    },
  },
  {
    id: 'paiement',
    audience: 'club',
    kicker: 'Paiement en ligne',
    scene: 'Samedi, 10 h. Le terrain 3 est vide : réservé hier soir, jamais payé, et personne ne répond au téléphone.',
    title: 'Payé avant de jouer',
    body:
      'Vous reliez le compte Stripe du club depuis vos réglages. Vos joueurs paient par carte en ' +
      'réservant, ou chacun sa part quand il rejoint une partie. L\'argent arrive directement sur ' +
      'le compte du club, sans passer par Palova. Ceux qui préfèrent régler au comptoir le peuvent ' +
      'toujours, si vous le permettez.',
    points: [
      'Le club reçoit 100 % de son prix',
      'Paiement à la réservation obligatoire ou non, au choix du club',
      'Empreinte bancaire contre les joueurs qui ne viennent pas',
      'Délai d\'annulation et remboursement selon vos règles, sur la carte d\'origine',
    ],
    media: {
      frame: 'phone', still: '/vitrine/paiement',
      alt: 'Rejoindre une partie : la part du joueur et le paiement en ligne.',
    },
  },
  {
    id: 'caisse',
    audience: 'club',
    kicker: 'Caisse',
    scene: '22 h. Le dernier terrain se libère, et il reste à compter la caisse.',
    title: 'Le comptoir, tenu',
    body:
      'L\'accueil voit qui doit quoi sur chaque terrain et encaisse en espèces, carte, chèque ou ' +
      'virement. L\'abonné qui réserve est couvert sans qu\'on y touche, les carnets se décomptent ' +
      'au passage. Le soir, on compte le tiroir, l\'écart s\'affiche, et la journée est signée.',
    points: [
      'Abonnements au mois ou à la saison, avec prélèvement automatique',
      'Carnets d\'entrées et porte-monnaie',
      'Export comptable pour votre expert-comptable, TVA comprise',
    ],
    media: {
      frame: 'screen', still: '/vitrine/caisse',
      alt: 'La caisse du club : les terrains du jour, ce qui est réglé et ce qui reste dû.',
    },
  },
];

// ── Club sans accueil ───────────────────────────────────────────────────────
/**
 * ⚠️ Palova ne pilote AUJOURD'HUI ni porte ni éclairage (2026-12-29) : la section invite le club à
 * dire ce qu'il a et propose d'étudier le raccordement, jamais une fonction livrée. Ne pas en
 * faire une tuile de MANAGES tant que rien n'est branché. Aucune marque de matériel citée.
 */
export const AUTONOMY = {
  kicker: 'Club autonome',
  title: 'Pas d\'accueil ? Gardez votre matériel, nous nous adaptons.',
  subtitle:
    'Serrure à code, badge, éclairage : dites-nous ce que vous utilisez, nous étudions comment ' +
    'le relier à Palova.',
  steps: [
    { title: 'Vous nous dites ce que vous avez', text: 'La marque et le modèle suffisent pour commencer.' },
    { title: 'Nous vérifions que c\'est possible', text: 'Tous les matériels ne s\'ouvrent pas à un autre logiciel. Nous vous le disons franchement, avant de commencer.' },
    { title: 'Nous le relions avec vous', text: 'L\'objectif : le joueur réserve, reçoit son code et entre à son heure. Nous testons chez vous avant d\'ouvrir à vos joueurs.' },
  ],
  note: 'Ce raccordement n\'est pas encore en service : nous le développerons avec les premiers clubs équipés.',
  cta: 'Dire ce que j\'utilise',
};

// ── Tarifs ───────────────────────────────────────────────────────────────────
// ⚠️ Texte provisoire (2026-11-29, Palova gratuit pour les clubs) — définitif au chantier 3.
// Jamais « aucune commission » : un frais de réservation en ligne payé par le joueur peut exister.
// Le montant vient de `platformFee.ts`, jamais recopié.
const FEE = formatCentsEur(PLATFORM_FEE_PER_PLACE_CENTS);

/** Les deux cas, dits en clair : c'est l'argument n° 1 de la page (même message que le mail et les réseaux). */
export const PRICING_CASES = [
  { id: 'comptoir', label: 'Paiement au comptoir', big: '0 €', text: 'pour le club, et 0 € pour les joueurs. Pour personne.' },
  { id: 'en-ligne', label: 'Paiement en ligne', big: '100 %', text: `du prix pour le club. Le joueur ajoute ${FEE} par place.` },
];

export const PRICING_TEASER =
  'Pas un essai, pas une version au rabais : aucun abonnement, quel que soit le nombre de ' +
  'membres, et toutes les fonctionnalités.';

// ── Fin de page : les deux gestes ───────────────────────────────────────────
export const PILOT = {
  title: 'Ouvrir mon club',
  intro:
    'Palova est en version bêta et nous cherchons 2 ou 3 clubs pilotes. Laissez vos coordonnées : ' +
    'nous vous rappelons et nous montons votre club ensemble.',
  benefits: [
    '0 € par mois, toutes les fonctionnalités, sans limite de durée',
    'Mise en place avec vous : terrains, tarifs, horaires, adhérents',
    'Sans engagement, vos données restent les vôtres',
  ],
  sent: 'Merci. Nous vous répondons sous 48 heures ouvrées.',
};

export const DEMO = {
  title: 'Voir la démo',
  intro:
    'Un club fictif, complet, à visiter côté joueur et côté gérant : parties, tournois, caisse, ' +
    'abonnements. Laissez votre adresse si vous voulez qu’on vous recontacte.',
  direct: 'Entrer sans laisser d’adresse',
  privacy: 'Votre adresse sert uniquement à vous recontacter au sujet de Palova.',
};

// ── Questions fréquentes ────────────────────────────────────────────────────
export const FAQ_ITEMS: Array<{ id: string; question: string; answer: string }> = [
  {
    id: 'prix',
    question: 'Combien coûte Palova ?',
    answer:
      'Rien pour votre club : 0 € par mois, sans limite de durée, toutes les fonctionnalités. ' +
      `Si vos joueurs paient au comptoir, personne ne paie rien. S'ils paient en ligne, le joueur ajoute ${FEE} par place.`,
  },
  {
    id: 'argent',
    question: 'Qui touche l\'argent de mes réservations ?',
    answer:
      'Votre club, directement. Palova relie le compte Stripe du club : l\'argent ne passe pas ' +
      'par Palova, et le club reçoit toujours 100 % de son prix. Au comptoir, rien ne s\'ajoute. ' +
      `En ligne, le joueur ajoute ${FEE} de frais de réservation par place ; les frais de Stripe ` +
      's\'appliquent aux paiements en ligne.',
  },
  {
    id: 'migration',
    question: 'Dois-je ressaisir mes adhérents ?',
    answer:
      'Non. Le fichier adhérents s\'importe depuis un tableur ou l\'export de votre logiciel ' +
      'actuel. Un adhérent sans adresse email est accepté.',
  },
  {
    id: 'demarrage',
    question: 'Comment se passe la mise en place ?',
    answer:
      'Avec vous. Un assistant reprend terrains, tarifs et horaires, puis on importe vos ' +
      'adhérents. Votre site reste en préparation tant que vous ne l\'avez pas publié.',
  },
  {
    id: 'resiliation',
    question: 'Je peux arrêter quand je veux ?',
    answer: 'Oui. Palova est gratuit et sans engagement : vous arrêtez quand vous voulez, et vous récupérez vos données.',
  },
  {
    id: 'code-ouvert',
    question: 'Peut-on installer Palova sur notre propre serveur ?',
    answer:
      'Oui. Le code est ouvert et gratuit, avec un guide d\'installation. Dans ce cas, c\'est vous qui ' +
      'gérez le serveur, les mises à jour et les sauvegardes. Cette possibilité est nouvelle : aucun club ' +
      'ne l\'a encore installée. Sinon, nous hébergeons Palova et nous nous occupons de tout.',
  },
  {
    id: 'multisport',
    question: 'Le padel n\'est pas mon seul sport ?',
    answer:
      'Palova gère aussi le tennis, le squash, le badminton et le pickleball, avec le même ' +
      'logiciel et les mêmes comptes joueurs.',
  },
  {
    id: 'autonome',
    question: 'Mon club n\'a personne à l\'accueil, c\'est possible ?',
    answer:
      'La réservation et le paiement en ligne fonctionnent déjà sans accueil. Pour les portes et ' +
      'l\'éclairage, dites-nous quel matériel vous utilisez : nous vérifions s\'il peut être relié à ' +
      'Palova et nous nous adaptons. Ce raccordement n\'est pas encore en service.',
  },
];
