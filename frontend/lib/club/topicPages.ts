import { PLATFORM_FEE_PER_PLACE_CENTS, formatCentsEur } from '@/lib/booking/platformFee';
import type { ShowcaseMediaDef } from './landingContent';

/**
 * Les pages « par besoin » (/pour-les-clubs/<slug>) : ce qu'un gérant tape dans un moteur de
 * recherche, là où /pour-les-clubs raconte tout Palova.
 *
 * ⚠️ Mêmes règles que `landingContent.ts` : chaque phrase est une AFFIRMATION à vérifier dans le
 * code, ni prix en dur ni tiret long, aucune signature du fondateur.
 * ⚠️ La caisse n'est PAS certifiée NF525 : ne jamais titrer une page « logiciel de caisse », et
 * garder la question qui le dit.
 * ⚠️ PUR, sans dépendance à React : le sitemap importe la liste des adresses.
 */
const FEE = formatCentsEur(PLATFORM_FEE_PER_PLACE_CENTS);

export interface TopicPageDef {
  slug: string;
  /** Titre de l'onglet et du résultat de recherche, sans « | Palova ». */
  seoTitle: string;
  description: string;
  /** Libellé court, pour les liens d'une page à l'autre. */
  label: string;
  teaser: string;
  kicker: string;
  title: string;
  intro: string;
  media: ShowcaseMediaDef;
  blocksTitle: string;
  blocks: Array<{ title: string; text: string }>;
  questions: Array<{ question: string; answer: string }>;
}

export const TOPIC_PAGES: TopicPageDef[] = [
  {
    slug: 'reservation-padel',
    seoTitle: 'Logiciel de réservation de terrains de padel, gratuit',
    description:
      'Vos joueurs réservent leur terrain de padel ou de tennis en ligne, sur le site de votre club. ' +
      'Créneaux en temps réel, abonnés prioritaires, heures creuses. 0 € par mois.',
    label: 'Réservation de terrains',
    teaser: 'Créneaux en temps réel, abonnés prioritaires, heures creuses.',
    kicker: 'Réservation de terrains de padel et de tennis',
    title: 'Vos terrains se réservent sans vous appeler.',
    intro:
      'Le joueur ouvre le site de votre club, voit les créneaux libres et leur prix, et réserve ' +
      'depuis son téléphone. Vous gardez la main sur les horaires, les tarifs et les règles.',
    media: {
      frame: 'phone', still: '/vitrine/ouverture', video: '/vitrine/ouverture.mp4',
      alt: 'Les créneaux d\'un club de padel qui s\'ouvrent à la réservation, sur téléphone.',
    },
    blocksTitle: 'Ce que vous réglez, ce que voient vos joueurs',
    blocks: [
      {
        title: 'Un créneau, un seul joueur',
        text: 'Un terrain pris disparaît aussitôt chez tous les autres. Deux joueurs ne peuvent pas réserver la même heure, même s\'ils tapent dessus en même temps.',
      },
      {
        title: 'Vos abonnés avant les autres',
        text: 'Vous choisissez combien de jours à l\'avance chacun peut réserver, et vous donnez plus d\'avance à vos abonnés.',
      },
      {
        title: 'Heures pleines, heures creuses',
        text: 'Deux tarifs par terrain, et des promotions sur les heures qui restent vides.',
      },
      {
        title: 'Un créneau qui se libère ne reste pas vide',
        text: 'Un joueur peut demander à être prévenu. Si quelqu\'un annule, il reçoit une alerte.',
      },
      {
        title: 'Le planning de l\'accueil',
        text: 'L\'équipe réserve pour un joueur au téléphone, déplace ou annule. Le joueur est prévenu par email.',
      },
      {
        title: 'Les parties à compléter',
        text: 'Il manque un quatrième ? Le joueur ouvre sa partie aux autres membres, qui prennent la place libre.',
      },
    ],
    questions: [
      {
        question: 'Mes joueurs doivent-ils installer une application ?',
        answer: 'Non. Tout se passe sur le site de votre club, depuis un téléphone ou un ordinateur. Ceux qui le souhaitent peuvent l\'ajouter à leur écran d\'accueil.',
      },
      {
        question: 'Faut-il un compte pour voir les créneaux ?',
        answer: 'Non. Tout le monde voit les disponibilités et les prix. Le compte est demandé au moment de réserver.',
      },
      {
        question: 'Est-ce que ça marche pour le tennis ?',
        answer: 'Oui. Palova gère aussi le tennis, le squash, le badminton et le pickleball, dans le même club et avec les mêmes comptes joueurs.',
      },
    ],
  },
  {
    slug: 'tournois-padel',
    seoTitle: 'Logiciel de tournoi de padel : inscriptions, tableau, scores',
    description:
      'Organisez vos tournois de padel : inscriptions en binôme, liste d\'attente, tirage du tableau, ' +
      'scores en direct sur la télévision du club. Gratuit pour les clubs.',
    label: 'Tournois de padel',
    teaser: 'Inscriptions en binôme, tableau, scores et écran de salle.',
    kicker: 'Tournois de padel',
    title: 'Du premier inscrit au podium, sans tableur.',
    intro:
      'Les binômes s\'inscrivent en ligne, le juge-arbitre tire le tableau et lance les matchs, et ' +
      'tout le club suit les scores sur la télévision.',
    media: {
      frame: 'tv', still: '/vitrine/tournois',
      alt: 'L\'écran de salle d\'un tournoi de padel, avec le match en cours.',
    },
    blocksTitle: 'Avant, pendant et après le tournoi',
    blocks: [
      {
        title: 'Des inscriptions qui se gèrent seules',
        text: 'Les joueurs s\'inscrivent en binôme. Quand le tournoi est complet, les suivants passent en liste d\'attente et remontent dès qu\'une place se libère.',
      },
      {
        title: 'Vos inscrits d\'ailleurs, importés',
        text: 'Vous avez déjà un fichier de binômes ? Le juge-arbitre l\'importe au lieu de tout ressaisir.',
      },
      {
        title: 'Un tableau de 4 à 50 binômes',
        text: 'Têtes de série ou tirage au sort, puis retouches à la main si besoin.',
      },
      {
        title: 'Personne ne rentre après un match',
        text: 'Chaque binôme continue à jouer, et finit avec un classement.',
      },
      {
        title: 'Tout le monde sait où il joue',
        text: 'Chaque joueur trouve son prochain match et son terrain sur son téléphone. La télévision affiche les matchs en cours et les résultats.',
      },
      {
        title: 'Un message pour tous les inscrits',
        text: 'À la clôture, un groupe de discussion réunit les joueurs et le juge-arbitre.',
      },
    ],
    questions: [
      {
        question: 'Peut-on faire payer l\'inscription en ligne ?',
        answer: 'Oui, si votre club a relié son compte Stripe. Un joueur qui se désiste avant la clôture est remboursé automatiquement.',
      },
      {
        question: 'Quelles catégories sont prévues ?',
        answer: 'De P25 à P2000, en messieurs, dames ou mixte, avec les formats de score officiels de A1 à F.',
      },
      {
        question: 'Le juge-arbitre doit-il avoir accès à tout le club ?',
        answer: 'Non. Il gère les tournois qui lui sont confiés depuis son propre espace.',
      },
    ],
  },
  {
    slug: 'paiement-en-ligne',
    seoTitle: 'Paiement en ligne pour club de padel et de tennis',
    description:
      'Vos joueurs paient leur terrain par carte, seuls ou chacun leur part. L\'argent arrive sur le ' +
      'compte Stripe du club, qui reçoit 100 % de son prix.',
    label: 'Paiement en ligne',
    teaser: 'Par carte, chacun sa part, directement sur le compte du club.',
    kicker: 'Paiement en ligne',
    title: 'Le terrain est payé avant la première balle.',
    intro:
      'Vous reliez le compte Stripe de votre club, et vos joueurs paient par carte en réservant. ' +
      'L\'argent arrive directement chez vous, sans passer par Palova.',
    media: {
      frame: 'phone', still: '/vitrine/paiement',
      alt: 'Un joueur règle sa part d\'une partie de padel depuis son téléphone.',
    },
    blocksTitle: 'Vos règles, appliquées à chaque réservation',
    blocks: [
      {
        title: 'Obligatoire ou au choix',
        text: 'Vous exigez le paiement à la réservation, ou vous laissez le joueur régler au comptoir.',
      },
      {
        title: 'Chacun sa part',
        text: 'Un joueur qui rejoint une partie ouverte voit sa part avant de confirmer, et la règle lui-même.',
      },
      {
        title: 'Moins de terrains réservés pour rien',
        text: 'Vous pouvez demander une empreinte bancaire, pour les joueurs qui ne viennent pas.',
      },
      {
        title: 'Annulations et remboursements',
        text: 'Vous fixez le délai d\'annulation. Le remboursement repart sur la carte qui a payé.',
      },
      {
        title: '100 % du prix pour le club',
        text: `Palova ne prend rien sur votre prix : le joueur ajoute ${FEE} par place. Les frais de Stripe s'appliquent.`,
      },
      {
        title: 'Aussi pour les tournois',
        text: 'L\'inscription à un tournoi ou à une animation peut se payer en ligne de la même façon.',
      },
    ],
    questions: [
      {
        question: 'Le paiement en ligne est-il obligatoire ?',
        answer: 'Non. Un club peut utiliser Palova sans jamais l\'activer. Au comptoir, rien ne s\'ajoute, ni pour le club ni pour les joueurs.',
      },
      {
        question: 'Qui garde l\'argent ?',
        answer: 'Votre club. Les paiements arrivent sur votre propre compte Stripe, et Palova n\'y touche pas.',
      },
      {
        question: 'Des clubs l\'utilisent-ils déjà ?',
        answer: 'Pas encore : Palova est en version bêta, et le paiement a été essayé en mode test. Avec les clubs pilotes, nous vérifions ensemble les premiers paiements réels.',
      },
    ],
  },
  {
    slug: 'gestion-abonnements',
    seoTitle: 'Gestion de club de padel : adhérents, abonnements, comptabilité',
    description:
      'Adhérents, abonnements, carnets et encaissements de votre club de padel ou de tennis au même ' +
      'endroit, avec un export pour votre expert-comptable. 0 € par mois.',
    label: 'Adhérents et abonnements',
    teaser: 'Adhésions, carnets, encaissements et export comptable.',
    kicker: 'Gestion du club',
    title: 'Vous savez qui est abonné, et qui doit encore payer.',
    intro:
      'Adhérents, abonnements, carnets et encaissements sont reliés aux réservations. L\'accueil ' +
      'n\'a plus à recouper trois fichiers.',
    media: {
      frame: 'screen', still: '/vitrine/caisse',
      alt: 'L\'écran de l\'accueil : les terrains du jour, ce qui est réglé et ce qui reste dû.',
    },
    blocksTitle: 'Le quotidien de l\'accueil',
    blocks: [
      {
        title: 'Votre fichier, importé',
        text: 'Les adhérents arrivent depuis un tableur ou l\'export de votre logiciel actuel, même sans adresse email.',
      },
      {
        title: 'Des abonnements à votre façon',
        text: 'Au mois ou à la saison, payés en une fois ou prélevés automatiquement par carte.',
      },
      {
        title: 'L\'abonné est reconnu',
        text: 'Quand il réserve, son abonnement s\'applique tout seul.',
      },
      {
        title: 'Carnets et porte-monnaie',
        text: 'Les entrées se décomptent au fil des parties, et le joueur voit ce qui lui reste.',
      },
      {
        title: 'Ce qui reste dû',
        text: 'Pour chaque terrain, l\'accueil voit qui a payé et encaisse en espèces, carte, chèque ou virement.',
      },
      {
        title: 'Le soir et la fin du mois',
        text: 'On compte le tiroir et l\'écart s\'affiche. L\'export part chez votre expert-comptable, TVA comprise.',
      },
    ],
    questions: [
      {
        question: 'La caisse est-elle certifiée NF525 ?',
        answer: 'Non, pas à ce jour. Voyez avec votre expert-comptable ce que votre club doit utiliser pour ses encaissements au comptoir. Les réservations, les adhérents et les abonnements fonctionnent sans elle.',
      },
      {
        question: 'Puis-je donner un accès à mon équipe ?',
        answer: 'Oui. Une personne de l\'accueil peut encaisser et réserver sans voir les réglages réservés au gérant.',
      },
      {
        question: 'Que deviennent mes données si j\'arrête ?',
        answer: 'Vous les récupérez. Palova est sans engagement, et les données de votre club restent les vôtres.',
      },
    ],
  },
];

export const topicPath = (slug: string): string => `/pour-les-clubs/${slug}`;

export function topicBySlug(slug: string): TopicPageDef | undefined {
  return TOPIC_PAGES.find((t) => t.slug === slug);
}
