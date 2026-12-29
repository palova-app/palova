import { PlayerHelpEntry } from './types';

const CAT = 'Communauté' as const;

export const COMMUNAUTE: PlayerHelpEntry[] = [
  {
    id: 'favoris',
    category: CAT,
    question: () => `À quoi sert l'étoile ★ sur le profil d'un joueur ?`,
    answer: () =>
      `Elle l'ajoute à vos favoris : un suivi discret, à sens unique, qui ne demande aucune acceptation de sa part. C'est le moyen le plus léger de garder un joueur à l'œil.`,
  },
  {
    id: 'amis-demande',
    category: CAT,
    question: () => `Comment devenir ami avec quelqu'un ?`,
    answer: () =>
      `Envoyez-lui une demande depuis son profil : elle doit être acceptée pour devenir réciproque. Vous pouvez fermer les demandes entrantes dans vos préférences si vous ne voulez plus en recevoir.`,
  },
  {
    id: 'messagerie',
    category: CAT,
    question: () => `Comment envoyer un message privé à un autre joueur ?`,
    answer: () =>
      `Depuis son profil, ouvrez une conversation. Elle est possible entre deux membres d'un même club, indépendamment du statut d'ami ou de favori.`,
  },
  {
    id: 'qui-peut-ecrire',
    category: CAT,
    question: () => `Qui peut m'écrire en message privé ?`,
    answer: () =>
      `Tout membre d'un club que vous fréquentez aussi, sauf si vous l'avez bloqué. Il n'y a pas de réglage pour fermer la messagerie à tout le monde à la fois.`,
  },
  {
    id: 'bloquer',
    category: CAT,
    question: () => `Comment bloquer quelqu'un ?`,
    answer: () =>
      `Depuis son profil ou une conversation. Le blocage est **bilatéral** : ni l'un ni l'autre ne peut plus écrire à l'autre, et une conversation déjà ouverte se ferme aussitôt.`,
  },
  {
    id: 'signaler',
    category: CAT,
    question: () => `Comment signaler un message ?`,
    answer: () =>
      `Depuis le message concerné, bouton « Signaler ». Un message signalé dans un chat de partie est examiné par le club ; en messagerie privée, c'est l'équipe Palova qui l'examine.`,
  },
  {
    id: 'notifications',
    category: CAT,
    question: () => `Cloche, email, push : qui reçoit quoi ?`,
    answer: () =>
      `La **cloche** porte vos notifications dans l'application (quelqu'un rejoint votre partie, un message arrive, un résultat attend confirmation). Le **push** est la même chose sur votre téléphone, si vous l'avez autorisé.\n\n`
      + `L'**email** reste le canal des actes importants — confirmation de réservation, reçu, rappel de la veille — qui partent toujours par écrit, même si vous désactivez le reste.`,
  },
];
