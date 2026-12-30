import { PLATFORM_FEE_PER_PLACE_CENTS, formatCentsEur } from '@/lib/booking/platformFee';

/**
 * Les deux façons d'utiliser Palova : hébergé par nous, ou installé par le club sur son serveur.
 * Tout le texte de /pour-les-clubs/deux-facons, et le rappel repris sur les autres pages.
 *
 * ⚠️ Mêmes règles que `landingContent.ts` : chaque phrase est une AFFIRMATION à vérifier dans le
 * code ou dans `docs/INSTALLER.md`, ni prix en dur ni tiret long, aucune signature du fondateur.
 * ⚠️ « Avec nous » reste le choix mis en avant. « Chez vous » est annoncé comme NOUVEAU tant
 * qu'aucun club ne l'a installé : retirer `SELF.status` ce jour-là, pas avant.
 * ⚠️ Nous n'annonçons pas d'installation faite par nous sur le serveur d'un club.
 * ⚠️ PUR, sans dépendance à React : le sitemap importe l'adresse.
 */
const FEE = formatCentsEur(PLATFORM_FEE_PER_PLACE_CENTS);

export const TWO_WAYS_PATH = '/pour-les-clubs/deux-facons';
export const PUBLIC_REPO_URL = 'https://github.com/palova-app/palova';
export const INSTALL_GUIDE_URL = `${PUBLIC_REPO_URL}/blob/main/docs/INSTALLER.md`;

/** Libellé du menu de la vitrine. */
export const TWO_WAYS_NAV = 'Avec nous ou chez vous';
/** Tuile de renvoi, à côté des pages par besoin. */
export const TWO_WAYS_LINK = {
  label: 'Logiciel open source',
  teaser: 'Hébergé par nous, ou installé sur votre serveur.',
};

/** Le rappel, identique partout : accueil, vitrine, tarifs. */
export const TWO_WAYS_REMINDER = {
  title: 'Avec nous, ou chez vous.',
  text:
    'Nous hébergeons Palova et nous vous accompagnons, ou vous l\'installez vous-même sur votre ' +
    'serveur : le code est ouvert et gratuit.',
  link: 'Comparer les deux façons',
};

export const TWO_WAYS_PAGE = {
  // Ce qu'un gérant ou son informaticien tape dans un moteur : le mot « logiciel de padel » d'abord.
  seoTitle: 'Logiciel de padel open source, hébergé ou chez vous',
  description:
    'Logiciel gratuit et open source pour clubs de padel et de tennis : hébergé et accompagné par ' +
    'nous, ou installé sur votre serveur. Comparez les deux.',
  kicker: 'Logiciel open source pour clubs de padel et de tennis',
  title: 'Avec nous, ou chez vous.',
  intro:
    'Palova s\'utilise de deux façons. C\'est le même logiciel, avec les mêmes fonctionnalités. La différence : qui s\'occupe du ' +
    'serveur, des mises à jour et des sauvegardes.',
};

export interface WayDef {
  id: 'avec-nous' | 'chez-vous';
  label: string;
  title: string;
  text: string;
  points: string[];
  /** Mention franche affichée dans la carte. */
  status?: string;
  cta: { label: string; href: string };
}

export const HOSTED: WayDef = {
  id: 'avec-nous',
  label: 'Conseillé',
  title: 'Avec nous',
  text: 'Nous hébergeons Palova et nous montons votre club avec vous. Vous n\'avez rien à installer.',
  points: [
    '0 € par mois pour votre club, sans engagement',
    'Terrains, tarifs, horaires, adhérents : mis en place ensemble',
    'Serveur, mises à jour, sauvegardes et mails : nous nous en occupons',
    `Si un joueur paie en ligne, il ajoute ${FEE} par place`,
  ],
  cta: { label: 'Ouvrir mon club', href: '#pilote' },
};

export const SELF: WayDef = {
  id: 'chez-vous',
  label: 'Code ouvert',
  title: 'Chez vous',
  text: 'Vous installez Palova sur votre serveur, à votre adresse. Il faut quelqu\'un à l\'aise avec un serveur.',
  points: [
    'Logiciel gratuit, sans aucun frais Palova, même en ligne',
    'Vos données restent sur votre serveur',
    'Serveur, mises à jour, sauvegardes et mails : c\'est vous',
    'Code ouvert : vous pouvez le lire et le modifier',
  ],
  status: 'Cette possibilité est nouvelle : aucun club ne l\'a encore installée. Essayez-la avant d\'ouvrir à vos joueurs.',
  cta: { label: 'Lire le guide d\'installation', href: INSTALL_GUIDE_URL },
};

export const WAYS: WayDef[] = [HOSTED, SELF];

export const COMPARISON: Array<{ label: string; hosted: string; self: string }> = [
  { label: 'Fonctionnalités', hosted: 'Toutes', self: 'Toutes' },
  { label: 'Prix du logiciel', hosted: '0 € par mois', self: '0 €' },
  { label: 'Ce qui se paie quand même', hosted: `Frais Stripe en ligne pour le club, ${FEE} par place pour le joueur`, self: 'Votre serveur, votre adresse internet, vos mails, et les frais Stripe en ligne' },
  { label: 'Adresse du site', hosted: 'votreclub.palova.fr', self: 'La vôtre' },
  { label: 'Mise en place', hosted: 'Ensemble', self: 'Par vous, avec un guide' },
  { label: 'Mises à jour', hosted: 'Par nous', self: 'Par vous, avec une commande' },
  { label: 'Sauvegardes', hosted: 'Par nous', self: 'Automatiques sur votre serveur, à copier ailleurs par vos soins' },
  { label: 'Textes légaux du site', hosted: 'Ceux de Palova, et ceux de votre club', self: 'Tous les vôtres' },
];

export const TWO_WAYS_QUESTIONS: Array<{ question: string; answer: string }> = [
  {
    question: 'Palova est-il vraiment open source ?',
    answer:
      'Oui. Tout le code du logiciel est public sur GitHub, sous licence AGPL-3.0 : réservation de ' +
      'terrains, parties, tournois, abonnements, caisse et site du club. Chacun peut le lire, ' +
      'l\'installer et le modifier.',
  },
  {
    question: 'La version à installer est-elle réduite ?',
    answer:
      'Non. C\'est le même code, avec les mêmes fonctionnalités. Seules nos pages commerciales et ' +
      'nos frais en ligne sont retirés.',
  },
  {
    question: 'Pourquoi donner le code ?',
    answer:
      'Pour que votre club ne dépende pas de nous. Vous pouvez vérifier ce que fait le logiciel, et ' +
      'le faire tourner vous-même le jour où vous le souhaitez.',
  },
  {
    question: 'Pouvez-vous l\'installer sur notre serveur ?',
    answer:
      'Pas pour le moment. Si personne chez vous ne sait gérer un serveur, choisissez la version ' +
      'que nous hébergeons.',
  },
  {
    question: 'Peut-on passer de l\'une à l\'autre ?',
    answer:
      'Rien n\'est prévu aujourd\'hui pour le faire automatiquement. Si vous hésitez, commencez avec ' +
      'nous et parlons-en avant de déménager.',
  },
  {
    question: 'Avons-nous le droit de modifier Palova ?',
    answer:
      'Oui, la licence AGPL-3.0 le permet. Si vous mettez en ligne une version modifiée, vous devez ' +
      'proposer son code à ses utilisateurs. Le nom et le logo Palova ne sont pas compris dans cette licence.',
  },
];
