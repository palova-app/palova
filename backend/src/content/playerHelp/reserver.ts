import { PlayerHelpEntry } from './types';
import { siteDomain } from '../../utils/operator';
import { releasePhrase, quotaPhrase, offPeakPhrase, sportsPhrase } from './format';

export const RESERVER: PlayerHelpEntry[] = [
  {
    id: 'reserver',
    category: 'Réserver un terrain',
    question: (ctx) => `Comment réserver un terrain à ${ctx.name} ?`,
    answer: (ctx) =>
      `Pour réserver à ${ctx.name}, connectez-vous sur ${ctx.slug}.${siteDomain()} (ou depuis l'app Palova), choisissez votre sport, la date et le créneau, puis confirmez. La réservation apparaît aussitôt dans « Mes réservations ».`,
  },
  {
    id: 'fenetre',
    category: 'Réserver un terrain',
    question: () => `Combien de temps à l'avance puis-je réserver ?`,
    answer: (ctx) =>
      `Les créneaux ouvrent **${ctx.publicBookingDays} jours à l'avance** pour tout le monde, et **${ctx.memberBookingDays} jours** pour les abonnés du club.`,
  },
  {
    id: 'ouverture-heure',
    category: 'Réserver un terrain',
    question: () => `À quelle heure ouvrent les créneaux du jour ?`,
    answer: (ctx) => releasePhrase({
      mode: ctx.bookingReleaseMode, publicHour: ctx.publicReleaseHour, memberHour: ctx.memberReleaseHour,
      publicDays: ctx.publicBookingDays, memberDays: ctx.memberBookingDays,
    }),
    when: (ctx) => ctx.bookingReleaseMode !== 'ROLLING_SLOT',
  },
  {
    id: 'quotas',
    category: 'Réserver un terrain',
    question: () => `Combien de réservations puis-je avoir en même temps ?`,
    answer: (ctx) => quotaPhrase(ctx.quotas),
  },
  {
    id: 'heures-creuses',
    category: 'Réserver un terrain',
    question: () => `C'est quoi les heures creuses ?`,
    answer: (ctx) =>
      `Des plages horaires moins demandées, souvent moins chères ou plus larges pour les quotas. ${offPeakPhrase(ctx.offPeak)}`,
    when: (ctx) => ctx.offPeak != null && Object.keys(ctx.offPeak).length > 0,
  },
  {
    id: 'sports-durees',
    category: 'Réserver un terrain',
    question: () => `Quels sports et quelles durées puis-je réserver ?`,
    answer: (ctx) => sportsPhrase(ctx.sports),
  },
  {
    id: 'prix',
    category: 'Réserver un terrain',
    question: () => `Comment est calculé le prix d'un créneau ?`,
    answer: () =>
      `Le tarif dépend du terrain, de l'heure (pleine ou creuse) et d'une éventuelle promotion active sur ce créneau. Le prix affiché avant confirmation est **toujours** le prix final — il ne change pas ensuite.`,
  },
  {
    id: 'creneau-invisible',
    category: 'Réserver un terrain',
    question: () => `Pourquoi je ne vois pas ce créneau ?`,
    answer: () =>
      `Quatre causes, dans l'ordre de fréquence : il est **au-delà de votre fenêtre de réservation** ; la journée n'est **pas encore ouverte** ; vous avez atteint votre **quota** ; ou le terrain est **occupé** (cours, tournoi, maintenance).`,
  },
  {
    id: 'qui-joue',
    category: 'Réserver un terrain',
    question: () => `Dois-je indiquer les autres joueurs à la réservation ?`,
    answer: () =>
      `Non, ce n'est jamais obligatoire : vous pouvez réserver seul et compléter les places plus tard, ou laisser la partie ouverte pour que d'autres joueurs la rejoignent.`,
  },
  {
    id: 'blocage-paiement',
    category: 'Réserver un terrain',
    question: () => `Pourquoi mon créneau affiche « en cours de réservation » ?`,
    answer: () =>
      `Le temps de finaliser votre paiement, le créneau vous est **réservé 5 minutes** : personne d'autre ne peut le prendre pendant ce court délai. Passé ce délai sans confirmation, il redevient libre.`,
  },
  {
    id: 'confirmation',
    category: 'Réserver un terrain',
    question: () => `Comment savoir que ma réservation est bien prise ?`,
    answer: () =>
      `Un écran de confirmation s'affiche immédiatement, un email de confirmation part dans la foulée, et la réservation apparaît aussitôt dans « Mes réservations ».`,
  },
  {
    id: 'reserver-pour-autrui',
    category: 'Réserver un terrain',
    question: () => `Puis-je réserver pour quelqu'un d'autre ?`,
    answer: () =>
      `Oui : vous pouvez inviter d'autres joueurs du club sur votre réservation, ou laisser des places libres qu'ils rejoindront eux-mêmes. Pour une réservation prise en votre nom mais destinée à quelqu'un d'autre, passez plutôt par l'accueil du club.`,
  },
];
