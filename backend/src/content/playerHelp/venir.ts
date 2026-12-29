import { PlayerHelpEntry } from './types';

/**
 * Questions que Palova ne peut pas deviner : la réponse vient du club (surcharge).
 * ⚠️ `answer` n'est jamais lu — une entrée clubAnswered ne sort qu'avec sa surcharge,
 * qui remplace la réponse (cf. buildPlayerHelp : filtrée dès que clubAnswered n'est pas
 * dans ctx.clubAnswered). Le texte ci-dessous est un garde-fou, pas un contenu.
 */
export const VENIR: PlayerHelpEntry[] = [
  { id: 'acces-parking', category: 'Venir au club', clubAnswered: true,
    question: (ctx) => `Comment venir à ${ctx.name} et où se garer ?`,
    answer: () => '' },
  { id: 'vestiaires', category: 'Venir au club', clubAnswered: true,
    question: () => `Y a-t-il des vestiaires et des douches ?`, answer: () => '' },
  { id: 'materiel', category: 'Venir au club', clubAnswered: true,
    question: () => `Puis-je emprunter ou louer du matériel ?`, answer: () => '' },
  { id: 'horaires-accueil', category: 'Venir au club', clubAnswered: true,
    question: () => `Quels sont les horaires d'accueil ?`, answer: () => '' },
  { id: 'reglement', category: 'Venir au club', clubAnswered: true,
    question: () => `Y a-t-il un règlement intérieur ?`, answer: () => '' },
];
