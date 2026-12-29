import { PlayerHelpEntry } from './types';

const CAT = 'Tournois & events' as const;
const whenEvents = (ctx: { hasEvents: boolean }) => ctx.hasEvents;

export const EVENEMENTS: PlayerHelpEntry[] = [
  {
    id: 'inscription-event',
    category: CAT,
    question: () => `Comment m'inscrire à un tournoi ou un événement ?`,
    answer: () =>
      `Depuis l'onglet « Événements » ou « Tournois », ouvrez l'épreuve et inscrivez votre équipe. Les places disponibles et le règlement y sont indiqués.`,
    when: whenEvents,
  },
  {
    id: 'inscription-binome',
    category: CAT,
    question: () => `Pourquoi dois-je indiquer un partenaire pour m'inscrire à un tournoi ?`,
    answer: () =>
      `Les tournois se jouent en binôme : votre inscription et celle de votre partenaire ne comptent que pour **une seule** place. Choisissez-le parmi les membres du club au moment de vous inscrire.`,
    when: whenEvents,
  },
  {
    id: 'attente-tournoi',
    category: CAT,
    question: () => `Le tournoi est complet, puis-je quand même m'inscrire ?`,
    answer: () =>
      `Oui, en liste d'attente : dès qu'une place se libère, le premier binôme en attente est automatiquement promu et prévenu.`,
    when: whenEvents,
  },
  {
    id: 'payer-inscription',
    category: CAT,
    question: () => `Comment payer mon inscription à un tournoi ou un event ?`,
    answer: () =>
      `Si des frais sont demandés et que le club propose le paiement en ligne, vous réglez au moment de l'inscription ; votre place est tenue quelques minutes le temps du paiement.`,
    when: (ctx) => ctx.hasEvents && ctx.onlinePaymentActive,
  },
  {
    id: 'annuler-inscription',
    category: CAT,
    question: () => `Puis-je annuler mon inscription et être remboursé ?`,
    answer: () =>
      `Oui, tant que les inscriptions ne sont pas encore closes : le remboursement d'une inscription payée en ligne est automatique.`,
    when: whenEvents,
  },
  {
    id: 'groupe-chat-event',
    category: CAT,
    question: () => `Qu'est-ce que le groupe de discussion d'un tournoi ou d'un event ?`,
    answer: () =>
      `Il s'ouvre automatiquement à la clôture des inscriptions et réunit tous les inscrits confirmés avec l'hôte (juge-arbitre ou organisateur) — pratique pour les annonces de dernière minute (horaire décalé, terrain changé).`,
    when: whenEvents,
  },
  {
    id: 'contacter-ja',
    category: CAT,
    question: () => `Comment joindre le juge-arbitre ou l'organisateur d'une épreuve ?`,
    answer: () =>
      `Sa fiche de contact est accessible depuis la page du tournoi ou de l'event — les moyens qu'il a ouverts (messagerie, téléphone, email) y sont affichés. S'il n'a rien ouvert, passez par le club.`,
    when: whenEvents,
  },
  {
    id: 'forfait-remplacant',
    category: CAT,
    question: () => `Mon partenaire est forfait pour le tournoi, que se passe-t-il ?`,
    answer: () =>
      `Prévenez le juge-arbitre au plus vite : il peut vous trouver un remplaçant. Si aucun n'est trouvé, votre binôme quitte le tournoi et le premier binôme en attente est promu à sa place.`,
    when: whenEvents,
  },
  {
    id: 'calendrier-national',
    category: CAT,
    question: () => `Où voir les tournois organisés par d'autres clubs ?`,
    answer: () =>
      `Le calendrier national de Palova rassemble les tournois des clubs qui ont choisi d'y figurer — accessible depuis l'onglet « Tournois » de la plateforme.`,
  },
];
