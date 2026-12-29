import { greetingLine } from './greeting';
import { deClub } from './clubArticle';
import {
  escapeHtml, telHref, stripHtmlComments, CONTACT_PHONE, SENDER_NAME, LEGAL_LINE,
  FIRST_CLUBS_TEXT, FIRST_CLUBS_HTML,
} from './prospectEmail';
import type { ProspectEmailInput, BuiltEmail } from './prospectEmail';

/**
 * La relance, envoyée une seule fois une dizaine de jours après la lettre d'ouverture.
 *
 * ⚠️ COURTE ET NUE, à l'opposé de la première : pas de hero, pas d'ornement, un seul bouton.
 * Une relance qui ressemble à une newsletter se lit comme une newsletter ; celle-ci doit
 * ressembler à ce qu'elle est, un mail écrit par quelqu'un qui attend une réponse.
 *
 * ⚠️ ELLE RAPPELLE LES FONCTIONS DE LA PREMIÈRE LETTRE (Emil, 2026-09-12, renversant la règle
 * précédente « elle ne réexplique pas le produit »). La raison est dans les chiffres : sur 230
 * envois, 2 visites réellement humaines — la plupart des destinataires n'ont jamais lu la
 * première, donc une relance qui n'y renvoie que par allusion ne dit rien à personne.
 * ⚠️ MAIS EN UNE PHRASE, JAMAIS EN LISTE À PUCES. La lettre d'ouverture porte déjà cinq lignes
 * en liste ; les répéter sous la même forme fait de la relance un doublon qu'on jette sans
 * lire, et cinq puces « X : Y » d'affilée sont exactement la symétrie mécanique qu'on a retirée
 * de l'autre lettre.
 *
 * ⚠️ Elle demande UNE chose : la démonstration aux couleurs du club. Pas d'appel téléphonique
 * (décision d'Emil), pas de seconde sollicitation — le club de démonstration reste offert, mais
 * en lien discret sous le bouton, pour ne pas lui disputer le clic.
 *
 * ⚠️ Le nom du club paraît DEUX fois, dans l'objet et sur la proposition de démo : c'est le
 * dosage d'une relance. Au-delà, la personnalisation se voit comme un publipostage ; en deçà
 * (essai du 2026-09-12 : « aux couleurs de votre club », objet « Je reviens vers vous »), la
 * lettre devient un texte identique pour tous.
 *
 * ⚠️ Mentions LCEN et lien de désinscription OBLIGATOIRES ici aussi : une relance est une
 * prospection à part entière. Les alléger « puisque c'est un rappel » est exactement ce qui
 * abîme un domaine expéditeur.
 */
export function buildProspectFollowUpEmail(
  { clubName, contactName, platformUrl, demoUrl, unsubscribeUrl }: ProspectEmailInput,
): BuiltEmail {
  const club = escapeHtml(clubName);
  // ⚠️ Le nom du club EN TÊTE : un téléphone coupe vers 35 caractères, et c'est la seule raison
  // d'ouvrir une deuxième lettre du même expéditeur. Plus de question (« Je vous prépare une démo,
  // X ? », jusqu'au 2026-09-12) : une question dans un objet est la signature d'un envoi de masse.
  const subject = `${clubName} dans Palova`;

  const mailtoUrl = 'mailto:contact@palova.fr'
    + `?subject=${encodeURIComponent(`Démo Palova pour ${clubName}`)}`
    + `&amp;body=${encodeURIComponent(`Bonjour,\n\nOui, préparez-nous la démo Palova pour ${clubName}.\n\n`)}`;

  // ⚠️ Séparateur SUFFIXÉ, jamais préfixé (même raison que sur la lettre d'ouverture) : depuis que
  // la signature ne porte plus de rôle, le téléphone ouvre la ligne de contact.
  const phoneHtml = CONTACT_PHONE
    ? `<a href="tel:${telHref(CONTACT_PHONE)}" style="color:#181d26;font-weight:700;text-decoration:none;white-space:nowrap;">${escapeHtml(CONTACT_PHONE).replace(/ /g, '&nbsp;')}</a> &middot; `
    : '';

  // Les quatre points de la démo, en puces : c'est ce qui se scanne en deux secondes sur un
  // téléphone, là où la même énumération en phrase se lit ou ne se lit pas.
  const bullet = (label: string, detail: string) => `
              <tr>
                <td width="14" valign="top" style="width:14px;padding:3px 0 3px 0;font-family:Helvetica,Arial,sans-serif;font-size:15px;line-height:23px;color:#5e93da;">&bull;</td>
                <td valign="top" style="padding:3px 0;font-family:Helvetica,Arial,sans-serif;font-size:14.5px;line-height:23px;color:#454d5c;"><strong style="color:#181d26;">${label}</strong> ${detail}</td>
              </tr>`;

  const html = `<!doctype html>
<html lang="fr">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <meta name="color-scheme" content="light only" />
  <title>Palova</title>
</head>
<body style="margin:0;padding:0;background:#f4f6fa;">
  <table role="presentation" cellpadding="0" cellspacing="0" width="100%" style="background:#f4f6fa;padding:26px 0;font-family:Helvetica,Arial,sans-serif;">
    <tr><td align="center">
      <table role="presentation" cellpadding="0" cellspacing="0" width="560" style="max-width:560px;width:100%;background:#ffffff;border-radius:16px;overflow:hidden;box-shadow:0 1px 8px rgba(24,29,38,0.07);">

        <!-- ⚠️ Filet d'accent + nom : on sait de qui vient le mail avant d'avoir lu une ligne.
             C'est toute la marque que porte cette lettre — pas de hero, pas d'ornement : elle
             doit rester un mail qu'on a l'air d'avoir tapé à la main. -->
        <tr><td bgcolor="#5e93da" style="height:3px;line-height:3px;font-size:0;background:#5e93da;background-image:linear-gradient(90deg,#4c86d6 0%,#8fb8ea 100%);">&nbsp;</td></tr>

        <tr><td style="padding:22px 26px 0;">
          <table role="presentation" cellpadding="0" cellspacing="0"><tr>
            <td width="28" height="28" style="width:28px;height:28px;background:#5e93da;border-radius:8px;text-align:center;vertical-align:middle;">
              <table role="presentation" cellpadding="0" cellspacing="0" align="center"><tr>
                <td width="12" height="12" style="width:12px;height:12px;border:2px solid #ffffff;border-radius:50%;font-size:0;line-height:0;">&nbsp;</td>
              </tr></table>
            </td>
            <td style="padding-left:9px;font-family:Helvetica,Arial,sans-serif;font-size:12px;font-weight:700;letter-spacing:2px;text-transform:uppercase;color:#181d26;">Palova</td>
          </tr></table>
        </td></tr>

        <tr><td style="padding:18px 26px 0;font-family:Helvetica,Arial,sans-serif;font-size:15.5px;line-height:25px;color:#242a35;">
          <p style="margin:0 0 15px;">${escapeHtml(greetingLine(contactName))}</p>
          <p style="margin:0 0 15px;">Nous vous avons &eacute;crit il y a une dizaine de jours au sujet de <strong style="color:#181d26;">Palova</strong>, le logiciel de r&eacute;servation qui remplit aussi les terrains.</p>
          <!-- ⚠️ Les fonctions en UNE phrase, jamais en liste : la lettre d'ouverture porte déjà
               cinq puces, les répéter sous la même forme fait de la relance un doublon qu'on jette
               sans lire. Et cinq « X : Y » d'affilée sont la symétrie mécanique qu'on a retirée de
               l'autre lettre. -->
          <p style="margin:0;">Pour m&eacute;moire&nbsp;: les parties ouvertes qui remplissent vos heures creuses, le niveau qui &eacute;quilibre les matchs, le chat de chaque partie et de chaque tournoi, les alertes d&egrave;s qu&rsquo;un joueur se d&eacute;siste, et la grille qui se met &agrave; jour sans rafra&icirc;chir.</p>
          <!-- Le prix en une phrase, même message que la lettre d'ouverture (« 0 € par mois »,
               2026-11-29) : une information, pas une seconde demande. -->
          <p style="margin:15px 0 0;">Et c&rsquo;est <strong style="color:#181d26;">0&nbsp;&euro; par mois pour votre club</strong>&nbsp;: vous touchez 100&nbsp;% du prix de vos r&eacute;servations.</p>
          <p style="margin:15px 0 0;">${FIRST_CLUBS_HTML}</p>
        </td></tr>

        <!-- LA seule chose demandée : encadrée, liseré à gauche et jamais un cadre complet — un
             panneau fermé se lit comme une publicité insérée, pas comme une phrase de l'expéditeur. -->
        <tr><td style="padding:16px 26px 0;">
          <table role="presentation" cellpadding="0" cellspacing="0" width="100%">
            <tr><td style="background:#f2f7fd;border-left:3px solid #5e93da;border-radius:0 10px 10px 0;padding:15px 18px;font-family:Helvetica,Arial,sans-serif;font-size:16px;line-height:25px;color:#181d26;">
              Si vous voulez le voir sur votre club plut&ocirc;t que sur le n&ocirc;tre, <strong>nous montons gratuitement une d&eacute;monstration aux couleurs ${escapeHtml(deClub(clubName))}</strong>&nbsp;: votre logo, vos terrains, vos horaires, vos tarifs.
            </td></tr>
          </table>
        </td></tr>

        <tr><td align="center" style="padding:20px 26px 0;">
          <table role="presentation" cellpadding="0" cellspacing="0" align="center">
            <tr><td bgcolor="#181d26" style="border-radius:999px;background:#181d26;">
              <a href="${mailtoUrl}" style="display:inline-block;padding:12px 28px;font-family:Helvetica,Arial,sans-serif;font-size:15px;font-weight:700;color:#ffffff;text-decoration:none;border-radius:999px;">Je veux ma d&eacute;mo gratuite</a>
            </td></tr>
          </table>
          <div style="margin-top:9px;font-family:Helvetica,Arial,sans-serif;font-size:13px;line-height:20px;color:#7f8797;">ou r&eacute;pondez simplement &agrave; ce mail</div>
        </td></tr>

        <!-- ⚠️ Le club de démonstration reste offert, mais en LIEN, pas en bouton : la relance ne
             demande qu'une chose, et un second bouton lui disputerait le clic. -->
        <tr><td style="padding:18px 26px 0;">
          <table role="presentation" cellpadding="0" cellspacing="0" width="100%">
            <tr><td style="border-top:1px solid #eef1f5;padding-top:14px;font-family:Helvetica,Arial,sans-serif;font-size:13.5px;line-height:21px;color:#6b7382;">
              Le club de d&eacute;monstration reste ouvert si vous pr&eacute;f&eacute;rez y jeter un &oelig;il d&rsquo;abord&nbsp;: <a href="${demoUrl}" style="color:#4d7fc4;text-decoration:underline;">le visiter</a>.
            </td></tr>
          </table>
        </td></tr>

        <tr><td style="padding:16px 26px 22px;">
          <table role="presentation" cellpadding="0" cellspacing="0" width="100%"><tr><td style="border-top:1px solid #eef1f5;padding-top:15px;font-family:Helvetica,Arial,sans-serif;font-size:11.5px;line-height:19px;color:#9aa2b0;">
            <span style="font-size:14px;line-height:21px;color:#181d26;"><strong>${SENDER_NAME}</strong></span><br/>
            <span style="color:#5d6675;">${phoneHtml}<a href="mailto:contact@palova.fr" style="color:#5d6675;text-decoration:underline;">contact@palova.fr</a> &middot; <a href="${platformUrl}" style="color:#5d6675;text-decoration:underline;">palova.fr</a></span><br/>
            <span style="display:inline-block;margin-top:10px;">${LEGAL_LINE}</span><br/>
            Vous recevez cet email car votre club figure parmi les clubs de sports de raquette que nous avons identifi&eacute;s.<br/>
            <a href="${unsubscribeUrl}" style="color:#9aa2b0;text-decoration:underline;">Ne plus recevoir nos messages</a>
          </td></tr></table>
        </td></tr>
      </table>
    </td></tr>
  </table>
</body>
</html>
`;

  const text = [
    greetingLine(contactName),
    '',
    'Nous vous avons écrit il y a une dizaine de jours au sujet de Palova, le logiciel de réservation qui remplit aussi les terrains.',
    '',
    'Pour mémoire : les parties ouvertes qui remplissent vos heures creuses, le niveau qui équilibre les matchs, le chat de chaque partie et de chaque tournoi, les alertes dès qu’un joueur se désiste, et la grille qui se met à jour sans rafraîchir.',
    '',
    'Et c’est 0 € par mois pour votre club : vous touchez 100 % du prix de vos réservations.',
    '',
    FIRST_CLUBS_TEXT,
    '',
    `Si vous voulez le voir sur votre club plutôt que sur le nôtre, nous montons gratuitement une démonstration aux couleurs ${deClub(clubName)} : votre logo, vos terrains, vos horaires, vos tarifs.`,
    '',
    'Répondez-nous simplement « oui » et nous nous en occupons.',
    '',
    `Le club de démonstration reste ouvert si vous préférez y jeter un œil d’abord : ${demoUrl}`,
    '',
    SENDER_NAME,
    [CONTACT_PHONE, 'contact@palova.fr', 'palova.fr'].filter(Boolean).join(' · '),
    '',
    'Palova est édité en France par Exemple Studio (entreprise individuelle, SIRET 123 456 789 00014). Données hébergées en Europe, conformes au RGPD.',
    `Vous recevez cet email car votre club figure parmi les clubs de sports de raquette que nous avons identifiés. Pour ne plus rien recevoir : ${unsubscribeUrl}`,
  ].join('\n');

  // ⚠️ Comme la lettre d'ouverture : les commentaires du gabarit sont pour le mainteneur, pas pour
  // le prospect qui afficherait la source.
  return { subject, html: stripHtmlComments(html), text };
}
