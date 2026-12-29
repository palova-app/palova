import { PlayerHelpEntry } from './types';

const CAT = 'Jouer à plusieurs' as const;

export const PARTIES: PlayerHelpEntry[] = [
  {
    id: 'partie-ouverte',
    category: CAT,
    question: () => `Qu'est-ce qu'une « partie ouverte » ?`,
    answer: () =>
      `C'est une partie créée par un joueur avec des places libres : d'autres joueurs peuvent s'y inscrire pour compléter l'équipe. Retrouvez-les dans l'onglet « Parties ».`,
  },
  {
    id: 'ouvrir-partie',
    category: CAT,
    question: () => `Comment ouvrir ma partie aux autres joueurs ?`,
    answer: () =>
      `Depuis votre réservation, laissez une ou plusieurs places libres : la partie devient automatiquement visible dans « Parties » pour les autres membres du club.`,
  },
  {
    id: 'rejoindre-partie',
    category: CAT,
    question: () => `Comment rejoindre une partie ouverte ?`,
    answer: () =>
      `Depuis « Parties », ouvrez une partie et tapez une place libre sur le mini-terrain. Vous rejoignez immédiatement, sans avoir à demander la permission.`,
  },
  {
    id: 'places-equipes',
    category: CAT,
    question: () => `À quoi servent les places affichées sur le mini-terrain ?`,
    answer: () =>
      `Chaque place représente une position (gauche/droite) dans l'équipe. Tapez une place libre pour la prendre, ou tapez la vôtre pour changer de côté si l'autre place de votre équipe est libre.`,
  },
  {
    id: 'chat-partie',
    category: CAT,
    question: () => `Qui peut écrire dans le chat d'une partie ?`,
    answer: () =>
      `Tout membre connecté du club, même s'il n'a pas rejoint la partie — c'est ouvert pour permettre de poser une question avant de s'inscrire.`,
  },
  {
    id: 'partager-partie',
    category: CAT,
    question: () => `Comment partager ma partie à un ami ?`,
    // La carte de partage ne porte plus de niveau quand le club n'en a pas (elle est rendue
    // côté serveur, donc c'est vrai jusque dans l'aperçu WhatsApp) : la réponse doit suivre.
    answer: (ctx) =>
      `Depuis la partie, utilisez le bouton de partage : le lien généré affiche l'état réel de la partie (places restantes${ctx.levelSystemEnabled ? ', niveau' : ''}) à quiconque l'ouvre, même sans compte.`,
  },
  {
    id: 'alerte-creer',
    category: CAT,
    question: () => `Comment être prévenu quand une partie s'ouvre ?`,
    // Le critère de niveau n'est plus offert (ni côté client, ni accepté au service) sur un
    // club sans classement : ne pas le promettre.
    answer: (ctx) =>
      `Créez une alerte depuis « Parties » : elle peut être **ponctuelle** (sur une fenêtre de dates précise) ou **récurrente** (chaque semaine)${ctx.levelSystemEnabled ? ', avec en option une fourchette de niveau' : ''}.`,
  },
  {
    id: 'alerte-recurrente',
    category: CAT,
    question: () => `Puis-je être prévenu chaque semaine, sans recréer l'alerte à chaque fois ?`,
    answer: () =>
      `Oui : une alerte récurrente couvre un ou plusieurs jours de la semaine, avec une plage horaire, et reste active jusqu'à ce que vous la supprimiez (ou jusqu'à une date de fin que vous fixez, optionnelle).`,
  },
  {
    id: 'alerte-quota',
    category: CAT,
    question: () => `Combien d'alertes puis-je avoir en même temps ?`,
    answer: () =>
      `**3 alertes ponctuelles et 2 alertes récurrentes**, comptées séparément. Une alerte ne se modifie pas une fois créée : supprimez-la et recréez-en une nouvelle si vos critères changent.`,
  },
  {
    id: 'partie-niveau',
    category: CAT,
    question: () => `Pourquoi certaines parties affichent-elles un niveau ?`,
    answer: () =>
      `C'est le niveau moyen des joueurs déjà inscrits, pour vous aider à choisir une partie à votre portée. Vous pouvez aussi filtrer les parties par niveau depuis « Où jouer ».`,
    when: (ctx) => ctx.levelSystemEnabled,
  },
];
