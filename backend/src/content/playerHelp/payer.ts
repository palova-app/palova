import { PlayerHelpEntry } from './types';

const CAT = 'Payer, carnets & abonnements' as const;

export const PAYER: PlayerHelpEntry[] = [
  {
    id: 'paiement',
    category: CAT,
    question: () => `Comment se passe le paiement ?`,
    answer: (ctx) =>
      ctx.requireOnlinePayment
        ? `Le paiement se fait en ligne par carte au moment de la réservation, de façon sécurisée via Stripe.`
        : `Vous pouvez régler sur place à l'accueil ; le paiement en ligne peut aussi être proposé selon le créneau.`,
  },
  {
    id: 'securite-paiement',
    category: CAT,
    question: () => `Mes données bancaires sont-elles en sécurité ?`,
    answer: (ctx) =>
      `Oui. Les paiements en ligne sont traités par **Stripe** ; ${ctx.name} ne stocke jamais votre numéro de carte.`,
    when: (ctx) => ctx.onlinePaymentActive,
  },
  {
    id: 'payer-sur-place',
    category: CAT,
    question: () => `Puis-je payer sur place, à l'accueil ?`,
    answer: () =>
      `Oui, sauf si le club a rendu le paiement en ligne obligatoire pour certains créneaux — c'est alors indiqué avant la confirmation.`,
    when: (ctx) => !ctx.requireOnlinePayment,
  },
  {
    id: 'recu',
    category: CAT,
    question: () => `Où trouver mes reçus de paiement ?`,
    answer: () =>
      `Dans votre profil, section **Portefeuille → Mes paiements** : l'historique complet de vos règlements, avec le détail de chacun.`,
  },
  {
    id: 'carnet-achat',
    category: CAT,
    question: () => `Comment acheter un carnet de séances ?`,
    answer: () =>
      `Les carnets s'achètent au comptoir du club. Une fois réglé, il est crédité immédiatement sur votre compte et visible dans votre Portefeuille.`,
    when: (ctx) => ctx.sellsPackages,
  },
  {
    id: 'carnet-decompte',
    category: CAT,
    question: () => `Comment mon carnet se décompte-t-il ?`,
    answer: () =>
      `Au moment de régler une réservation, choisissez votre carnet comme moyen de paiement : une séance est retirée et la réservation passe à zéro reste dû.`,
    when: (ctx) => ctx.sellsPackages,
  },
  {
    id: 'carnet-validite',
    category: CAT,
    question: () => `Mon carnet expire-t-il ?`,
    answer: () =>
      `Cela dépend de la formule choisie : certains carnets ont une date de validité, d'autres non. La date, si elle existe, est affichée dans votre Portefeuille à côté du nombre de séances restantes.`,
    when: (ctx) => ctx.sellsPackages,
  },
  {
    id: 'abo-souscrire',
    category: CAT,
    question: () => `Comment prendre un abonnement ?`,
    answer: () =>
      `Selon la formule, vous pouvez souscrire directement en ligne (paiement par carte) ou au comptoir du club. Les formules disponibles et leurs tarifs sont visibles depuis la page du club.`,
    when: (ctx) => ctx.sellsSubscriptions,
  },
  {
    id: 'abo-couverture',
    category: CAT,
    question: () => `Qu'est-ce que mon abonnement couvre exactement ?`,
    answer: () =>
      `Selon la formule : un accès illimité ou plafonné à certains sports, éventuellement restreint aux heures creuses. Au moment de réserver, votre abonnement s'applique automatiquement si le créneau est couvert, dans la limite de ce qu'il reste à payer.`,
    when: (ctx) => ctx.sellsSubscriptions,
  },
  {
    id: 'abo-reconduction',
    category: CAT,
    question: () => `Mon abonnement se reconduit-il tout seul ?`,
    answer: () =>
      `Si votre formule a une durée d'engagement ou dépasse un mois, vous recevez un email au moins 60 jours avant la reconduction — c'est une obligation légale, pas un choix du club. Un abonnement mensuel sans engagement, lui, s'arrête à tout moment sans reconduction automatique.`,
    when: (ctx) => ctx.sellsSubscriptions,
  },
  {
    id: 'abo-arreter',
    category: CAT,
    question: () => `Comment arrêter mon abonnement ?`,
    answer: () =>
      `L'arrêt se fait auprès du club : demandez-le à l'accueil ou par email. Votre couverture reste active jusqu'à la fin de la période déjà payée — vous ne perdez rien de ce que vous avez réglé.`,
    when: (ctx) => ctx.sellsSubscriptions,
  },
  {
    id: 'portefeuille',
    category: CAT,
    question: () => `À quoi sert mon portefeuille ?`,
    answer: () =>
      `Dans votre profil, le **Portefeuille** regroupe vos carnets et leurs séances restantes, vos abonnements en cours et l'historique de vos paiements avec leurs reçus.`,
  },
];
