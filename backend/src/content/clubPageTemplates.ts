import { ClubPageKind } from '@prisma/client';
import { isSelfHosted, operatorContactEmail, operatorHosting, operatorName, siteDomain } from '../utils/operator';

/**
 * Modèles Palova pré-remplis pour les pages légales/commerciales d'un club.
 * Le club part de ce contenu (rendu avec ses données) puis le personnalise.
 * Objectif : autonomie sans page blanche — jamais de valeur brute « null ».
 */

/** Données du club nécessaires au rendu des modèles. */
export interface TemplateClubContext {
  name: string;
  legalEntityName: string | null;
  legalForm: string | null;
  siret: string | null;
  vatNumber: string | null;
  legalRepresentative: string | null;
  legalEmail: string | null;
  legalPhone: string | null;
  address: string;
  city: string | null;
  mediatorName: string | null;
  mediatorUrl: string | null;
}

/**
 * Select Prisma exact pour `TemplateClubContext` : si l'interface gagne/perd un champ
 * sans que ce select suive, `tsc` casse (satisfies `Record<keyof TemplateClubContext, true>`).
 * Source unique réutilisée par `ClubPageService.getPublicPage` et `.renderTemplate`.
 */
export const TEMPLATE_CLUB_SELECT = {
  name: true, legalEntityName: true, legalForm: true, siret: true, vatNumber: true,
  legalRepresentative: true, legalEmail: true, legalPhone: true, address: true, city: true,
  mediatorName: true, mediatorUrl: true,
} satisfies Record<keyof TemplateClubContext, true>;

/** Hébergeur du site (commun à tous les clubs) — injecté dans les mentions légales. Sur une
 *  installation tierce, c'est l'exploitant du serveur, jamais nous (cf. `utils/operator.ts`).
 *  Getters : lu à chaque rendu, pas figé à l'import. */
export const HOSTING_PROVIDER = {
  get name() { return operatorName(); },
  get detail() { return operatorHosting(); },
  get site() { return `https://${siteDomain()}`; },
};

const TODO = '**[à compléter]**';
const orTodo = (v: string | null | undefined): string => (v && v.trim() ? v.trim() : TODO);

function fullAddress(club: TemplateClubContext): string {
  return [club.address?.trim(), club.city?.trim()].filter(Boolean).join(', ') || TODO;
}

function renderMentionsLegales(club: TemplateClubContext): string {
  const merchant = orTodo(club.legalEntityName);
  const form = orTodo(club.legalForm);
  return `# Mentions légales

## Éditeur du site
Le présent site est édité par **${merchant}** (${form}), exploitant le club **${club.name}**.

- Siège social : ${fullAddress(club)}
- SIRET : ${orTodo(club.siret)}
- TVA intracommunautaire : ${orTodo(club.vatNumber)}
- Directeur de la publication : ${orTodo(club.legalRepresentative)}
- Contact : ${orTodo(club.legalEmail)}${club.legalPhone?.trim() ? ` — ${club.legalPhone.trim()}` : ''}

## Hébergement
Le site est hébergé par **${HOSTING_PROVIDER.name}** — ${HOSTING_PROVIDER.detail} (${HOSTING_PROVIDER.site}).

## Propriété intellectuelle
L'ensemble des contenus de ce site (textes, visuels, logos) est protégé. Toute reproduction sans autorisation est interdite.

## Données personnelles
Le traitement de vos données est décrit dans notre politique de confidentialité. Vous disposez de droits d'accès, de rectification et de suppression que vous pouvez exercer en nous contactant.
`;
}

function renderCgv(club: TemplateClubContext): string {
  const merchant = orTodo(club.legalEntityName);
  const mediator = club.mediatorName?.trim()
    ? `**${club.mediatorName.trim()}**${club.mediatorUrl?.trim() ? ` — ${club.mediatorUrl.trim()}` : ''}`
    : TODO;
  // Les frais de réservation en ligne n'existent que sur palova.fr (cf. `platformFee.ts`).
  const fees = !isSelfHosted();
  return `# Conditions générales de vente

Les présentes conditions générales de vente (CGV) régissent les réservations et achats effectués auprès de **${merchant}**, exploitant le club **${club.name}**.

## 1. Objet
Les CGV s'appliquent à toute réservation de terrain, inscription à un tournoi ou un événement, et à tout achat d'offre proposée par le club via la plateforme. Toute réservation ou tout achat, y compris effectuée à l'accueil du club, implique l'adhésion aux présentes CGV.

## 2. Prix
Les prix sont indiqués en euros, toutes taxes comprises. Le club peut faire évoluer ses tarifs à tout moment ; le tarif applicable est celui affiché au moment de la réservation.

## 3. Réservation et paiement
La réservation est confirmée après validation et, le cas échéant, paiement en ligne sécurisé via Stripe. Le paiement sur place reste possible selon les modalités du club.
${fees ? `
En cas de paiement en ligne, des **frais de réservation en ligne** peuvent s'ajouter au prix du club. Ils font partie du prix payé au club, qui en reverse le montant à la plateforme Palova au titre du service de réservation en ligne. Leur montant et le prix total sont affichés avant le paiement. Aucun frais ne s'applique au paiement sur place.
` : ''}
## 4. Annulation et remboursement
Les conditions et délais d'annulation, ainsi que les modalités de remboursement, sont précisés dans la fiche de réservation et dans la FAQ du club. Les conditions d'annulation applicables sont celles affichées au moment de la réservation.

${fees ? `Les frais de réservation en ligne ne sont pas remboursés lorsque le client annule lui-même une réservation ou une inscription ; ils sont remboursés s'il quitte une partie ouverte qu'il avait rejointe et que sa place lui est remboursée, ou si le club annule ou rembourse intégralement la prestation. ` : ''}Tout remboursement est effectué sur le moyen de paiement utilisé pour le paiement initial.

## 5. Droit de rétractation
Pour une réservation de terrain, une inscription à un tournoi ou un événement (prestation de
loisirs fournie à une date ou une période déterminée), le droit de rétractation ne s'applique
pas (article L221-28 12° du Code de la consommation).

Pour un abonnement ou un carnet acheté **en ligne** (hors prestation datée), le consommateur
dispose d'un délai de rétractation de **14 jours** à compter de l'achat (article L221-18),
sauf s'il a expressément demandé le bénéfice immédiat de l'offre et renoncé à ce délai
(article L221-25). L'exercice se fait par déclaration dénuée d'ambiguïté auprès du club
(article L221-5), par exemple à ${orTodo(club.legalEmail)}.

## 6. Responsabilité
Le club met tout en œuvre pour assurer la disponibilité des installations. Sa responsabilité ne saurait être engagée en cas de force majeure.

## 7. Médiation de la consommation et litiges
Les présentes CGV sont soumises au droit français. En cas de litige, une solution amiable sera
recherchée avant toute action. Conformément aux articles L611-1 et suivants du Code de la
consommation, le consommateur peut saisir gratuitement le médiateur de la consommation dont
relève le club : ${mediator}.

## 8. Plateforme
Le site du club est fourni par la plateforme **Palova**, qui agit comme prestataire technique.
Le contrat de vente est conclu entre le client et **${merchant}**, seul vendeur des prestations
décrites aux présentes : Palova n'est pas partie au contrat et n'encaisse pas les paiements, qui
sont versés directement au club via son compte Stripe${fees ? ` ; seuls les éventuels frais de réservation
en ligne sont retenus par Stripe pour le compte de Palova` : ''}. Les réclamations relatives à une
prestation, à son annulation ou à son remboursement sont à adresser au club. L'utilisation du
site (compte joueur, messagerie, réservation en ligne) est par ailleurs régie par les
[conditions générales d'utilisation de la plateforme Palova](https://${siteDomain()}/cgu).

## Annexe — Formulaire type de rétractation
*(Formulaire de l'annexe à l'article R221-1 du Code de la consommation. À compléter et à renvoyer
uniquement en cas de rétractation d'un abonnement ou d'un carnet acheté en ligne — les
prestations à date déterminée, dont les réservations de terrain et les inscriptions aux tournois
et événements, n'ouvrent pas droit à rétractation, cf. article 5.)*

À l'attention de **${merchant}**, ${fullAddress(club)} — ${orTodo(club.legalEmail)} :

Je vous notifie par la présente ma rétractation du contrat portant sur la prestation ci-dessous :

- Prestation concernée : ................................................
- Commandée le : ................................................
- Nom du consommateur : ................................................
- Adresse du consommateur : ................................................
- Signature (uniquement en cas de notification sur papier) : ................................................
- Date : ................................................
`;
}

function renderConfidentialite(club: TemplateClubContext): string {
  const merchant = orTodo(club.legalEntityName);
  const contact = orTodo(club.legalEmail);
  return `# Politique de confidentialité

**${merchant}** (club **${club.name}**) accorde une grande importance à la protection de vos données personnelles, conformément au Règlement général sur la protection des données (RGPD).

## Données collectées
Nous collectons les données que vous nous fournissez (identité, e-mail, téléphone) et celles liées à votre activité (réservations, paiements).

## Finalités
Vos données personnelles sont utilisées pour gérer votre compte, vos réservations et paiements, et vous informer de la vie du club.

## Base légale et conservation
Les traitements reposent sur l'exécution du contrat et votre consentement. Les données sont conservées le temps nécessaire à ces finalités puis archivées ou supprimées.

## Ce que les autres joueurs voient de vous
Votre fiche de joueur est lisible par les autres joueurs connectés à Palova : votre nom, votre niveau, le nombre de matchs joués, ainsi que les matchs qu'ils ont eux-mêmes joués avec vous ou contre vous. Votre bilan détaillé et votre historique de matchs suivent, eux, le réglage que vous choisissez depuis **Mon profil › Confidentialité** — vous pouvez à tout moment les restreindre, ou n'en montrer à personne. Aucune de ces informations n'est accessible sans compte ni indexée par les moteurs de recherche.

## Vos droits
Vous disposez d'un droit d'accès, de rectification, d'effacement, de limitation et d'opposition. Pour les exercer, contactez-nous à ${contact}.

## Sous-traitants
La plateforme technique est fournie par ${operatorName()} ; les paiements en ligne sont traités par Stripe. Ces prestataires agissent comme sous-traitants au sens du RGPD. L'utilisation de la plateforme elle-même (compte joueur) est décrite dans la [politique de confidentialité de ${isSelfHosted() ? 'la plateforme' : 'Palova'}](https://${siteDomain()}/confidentialite).

## Cookies
Le site utilise des cookies strictement nécessaires à son fonctionnement.
`;
}

/** Page « Nos offres » : une INTRO, rien d'autre. Depuis que /offres affiche le catalogue réel
 *  (abonnements + carnets, prix et achat en ligne compris), des sections « Abonnements » /
 *  « Carnets » en `[à compléter]` juste au-dessus décriraient à la main ce que la page montre
 *  déjà — et resteraient fausses dès la première offre modifiée. */
function renderOffres(club: TemplateClubContext): string {
  return `# Nos offres

Bienvenue chez **${club.name}** ! Retrouvez ici nos formules pour jouer, progresser et profiter du club.
`;
}

/** Repli LCEN art. 6-II quand le club n'a ni publié sa page, ni renseigné son identité
 *  légale : même hébergeur que dans les mentions d'un club (`HOSTING_PROVIDER`), jamais le nom
 *  du fondateur (décision du 2026-12-28 : il n'est pas public). Palova déclare détenir les données
 *  d'identification de l'exploitant, communicables sur réquisition — jamais de
 *  « [à compléter] » exposé publiquement. */
export function renderHostingFallback(kind: ClubPageKind): string {
  const titles: Record<ClubPageKind, string> = {
    CGV: 'Conditions générales de vente',
    MENTIONS_LEGALES: 'Mentions légales',
    CONFIDENTIALITE: 'Politique de confidentialité',
    OFFRES: 'Nos offres',
  };
  return `# ${titles[kind]}

Ce club n'a pas encore publié cette page. En attendant, conformément à l'article 6-II de la
loi n° 2004-575 du 21 juin 2004 (LCEN), voici les informations de l'hébergeur du site.

## Hébergeur
Le présent site est hébergé par **${HOSTING_PROVIDER.name}** — ${HOSTING_PROVIDER.detail} (${HOSTING_PROVIDER.site}).
Contact : ${operatorContactEmail()}.

${operatorName()} détient les données d'identification de l'exploitant de ce club et les
communique sur réquisition des autorités compétentes, conformément à la loi.
`;
}

/** Rend le markdown du modèle Palova pour un type de page donné. */
export function renderClubPageTemplate(kind: ClubPageKind, club: TemplateClubContext): string {
  switch (kind) {
    case 'CGV': return renderCgv(club);
    case 'MENTIONS_LEGALES': return renderMentionsLegales(club);
    case 'CONFIDENTIALITE': return renderConfidentialite(club);
    case 'OFFRES': return renderOffres(club);
    default: {
      const _exhaustive: never = kind;
      throw new Error(`VALIDATION_ERROR: ${_exhaustive as string}`);
    }
  }
}
