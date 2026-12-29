import {
  BuiltEmail,
  CONTACT_PHONE,
  FACEBOOK_URL,
  FIRST_CLUBS_TEXT,
  LINKEDIN_URL,
  INSTAGRAM_URL,
  PRICE_LINE_TEXT,
  clubsPageUrl,
  PROSPECT_SUBJECT,
  ProspectEmailInput,
  SENDER_NAME,
} from './prospectEmail';
import { greetingLine } from './greeting';
import { deClub } from './clubArticle';

/**
 * La lettre de prospection en TEXTE NU — la variante B du test lancé le 2026-09-19.
 *
 * Pourquoi elle existe : 42 % des clubs démarchés sont chez Gmail (217 sur 515 au 19/09), plus
 * 80 Orange, 53 Wanadoo, 34 Free. Gmail range dans l'onglet « Promotions » ce qui ressemble à du
 * marketing — mise en page, boutons, plusieurs liens — et laisse en boîte principale ce qui
 * ressemble à un message d'une personne à une autre. La version longue fait 10 Ko de HTML avec
 * boutons et quatre liens : c'est le portrait-robot de l'onglet Promotions. Celle-ci parie sur
 * l'inverse.
 *
 * ⚠️ AUCUN HTML, et c'est tout l'intérêt : `html` reste vide, `deliver` n'envoie alors qu'une
 * partie `text/plain`. Un HTML « minimal » resterait un message multipart mis en page, donc le
 * signal qu'on cherche justement à retirer — le demi-pas ne teste rien.
 *
 * ⚠️ UN SEUL LIEN D'ACTION (la démonstration), là où la longue en porte deux. Le lien plateforme
 * n'est pas perdu pour autant : le code d'invitation pose un cookie sur `.palova.fr`, donc
 * `demo.palova.fr` ouvre aussi `palova.fr` (cf. `inviteLinks`). Le lien de désinscription reste,
 * il est obligatoire.
 *
 * ⚠️ UNE SEULE VARIABLE CHANGE : la forme. Même objet (`PROSPECT_SUBJECT`), même promesse, même
 * prix, même phrase de sortie. Changer aussi le discours rendrait le résultat illisible — on
 * saurait qu'une lettre marche mieux sans savoir pourquoi.
 *
 * ⚠️ L'expéditeur n'apparaît QU'EN SIGNATURE, comme dans la longue (décision d'Emil du
 * 2026-09-12, redite le 2026-09-19) : le corps parle du logiciel, pas de qui l'écrit.
 */
export function buildProspectShortEmail(
  { clubName, contactName, platformUrl, demoUrl, unsubscribeUrl }: ProspectEmailInput,
): BuiltEmail {
  const text = [
    greetingLine(contactName),
    '',
    "Palova est le logiciel de votre club : planning, caisse, abonnements, tournois, site web.",
    '',
    // ⚠️ UN SEUL argument, le plus distinctif. La lettre longue en aligne cinq ;
    // en garder deux ici diluerait celui-ci sans faire le tour du produit — c'est le pari de la
    // version courte, et c'est le texte qu'Emil a validé le 2026-09-19.
    "Sa particularité, c'est qu'il remplit aussi vos terrains. Un joueur réserve un créneau et "
      + 'cherche des partenaires, les autres le rejoignent : vos heures creuses se remplissent sans '
      + "que personne ait à téléphoner.",
    '',
    // Même message que la longue et son objet (« 0 € par mois », 2026-11-29) : une seule variable
    // change entre les deux lettres, la forme.
    // ⚠️ Plafond de 230 mots (test) : « sans abonnement » est déjà dans PRICE_LINE_TEXT plus bas.
    '0 € par mois pour votre club. Au comptoir, rien de plus ; en ligne, vous touchez 100 % de '
      + 'vos réservations.',
    '',
    "Vous pouvez tout essayer ici, rien n'est en lecture seule :",
    demoUrl,
    '',
    `Tout Palova en une page : ${clubsPageUrl(platformUrl)}`,
    '',
    // ⚠️ « cette démonstration », jamais « la » : en raccourcissant, le pronom s'était retrouvé
    // sans référent (le mot « démonstration » n'apparaît nulle part avant).
    `Nous pouvons aussi monter cette démonstration aux couleurs ${deClub(clubName)} : votre logo, vos `
      + "terrains, vos tarifs. C'est gratuit.",
    '',
    "Vous avez déjà un logiciel ? Regardez quand même, ça n'engage à rien.",
    '',
    FIRST_CLUBS_TEXT,
    '',
    "Répondez-nous « oui » et nous nous en occupons, « plus tard » et nous n'insistons pas.",
    '',
    PRICE_LINE_TEXT,
    '',
    SENDER_NAME,
    [CONTACT_PHONE, 'contact@palova.fr'].filter(Boolean).join(' · '),
    `Facebook : ${FACEBOOK_URL}`,
    `LinkedIn : ${LINKEDIN_URL}`,
    `Instagram : ${INSTAGRAM_URL}`,
    '',
    'Palova est édité en France par Exemple Studio (entreprise individuelle, SIRET 123 456 789 '
      + '00014). Données hébergées en Europe, conformes au RGPD.',
    'Vous recevez cet email car votre club figure parmi les clubs de sports de raquette que '
      + `nous avons identifiés. Pour ne plus rien recevoir : ${unsubscribeUrl}`,
  ].join('\n');

  return { subject: PROSPECT_SUBJECT, html: '', text };
}
