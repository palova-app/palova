import { PlayerHelpEntry } from './types';

const CAT = 'Mon niveau & mes résultats' as const;
// ⚠️ Rubrique entière conditionnée : sans le système de niveau, ces réponses n'ont
// pas de sens (pas de classement, pas de score qui compte). Chaque entrée le répète
// explicitement plutôt que de dépendre d'un filtre global sur la rubrique.
const whenLevels = (ctx: { levelSystemEnabled: boolean }) => ctx.levelSystemEnabled;

export const NIVEAU: PlayerHelpEntry[] = [
  {
    id: 'niveau-a-quoi-sert',
    category: CAT,
    question: () => `À quoi sert mon niveau ?`,
    answer: () =>
      `Il sert à trouver des parties équilibrées : filtrer les parties ouvertes « à mon niveau » et composer des équipes qui se valent.\n\n`
      + `Il n'ouvre ni ne ferme aucune réservation — un club sans système de niveau fonctionne normalement, simplement sans cette information.`,
    when: whenLevels,
  },
  {
    id: 'niveau-echelle',
    category: CAT,
    question: () => `Que veut dire mon niveau, de 0 à 8 ?`,
    answer: () =>
      `C'est une échelle continue de **0 à 8**, affichée au dixième (ex. « 4,3 »), qui correspond à 8 paliers nommés : Débutant, Perfectionnement, Élémentaire, Intermédiaire, Confirmé, Avancé, Expert, Élite.\n\n`
      + `Le nom affiché est celui du palier le plus proche ; le chiffre au dixième reste la valeur exacte.\n\n`
      + `Ce que chaque palier veut dire, côté jeu comme côté compétition : [la grille des 8 niveaux](/niveaux).`,
    when: whenLevels,
  },
  {
    // Le crédit vivait aussi sous le curseur de fourchette (« Niveaux d'après la grille Padel
    // Magazine — l'humour est maison. ») : retiré de ce réglage de réservation le 2026-08-05,
    // il est ici. Il reste affiché sur les écrans dont l'échelle est le sujet (profil,
    // auto-évaluation, grille des niveaux).
    id: 'niveau-source',
    category: CAT,
    question: () => `D'où vient cette échelle de niveaux ?`,
    answer: () =>
      `Des **8 paliers de la grille Padel Magazine**, la référence la plus répandue chez les joueurs français pour situer un niveau. Palova la reprend telle quelle et y ajoute la précision au dixième et le recalcul automatique après chaque match classé. Vous pouvez la lire en entier : [la grille des 8 niveaux](/niveaux).\n\n`
      + `Les petites phrases qui accompagnent chaque palier dans l'application, en revanche, sont maison : l'humour n'engage que nous.`,
    when: whenLevels,
  },
  {
    id: 'niveau-depart',
    category: CAT,
    question: () => `D'où part mon niveau au départ ?`,
    answer: () =>
      `D'une **auto-évaluation** proposée à l'inscription. La passer donne un départ neutre (milieu de l'échelle) : les premiers matchs le corrigent rapidement, dans un sens comme dans l'autre.\n\n`
      + `Il n'y a pas de « mauvaise » réponse à l'auto-évaluation : elle ne fait que raccourcir le calibrage.`,
    when: whenLevels,
  },
  {
    id: 'niveau-calibrage',
    category: CAT,
    question: () => `Que veut dire « en calibrage » ?`,
    answer: () =>
      `Que votre niveau est encore incertain : les premiers matchs le font bouger par grands pas, le temps que le système comprenne où vous vous situez réellement.\n\n`
      + `Plus vous jouez de matchs classés, plus l'incertitude baisse et plus votre niveau se stabilise.`,
    when: whenLevels,
  },
  {
    id: 'niveau-fiabilite',
    category: CAT,
    question: () => `À quoi correspond le pourcentage de fiabilité affiché à côté de mon niveau ?`,
    answer: () =>
      `C'est la traduction de cette incertitude en pourcentage : environ **50 %** pour un joueur tout neuf, **85 %** une fois le niveau considéré comme rodé, jusqu'à **100 %** pour un joueur très régulier.\n\n`
      + `Plus le pourcentage est haut, plus votre niveau affiché reflète fidèlement votre jeu actuel.`,
    when: whenLevels,
  },
  {
    id: 'niveau-ce-qui-bouge',
    category: CAT,
    question: () => `Qu'est-ce qui fait bouger ma note ?`,
    answer: () =>
      `Le résultat de vos matchs **classés**, pondéré par la **marge en jeux** : un 6-0/6-0 fait bouger la note presque deux fois plus qu'un 7-6/7-6 serré.\n\n`
      + `Battre une équipe plus forte que la vôtre rapporte davantage que battre une équipe plus faible — et inversement pour une défaite.`,
    when: whenLevels,
  },
  {
    id: 'niveau-equipe',
    category: CAT,
    question: () => `Pourquoi mon partenaire et moi ne bougeons pas pareil après le même match ?`,
    answer: () =>
      `Chaque joueur est évalué **individuellement**, contre la **moyenne** de l'équipe adverse — pas contre un score d'équipe unique.\n\n`
      + `Deux joueurs d'une même équipe partent souvent avec des niveaux et des incertitudes différents : le même résultat les fait donc bouger différemment.`,
    when: whenLevels,
  },
  {
    id: 'niveau-pas-bouge',
    category: CAT,
    question: () => `Pourquoi mon niveau n'a-t-il pas bougé après un match ?`,
    answer: () =>
      `Trois causes possibles : la partie était **amicale** (aucun effet sur le niveau, par choix à la réservation) ; le résultat n'a **pas encore été confirmé** par les autres joueurs ; ou le score a été **contesté** et reste sans effet tant que le litige n'est pas tranché.`,
    when: whenLevels,
  },
  {
    id: 'niveau-qui-saisit',
    category: CAT,
    question: () => `Qui saisit et qui confirme un résultat ?`,
    answer: () =>
      `N'importe quel joueur de la partie peut saisir le score, manche par manche, depuis ses réservations. Il est confirmé d'office par celui qui l'a saisi ; les autres joueurs reçoivent une demande de confirmation.\n\n`
      + `Tant que tout le monde n'a pas confirmé, le résultat reste en attente et ne fait bouger aucun niveau.`,
    when: whenLevels,
  },
  {
    id: 'niveau-conteste',
    category: CAT,
    question: () => `Un score me semble faux, que faire ?`,
    answer: () =>
      `Contestez-le plutôt que de l'ignorer, en expliquant pourquoi. Le match passe en litige : aucun niveau ne bouge tant qu'il n'est pas tranché, et un fil de discussion s'ouvre avec le club pour trancher.`,
    when: whenLevels,
  },
  {
    id: 'niveau-inactivite',
    category: CAT,
    question: () => `Je n'ai pas joué depuis longtemps, mon niveau va-t-il baisser ?`,
    answer: () =>
      `Non : l'inactivité augmente l'**incertitude** autour de votre niveau (vous redevenez progressivement « en calibrage »), mais ne fait **jamais** bouger la note elle-même.\n\n`
      + `À votre retour, les premiers matchs pèseront simplement un peu plus lourd, le temps de reconfirmer votre niveau réel.`,
    when: whenLevels,
  },
  {
    id: 'niveau-classement',
    category: CAT,
    question: () => `Comment entrer au classement du club ?`,
    answer: () =>
      `Il faut avoir joué **5 matchs classés** comptabilisés. En dessous, vous avez un niveau mais vous n'apparaissez pas encore dans le classement du club.\n\n`
      + `En cas de niveau manifestement faussé (score erroné historique, par exemple), le staff du club peut corriger manuellement votre niveau ; la correction reste tracée dans votre historique.`,
    when: whenLevels,
  },
];
