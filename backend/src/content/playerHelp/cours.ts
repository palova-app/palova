import { PlayerHelpEntry } from './types';

const CAT = 'Cours & coachs' as const;
const whenLessons = (ctx: { hasLessons: boolean }) => ctx.hasLessons;

export const COURS: PlayerHelpEntry[] = [
  {
    id: 'cours-inscription',
    category: CAT,
    question: () => `Comment m'inscrire à un cours ?`,
    answer: () =>
      `Ouvrez le cours depuis « Événements » et inscrivez-vous en un clic — si le coach a ouvert l'auto-inscription pour cette séance. Sinon, l'inscription se fait auprès de l'accueil ou du coach.`,
    when: whenLessons,
  },
  {
    id: 'cours-serie-seance',
    category: CAT,
    question: () => `Dois-je m'inscrire au trimestre ou à la séance ?`,
    answer: () =>
      `Cela dépend du cours : certains se prennent séance par séance, d'autres pour toute la série (souvent un trimestre). Le mode d'inscription est indiqué sur la fiche du cours.`,
    when: whenLessons,
  },
  {
    id: 'cours-complet',
    category: CAT,
    question: () => `Le cours est complet, puis-je m'inscrire en liste d'attente ?`,
    answer: () =>
      `Oui : vous êtes automatiquement placé en attente, et promu dès qu'une place se libère (désistement d'un autre élève).`,
    when: whenLessons,
  },
  {
    id: 'cours-annuler',
    category: CAT,
    question: () => `Comment annuler ma présence à un cours ?`,
    answer: () =>
      `Depuis la fiche du cours, désinscrivez-vous en un clic. Si vous étiez sur liste d'attente à côté de vous, le premier élève en attente prend automatiquement votre place.`,
    when: whenLessons,
  },
  {
    id: 'cours-coach',
    category: CAT,
    question: () => `Qui est mon coach ?`,
    answer: () =>
      `Son nom est affiché sur la fiche du cours. Le club peut changer le coach d'un cours en cours de route : les élèves déjà inscrits restent inscrits, seul l'encadrant change.`,
    when: whenLessons,
  },
  {
    id: 'cours-collectif',
    category: CAT,
    question: () => `Cours collectif ou individuel : quelle différence ?`,
    answer: () =>
      `C'est une question de capacité : un cours à une seule place est individuel, au-delà il est collectif. Le nombre de places est indiqué sur la fiche du cours.`,
    when: whenLessons,
  },
];
