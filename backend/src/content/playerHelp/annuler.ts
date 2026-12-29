import { PlayerHelpEntry } from './types';
import { cutoffPhrase } from './format';

const CAT = 'Annuler ou modifier' as const;

export const ANNULER: PlayerHelpEntry[] = [
  {
    id: 'annuler',
    category: CAT,
    question: () => `Comment annuler une réservation ?`,
    answer: (ctx) =>
      `Allez dans « Mes réservations », ouvrez la réservation puis choisissez « Annuler ». L'annulation est possible ${cutoffPhrase(ctx.cancellationCutoffHours)}.`,
  },
  {
    id: 'remboursement',
    category: CAT,
    question: () => `Serai-je remboursé en cas d'annulation ?`,
    answer: (ctx) =>
      ctx.refundOnCancelWithinCutoff
        ? `Oui : toute annulation effectuée dans les délais est remboursée automatiquement.`
        : `Le remboursement dépend de la politique du club ; contactez l'accueil en cas de besoin.`,
  },
  {
    id: 'changer-joueurs',
    category: CAT,
    question: () => `Puis-je changer les joueurs d'une partie ?`,
    answer: (ctx) =>
      `Oui, depuis la réservation, ${cutoffPhrase(ctx.playerChangeCutoffHours)}. Chaque joueur ajouté est notifié.`,
  },
  {
    id: 'annuler-trop-tard',
    category: CAT,
    question: () => `J'ai dépassé le délai d'annulation, que faire ?`,
    answer: () =>
      `L'application refuse l'annulation en ligne passé ce délai. Contactez directement le club : lui seul peut annuler une réservation hors délai, au cas par cas.`,
  },
  {
    id: 'deplacer-resa',
    category: CAT,
    question: () => `Puis-je déplacer ma réservation moi-même ?`,
    answer: () =>
      `Non, pas depuis l'application : seul le club peut déplacer une réservation vers un autre horaire ou un autre terrain. Contactez l'accueil pour un changement de créneau.`,
  },
  {
    id: 'carnet-annulation',
    category: CAT,
    question: () => `Si j'annule, ma séance de carnet m'est-elle rendue ?`,
    answer: () =>
      `Pas automatiquement : une séance de carnet consommée pour cette réservation n'est pas recréditée toute seule à l'annulation. Signalez-le à l'accueil, qui peut la recréditer manuellement.`,
  },
  {
    id: 'annulation-club',
    category: CAT,
    question: () => `Le club a annulé ma réservation, que se passe-t-il ?`,
    answer: (ctx) =>
      `Vous en êtes notifié aussitôt. ${ctx.onlinePaymentActive ? 'Un paiement en ligne déjà effectué est remboursé automatiquement.' : 'Rapprochez-vous de l’accueil si un paiement était en jeu.'}`,
  },
];
